const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('Pitcher_Tracker.html','utf8').match(/<script>([\s\S]+)<\/script>/)[1];
const st=new Map(),nodes=new Map();
const legacyKey=src.match(/KEY='([^']+)'/)[1];
st.set(legacyKey,JSON.stringify({rows:[],effortOverrides:{legacy:72}}));
function el(){return {value:'',textContent:'',handlers:{},children:[],append(n){this.children.push(n)},replaceChildren(...n){this.children=n;if(n[0]?.value!==undefined)this.value=n[0].value},setAttribute(){},addEventListener(k,v){this.handlers[k]=v}}}
const node=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
const ctx=vm.createContext({document:{getElementById:node,createElement:el,createElementNS:el},localStorage:{getItem:k=>st.get(k),setItem:(k,v)=>st.set(k,v),removeItem:k=>st.delete(k)}});
vm.runInContext(src,ctx);
const run=c=>vm.runInContext(c,ctx);
const files=fs.readdirSync('samples').map(name=>({name,size:3000,text:async()=>fs.readFileSync('samples/'+name,'utf8')}));
function report(q){return JSON.parse(run('JSON.stringify('+q+')'))}
(async()=>{
  const file=node('files');file.files=files;await file.handlers.change({target:file});
  assert.match(node('import').textContent,/Added 220 usable.+10 file/);
  assert.match(node('issueList').children[0].textContent,/missing spin/);
  assert.deepEqual(report("stats(realRows,'four-seam').map(p=>p.delta)"),[2,-1.5]);
  assert.equal(run("penStats(realRows,'').get('jordan lee').at(-1).flag"),'Select one pitch type');
  assert.deepEqual(report("penStats(realRows,'four-seam').get('jordan lee').map(s=>[s.effort,s.flag])"),[[93,'Need 2 similar-effort dates'],[92,'Need 2 similar-effort dates'],[73,'Need 2 similar-effort dates'],[91,'Mild'],[93,'Mild']]);
  assert.equal(run("penStats(demoRows(),'four-seam').get('jordan lee').at(-1).flag"),'High');
  assert.ok(Math.abs(run("penStats(demoRows(),'four-seam').get('jordan lee').at(-1).baseline")-91.5)<1e-9);
  run("const pack=(date,velo,effort,n=6,session='')=>Array.from({length:n},(_,i)=>({athlete:'One',date,velo,effort,pitch:i+1,spin:2400,type:'Four-seam',session})); const base=[...pack('2027-01-01',92,95),...pack('2027-01-02',92,90)];");
  for(const [v,e,n,flag] of [[91.8,95,6,'No flag'],[91.5,95,6,'Mild'],[91,95,6,'Notable'],[90,95,6,'High'],[90,75,6,'Need 2 similar-effort dates'],[90,null,6,'Effort not logged'],[90,95,4,'Fewer than 5 usable pitches']]){
    assert.equal(run(`penStats([...base,...pack('2027-01-03',${v},${e},${n})],'four-seam').get('one').at(-1).flag`),flag);
  }
  assert.equal(run("penStats([...pack('2027-01-01',92,90,6,'AM'),...pack('2027-01-01',92,90,6,'PM'),...pack('2027-01-03',90,90)],'four-seam').get('one').at(-1).flag"),'Need 2 similar-effort dates');
  const conflict=run("penStats([...base,...pack('2027-01-03',90,95),{...pack('2027-01-03',90,80)[0],pitch:7}],'four-seam').get('one').at(-1).flag");
  assert.equal(conflict,'Conflicting effort entries');
  assert.equal(run("parseFile('pitch,velocity,spin,effort_pct\\n1,92,2200,101','A__2027-01-05.csv').rows[0].effort"),null);
  assert.equal(run("parseFile('pitch,velocity,spin,effort_pct\\n1,92,2200,95%','A__2027-01-05.csv').rows[0].effort"),95);
  node('type').value='four-seam';node('type').handlers.change();node('athlete').value='jordan lee';node('athlete').handlers.change();
  node('remember').checked=true;node('remember').handlers.change();
  const cell=node('pens').children[0].children[3];
  assert.equal(cell.textContent,'93%');
  assert.equal(cell.children.length,0);
  assert.equal(node('pens').children[0].children[6].textContent,'Mild');
  assert.equal(Object.hasOwn(JSON.parse([...st.values()][0]),'effortOverrides'),false);
  file.files=files;await file.handlers.change({target:file});assert.match(node('import').textContent,/Added 0 usable.+220 identical/);
  const demo=fs.readdirSync('demo')[0];
  const raw=fs.readFileSync('demo/'+demo,'utf8');
  file.files=[{name:demo,size:raw.length,text:async()=>raw}];await file.handlers.change({target:file});
  assert.match(node('import').textContent,/Added 2200 usable.+0 note/);
  node('athlete').value='jack holloway';node('athlete').handlers.change();
  assert.deepEqual(node('pens').children[0].children.slice(2).map(c=>c.textContent),['88.5 mph','94%','91.1 mph (3 dates)','-2.6 mph','High']);
  node('athlete').value='tyler brooks';node('athlete').handlers.change();
  assert.deepEqual(node('pens').children[0].children.slice(2).map(c=>c.textContent),['87.9 mph','72%','—','—','Need 2 similar-effort dates']);
  const noEffort=raw.split('\n').map((line,i)=>i&&line.startsWith('Jack Holloway,2027-02-14,')?line.replace(/,94(\r?)$/,',$1'):line).join('\n');
  const missing=run('penStats(parseFile('+JSON.stringify(noEffort)+','+JSON.stringify(demo)+").rows,'four-seam').get('jack holloway').at(-1)");
  assert.notEqual(noEffort,raw);assert.equal(missing.flag,'Effort not logged');

  const tmHeader='PitchNo,Date,UTCDate,LocalDateTime,Pitcher,RelSpeed,SpinRate,AutoPitchType,TaggedPitchType,GameID,SessionID,effort_pct';
  const tmRows=[
    '1,2027-02-01,2027-02-02,2027-02-01T18:45:00-06:00,"Rivera, Alex",90,2300,Four-Seam,Undefined,game-a,,',
    '2,2027-02-01,2027-02-02,2027-02-01T18:45:00-06:00,"Rivera, Alex",92,,Four-Seam,,game-a,,',
    '1,2027-02-01,2027-02-02,2027-02-01T20:45:00-06:00,"Rivera, Alex",93,2400,Four-Seam,Slider,game-b,,95%',
    '1,,2027-02-05,2027-02-04T18:45:00-06:00,"Lee, Jordan",88,Undefined,Four-Seam,Undefined,game-c,pen-c,',
    '1,,2027-02-06,,"Lee, Jordan",89,0,Four-Seam,Undefined,game-d,,'
  ];
  const tmRaw='\uFEFF'+[tmHeader,...tmRows].join('\r\n');
  const call=(code)=>run(code);
  const parsed=JSON.parse(call('JSON.stringify(parseFile('+JSON.stringify(tmRaw)+',"trackman.csv"))'));
  assert.equal(parsed.trackman,true);
  assert.deepEqual(parsed.flags,[]);
  assert.deepEqual(parsed.rows.map(r=>[r.athlete,r.date,r.velo,r.spin,r.type,r.session,r.effort]),[
    ['Rivera, Alex','2027-02-01',90,2300,'Four-seam','game-a',null],
    ['Rivera, Alex','2027-02-01',92,null,'Four-seam','game-a',null],
    ['Rivera, Alex','2027-02-01',93,2400,'Slider','game-b',95],
    ['Lee, Jordan','2027-02-04',88,null,'Four-seam','pen-c',null],
    ['Lee, Jordan','2027-02-06',89,null,'Four-seam','game-d',null],
  ]);
  const met='PitchNo,Date,Pitcher,RelSpeed,SpinRate\n1,2027-02-05,Metric Tester,144.84096,2300';
  assert.ok(Math.abs(call('parseFile('+JSON.stringify(met)+',"metric.csv","kmh").rows[0].velo')-90)<1e-9);
  const metMS=met.replace('144.84096','40.2336');
  assert.ok(Math.abs(call('parseFile('+JSON.stringify(metMS)+',"metric.csv","ms").rows[0].velo')-90)<1e-9);
  const standard='athlete,date,pitch,velocity,spin\nStandard Tester,2027-02-05,1,92,2300';
  assert.equal(call('parseFile('+JSON.stringify(standard)+',"standard.csv","kmh").rows[0].velo'),92);
  node('trackman-speed').value='mph';
  file.files=[{name:'trackman.csv',size:tmRaw.length,text:async()=>tmRaw},{name:'trackman-copy.csv',size:tmRaw.length,text:async()=>tmRaw}];
  await file.handlers.change({target:file});
  assert.match(node('import').textContent,/Added 5 usable.+5 identical.+2 TrackMan/);
  node('type').value='four-seam';node('type').handlers.change();
  node('athlete').value='rivera, alex';node('athlete').handlers.change();
  assert.equal(node('history').children[0].children[4].textContent,'2,300 rpm');
  assert.equal(node('pens').children[0].children[6].textContent,'Effort not logged');
  node('athlete').value='lee, jordan';node('athlete').handlers.change();
  assert.equal(node('history').children[0].children[4].textContent,'—');
  node('metric').value='spin';node('metric').handlers.change();
  console.log('Passed TrackMan and native import tests covering batch and combined demo import, original trends, effort parsing, invalid input, read-only effort, legacy storage migration, all severity levels, minimum sample, matching and duplicate dates.');
})().catch(e=>{console.error(e);process.exit(1)});
