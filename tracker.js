const KEY='spin-analytics-pitcher-tracker-v2';
const ROSTER_SCHEMA=3;
const HEADER='athlete,date,pitch,velocity,spin,pitch_type,session,effort_pct';
const UNTAGGED='__untagged__';
const EXCLUDED='Excluded from comparisons';
const SAMPLE=[
['Alex Rivera','2027-01-05',[[88,2180],[89,2240],[90,2280]]],['Alex Rivera','2027-01-12',[[89,2240],[90,2290],[91,2330]]],['Alex Rivera','2027-01-19',[[90,2290],[91,2340],[92,2390]]],
['Jordan Lee','2027-01-05',[[91,2340],[92,2350],[93,2360]]],['Jordan Lee','2027-01-12',[[90,2310],[91,2340],[92,2360]]],['Jordan Lee','2027-01-19',[[89.5,2300],[90.5,2330],[91.5,2360]]],
['Casey Brooks','2027-01-19',[[87,2150],[88,2190],[89,2220]]]
];
const {norm, athleteKey, tiers:PLAN_TIERS}=Planning;
function csv(raw){
  const out=[]; let row=[],field='',state=0;
  const end=()=>{row.push(field);out.push(row);row=[];field='';state=0};
  for(let i=0;i<raw.length;i++){
    const c=raw[i];if(state===1){if(c==='"'&&raw[i+1]==='"'){field+='"';i++}else if(c==='"'){state=2}else{field+=c}continue}
    if(c===','){row.push(field);field='';state=0}
    else if(c==='\r'||c==='\n'){if(c==='\r'&&raw[i+1]==='\n')i++;end()}
    else if(c==='"'&&state===0&&field.trim()===''){field='';state=1}
    else if(state===2&&/\s/.test(c)){}
    else if(state===2||c==='"'){throw Error('Malformed CSV quoting.')}
    else field+=c;
  }
  if(state===1)throw Error('Unclosed quoted field.');
  if(row.length||field||state===2)end();return out;
}
const dateOK=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function parseFile(raw,name,trackmanSpeed='mph',forCorrection=false){
  const parsed=csv(raw.replace(/^\uFEFF/,''));
  while(parsed.length && !parsed[0].some(x=>x.trim()))parsed.shift();
  if(!parsed.length)throw Error('Empty file.');
  const head=parsed.shift().map(h=>h.trim().toLowerCase().replace(/[ -]+/g,'_'));
  const headerIndex=new Map();head.forEach((h,i)=>{if(!headerIndex.has(h))headerIndex.set(h,i)});
  const col=(...names)=>names.map(n=>headerIndex.get(n)).find(i=>i!==undefined)??-1;
  const trackman=col('pitchno')>=0&&col('pitcher')>=0&&col('relspeed')>=0;
  const aliases={athlete:['athlete','athlete_name','pitcher','pitcher_name'],date:['date','session_date'],pitch:['pitch','pitch_number','pitch_no','pitchno'],velocity:['velocity','velocity_mph','release_speed','relspeed','rel_speed'],spin:['spin','spin_rate','spin_rpm','spinrate'],type:['pitch_type','tagged_pitch_type','taggedpitchtype','auto_pitch_type','autopitchtype'],session:['session','session_id'],effort:['effort_pct','effort_percent','perceived_effort_pct','perceived_effort','effort']};
  // Repeated recognized fields otherwise silently choose the first value. Refuse
  // that file rather than ingest a plausible but potentially incorrect measurement.
  const recognized=new Set([...Object.values(aliases).flat(),'athlete_id','pitcherid','pitcher_id',
    'pitcherteam','pitcher_team','localdatetime','utcdate','sessionid','gameuid','gameid']);
  const seenColumns=new Set();
  for(const h of head){
    if(recognized.has(h)&&seenColumns.has(h))throw Error('Repeated "'+h+'" column. Keep only one column for this field, then import again.');
    seenColumns.add(h);
  }
  // Alias spellings for the same measurement or identity have no defined
  // priority. TrackMan's separate local/UTC dates, game/session identifiers,
  // and tagged/automatic pitch types are intentional fallback fields.
  const exclusiveFields={
    'pitcher':aliases.athlete,'pitch number':aliases.pitch,'date':aliases.date,
    'velocity':aliases.velocity,'spin rate':aliases.spin,
    'pitcher ID':['pitcherid','pitcher_id'],'pitcher team':['pitcherteam','pitcher_team'],
    'session':['session','session_id'],'perceived-effort':aliases.effort,
    ...(!trackman?{'pitch type':aliases.type}:{})
  };
  for(const [label,names] of Object.entries(exclusiveFields)){
    if(names.filter(h=>headerIndex.has(h)).length>1)
      throw Error('More than one '+label+' column. Keep one verified '+label+' column'+
        (label==='perceived-effort'?' (effort_pct)':'')+' before importing.');
  }
  // Standard and vendor IDs identify different namespaces; never silently
  // choose one when a file supplies both.
  if(trackman && headerIndex.has('athlete_id') && (headerIndex.has('pitcherid')||headerIndex.has('pitcher_id')))
    throw Error('TrackMan file contains athlete_id. Use the vendor PitcherId and PitcherTeam, or convert to the Staffline CSV format.');
  const idx=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,col(...names)]));
  if(idx.pitch<0||idx.velocity<0||idx.spin<0&&!trackman)throw Error('Missing a pitch, velocity or spin column. For TrackMan, use a pitch-by-pitch CSV with PitchNo, Pitcher and RelSpeed.');
  const fallbackDate=trackman&&col('localdatetime','utcdate')>=0;
  const f=name.match(/^(.+?)__(\d{4}-\d{2}-\d{2})\.csv$/i);
  if((idx.athlete<0||(idx.date<0&&!fallbackDate))&&!f)throw Error('Include athlete and date columns, or use Athlete Name__YYYY-MM-DD.csv.');
  if(!parsed.some(row=>row.some(value=>value.trim())))throw Error('No pitch records below the CSV header. Export pitch-by-pitch data and try again.');
  const rows=[],flags=[],identifiedSessions=new Set();
  const dec=s=>/^\d+(?:\.\d+)?$/.test(s)?Number(s):NaN;
  const clean=s=>/^(?:undefined|nan|null|n\/a|not available|-)$/i.test(s)?'':s;
  const scale=trackmanSpeed==='kmh'?1/1.609344:trackmanSpeed==='ms'?3600/1609.344:1;
  const labels=new Map(Object.entries({fourseam:'Four-seam',fourseamfastball:'Four-seam','4seam':'Four-seam',twoseam:'Two-seam',twoseamfastball:'Two-seam','2seam':'Two-seam',changeup:'Changeup',curveball:'Curveball'}));
  const typeName=s=>labels.get(s.toLowerCase().replace(/[\s_-]+/g,''))??s;
  parsed.forEach((p,i)=>{
    if(!p.some(x=>x.trim()))return;
    const at=j=>(p[j]??'').trim();
    const get=k=>at(idx[k]);
    const first=(...names)=>names.map(n=>clean(at(col(n)))).find(Boolean)??'';
    const label=name+' · record '+(i+2);
    if(p.length!==head.length){flags.push(label+': wrong number of fields.');return}
    const athlete=((trackman?clean(get('athlete')):get('athlete'))||f?.[1]||'').replace(/\s+/g,' ');
    const date=(trackman?clean(get('date'))||first('localdatetime').slice(0,10)||first('utcdate'):get('date'))||f?.[2]||'';
    const pitch=dec(get('pitch')), velo=dec(get('velocity'))*(trackman?scale:1);
    const spinText=trackman?clean(get('spin')):get('spin');
    const spinValue=dec(spinText), spin=trackman&&(!spinText||spinValue===0)?null:spinValue;
    const missing=(trackman?['pitch','velocity']:['pitch','velocity','spin']).filter(k=>!get(k));
    if(!athlete||!dateOK(date)){flags.push(label+': missing athlete or invalid date (use YYYY-MM-DD).');return}
    if(missing.length){flags.push(label+': missing '+missing.join(', ')+'.');return}
    if(!Number.isSafeInteger(pitch)||pitch<1||!Number.isFinite(velo)||velo<=0||(spin!==null&&(!Number.isFinite(spin)||spin<=0))){
      flags.push(label+': pitch, velocity and spin must be positive numbers when present; pitch must be an integer.');return
    }
    const effortText=get('effort'), effort=effortText?dec(effortText.replace(/%$/,'').trim()):null;
    const effortOK=effort===null||(Number.isInteger(effort)&&effort>=1&&effort<=100);
    if(!effortOK)flags.push(label+': effort must be a whole number from 1 to 100; pitch kept without this effort.');
    const type=trackman?typeName(first('pitch_type','taggedpitchtype','tagged_pitch_type','autopitchtype','auto_pitch_type')):get('type');
    const explicitSession=trackman?first('session','session_id','sessionid','gameuid','gameid'):get('session');
    const session=explicitSession||(trackman?first('localdatetime'):'');
    const nativeID=first('athlete_id');
    const source=trackman?{kind:'trackman',id:first('pitcherid','pitcher_id'),team:first('pitcherteam','pitcher_team')}:
      nativeID?{kind:'roster',id:nativeID,team:''}:null;
    rows.push({athlete,date,pitch,velo,spin,type,session,effort:effortOK?effort:null,...(source?{source}:{})});
    if(forCorrection&&explicitSession)identifiedSessions.add(rows.at(-1));
  });
  return {rows,flags,trackman,identifiedSessions};
}
// A TrackMan identifier is source evidence, not a cross-team or cross-provider identity.
function rosterIdentity(rows){
  const people=new Map(),aliases=new Map();
  for(const r of rows){
    const key=athleteKey(r),alias=norm(r.athlete);
    if(!people.has(key)||r.date>people.get(key).date)people.set(key,{key,name:r.athlete,date:r.date,source:r.source,collision:false});
    if(!aliases.has(alias))aliases.set(alias,new Set());
    aliases.get(alias).add(key);
  }
  for(const keys of aliases.values())if(keys.size>1)for(const key of keys)people.get(key).collision=true;
  for(const p of people.values()){
    if(p.source?.kind==='trackman')p.label=p.name+' ('+[p.source.team,p.source.id?'ID '+p.source.id:'no TrackMan ID'].filter(Boolean).join(' · ')+')';
    else if(p.source?.kind==='roster')p.label=p.name+' (roster ID '+p.source.id+')';
    else p.label=p.name+(p.collision?' (name only)':'');
  }
  return people;
}
const pitchKey=r=>JSON.stringify([athleteKey(r),r.date,norm(r.session),r.pitch]);
function merge(existing,incoming){
  const map=new Map(existing.map(r=>[pitchKey(r),r])),flags=[];let count=0,duplicates=0;
  for(const r of incoming){const k=pitchKey(r),old=map.get(k);
    if(!old){map.set(k,r);count++}
    else if(old.velo===r.velo&&old.spin===r.spin&&norm(old.type)===norm(r.type)){
      duplicates++;
      const values=[...new Set([...(old.effortValues??[old.effort]),...(r.effortValues??[r.effort])].filter(v=>v!=null))];
      if(values.length&&JSON.stringify(values)!==JSON.stringify(old.effortValues??[old.effort]))map.set(k,{...old,effortValues:values});
    }
    else flags.push(r.athlete+' '+r.date+', pitch '+r.pitch+': conflicting duplicate. Original kept. Use a corrected CSV for the same pitches, or distinct session IDs for separate bullpens.');
  }
  // New pitches appended to an excluded outing inherit its coach-reviewed status.
  const excluded=new Set(existing.filter(r=>r.comparisonExcluded===true).map(penKey));
  return {rows:[...map.values()].map(r=>excluded.has(penKey(r))&&!r.comparisonExcluded?{...r,comparisonExcluded:true}:r),count,duplicates,flags};
}
// An explicit correction is a field patch, never a roster rebuild. Match only stable IDs.
const MAX_CORRECTIONS=250;
function reviewCorrections(existing,parsed){
  if(parsed.flags.length)throw Error('Fix the file’s import notes before using it for corrections.');
  if(!parsed.rows.length)throw Error('No usable pitches in this correction file.');
  const originals=new Map(existing.map(r=>[pitchKey(r),r])),people=rosterIdentity(existing);
  const changes=new Map(),seen=new Set();
  for(const next of parsed.rows){
    const k=pitchKey(next), prior=originals.get(k);
    if(seen.has(k))throw Error('The correction file repeats at least one pitch. Include each pitch only once.');
    seen.add(k);
    if(!parsed.identifiedSessions.has(next)||!next.source?.id||
       (next.source.kind==='trackman'&&!next.source.team))
      throw Error('Every correction row needs a stable player ID and an explicit session or game ID. TrackMan also needs PitcherTeam.');
    if(!prior||prior.session!==next.session||!people.has(athleteKey(prior))||
       people.get(athleteKey(prior)).collision||norm(prior.athlete)!==norm(next.athlete))
      throw Error('At least one pitch did not match an unambiguous saved row. Check player, date, session and pitch number; import new rows normally first.');
    const replacement={...prior,velo:next.velo,spin:next.spin??prior.spin,type:next.type||prior.type};
    if(replacement.velo!==prior.velo||replacement.spin!==prior.spin||norm(replacement.type)!==norm(prior.type)){
      changes.set(k,{prior,replacement});
      if(changes.size>MAX_CORRECTIONS)throw Error('Review up to '+MAX_CORRECTIONS+' changed pitches at a time. Split the file and try again.');
    }
  }
  return changes;
}
const typeMatch=(r,type)=>!type||(type===UNTAGGED?!norm(r.type):norm(r.type)===type);
function stats(rows,type=''){
  const roster=new Map();
  for(const r of rows){if(!typeMatch(r,type))continue;
    const key=athleteKey(r);
    if(!roster.has(key))roster.set(key,{key,name:r.athlete,dates:new Map()});
    const player=roster.get(key), a=player.dates.get(r.date)||{date:r.date,n:0,velo:0,spin:0,spinN:0,max:0};
    a.n++;a.velo+=r.velo;if(Number.isFinite(r.spin)){a.spin+=r.spin;a.spinN++}a.max=Math.max(a.max,r.velo);player.dates.set(r.date,a);
  }
  return [...roster.values()].map(p=>{
    const days=[...p.dates.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(d=>({...d,velo:d.velo/d.n,spin:d.spinN?d.spin/d.spinN:null}));
    const first=days[0],last=days.at(-1),delta=days.length>=2?last.velo-first.velo:null, spinDelta=days.length>=2&&first.spin!=null&&last.spin!=null?last.spin-first.spin:null;
    const signal=delta===null?'Need another date':delta>=0.5-1e-9?'Velo up':delta<=-0.5+1e-9?'Velo down':'Velo steady';
    return {key:p.key,name:p.name,days,delta,spinDelta,signal};
  }).sort((a,b)=>(b.delta??-Infinity)-(a.delta??-Infinity)||a.name.localeCompare(b.name));
}
function demoRows(){
  const effort=[90,91,92,92,93,73,89,93];
  const ex=[...SAMPLE,['Jordan Lee','2027-01-26',[[88,2280],[89,2320],[90,2360]]]];
  return ex.flatMap(([athlete,date,pitches],j)=>[...pitches,...pitches].map(([velo,spin],i)=>({athlete,date,pitch:i+1,velo:velo+(i<3?-.1:.1),spin,type:'Four-seam',session:'',effort:effort[j]})));
}
const penKey=r=>JSON.stringify([athleteKey(r),r.date,norm(r.session)]);
function penStats(rows,type){
  const groups=new Map(),byAthlete=new Map();
  for(const r of rows){
    const k=penKey(r), s=groups.get(k)??{key:k,athlete:athleteKey(r),date:r.date,session:r.session,n:0,velo:0,efforts:new Set(),missingEffort:0,excluded:false,exactSession:true};
    if(r.session!==s.session)s.exactSession=false;
    if(r.comparisonExcluded===true)s.excluded=true;
    const logged=(r.effortValues??[r.effort]).filter(v=>Number.isInteger(v)&&v>=1&&v<=100);
    if(!logged.length)s.missingEffort++;
    for(const v of logged)s.efforts.add(v);
    if(typeMatch(r,type)){s.n++;s.velo+=r.velo}
    groups.set(k,s);
  }
  for(const s of groups.values()){
    if(!s.n)continue;
    s.velo/=s.n;
    // One logged effort is not evidence for unlabeled pitches in the same outing.
    s.partial=s.missingEffort>0&&s.efforts.size>0;
    s.effort=s.efforts.size===1&&!s.partial?[...s.efforts][0]:null;
    s.conflict=s.efforts.size>1;
    if(!byAthlete.has(s.athlete))byAthlete.set(s.athlete,[]);
    byAthlete.get(s.athlete).push(s);
  }
  for(const sessions of byAthlete.values()){
    sessions.sort((a,b)=>a.date.localeCompare(b.date)||a.session.localeCompare(b.session));
    for(const [i,s] of sessions.entries()){
      const no=label=>{s.flag=label;s.level='muted';s.baseline=null;s.delta=null;s.baselineCount=0};
      if(s.excluded){no(EXCLUDED);continue}
      if(!type){no('Select one pitch type');continue}
      if(s.conflict){no('Conflicting effort entries');continue}
      if(s.partial){no('Effort missing on some pitches');continue}
      if(s.effort==null){no('Effort not logged');continue}
      if(s.n<5){no('Fewer than 5 usable pitches');continue}
      // Never let the alphabetical order of session IDs decide the baseline.
      const matching=[];
      for(let j=i-1;j>=0 && matching.length<3;){
        const date=sessions[j].date, candidates=[];
        while(j>=0 && sessions[j].date===date){
          const earlier=sessions[j--];
          if(!earlier.excluded && earlier.n>=5 && earlier.effort!=null && Math.abs(earlier.effort-s.effort)<=10)candidates.push(earlier);
        }
        if(date<s.date && candidates.length===1)matching.unshift(candidates[0]);
      }
      if(matching.length<2){no('Need 2 similar-effort dates');continue}
      s.points=[...matching,s].map(Planning.point);
      const {baseline,delta,tier,trend}=Planning.grade(s.points);
      Object.assign(s,{baseline,delta,flag:tier,trend,baselineCount:matching.length,
        level:{High:'high',Notable:'notable',Mild:'warn','No flag':'up'}[tier]});
    }
  }
  return byAthlete;
}
const $=id=>document.getElementById(id);
const desktop=globalThis.stafflineDesktop;
const storage=desktop||{getItem:(...a)=>localStorage.getItem(...a),setItem:(...a)=>localStorage.setItem(...a),removeItem:(...a)=>localStorage.removeItem(...a)};
const storagePlace=desktop?'this app':'this browser';
if(desktop){
  $('remember-label').textContent='Save roster and sessions on this PC';
  $('desktop-local-help').hidden=false;
}
let realRows=[],showSample=false,notes=[],message='No files imported.',pending=false,legacyRoster=false;
let assignments=[],sampleAssignments=[];
let savedSnapshot=null,savedRows=null,savedContacts=new Map(),saveFailure=null;
try{
  const saved=storage.getItem(KEY);
  if(saved){
    const v=JSON.parse(saved);
    const rows=Array.isArray(v)?v:v.rows;
    if(!Array.isArray(rows))throw Error('Invalid saved roster.');
    assignments=Planning.readAssignments(v.assignments,rows);
    savedSnapshot=saved;realRows=rows;savedRows=rows;$('remember').checked=true;
    legacyRoster=realRows.length>0&&(v.rosterSchema!==ROSTER_SCHEMA||v.legacyRoster===true);
    savedContacts=readContacts(v.contacts);
    message='Saved roster loaded. '+realRows.length+' usable pitches.';
  }
}catch{saveFailure='load'}
function snapshotCurrent(){
  try{return storage.getItem(KEY)===savedSnapshot}catch{return false}
}
function persist(contacts=savedContacts,records=assignments){
  try{
    if(storage.getItem(KEY)!==savedSnapshot){saveFailure='changed';renderSaveState();return false}
    if($('remember').checked){
      const next=JSON.stringify({rosterSchema:ROSTER_SCHEMA,legacyRoster,rows:realRows,contacts:[...contacts],assignments:records});
      storage.setItem(KEY,next);savedSnapshot=next;savedRows=realRows;savedContacts=contacts;
    }else{storage.removeItem(KEY);savedSnapshot=null;savedRows=null;savedContacts=new Map()}
    saveFailure=null;renderSaveState();return true;
  }catch(e){
    saveFailure=e.name==='QuotaExceededError'?'quota':'unavailable';
    renderSaveState();return false;
  }
}
function renderSaveState(){
  const keep=$('remember').checked,dirty=realRows.length>0&&realRows!==savedRows;
  let detail;
  if(saveFailure==='changed'){
    detail='Saved roster changed outside this tab. Nothing was overwritten. '+(dirty?'This tab has unsaved pitches. Keep your source CSVs. ':'')+'Reload before saving again.';
  }else if(saveFailure==='load'){
    detail='Could not load the saved roster. Keep your source CSVs; you can still use them in this tab.';
  }else if(saveFailure){
    detail=saveFailure==='quota'?(desktop?'App storage limit reached. ':'Browser storage is full. '):(desktop?'App storage is unavailable. ':'Browser storage is unavailable. ');
    detail+='The previous saved roster was not changed. ';
    if(dirty)detail+='The current pitches are only in this tab; keep your source CSVs before closing or reloading.';
  }else if(keep){
    detail=pending?'Importing pitches. The saved copy has not changed yet.':'Saved in '+storagePlace+': '+(savedRows?.length??0).toLocaleString('en-US')+' usable pitches.';
  }else{
    detail='Roster saving is off. Imported pitches stay in this tab until you close or reload it.';
  }
  $('roster-save-status').textContent=detail;
  const badge=$('storage-state');
  badge.textContent=showSample?'Sample only':saveFailure?'Save issue':keep?'Saved locally':realRows.length?'Session only':'Local workspace';
  badge.className=saveFailure?'warn':'';
  $('save-warning').hidden=showSample||!saveFailure;
  $('save-warning').textContent=saveFailure?detail:'';
  $('roster-save-status').className=saveFailure?'warn':'muted';
  $('retry-roster-save').hidden=!(keep&&dirty&&['quota','unavailable'].includes(saveFailure));
  $('retry-roster-save').disabled=pending;
}
function create(tag,text='',cls=''){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el}
function opts(id,items){const select=$(id),was=select.value;select.replaceChildren(...items.map(([v,t])=>{const o=create('option',t);o.value=v;return o}));if(items.some(x=>x[0]===was))select.value=was}
const mph=v=>v==null?'—':v.toFixed(1)+' mph', rpm=v=>v==null?'—':Math.round(v).toLocaleString('en-US')+' rpm';
const signed=(v,fmt)=>v==null?'—':Math.abs(v)<0.05?fmt(0):(v>0?'+':'')+fmt(v);
function tableRow(row,cells){for(const x of cells)row.append(Array.isArray(x)?create('td',x[0],x[1]):create('td',String(x)))}
let chartDays=[];
function plot(allDays,metric){
  const days=allDays.filter(d=>Number.isFinite(d[metric]));
  const svg=$('chart');svg.replaceChildren();$('chart-empty').hidden=!!days.length;
  if(!days.length){svg.setAttribute('hidden','');return}
  svg.removeAttribute('hidden');
  svg.setAttribute('aria-label',(metric==='velo'?'Average velocity':'Average spin')+' by date; values are also in the table.');
  const stamp=d=>Date.parse(d.date), base=stamp(days[0]), span=stamp(days.at(-1))-base, vals=days.map(d=>d[metric]), lo=Math.min(...vals),hi=Math.max(...vals);
  const pad=metric==='velo'?Math.max(1,(hi-lo)*.22):Math.max(50,(hi-lo)*.22), bottom=lo-pad,top=hi+pad;
  const x=d=>span?48+(stamp(d)-base)*296/span:196;
  const y=v=>130-(v-bottom)*110/(top-bottom);
  function node(tag,attrs,txt){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(txt)n.textContent=txt;svg.append(n);return n}
  for(const v of [bottom,(bottom+top)/2,top]){
    node('line',{x1:48,x2:344,y1:y(v),y2:y(v),stroke:'var(--chart-line)','stroke-opacity':'.55'});
    node('text',{x:42,y:y(v)+4,'text-anchor':'end',fill:'var(--muted)','font-size':13},metric==='velo'?v.toFixed(1):Math.round(v).toLocaleString('en-US'));
  }
  let segment=[];
  const drawSegment=()=>{if(segment.length>1)node('polyline',{points:segment.join(' '),fill:'none',stroke:'currentColor','stroke-width':2.5,'stroke-linejoin':'round'});segment=[]};
  for(const d of allDays){if(Number.isFinite(d[metric]))segment.push(x(d)+','+y(d[metric]));else drawSegment()}
  drawSegment();
  days.forEach(d=>{const dot=node('circle',{cx:x(d),cy:y(d[metric]),r:4,fill:'currentColor'});const title=document.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=d.date+': '+(metric==='velo'?mph(d.velo):rpm(d.spin));dot.append(title)});
  // Leave space for the final reading, even when outings cluster on adjacent days.
  const sameYear=days[0].date.slice(0,4)===days.at(-1).date.slice(0,4);
  const gap=sameYear?62:86;
  let prior=-Infinity;
  for(const d of days){
    if(d!==days.at(-1)&&(x(d)-prior<gap||x(days.at(-1))-x(d)<gap))continue;
    const label=sameYear?shortDate(d.date):d.date;
    node('text',{x:x(d),y:155,'text-anchor':'middle',fill:'var(--muted)','font-size':13},label);
    prior=x(d);
  }
}
function render(preferredType){
  const rows=showSample?demoRows():realRows;
  $('real').hidden=!showSample;
  $('workspace-state').hidden=!showSample;
  const types=new Map();for(const r of rows)if(r.type)types.set(norm(r.type),r.type);
  const typeItems=[['','All pitch types'],...[...types].sort((a,b)=>a[1].localeCompare(b[1]))];
  if(rows.some(r=>!r.type))typeItems.push([UNTAGGED,'Untagged (only compare if same pitch type)']);
  opts('type',typeItems);
  if(typeof preferredType==='string'&&typeItems.some(([key])=>key===preferredType))$('type').value=preferredType;
  else if(!pitchPickerReady&&types.size){$('type').value=types.has('four-seam')?'four-seam':typeItems[1][0];pitchPickerReady=true;}
  $('type').disabled=typeItems.length<2||pending;
  $('staff-controls').hidden=!rows.length||($('overview').hidden&&$('pitchers').hidden);
  const type=$('type').value, pens=penStats(rows,type);
  const identities=rosterIdentity(rows),roster=stats(rows,type);
  const uncertain=[...identities.values()].filter(p=>p.collision||(p.source&&!p.source.id)).length;
  const identityNotes=[];
  if(uncertain)identityNotes.push(uncertain+' roster entries need identity review. Check the original player IDs and team codes before sharing a plan.');
  if(legacyRoster&&!showSample)identityNotes.push('If this saved roster includes older TrackMan imports, clear it and re-import the original files to restore pitcher IDs.');
  $('identity-notice').hidden=!identityNotes.length;
  $('identity-notice').textContent=identityNotes.join(' ');
  const scope=JSON.stringify([showSample,type]);
  if(scope!==reviewScope){reviewScope=scope;clearDraft()}
  review=planReview(rows,pens,type,identities);
  attachAssignments(rows,pens,type);
  if(!review.some(player=>player.key===activePitcher)){activePitcher=review[0]?.key??null;clearDraft()}
  const player=review.find(p=>p.key===activePitcher);
  const scoped=roster.find(p=>p.key===activePitcher);
  const history=scoped??(player?stats(rows).find(p=>p.key===activePitcher):null);
  const days=history?.days??[];
  $('heading-pitchers').textContent=player?.label??'Pitcher';
  $('detail').textContent=days.length?(scoped?'':'All pitch types · ')+days.length+' date'+(days.length===1?'':'s')+
    ' · '+days.reduce((a,d)=>a+d.n,0)+' pitches':'No sessions to display.';
  $('flag-table').hidden=!type||!scoped;
  $('raw-table').hidden=!$('flag-table').hidden;
  $('latest-review').hidden=!player;
  $('history').replaceChildren(...days.map((d,i)=>{const tr=create('tr');tableRow(tr,[d.date,d.n,mph(d.velo),mph(d.max),rpm(d.spin),signed(i?d.velo-days[i-1].velo:null,mph)]);return tr}));
  $('raw-history-note').hidden=!rows.some(r=>athleteKey(r)===activePitcher&&r.comparisonExcluded===true);
  chartDays=days;plot(days,$('metric').value);
  $('pens').replaceChildren(...(pens.get(activePitcher)??[]).slice().reverse().map(s=>{
    const tr=create('tr');
    const effort=s.conflict?['Conflicting values','warn']:s.partial?['Partly logged','warn']:s.effort==null?['Not logged','muted']:s.effort+'%';
    tableRow(tr,[s.date+(s.session?' / '+s.session:''),s.n,mph(s.velo),effort]);
    tableRow(tr,[s.baseline==null?'—':mph(s.baseline)+' ('+s.baselineCount+' dates)',signed(s.delta,mph),[s.flag,s.level+' severity']]);
    if(s!==player?.pen&&canExclude(player,s))tr.children[0].append(create('br'),exclusionButton(player,s));
    return tr;
  }));
  renderContacts(identities);
  renderPlanLibrary();
  renderPlayer(player,player?.pen);
  renderStaff(pens,type);
  $('review-import').hidden=!realRows.length||pending;
  $('quick-import').disabled=pending;
  $('import').textContent=message;renderSaveState();
  $('issues').hidden=!notes.length;
  $('issueCount').textContent=notes.length+' import note'+(notes.length===1?'':'s');
  $('issueList').replaceChildren(...notes.slice(0,40).map(n=>create('li',n,'warn')));
  if(notes.length>40)$('issueList').append(create('li','Showing the first 40 notes.'));
}
let uploadedFromTop=false;
$('quick-import').addEventListener('click',()=>{
  if(pending)return;
  uploadedFromTop=true;
  $('files').click();
});
$('files').addEventListener('cancel',()=>{uploadedFromTop=false});
$('files').addEventListener('change',async e=>{
  const files=[...e.target.files];if(!files.length||pending)return;
  if(!canDiscardEdits()){e.target.value='';uploadedFromTop=false;return}
  const priorType=$('type').value,quick=uploadedFromTop;
  uploadedFromTop=false;$('staff-import-status').hidden=true;
  sampleAssignments=[];resetStaffFilter();clearDraft();resetCorrections();pitchPickerReady=!!priorType;pending=true;$('files').disabled=true;showSample=false;notes=[];render();
  let count=0,dupes=0,trackmanFiles=0;const speed=$('trackman-speed').value||'mph';
  for(const f of files){
    try{if(f.size>10*1024*1024)throw Error('Over 10 MB. Split this file before importing.');
      const p=parseFile(await f.text(),f.name,speed),m=merge(realRows,p.rows);
      if(p.trackman)trackmanFiles++;
      realRows=m.rows;count+=m.count;dupes+=m.duplicates;notes.push(...p.flags,...m.flags);
    }catch(err){notes.push(f.name+': '+err.message)}
  }
  message='Added '+count+' usable pitches from '+files.length+' file(s). '+dupes+' identical duplicates skipped. '+notes.length+' note(s).'+(trackmanFiles?' '+trackmanFiles+' TrackMan file(s), release speed read as '+({kmh:'km/h',ms:'m/s'}[speed]??'mph')+'.':'');
  e.target.value='';$('files').disabled=false;pending=false;if($('remember').checked)persist();render(priorType||undefined);
  $('issues').open=notes.length>0;
  if(quick&&globalThis.location){
    if(notes.length||saveFailure||!count)location.hash='import-sessions';
    else{
      $('staff-import-status').textContent=count.toLocaleString('en-US')+' pitches added.'+
        ($('remember').checked?' Saved on this device.':' Not saved on this device.');
      $('staff-import-status').hidden=false;location.hash='overview';
    }
  }
});
let correctionReview=null,correctionRevision=0;
function resetCorrections(message=''){
  correctionRevision++;
  correctionReview=null;
  $('correction-status').textContent=message;
  $('correction-preview').hidden=true;
  $('correction-rows').replaceChildren();
}
$('correction-file').addEventListener('change',async e=>{
  const f=e.target.files[0];
  e.target.value='';
  resetCorrections(f?'Checking matches…':'');
  if(!f)return;
  const version=correctionRevision, roster=realRows;
  try{
    if(pending||showSample)throw Error('Return to the real roster and finish the current import first.');
    if(f.size>10*1024*1024)throw Error('Over 10 MB. Split the correction file first.');
    const speed=$('trackman-speed').value||'mph';
    const parsed=parseFile(await f.text(),f.name,speed,true);
    if(version!==correctionRevision)return;
    const changes=reviewCorrections(roster,parsed);
    if(realRows!==roster||showSample)throw Error('Roster changed while checking the file. Choose it again.');
    if(!changes.size){resetCorrections('All matching pitch measurements are already current.');return}
    correctionReview={roster,changes};
    $('correction-status').textContent=changes.size+' matched pitch'+(changes.size===1?' differs':'es differ')+
      '. No changes applied.'+(parsed.trackman?' TrackMan speed interpreted as '+({kmh:'km/h',ms:'m/s'}[speed]??'mph')+'.':'');
    $('correction-rows').replaceChildren(...Array.from(changes.values(),({prior,replacement})=>{
      const row=create('tr'),shift=(a,b,fmt)=>a===b?'—':fmt(a)+' → '+fmt(b);
      tableRow(row,[prior.athlete,prior.date+' / '+prior.session,prior.pitch,
        shift(prior.velo,replacement.velo,mph),shift(prior.spin,replacement.spin,rpm),
        shift(prior.type,replacement.type,v=>v||'Untagged')]);return row;
    }));
    $('correction-preview').hidden=false;
  }catch(err){if(version===correctionRevision)resetCorrections(err.message)}
});
$('correction-cancel').addEventListener('click',()=>{
  resetCorrections('No changes applied.');
  $('correction-file').focus();
});
$('correction-apply').addEventListener('click',()=>{
  const review=correctionReview;
  if(!review)return;
  if(pending||showSample||realRows!==review.roster||!snapshotCurrent()){
    resetCorrections('Roster changed. Reopen the app or reload this tab and choose the corrected CSV again.');return;
  }
  const n=review.changes.size;
  if(!confirm('Apply the displayed corrections to '+n+' matched pitch'+(n===1?'':'es')+'? Effort, contacts and other pitches stay unchanged.'))return;
  realRows=realRows.map(r=>review.changes.get(pitchKey(r))?.replacement??r);
  if($('remember').checked&&!persist()){
    realRows=review.roster;
    $('correction-status').textContent='The correction could not be saved. The previous pitches were kept.';
    render();return;
  }
  clearDraft();
  message='Corrected '+n+' pitch'+(n===1?'':'es')+($('remember').checked?'. Saved on this device.':'. Roster saving is off; changes are only in this session.');
  resetCorrections(message);render();
  $('correction-file').focus();
});
$('retry-roster-save').addEventListener('click',()=>{
  if(pending||$('retry-roster-save').hidden)return;
  persist();render();
});
$('sample').addEventListener('click',()=>{sampleAssignments=[];resetStaffFilter();showSample=true;activePitcher=null;$('staff-import-status').hidden=true;render('four-seam');if(globalThis.location)document.getElementById('heading-overview').focus()});
$('real').addEventListener('click',()=>{sampleAssignments=[];resetStaffFilter();showSample=false;activePitcher=null;pitchPickerReady=false;render();if(globalThis.location)location.hash='overview'});
$('type').addEventListener('change',()=>{
  if(!canDiscardEdits()){$('type').value=JSON.parse(reviewScope)[1];return}
  pitchPickerReady=true;
  $('trend-filter').value='';
  render();
});
$('metric').addEventListener('change',()=>plot(chartDays,$('metric').value));
$('remember').addEventListener('change',changeSaving);
function changeSaving(){
  const enabled=$('remember').checked;
  if(!enabled&&(savedContacts.size||assignments.length)&&!confirm('Remove saved roster data from this device? Saved emails will be deleted. Pitches, assignments and coach notes will last only until you close this window.')){
    $('remember').checked=true;return;
  }
  message=enabled?'Saving the real roster in '+storagePlace+'.':'Turning off roster saving.';
  if(persist()){message=enabled?'Roster saved in '+storagePlace+'.':'Local saving turned off. Saved roster emails removed.';emailEntries.clear()}
  else{$('remember').checked=!enabled;message=enabled?'Roster saving could not be turned on.':'Roster saving is still on.'}
  render();
}
$('clear').addEventListener('click',()=>{
  if(pending||!confirm('Clear the real roster, assigned plans, coach notes and saved emails? Original CSVs are unchanged.'))return;
  const before=realRows,wasLegacy=legacyRoster;
  realRows=[];legacyRoster=false;message='Clearing the real roster.';
  if(persist(new Map(),[])){assignments=[];clearDraft();resetCorrections();$('staff-import-status').hidden=true;notes=[];message='Roster, assignments and saved emails cleared.'}
  else{realRows=before;legacyRoster=wasLegacy;message='Roster was not cleared.'}
  render();
});

const PLAN_KEY='spin-analytics-coach-plans-v1';
if(desktop?.backup){
  $('desktop-backup').hidden=false;
  const buttons=[$('backup-export'),$('backup-restore')], state=$('backup-status');
  for(const [i,button] of buttons.entries())button.addEventListener('click',async()=>{
    if(pending){state.textContent='Wait for the current import to finish.';return}
    if(realRows.length&&realRows!==savedRows){
      state.textContent='Some pitches are not saved. Save them before backing up or restoring.';return;
    }
    if(planSaveFailed){state.textContent='Some practice plans are not saved. Save them before backing up or restoring.';return}
    buttons.forEach(b=>b.disabled=true);
    state.textContent=i?'Choose a backup to review.':'Choose where to save the backup.';
    try{
      const result=await desktop.backup(i?'restore':'export');
      if(result==='Restored'||result==='RestoredCleanupWarning'){
        location.hash=result==='Restored'?'backup-restored':'backup-restored-cleanup';
        location.reload();return;
      }
      state.textContent=({
        Exported:'Backup saved. Keep it somewhere private.',
        Cancelled:'No changes made.',
        Invalid:'This file is not a valid Staffline backup. Nothing was replaced.',
        Exists:'That file already exists. Choose a new filename.',
      })[result]??'Staffline could not finish. Check local storage and file permissions.';
    }catch{state.textContent='Staffline could not finish the backup operation.'}
    finally{buttons.forEach(b=>b.disabled=false)}
  });
  const restored=location.hash;
  if(restored==='#backup-restored'||restored==='#backup-restored-cleanup'){
    $('desktop-backup').open=true;
    state.textContent='Backup restored. Add and confirm roster emails again.'+
      (restored.endsWith('cleanup')?' Staffline could not remove an old local copy. Contact support before handing this PC to someone else.':'');
    history.replaceState(null,'','#desktop-backup');
  }
}

let plans=[],editingPlan=null,planSequence=0,planSaveFailed=false;
let activePitcher=null,editor=null,review=[],reviewScope='',planUploadVersion=0,pitchPickerReady=false;
function clearDraft(){editor=null;emailEntries.clear();$('share-plan').open=false}
function canDiscardEdits(){
  return !editor?.dirty||confirm('Discard the unassigned changes for '+$('heading-pitchers').textContent+'? The saved plan will stay unchanged.');
}
function selectPitcher(key){
  if(key!==activePitcher){
    if(!canDiscardEdits())return false;
    activePitcher=key;
    clearDraft();$('session-details').open=false;
  }
  render();
  return true;
}
function cleanPlan(p){
  if(!p||!PLAN_TIERS.includes(p.tier)||(p.trend!==undefined&&p.trend!==''&&!Planning.trends.includes(p.trend))||typeof p.name!=='string'||typeof p.body!=='string')return null;
  const name=p.name.trim(),body=p.body.replace(/\r\n?/g,'\n').trim();
  return name&&name.length<=80&&body&&body.length<=8000&&!body.includes('\0')?{tier:p.tier,name,body,...(p.trend?{trend:p.trend}:{})}:null;
}
function nextPlanId(){return String(++planSequence)}
function loadPlans(){
  try{
    const raw=storage.getItem(PLAN_KEY);
    if(!raw)return;
    const saved=JSON.parse(raw);
    if(!Array.isArray(saved))throw Error('Invalid plan library');
    for(const p of saved){
      const clean=cleanPlan(p);
      if(clean&&plans.filter(x=>x.tier===clean.tier).length<3&&!plans.some(x=>x.tier===clean.tier&&norm(x.name)===norm(clean.name)))plans.push({...clean,id:nextPlanId()});
    }
  }catch{$('plan-status').textContent='Saved plans could not be loaded in this browser.'}
}
function savePlans(message){
  try{storage.setItem(PLAN_KEY,JSON.stringify(plans));planSaveFailed=false;$('plan-status').textContent=message}
  catch{planSaveFailed=true;$('plan-status').textContent=message+' Local storage is unavailable; changes only last until you close or reload this page.'}
}
function resetPlanForm(){
  planUploadVersion++;
  editingPlan=null;$('plan-trend').value='';$('plan-name').value='';$('plan-body').value='';$('plan-upload').value='';
  $('plan-save').textContent='Save plan';$('plan-cancel').hidden=true;
}
function planReview(rows,pens,type,identities=rosterIdentity(rows)){
  // Do not use an old flag when the selected pitch is absent from newer data.
  const latest=new Map();
  for(const r of rows){
    const k=athleteKey(r),item=latest.get(k);
    if(!item||r.date>item.date)latest.set(k,{key:k,name:r.athlete,date:r.date,sessions:new Set([r.session])});
    else if(r.date===item.date)item.sessions.add(r.session);
  }
  return [...latest.values()].sort((a,b)=>a.name.localeCompare(b.name)).map(p=>{
    const last=pens.get(p.key)?.at(-1);
    const identity=identities.get(p.key);
    const reason=identity.collision?'Name matches multiple roster entries':
      identity.source&&!identity.source.id?'TrackMan pitcher ID is missing':
      !type||type===UNTAGGED?'Select a named pitch type':
      p.sessions.size>1?'Multiple sessions on latest date':
      !last||last.date!==p.date?'Selected pitch absent on latest date':
      !PLAN_TIERS.includes(last.flag)?last.flag:null;
    return {...p,identity,label:identity.label,tier:reason?null:last.flag,reason,effort:last?.date===p.date?last.effort:null};
  });
}
function renderPlanLibrary(){
  $('plan-library').replaceChildren(...PLAN_TIERS.map(tier=>{
    const group=create('div','','plan-group'),list=plans.filter(p=>p.tier===tier);
    group.append(create('p',tier+' · '+list.length+'/3', 'muted'));
    for(const p of list){
      const row=create('div','','bar plan-entry'),edit=create('button','Edit'),remove=create('button','Remove');
      edit.type=remove.type='button';
      edit.setAttribute('aria-label','Edit '+p.name);remove.setAttribute('aria-label','Remove '+p.name);
      edit.addEventListener('click',()=>{
        resetPlanForm();editingPlan=p.id;$('plan-tier').value=p.tier;$('plan-trend').value=p.trend||'';$('plan-name').value=p.name;$('plan-body').value=p.body;
        $('plan-save').textContent='Update plan';$('plan-cancel').hidden=false;$('plan-name').focus();
      });
      remove.addEventListener('click',()=>{
        if(!confirm('Remove “'+p.name+'” from the practice plan library?'))return;
        plans=plans.filter(x=>x.id!==p.id);
        if(editor?.source===p.id&&!editor.dirty)clearDraft();
        if(editingPlan===p.id)resetPlanForm();
        savePlans('Plan removed.');render();
      });
      row.append(create('strong',p.name),edit,remove);
      if(p.trend)row.append(create('small',p.trend));
      group.append(row);
    }
    return group;
  }));
}
// Keep a single assignment per pitcher and outing, even across pitch filters.
// Check the evidence under the original pitch before showing it as current.
function attachAssignments(rows,pens,type){
  const people=new Map(review.map(p=>[p.key,p]));
  const otherPitches=new Map();
  for(const p of review){
    p.history=[];
    p.sessionsForPitch=pens.get(p.key)??[];
    const last=pens.get(p.key)?.at(-1);
    p.pen=last?.date===p.date && p.sessions.size===1 ? last : null;
  }
  for(const a of showSample?sampleAssignments:assignments){
    const p=people.get(a.key);
    if(!p||p.identity.collision||p.name!==a.player)continue;
    if(a.date!==p.date){p.history.push(a);continue}
    p.record=a;
    if(norm(a.pitch)!==type)otherPitches.set(p.key,[]);
  }
  // Each pitcher can have just one current record, so regroup only once.
  if(otherPitches.size){
    for(const row of rows)otherPitches.get(athleteKey(row))?.push(row);
  }
  for(const p of review){
    if(p.record){
      const original=otherPitches.get(p.key);
      const pen=original?penStats(original,norm(p.record.pitch)).get(p.key)?.at(-1):p.pen;
      if(Planning.isCurrent(p.record,p,pen))p.assigned=p.record;
      else p.history.push(p.record);
    }
    p.history.sort((a,b)=>b.date.localeCompare(a.date));
    p.status=p.assigned?'assigned':p.reason||p.record?'review':'open';
  }
}
function action(text,fn,cls=''){
  const button=create('button',text,cls);
  button.type='button';
  button.addEventListener('click',fn);
  return button;
}
function option(value,text){
  const o=create('option',text);
  o.value=value;
  return o;
}
function field(label,input,id){
  const holder=create('label',label);
  input.id=id;
  holder.htmlFor=id;
  holder.append(input);
  return holder;
}
function pitchName(type){
  const selection=$('type').selectedOptions?.[0];
  return selection?.value===type?selection.textContent:type.charAt(0).toUpperCase()+type.slice(1);
}
const shortDate=date=>new Date(date).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
function renderComparison(player,pen){
  const holder=$('comparison');
  holder.replaceChildren();
  $('trend-help').hidden=!player?.tier;
  if(!player?.tier){
    if(pen)holder.append(create('p',mph(pen.velo)+' · '+pen.n+' pitches'+(pen.effort?' · '+pen.effort+'% effort':'')));
    return;
  }
  const top=create('div','','trend-heading');
  top.append(create('strong',pen.trend+' velocity'),create('small','Last 3 comparable outings'));
  const row=create('div','','points');
  for(const p of pen.points.slice(-3)){
    const cell=create('div');
    cell.append(create('small',shortDate(p.date)),create('strong',mph(p.velo)),create('small',p.effort+'% effort'));
    cell.setAttribute('title',p.date+' · '+p.n+' pitches'+(p.session?' · '+p.session:''));
    row.append(cell);
  }
  holder.append(top,row);
  if(pen.points.length===4){
    const first=pen.points[0];
    holder.append(create('small','Baseline also includes '+shortDate(first.date)+' at '+mph(first.velo)+' ('+first.effort+'% effort).'));
  }
}
function commitAssignments(next){
  if(pending)return false;
  if(showSample){sampleAssignments=next;return true}
  if($('remember').checked&&!persist(savedContacts,next))return false;
  assignments=next;
  return true;
}
function assignmentMessage(message,failed=false){
  const el=$('assignment-feedback');
  el.className=failed?'warn':'muted';
  el.textContent=message;
}
function updateAssignment(player,record){
  if(pending||!review.includes(player)||player.key!==activePitcher)return;
  const current=showSample?sampleAssignments:assignments;
  const old=player.record;
  if(!record&&!old)return;
  if(record&&current.some(a=>a!==old&&a.key===record.key&&a.date===record.date)){
    assignmentMessage('The saved name for this outing differs. Verify the pitcher identity before assigning.',true);
    return;
  }
  if(old&&!confirm((record?'Replace':'Remove')+' “'+old.name+'” and its private note for '+player.name+'? Emails already sent won’t change.'))return;
  const next=current.filter(a=>a!==old);
  if(record)next.push(record);
  if(!commitAssignments(next)){
    assignmentMessage('Couldn’t save the change. Your previous assignment was kept. Check storage in Settings.',true);
    return;
  }
  clearDraft();
  render();
  $('assignment-title').focus();
  assignmentMessage(record?'Plan assigned. No email sent.':'Assignment removed.');
}
// Only explicit, unambiguous pitcher/date/session groups may be changed.
function canExclude(player,pen){
  if(showSample||pending||!player||!pen||!contactEligible(player.identity)||!pen.session||/^\d{4}-\d{2}-\d{2}[T ]/.test(pen.session))return false;
  return pen.exactSession&&pen.athlete===player.key;
}
function exclusionButton(player,pen){
  const b=action(pen.excluded?'Include in comparisons':'Exclude from comparisons',()=>changeExclusion(player,pen),'quiet');
  b.setAttribute('aria-label',b.textContent+' · '+pen.date+' / '+pen.session);
  return b;
}
function changeExclusion(player,pen){
  if(!review.includes(player)||activePitcher!==player.key||!player.sessionsForPitch.includes(pen)||!canExclude(player,pen)||!canDiscardEdits())return;
  const label=player.name+' · '+pen.date+' / '+pen.session;
  if(!confirm((pen.excluded?'Include':'Exclude')+' '+label+'? '+(pen.excluded?'This outing becomes eligible for grading again.':'Keep every pitch in history, but omit this outing from velocity flags, baselines and plan follow-up.')))return;
  const previous=realRows;
  realRows=realRows.map(r=>{
    if(penKey(r)!==pen.key)return r;
    const next={...r};
    if(pen.excluded)delete next.comparisonExcluded;else next.comparisonExcluded=true;
    return next;
  });
  if($('remember').checked&&!persist()){
    realRows=previous;render();$('outing-comparison-feedback').textContent='Change not saved. The previous comparison setting was kept.';return;
  }
  resetCorrections();clearDraft();render();
  $('outing-comparison-feedback').textContent=(pen.excluded?'Outing included.':'Outing excluded; raw pitches kept.')+($('remember').checked?' Saved.':' Session only.');
}
function manualEligible(player){
  return !!player?.pen && contactEligible(player.identity) &&
    [EXCLUDED,'Effort not logged','Effort missing on some pitches','Conflicting effort entries'].includes(player.reason);
}
function startEditor(player,existing){
  const manual=existing?existing.manualSession!==undefined:!player.tier;
  const read=manual?null:(existing?.read??player.pen.trend);
  const choice=manual?null:Planning.options(plans,player.tier,read)[0];
  editor={manual,read,source:existing?'custom':choice?.id??'custom',name:existing?.name??choice?.name??'',
    body:existing?.body??choice?.body??'',note:existing?.note??'',practice:existing?.practice??'',dirty:false,custom:!!existing};
}
function renderEditor(player){
  if(!editor)startEditor(player);
  const draft=editor;
  const form=create('form','','assignment-form');
  const read=create('select'),pick=create('select'),name=create('input'),body=create('textarea'),
    date=create('input'),note=create('textarea');
  for(const trend of Planning.trends)read.append(option(trend,trend+(trend===player.pen.trend?' · measured':'')));
  read.value=draft.read;
  const choices=draft.manual?[...plans].sort((a,b)=>a.name.localeCompare(b.name))
    .map(p=>({...p,group:'Saved plans'})):Planning.options(plans,player.tier,draft.read);
  let group;
  for(const choice of choices){
    if(!group||group.label!==choice.group){
      group=create('optgroup');group.label=choice.group;pick.append(group);
    }
    const tag=choice.tier?' · '+choice.tier+(choice.trend?' / '+choice.trend:''):'';
    group.append(option(choice.id,choice.name+tag));
  }
  pick.append(option('custom','Custom plan'));
  pick.value=choices.some(p=>p.id===draft.source)?draft.source:'custom';
  name.value=draft.name;name.required=true;name.maxLength=80;
  body.value=draft.body;body.required=true;body.maxLength=8000;body.rows=5;
  body.placeholder='Describe the work, volume, effort and coaching cues.';
  date.type='date';date.min=player.date;date.value=draft.practice;
  note.value=draft.note;note.rows=2;note.maxLength=600;
  note.placeholder='Context for staff only. Excluded from email.';
  const pair=create('div','','field-pair');
  if(draft.manual)pair.append(create('small','Coach observation · No measured trend','muted'));
  else pair.append(field('Coach’s read',read,'coach-read'));
  pair.append(field('Practice date (optional)',date,'practice-date'));
  const title=field('Plan name',name,'assignment-name');
  title.hidden=pick.value!=='custom';
  const noteDetails=create('details','','note-details');
  noteDetails.open=!!draft.note;
  noteDetails.append(create('summary','Private coach note'),field('Staff only',note,'private-note'));
  const buttons=create('div','','bar');
  const save=create('button',player.record?'Replace plan':'Assign plan','primary');
  save.id='assign-plan';save.type='submit';save.disabled=pending;
  buttons.append(save);
  if(player.assigned)buttons.append(action('Cancel',()=>{clearDraft();renderPlayer(player,player.pen)},'quiet'));
  const explain=create('small',showSample?'Sample only. Exiting clears these assignments.':
    $('remember').checked?'Saved with this roster. Email is a separate step.':'Session only. Turn on roster saving in Settings to keep assignments.');
  if(!showSample&&!$('remember').checked){
    const enable=action('Turn on roster saving',()=>{
      if(!confirm('Save this roster, all assignments and private coach notes on this device? Use only a trusted device.'))return;
      $('remember').checked=true;
      changeSaving();
      $('assignment-title').focus();
    },'inline-action');
    explain.replaceChildren(create('span','Session only. '),enable,create('span',' to keep assignments on this device.'));
  }
  form.append(pair,field('Start from',pick,'player-plan'),title,field('Player instructions',body,'assignment-body'),noteDetails,buttons,explain);
  if(player.record&&!player.assigned)form.append(create('p','Replacing “'+player.record.name+'” for the '+player.date+' outing.','muted'));
  for(const [control,key] of [[date,'practice'],[note,'note'],[body,'body'],[name,'name']]){
    control.addEventListener('input',()=>{
      draft[key]=control.value;draft.dirty=true;
      if(control===body||control===name)draft.custom=true;
    });
  }
  function choose(choice){
    draft.source=choice?.id??'custom';
    draft.name=choice?.name??'';
    draft.body=choice?.body??'';
    draft.custom=false;
  }
  read.addEventListener('change',()=>{
    draft.read=read.value;draft.dirty=true;
    // A coach's edits take precedence over the suggested match.
    if(!draft.custom)choose(Planning.options(plans,player.tier,draft.read)[0]);
    renderEditor(player);$('coach-read').focus();
  });
  pick.addEventListener('change',()=>{
    if(draft.custom&&!confirm('Replace the current player instructions with the new selection?')){
      pick.value=draft.source;return;
    }
    choose(choices.find(p=>p.id===pick.value));draft.dirty=true;
    renderEditor(player);
    $(draft.source==='custom'?'assignment-name':'player-plan').focus();
  });
  form.addEventListener('submit',e=>{
    e.preventDefault();
    if(pending||draft!==editor||!review.includes(player)||
      (draft.manual?!(manualEligible(player)||player.assigned?.manualSession!==undefined):!player.tier))return;
    let record;
    try{
      record=Planning.validate({
        key:player.key,player:player.name,date:player.date,pitch:pitchName($('type').value),
        ...(draft.manual?{points:[],read:null,manualSession:player.pen.session}:{points:player.pen.points,read:read.value}),
        practice:date.value,
        name:name.value.trim(),body:body.value.trim(),note:note.value.trim(),savedAt:Date.now()
      });
    }catch{
      assignmentMessage('Check the plan name, instructions and practice date before assigning.',true);return;
    }
    updateAssignment(player,record);
  });
  $('player-plan-choice').replaceChildren(form);
}
function planContent(a){
  const box=create('div','','plan-copy');
  const meta=[a.pitch];
  if(a.manualSession!==undefined)meta.push('Coach observation','No measured trend');
  else{
    const {tier,trend}=Planning.grade(a.points);
    meta.push(tier==='No flag'?tier:tier+' flag','Coach’s read: '+a.read);
    if(a.read!==trend)meta.push('Measured: '+trend);
  }
  box.append(create('strong',a.name),create('small',meta.join(' · ')));
  if(a.practice)box.append(create('p','Practice on '+a.practice,'practice-on'));
  box.append(create('p',a.body,'instructions'));
  if(a.note){
    const note=create('details','','private-copy');
    note.append(create('summary','Private coach note'),create('p',a.note,'instructions'));
    box.append(note);
  }
  box.append(create('small','Assigned '+new Date(a.savedAt).toLocaleString('en-US',{dateStyle:'medium',timeStyle:'short'})));
  return box;
}
function renderPlanHistory(player){
  const records=player?.history??[];
  $('assignment-history').hidden=!records.length;
  $('past-plans').replaceChildren(...records.map(a=>{
    const entry=create('details','','history-item');
    const updated=a.date===player.date;
    entry.append(create('summary',a.date+' · '+a.name+(updated?' · Review required':'')));
    const point=a.points.at(-1);
    const followUp=Planning.followUp(a,player.sessionsForPitch,$('type').value);
    if(point)entry.append(create('p',a.pitch+' at assignment · '+mph(point.velo)+' at '+point.effort+'% effort','muted'));
    if(followUp)entry.append(create('p','Next comparable outing · '+followUp.date+' · '+mph(followUp.velo)+
      ' at '+followUp.effort+'% effort ('+signed(followUp.delta,mph)+')','follow-up'));
    entry.append(planContent(a));
    if(updated)entry.append(action('Remove outdated plan',()=>updateAssignment(player,null),'quiet'));
    return entry;
  }));
}
function draftPreview(){
  const player=review.find(p=>p.key===activePitcher);
  const plan=!pending&&!editor&&player?.assigned&&norm(player.assigned.pitch)===$('type').value?player.assigned:null;
  $('share-plan').hidden=!plan;
  if(!plan)$('share-plan').open=false;
  renderEmailDraft(player,plan);
}
function renderPlayer(player,pen){
  const status=$('player-review-status'),reason=$('player-review-reason');
  const choice=$('player-plan-choice'),saved=$('assigned-plan'),context=$('assignment-context');
  const title=$('assignment-title'),state=$('assignment-state');
  choice.replaceChildren();saved.replaceChildren();context.replaceChildren();
  assignmentMessage('');
  $('outing-comparison-feedback').textContent='';
  $('assignment-panel').hidden=!player||pending;
  status.textContent=player?[player.date,player.reason?'Needs review':player.tier==='No flag'?'No drop flagged':player.tier+' velocity flag'].join(' · '):'';
  status.className=player?.reason?'warn':player?.tier==='No flag'?'muted':pen?.level;
  reason.textContent=player?.reason??(player&&pen?.baseline!=null?
    mph(pen.velo)+' at '+pen.effort+'% effort · '+(Math.abs(pen.delta)<.05?'matches ':mph(Math.abs(pen.delta))+(pen.delta<0?' below ':' above '))+mph(pen.baseline)+' baseline.':'');
  renderComparison(player,pen);
  const scope=$('outing-comparison-control');scope.replaceChildren();
  if(canExclude(player,pen))scope.append(exclusionButton(player,pen));
  renderPlanHistory(player);
  title.textContent='Practice plan';state.textContent='';
  if(player&&!pending){
    const a=player.assigned;
    if(a&&!editor){
      state.textContent=showSample?'Assigned · sample':$('remember').checked?'Assigned':'Assigned · session only';
      state.className='assigned-label';
      saved.append(planContent(a));
      const buttons=create('div','','bar');
      if(norm(a.pitch)===$('type').value){
        buttons.append(action('Edit plan',()=>{clearDraft();startEditor(player,a);renderPlayer(player,pen);$('assignment-body').focus()}));
      }else{
        buttons.append(action('View '+a.pitch+' plan',()=>{render(norm(a.pitch));$('assignment-title').focus()}));
        if(player.tier||manualEligible(player))buttons.append(action('Replace using '+pitchName($('type').value),()=>{
          startEditor(player);renderPlayer(player,pen);
        }));
      }
      buttons.append(action('Remove',()=>updateAssignment(player,null),'quiet'));
      saved.append(buttons);
    }else{
      if(player.record&&!a)context.append(create('p','Outing or baseline changed. Review the previous plan in Plan history before replacing it.','warn'));
      if(player.tier||editor)renderEditor(player);
      else if(manualEligible(player)){
        context.append(create('p','No measured trend. The outing still needs review. You can assign a plan based on your own observation.','muted'),
          action('Create manual plan',()=>{startEditor(player);renderPlayer(player,pen);$('assignment-name').focus()}));
      }
      else context.append(create('p',holdHelp(player.reason),'muted'));
    }
  }
  draftPreview();
}
function holdHelp(reason){
  if(reason==='Select a named pitch type')return 'Choose one named pitch type above to compare outings and assign a plan.';
  if(reason==='Selected pitch absent on latest date')return 'Choose a pitch thrown on the latest date. An older outing can’t determine this plan.';
  if(reason.includes('effort')&&!reason.includes('dates'))return 'Check the effort entries in the CSV. Every pitch in the outing needs the same effort before Staffline can grade it.';
  if(reason.includes('dates')||reason.includes('usable'))return 'Import at least five pitches of this type per outing and two prior dates within 10 effort points to unlock planning.';
  if(reason.includes('Multiple'))return 'Review the sessions in the source data. A single outing on the latest date is required for assignment.';
  return 'Verify player IDs and names in the source data before assigning or sharing a plan.';
}
$('plan-form').addEventListener('submit',e=>{
  e.preventDefault();
  const clean=cleanPlan({tier:$('plan-tier').value,trend:$('plan-trend').value,name:$('plan-name').value,body:$('plan-body').value});
  const say=m=>{$('plan-status').textContent=m};
  if(!clean)return say('Enter a valid name and plan text (up to 80 and 8,000 characters).');
  const others=plans.filter(p=>p.id!==editingPlan&&p.tier===clean.tier);
  if(others.length>=3)return say('This flag already has three plans. Edit or remove one first.');
  if(others.some(p=>norm(p.name)===norm(clean.name)))return say('A plan with that name already exists for this flag.');
  if(editingPlan){
    const id=editingPlan;
    plans=plans.map(p=>p.id===id?{...clean,id}:p);
    if(editor?.source===id&&!editor.dirty)clearDraft();
  }else plans.push({...clean,id:nextPlanId()});
  if(editor&&!editor.dirty)clearDraft();
  resetPlanForm();savePlans('Plan saved.');render();
});
$('plan-cancel').addEventListener('click',()=>{resetPlanForm();$('plan-status').textContent='Edit canceled.'});
$('plan-upload').addEventListener('change',async e=>{
  const f=e.target.files[0],version=++planUploadVersion;e.target.value='';
  if(!f)return;
  if(!/\.txt$/i.test(f.name)||f.size>16384){$('plan-status').textContent='Choose a .txt file no larger than 16 KB.';return}
  try{
    const body=(await f.text()).replace(/\r\n?/g,'\n').trim();
    if(version!==planUploadVersion)return;
    if(!body||body.length>8000||body.includes('\0'))throw Error();
    if(($('plan-body').value||'').trim()&&!confirm('Replace the current plan text with this file?'))return;
    $('plan-body').value=body;
    if(!($('plan-name').value||'').trim())$('plan-name').value=f.name.replace(/\.txt$/i,'').slice(0,80);
    $('plan-status').textContent='Text loaded. Choose the flag and save the plan.';
  }catch{if(version===planUploadVersion)$('plan-status').textContent='The file needs readable text, up to 8,000 characters.'}
});

const emailEntries=new Map();
const EMAIL_SUBJECT='Your practice plan';
function singleMailbox(value){
  const s=value.trim(), at=s.split('@');
  if(s.length>254||at.length!==2||/[\x00-\x20\x7f]/.test(s))return null;
  const [local,domain]=at, labels=domain.split('.');
  if(local.length>64||!/^[a-z0-9_+\-]+(?:\.[a-z0-9_+\-]+)*$/i.test(local))return null;
  if(labels.length<2||!labels.every(s=>/^[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?$/i.test(s))||!/[a-z]/i.test(labels.at(-1)))return null;
  return s;
}

function readContacts(raw){
  const out=new Map();
  if(!Array.isArray(raw))return out;
  for(const item of raw.slice(0,500)){
    if(!Array.isArray(item)||typeof item[0]!=='string')continue;
    const [key,value]=item;
    if(typeof value?.name!=='string'||typeof value?.email!=='string'||!singleMailbox(value.email))continue;
    out.set(key,{name:value.name,email:value.email});
  }
  return out;
}
function contactEligible(player){
  const s=player?.source;
  return !!(player&&!player.collision&&s?.id&&
    (s.kind==='roster'||(s.kind==='trackman'&&s.team)));
}
function matchedContact(player){
  if(!contactEligible(player)||showSample||!$('remember').checked||!savedSnapshot||!snapshotCurrent())return null;
  const saved=savedContacts.get(player.key);
  return saved?.name===player.name?saved:null;
}
function refreshContactForm(){
  const player=rosterIdentity(realRows).get($('contact-player').value);
  $('contact-address').value=matchedContact(player)?.email??'';
  $('contact-consent').checked=false;
}
function renderContacts(identities){
  $('contact-section').hidden=showSample;
  if(showSample){
    $('contact-list').replaceChildren();$('contact-address').value='';$('contact-consent').checked=false;return;
  }
  const available=$('remember').checked&&!!savedSnapshot&&snapshotCurrent();
  const eligible=[...identities.values()].filter(contactEligible).sort((a,b)=>a.label.localeCompare(b.label));
  $('contact-form').hidden=!available||!eligible.length;
  $('contact-info').textContent=!$('remember').checked?(desktop?'Turn on “Save roster and sessions on this PC” to save addresses.':'Turn on “Remember real roster in this browser” to save addresses.'):
    !available?'Reload the tracker if the saved roster changed in another tab.':
    !eligible.length?'No eligible players. Import a stable athlete_id, or TrackMan PitcherId and PitcherTeam. Same-name matches need review first.':
    'Select a player by ID. If the name changes in a later import, verify the player again before re-saving the address.';
  opts('contact-player',eligible.length?eligible.map(p=>[p.key,p.label]):[['','No eligible players']]);
  refreshContactForm();
  $('contact-list').replaceChildren();
  if(!available)return;
  for(const [key,saved] of savedContacts){
    const p=identities.get(key),matched=contactEligible(p)&&p.name===saved.name;
    const row=create('div','','bar plan-entry');
    row.append(create('strong',matched?p.label:saved.name+' (not matched; won’t prefill)'));
    const remove=create('button','Remove saved email');
    remove.type='button';
    remove.setAttribute('aria-label','Remove saved email for '+(matched?p.label:saved.name));
    remove.addEventListener('click',()=>{
      const next=new Map(savedContacts);next.delete(key);
      if(!persist(next)){$('contact-status').textContent='Email wasn’t removed. Reload and try again.';return}
      emailEntries.delete(key);render();$('contact-status').textContent='Saved email removed.';
    });
    row.append(remove);$('contact-list').append(row);
  }
}
$('contact-player').addEventListener('change',()=>{refreshContactForm();$('contact-status').textContent=''});
$('contact-address').addEventListener('input',()=>{$('contact-consent').checked=false});
// The Settings form and the assigned-plan email use the same verified contact path.
function saveRosterContact(key,value,consent){
  const player=rosterIdentity(realRows).get(key);
  const email=singleMailbox(value);
  if(pending||showSample||!$('remember').checked||!savedSnapshot||!contactEligible(player))return 'This player isn’t eligible for a saved email.';
  if(!email||!consent)return 'Enter one address and confirm the player’s identity and opt-in.';
  if([...savedContacts].some(([other,p])=>other!==key&&p.email.toLowerCase()===email.toLowerCase()))return 'That address is already saved for another roster player.';
  if(savedContacts.size>=500&&!savedContacts.has(key))return 'Remove an existing saved email before adding another.';
  const next=new Map(savedContacts);next.set(key,{name:player.name,email});
  if(!persist(next))return 'Email wasn’t saved. Check local storage or reload the tracker.';
  emailEntries.delete(key);
  return null;
}
$('contact-form').addEventListener('submit',e=>{
  e.preventDefault();
  const error=saveRosterContact($('contact-player').value,$('contact-address').value,$('contact-consent').checked);
  if(error){$('contact-status').textContent=error;return}
  render();$('contact-status').textContent=desktop?'Saved on this PC only.':'Saved on this browser only.';
});


function playerEmailBody(name,plan){
  return 'Hi '+name.replace(/\s+/g,' ').trim()+',\n\nPractice plan: '+plan.name.replace(/\s+/g,' ')+(plan.practice?'\nPractice date: '+plan.practice:'')+'\n\n'+plan.body;
}
function emailDraftLink(address,body){
  const recipient=singleMailbox(address);
  if(!recipient)return null;
  try{
    const link='mailto:'+encodeURIComponent(recipient).replace('%40','@')+
      '?subject='+encodeURIComponent(EMAIL_SUBJECT)+'&body='+encodeURIComponent(body.replace(/\r\n?|\n/g,'\r\n'));
    return link.length<=1800?link:null;
  }catch{return null}
}
function initDesktopEmail(){
  if(!desktop?.sendMail)return;
  const key='staffline-private-test-player';
  let player=null;
  let inFlight=false;
  const draft=name=>'Hi '+name+',\n\nPractice plan: Easy catch and command work\n\nStart with an easy catch play warm-up, then work on fastball command at comfortable effort. This is a sample to verify email delivery, not a change to your throwing program.';
  const fields=value=>{
    const email=singleMailbox(value?.email);
    const name=typeof value?.name==='string'?value.name.trim():'';
    if(!email||!name||name.length>80||/[\r\n]/.test(name))return null;
    return {name,email};
  };
  const refresh=()=>{
    $('test-draft').value=player?draft(player.name):'';
    $('test-send').disabled=inFlight||!player||!$('test-consent').checked||
      $('test-name').value.trim()!==player.name||$('test-email').value.trim()!==player.email;
  };
  const fill=value=>{
    $('test-name').value=value?.name||'';
    $('test-email').value=value?.email||'';
    $('test-consent').checked=false;
    refresh();
  };
  $('desktop-email').hidden=false;
  try{player=fields(JSON.parse(storage.getItem(key)||'null'))}catch{}
  fill(player);
  $('desktop-sender').addEventListener('submit',async e=>{
    e.preventDefault();
    const pass=$('smtp-pass').value;
    $('smtp-pass').value='';
    try{$('smtp-status').textContent=(await desktop.configureSender($('smtp-email').value.trim(),pass)).message}
    catch{$('smtp-status').textContent='Could not set the sender.'}
  });
  $('smtp-disconnect').addEventListener('click',async ()=>{
    try{$('smtp-status').textContent=(await desktop.disconnectSender()).message}
    catch{$('smtp-status').textContent='Could not disconnect the sender.'}
  });
  $('test-player-form').addEventListener('submit',e=>{
    e.preventDefault();
    const value=fields({name:$('test-name').value,email:$('test-email').value});
    if(!value||!$('test-consent').checked)return;
    try{
      storage.setItem(key,JSON.stringify(value));player=value;refresh();
      $('test-status').textContent='Test player saved on this PC.';
    }catch{$('test-status').textContent='Could not save the test player.'}
  });
  for(const id of ['test-name','test-email','test-consent'])$(id).addEventListener('input',refresh);
  $('test-remove').addEventListener('click',()=>{
    try{storage.removeItem(key);player=null;fill(null);$('test-status').textContent='Test player removed.'}
    catch{$('test-status').textContent='Could not remove the test player.'}
  });
  $('test-load').addEventListener('change',async e=>{
    try{
      const file=e.target.files[0];
      if(!file||file.size>4096)throw Error();
      const v=JSON.parse(await file.text());
      const value=v?.format==='staffline-test-player-v1'?fields(v):null;
      if(!value)throw Error();
      fill(value);
      $('test-status').textContent='Check your name and email, confirm opt-in, then save the test player.';
    }catch{$('test-status').textContent='This is not a valid Staffline test-player file.'}
    finally{e.target.value=''}
  });
  $('test-send').addEventListener('click',async ()=>{
    if($('test-send').disabled||!player)return;
    inFlight=true;refresh();
    try{$('test-status').textContent=(await desktop.sendMail({kind:'test',to:player.email,name:player.name})).message}
    catch{$('test-status').textContent='Send result unavailable. Check Gmail Sent before retrying.'}
    finally{inFlight=false;refresh()}
  });
}
initDesktopEmail();

function renderEmailDraft(player,plan){
    const holder=$('email-drafts');
    holder.replaceChildren();
    if(!player||!plan)return;
    const body=playerEmailBody(player.name,plan);
    if(showSample){
      const box=create('div','','email-card'),preview=create('pre',body,'preview-text');
      box.append(create('p','Sample preview · sending disabled','muted'),preview);holder.append(box);return;
    }
    const item=create('article','','email-card');
    const addressLabel=create('label','Player email address'),address=create('input');
    const consentLabel=create('label','','email-consent'),approved=create('input');
    const previewLabel=create('label','Email text'),preview=create('textarea');
    const actions=create('div','','bar'),link=create('a','Open email draft','email-link'),copy=create('button','Copy text');
    const status=create('p','','muted');
    const saveContact=create('button','Save email for future plans','quiet');
    saveContact.type='button';
    saveContact.id='email-save-contact';
    const contactFeedback=create('p','','muted');
    contactFeedback.setAttribute('role','status');
    contactFeedback.id='email-contact-feedback';
    contactFeedback.hidden=true;
    const direct=desktop?.sendMail?create('button','Review and send email'):null;
    let sending=false;
    status.setAttribute('role','status');
    for(const [el,label,stem] of [[address,addressLabel,'address'],[approved,consentLabel,'confirm'],[preview,previewLabel,'text']]){
      el.id='email-'+stem;label.htmlFor=el.id;
    }
    address.type='email';address.autocomplete='off';address.spellcheck=false;address.maxLength=254;
    address.setAttribute('aria-label','Email address for '+player.name);
    approved.type='checkbox';approved.setAttribute('aria-label','Confirm opt-in for '+player.name);
    const fromSaved=matchedContact(player.identity);
    let usesSaved=!!fromSaved&&!emailEntries.get(player.key)?.edited;
    const session=emailEntries.get(player.key);
    const value=session?.edited?session:{address:fromSaved?.email??'',approved:!!fromSaved&&session?.address===fromSaved.email&&!!session.approved};
    address.value=value.address;approved.checked=value.approved;
    consentLabel.append(approved,create('span','I verified this player’s identity and email address, and they agreed to receive practice plans.'));
    preview.readOnly=true;preview.rows=4;preview.value=body;
    copy.type='button';copy.addEventListener('click',async()=>{
      try{await navigator.clipboard.writeText(body);status.textContent='Email text copied.'}
      catch{preview.focus();preview.select();status.textContent='Email text selected. Copy it into your email app.'}
    });
    const update=()=>{
      const valid=singleMailbox(address.value),url=valid&&approved.checked?emailDraftLink(valid,body):null;
      const stored=matchedContact(player.identity);
      saveContact.hidden=!contactEligible(player.identity)||!$('remember').checked||!savedSnapshot||stored?.email===valid;
      saveContact.disabled=!valid||!approved.checked||sending;
      saveContact.textContent=stored?'Update saved email':'Save email for future plans';
      approved.disabled=!valid;
      if(direct)direct.disabled=sending||!valid||!approved.checked;
      link.hidden=!url;
      if(url)link.setAttribute('href',url);else link.removeAttribute('href');
      status.textContent=!valid?
        (address.value?'Enter one valid email address.':'Enter the player’s email address.'):
        !approved.checked?'Confirm the player’s address and permission first.':
        !url?'This text can’t be prefilled in your email app. Select and copy it instead.':
        'Review the recipient and text in your email app, then send it there.';
    };
    address.addEventListener('input',()=>{
      approved.checked=false;usesSaved=false;contactFeedback.textContent='';contactFeedback.hidden=true;
      emailEntries.set(player.key,{address:address.value,approved:false,edited:true});
      update();
    });
    approved.addEventListener('change',()=>{
      emailEntries.set(player.key,{address:address.value,approved:approved.checked,edited:!usesSaved});
      update();
    });
    saveContact.addEventListener('click',()=>{
      if(saveContact.hidden||saveContact.disabled||!review.includes(player)||activePitcher!==player.key)return;
      const old=matchedContact(player.identity),email=singleMailbox(address.value);
      if(old&&old.email!==email&&!confirm('Replace the saved email for '+player.label+'? Future plans will prefill the new address.'))return;
      const error=saveRosterContact(player.key,address.value,approved.checked);
      contactFeedback.className=error?'warn':'muted';contactFeedback.hidden=false;
      if(error){contactFeedback.textContent=error;return}
      // Saving permission is not permission to send. A fresh review is required.
      usesSaved=true;approved.checked=false;address.value=email;
      renderContacts(rosterIdentity(realRows));
      update();contactFeedback.textContent='Email saved locally. Confirm permission again before sending this plan.';
    });
    link.addEventListener('click',e=>{
      if(($('remember').checked&&!snapshotCurrent())||(usesSaved&&matchedContact(player.identity)?.email!==address.value)){
        e.preventDefault();emailEntries.delete(player.key);draftPreview();assignmentMessage('Saved roster changed. Reload before sharing a plan.',true);return;
      }
      const current=approved.checked&&emailDraftLink(address.value,body);
      if(!current||link.getAttribute('href')!==current){e.preventDefault();return}
      if(desktop){
        e.preventDefault();
        desktop.openDraft(current).then(ok=>{if(!ok)status.textContent='Could not open the email app. Copy the draft instead.'}).catch(()=>{status.textContent='Could not open the email app. Copy the draft instead.'});
      }
      status.textContent='If your email app doesn’t open, copy the text above. Nothing was sent by Staffline.';
    });
    actions.append(link,copy);
    if(direct){
      direct.type='button';
      direct.addEventListener('click',async ()=>{
        if(direct.disabled||sending)return;
        if(($('remember').checked&&!snapshotCurrent())||(usesSaved&&matchedContact(player.identity)?.email!==address.value)){
          emailEntries.delete(player.key);draftPreview();assignmentMessage('Saved roster changed. Reload before sharing a plan.',true);return;
        }
        const to=singleMailbox(address.value);
        if(!to||!approved.checked)return;
        sending=true;direct.disabled=true;saveContact.disabled=true;
        try{status.textContent=(await desktop.sendMail({kind:'roster',to,text:body,date:player.date})).message}
        catch{status.textContent='Send result unavailable. Check Gmail Sent before retrying.'}
        finally{sending=false;direct.disabled=!singleMailbox(address.value)||!approved.checked;saveContact.disabled=direct.disabled}
      });
      actions.append(direct);
    }
    item.append(addressLabel,address,consentLabel,saveContact,contactFeedback,create('p','Subject: '+EMAIL_SUBJECT,'muted'),previewLabel,preview,actions,status);
    holder.append(item);update();
}
function inboxEntries(people,pens,type){
  const rank={High:0,Notable:1,Mild:2};

  return people.map(player=>{
    const pen=pens.get(player.key)?.at(-1);
    const state=player.reason?'ungraded':player.tier==='No flag'?'routine':'flagged';
    return {player,pen:pen?.date===player.date?pen:null,state,order:rank[player.tier]??(state==='ungraded'?3:4)};
  }).sort((a,b)=>a.order-b.order||b.player.date.localeCompare(a.player.date)||a.player.label.localeCompare(b.player.label));
}
const staffFilters={all:'All',open:'Needs plan',assigned:'Assigned',review:'Needs review'};
let staffFilter='all',staffEntries=[],nextPitcher=null;
function resetStaffFilter(){
  staffFilter='all';
  $('staff-search').value='';
  $('trend-filter').value='';
}
for(const key of Object.keys(staffFilters)){
  $('filter-'+key).addEventListener('click',()=>{staffFilter=key;filterStaff()});
}
$('staff-search').addEventListener('input',filterStaff);
$('trend-filter').addEventListener('change',filterStaff);
$('clear-filter').addEventListener('click',()=>{resetStaffFilter();filterStaff();$('filter-all').focus()});
$('next-player').addEventListener('click',()=>{
  if(!nextPitcher||!selectPitcher(nextPitcher))return;
  $('heading-pitchers').focus();
  globalThis.scrollTo?.(0,0);
});
function trendMini(points){
  const graphic=document.createElementNS('http://www.w3.org/2000/svg','svg');
  graphic.setAttribute('viewBox','0 0 52 26');
  graphic.setAttribute('aria-hidden','true');
  const values=points.slice(-3).map(p=>p.velo);
  const lo=Math.min(...values),hi=Math.max(...values);
  const xy=values.map((v,i)=>[4+22*i,13-18*(v-(lo+hi)/2)/Math.max(1,hi-lo)]);
  const path=document.createElementNS('http://www.w3.org/2000/svg','polyline');
  path.setAttribute('points',xy.map(p=>p.join(',')).join(' '));
  graphic.append(path);
  for(const [x,y] of xy){
    const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');
    dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r',2.5);
    graphic.append(dot);
  }
  return graphic;
}
function staffRow({player,state}){
  const pen=player.pen;
  const link=create('a','','staff-row staff-grid');
  link.setAttribute('href','#pitcher-history');
  const lead=create('div','','staff-player');
  lead.append(create('strong',player.label),create('small',player.date));
  const speed=create('div','','staff-speed');
  speed.append(create('strong',pen?mph(pen.velo):'—'),create('small',pen?.effort?pen.effort+'% effort':pen?'No effort':''));
  const flag=state==='ungraded'?'Ungraded':state==='routine'?'No drop flagged':player.tier+' flag';
  const grade=create('div','','staff-flag');
  grade.append(create('span',flag,state==='ungraded'?'muted':pen.level));
  if(player.tier)grade.append(create('small',signed(pen.delta,mph)));
  else grade.setAttribute('title',player.reason);
  const trend=create('div','','staff-trend');
  if(player.tier){
    trend.append(trendMini(pen.points),create('span',pen.trend));
    trend.setAttribute('title',pen.points.slice(-3).map(p=>mph(p.velo)).join(' → '));
  }else trend.append(create('span','—','muted'));
  const plan=create('div','','staff-plan '+player.status);
  plan.append(create('strong',staffFilters[player.status]));
  if(player.assigned){
    plan.append(create('small',player.assigned.name));
    plan.setAttribute('title',player.assigned.name+' · '+player.assigned.pitch+' · '+player.assigned.read);
  }else if(player.record)plan.append(create('small','Data changed'));
  else if(player.reason)plan.append(create('small',player.reason));
  const arrow=create('span','›','staff-chevron');
  arrow.setAttribute('aria-hidden','true');
  link.append(lead,speed,grade,trend,plan,arrow);
  link.addEventListener('click',e=>{
    if(e?.metaKey||e?.ctrlKey||e?.shiftKey||e?.altKey)return;
    if(!selectPitcher(player.key))e.preventDefault();
  });
  return link;
}
function filterStaff(){
  const query=norm($('staff-search').value),trend=$('trend-filter').value;
  const scoped=staffEntries.filter(({player:p})=>
    (!trend||(p.tier?p.pen.trend:'Ungraded')===trend)&&norm(p.label).includes(query));
  const visible=scoped.filter(({player:p})=>staffFilter==='all'||p.status===staffFilter||(staffFilter==='review'&&!!p.reason));
  for(const [key,label] of Object.entries(staffFilters)){
    const button=$('filter-'+key);
    const count=key==='all'?scoped.length:scoped.filter(({player:p})=>p.status===key||(key==='review'&&!!p.reason)).length;
    button.textContent=label+' '+count;
    button.setAttribute('aria-pressed',String(staffFilter===key));
  }
  $('inbox-cards').replaceChildren(...visible.map(staffRow));
  $('roster-head').hidden=!visible.length;
  $('no-results').hidden=!staffEntries.length||!!visible.length;
  const after=scoped.findIndex(e=>e.player.key===activePitcher)+1;
  const next=[...scoped.slice(after),...scoped.slice(0,after)].find(({player:p})=>
    p.key!==activePitcher&&p.tier&&!p.assigned);
  nextPitcher=next?.player.key??null;
  $('next-player').hidden=!nextPitcher;
  if(next)$('next-player').setAttribute('title',next.player.label);
}
function renderStaff(pens,type){
  const entries=pending?[]:inboxEntries(review,pens,type);
  staffEntries=entries;
  $('inbox-welcome').hidden=review.length>0||pending;
  $('coach-inbox').hidden=pending;
  $('staff-tools').hidden=$('roster-foot').hidden=!entries.length;
  $('inbox-status').textContent=pending?'Reading CSVs…':entries.length?
    entries.length+' pitcher'+(entries.length===1?'':'s')+
    (type&&type!==UNTAGGED?' · '+entries.filter(x=>x.state==='flagged').length+' flagged':' · choose a pitch type to see flags'):'';
  filterStaff();
}
function initWorkspace(){
  const views=['overview','pitchers','plans','data'];
  const navViews=['overview','plans','data'];
  const routes={'coach-inbox':'overview','pitcher-history':'pitchers','bullpen-review':'pitchers',
    'coach-plans':'plans','review-drafts':'pitchers','send':'pitchers','desktop-email':'data','import-sessions':'data',
    'data-storage':'data','desktop-backup':'data','contact-section':'data'};
  function showView(moveFocus){
    const hash=location.hash.slice(1);
    if(hash==='workspace')return;
    const current=views.includes(hash)?hash:Object.hasOwn(routes,hash)?routes[hash]:'overview';
    for(const view of views)$(view).hidden=view!==current;
    const staff=current==='overview'||current==='pitchers';
    $('staff-controls').hidden=!staff||!review.length;
    for(const view of navViews){
      if(view===(staff?'overview':current))$('nav-'+view).setAttribute('aria-current','page');
      else $('nav-'+view).removeAttribute('aria-current');
    }
    if(!moveFocus)return;
    const target=current!=='pitchers'&&Object.hasOwn(routes,hash)?$(hash):null;
    if(target&&(hash==='desktop-email'||hash==='desktop-backup'))target.open=true;
    const focus=target?.querySelector('h3, summary')??$('heading-'+current);
    if(target&&focus.tagName!=='SUMMARY')focus.tabIndex=-1;
    focus.focus({preventScroll:true});
    if(target)target.scrollIntoView({block:'start'});else globalThis.scrollTo(0,0);
  }
  globalThis.addEventListener('hashchange',()=>showView(true));
  showView(false);
}
loadPlans();
render();
if(globalThis.location)initWorkspace();
