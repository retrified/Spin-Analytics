const fs=require('node:fs');
const {coachKeys,max}=require('./store.cjs');
const Planning=require('../planning.js');
const limit=max+128*1024;
const format='staffline-coach-backup';
const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const str=(v,maxLen)=>typeof v==='string'&&v.length<=maxLen;
const positive=v=>Number.isFinite(v)&&v>0;
const pick=(o,keys)=>Object.fromEntries(keys.map(k=>[k,o[k]]));
function validDate(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
  const d=new Date(v);
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===v;
}
function row(r) {
  if(!record(r)||!str(r.athlete,2048)||!r.athlete.trim()||!validDate(r.date)||
     !Number.isSafeInteger(r.pitch)||r.pitch<1||!positive(r.velo)||
     !(r.spin===null||positive(r.spin))||!str(r.type,2048)||!str(r.session,2048)||
     !(r.effort===null||(Number.isInteger(r.effort)&&r.effort>=1&&r.effort<=100)))
    throw Error('Backup has an invalid pitch record.');
  const out=pick(r,['athlete','date','pitch','velo','spin','type','session','effort']);
  if(r.comparisonExcluded!==undefined){
    if(r.comparisonExcluded!==true||!r.session.trim()||!r.source?.id||
       (r.source.kind==='trackman'&&!r.source.team))throw Error('Backup has an invalid comparison exclusion.');
    out.comparisonExcluded=true;
  }
  // Keep reconciled effort (including conflicts) from identical pitch reimports.
  if(r.effortValues!==undefined){
    const values=r.effortValues;
    if(!Array.isArray(values)||values.length<1||values.length>100||
       values.some(v=>!Number.isInteger(v)||v<1||v>100)||new Set(values).size!==values.length)
      throw Error('Backup has invalid reconciled pitch effort.');
    out.effortValues=values;
  }
  if(r.source!==undefined){
    const s=r.source;
    if(!record(s)||!['roster','trackman'].includes(s.kind)||!str(s.id,2048)||!str(s.team,2048)||
       (s.kind==='roster'&&(!s.id||s.team!=='')))throw Error('Backup has an invalid pitcher ID.');
    out.source=pick(s,['kind','id','team']);
  }
  return out;
}
function roster(v) {
  if(v===null)return null;
  if(!record(v)||v.rosterSchema!==3||typeof v.legacyRoster!=='boolean'||!Array.isArray(v.rows))
    throw Error('Backup has an unsupported roster. Re-save older rosters in Staffline before backing them up.');
  const rows=v.rows.map(row);
  const assignments=Planning.readAssignments(v.assignments,rows);
  return {rosterSchema:3,legacyRoster:v.legacyRoster,rows,contacts:[],
    ...(assignments.length?{assignments}:{})};
}
function plans(v){
  if(!Array.isArray(v)||v.length>12)throw Error('Backup has an invalid plan library.');
  const seen=new Map();
  return v.map(p=>{
    if(!record(p)||!Planning.tiers.includes(p.tier)||
      (p.trend!==undefined&&!Planning.trends.includes(p.trend))||
      !str(p.name,80)||!p.name.trim()||!str(p.body,8000)||!p.body.trim()||p.body.includes('\0'))
      throw Error('Backup has an invalid practice plan.');
    const names=seen.get(p.tier)??new Set(), key=p.name.trim().replace(/\s+/g,' ').toLowerCase();
    if(names.size>=3||names.has(key))throw Error('Backup has duplicate or excess practice plans.');
    names.add(key);seen.set(p.tier,names);
    return pick(p,p.trend?['tier','name','body','trend']:['tier','name','body']);
  });
}
function parse(text) {
  if(typeof text!=='string'||Buffer.byteLength(text)>limit)throw Error('Backup exceeds the size limit.');
  let v;
  try{v=JSON.parse(text)}catch{throw Error('This is not a readable Staffline backup file.')}
  if(!record(v)||v.format!==format||![1,2,3].includes(v.version))throw Error('This is not a supported Staffline backup.');
  const saved=roster(v.roster);
  if(v.version<3&&saved?.rows.some(r=>r.comparisonExcluded))throw Error('Comparison exclusions require a version 3 backup.');
  return {format,version:v.version,roster:saved,plans:plans(v.plans)};
}
function snapshot(store){
  const saved=roster(JSON.parse(store('get',coachKeys[0])??'null'));
  return {format,version:saved?.rows.some(r=>r.comparisonExcluded)?3:2,roster:saved,
    plans:plans(JSON.parse(store('get',coachKeys[1])??'[]'))};
}
function save(file,data){
  const text=JSON.stringify(data);
  if(Buffer.byteLength(text)>limit)throw Error('Backup exceeds the size limit.');
  const fd=fs.openSync(file,'wx',0o600);
  try{fs.writeFileSync(fd,text);fs.fsyncSync(fd)}
  catch(e){fs.closeSync(fd);fs.rmSync(file,{force:true});throw e}
  fs.closeSync(fd);
}
function load(file){
  const fd=fs.openSync(file,'r');
  try{
    const {size}=fs.fstatSync(fd);
    if(size>limit)throw Error('Backup exceeds the size limit.');
    const bytes=Buffer.alloc(size+1);
    let n=0, next;
    while(n<bytes.length&&(next=fs.readSync(fd,bytes,n,bytes.length-n,null)))n+=next;
    if(n!==size)throw Error('Backup file changed while being opened.');
    return parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,n)));
  } finally{fs.closeSync(fd)}
}
function restore(store,data){
  return store.replaceCoachData(data.roster===null?null:JSON.stringify(roster(data.roster)),
    JSON.stringify(plans(data.plans)));
}
module.exports={parse,snapshot,save,load,restore,limit,coachKeys};
