const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {makeStore}=require('./store.cjs');
const backup=require('./backup.cjs');
const [roster,plans]=backup.coachKeys;
const audit='staffline-mail-audit', player='staffline-private-test-player';
const fixture={rosterSchema:3,legacyRoster:false,rows:[
  {athlete:'Synthetic Pitcher',date:'2027-02-01',pitch:1,velo:91,spin:2200,type:'Four-seam',session:'pen',effort:90,source:{kind:'trackman',id:'001',team:'Test'}},
  {athlete:'Synthetic Pitcher',date:'2027-02-08',pitch:2,velo:90,spin:null,type:'Four-seam',session:'followup',effort:null,effortValues:[80,90],source:{kind:'trackman',id:'001',team:'Test'}},
],contacts:[['placeholder',{name:'Synthetic Pitcher',email:'player@example.test'}]]};
const plan=[{tier:'High',name:'Synthetic review plan',body:'Review the next bullpen.',id:'7'}];
test('Backup round trip on a clean profile, appends, and excludes contact, credentials, test and audit',()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'staffline-backup-'));
  try{
    const from=makeStore(path.join(base,'from')), into=makeStore(path.join(base,'into'));
    from('set',roster,JSON.stringify({...fixture,other:'excluded'}));
    from('set',plans,JSON.stringify(plan));
    from('set',audit,'{"fixture":"from-audit"}');
    from('set',player,'{"fixture":"from-test"}');
    into('set',audit,'{"fixture":"into-audit"}');
    into('set',player,'{"fixture":"into-test"}');
    const file=path.join(base,'example.staffline-backup');
    backup.save(file,backup.snapshot(from));
    const saved=fs.readFileSync(file,'utf8');
    assert.doesNotMatch(saved,/example\.test|from-audit|from-test|excluded|password/);
    assert.throws(()=>backup.save(file,{changed:true}),{code:'EEXIST'});
    assert.equal(fs.readFileSync(file,'utf8'),saved);
    assert.equal(backup.restore(into,backup.load(file)),true);
    const reopened=makeStore(path.join(base,'into'));
    assert.deepEqual(JSON.parse(reopened('get',roster)),{...fixture,contacts:[]});
    assert.equal(JSON.parse(reopened('get',plans))[0].name,plan[0].name);
    assert.equal(reopened('get',audit),'{"fixture":"into-audit"}');
    assert.equal(reopened('get',player),'{"fixture":"into-test"}');
    reopened('set',roster,JSON.stringify({...fixture,rows:[...fixture.rows,{...fixture.rows[0],pitch:3}],contacts:[]}));
    assert.equal(backup.snapshot(reopened).roster.rows.length,3);
    assert.deepEqual(backup.snapshot(reopened).plans,backup.snapshot(from).plans);
    reopened('remove',roster);
    assert.equal(reopened('get',roster),null);
  }finally{fs.rmSync(base,{recursive:true,force:true})}
});
test('Malformed backups and failed staged replaces leave both saved files unchanged',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'staffline-replace-'));
  try{
    const store=makeStore(dir), rawRoster=JSON.stringify(fixture), rawPlans=JSON.stringify(plan);
    store('set',roster,rawRoster);store('set',plans,rawPlans);
    const snapshot=backup.snapshot(store);
    for(const bad of ['{', JSON.stringify({...snapshot,version:3}),
      JSON.stringify({...snapshot,roster:{...snapshot.roster,rows:[{...fixture.rows[0],date:'2027-02-30'}]}}),
      JSON.stringify({...snapshot,plans:[plan[0],plan[0]]})]){
      assert.throws(()=>backup.restore(store,backup.parse(bad)));
    }
    assert.throws(()=>store.replaceCoachData(rawRoster,'bad JSON'));
    assert.throws(()=>backup.restore(store,{...snapshot,plans:[{...plan[0],tier:'Invalid'}]}));
    assert.equal(store('get',roster),rawRoster);assert.equal(store('get',plans),rawPlans);
    assert.ok(!fs.existsSync(path.join(dir,'coach-state')));
    assert.equal(backup.restore(store,{...snapshot,roster:null}),true);
    assert.equal(store('get',roster),null);
    assert.equal(fs.existsSync(path.join(dir,'roster.json')),false);
    assert.equal(JSON.parse(store('get',plans))[0].name,plan[0].name);
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
test('Version 2 keeps a checked assignment snapshot, drops contact fields and still reads version 1',()=>{
  const Planning=require('../planning.js');
  const rows=['2027-02-01','2027-02-08','2027-02-15'].flatMap((date,i)=>
    Array.from({length:5},(_,j)=>({...fixture.rows[0],date,pitch:j+1,velo:91-i})));
  const a={key:Planning.athleteKey(rows[0]),player:rows[0].athlete,pitch:'Four-seam',
    date:'2027-02-15',practice:'2027-02-16',read:'Mixed',body:'Meet at the field.',name:'Field work',
    note:'Discuss setting',savedAt:1,points:rows.filter(r=>r.pitch===1).map(r=>Planning.point({...r,n:5}))};
  const rosterData={...fixture,rows,assignments:[{...a,email:'hidden@example.test',consent:true}]};
  const templates=[{...plan[0],trend:'Mixed'}];
  const data=backup.snapshot((op,key)=>JSON.stringify(key===roster?rosterData:templates));
  assert.equal(data.version,2);
  assert.doesNotMatch(JSON.stringify(data),/example\.test|consent/);
  const copy=backup.parse(JSON.stringify(data));
  assert.deepEqual(copy.roster.assignments,[a]);
  assert.equal(copy.plans[0].trend,'Mixed');
  assert.equal(backup.parse(JSON.stringify({...copy,version:1,roster:fixture,plans:plan})).version,1);
  for(const assignments of [[a,a],[{...a,key:'someone else'}],[{...a,read:'unknown'}],[{...a,practice:'2027-02-14'}],
      [{...a,points:[...a.points,a.points.at(-1)]}],[{...a,points:a.points.map(p=>({...p,n:4}))}]]){
    assert.throws(()=>backup.parse(JSON.stringify({...data,roster:{...rosterData,assignments}})));
  }
  assert.throws(()=>backup.parse(JSON.stringify({...data,plans:[{...plan[0],trend:'unknown'}]})));
});
