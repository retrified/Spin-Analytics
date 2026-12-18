const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('tracker.js','utf8');
const st=new Map(),nodes=new Map();
let rosterLimit=Infinity;
const legacyKey=src.match(/KEY='([^']+)'/)[1];
st.set(legacyKey,JSON.stringify({rows:[],effortOverrides:{legacy:72}}));
function el(){return {value:'',textContent:'',handlers:{},children:[],append(...n){this.children.push(...n)},replaceChildren(...n){this.children=n;if(n[0]?.value!==undefined)this.value=n[0].value},setAttribute(){},removeAttribute(){},focus(){},addEventListener(k,v){this.handlers[k]=v}}}
const node=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
const ctx=vm.createContext({document:{getElementById:node,createElement:el,createElementNS:el},confirm:()=>true,localStorage:{getItem:k=>st.get(k),setItem:(k,v)=>{if(k===legacyKey&&v.length>rosterLimit){const e=Error("Full");e.name="QuotaExceededError";throw e}st.set(k,v)},removeItem:k=>st.delete(k)}});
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

  // A partially tagged TrackMan export cannot turn an unchanged working set into a High flag.
  const effortHeader='PitchNo,Date,Pitcher,PitcherId,PitcherTeam,RelSpeed,SpinRate,TaggedPitchType,SessionID,effort_pct,PitchIntentX';
  const trackPen=(date,velocities,efforts)=>velocities.map((v,j)=>
    [j+1,date,'Synthetic Pitcher','00101','TEST',v,2250,'Four-Seam','pen',efforts[j]??'',0.2].join(','));
  const priorOne=trackPen('2027-01-08',Array(8).fill(91),Array(8).fill(90));
  const priorTwo=trackPen('2027-01-15',Array(8).fill(91),Array(8).fill(90));
  const latestClean=trackPen('2027-01-22',Array(6).fill(91),Array(6).fill(90));
  const latestMixed=trackPen('2027-01-22',[80,80,91,91,91,91,91,91],['','',90,90,90,90,90,90]);
  const latestConflict=trackPen('2027-01-22',[80,80,91,91,91,91,91,91],[70,70,90,90,90,90,90,90]);
  const noEffortOnlyLocation=trackPen('2027-01-22',Array(6).fill(91),[]);
  const priorMixed=trackPen('2027-01-15',[80,80,91,91,91,91,91,91],['','',90,90,90,90,90,90]);
  const inspectPen=(...pens)=>report("Array.from(penStats(parseFile("+JSON.stringify([effortHeader,...pens.flat()].join('\n'))+",'trackman.csv').rows,'four-seam').values())[0].at(-1)");
  const held=inspectPen(priorOne,priorTwo,latestMixed);
  assert.equal(held.velo,88.25,'all imported pitches remain visible in the raw trend');
  assert.equal(held.flag,'Effort missing on some pitches');
  assert.equal(held.baseline,null);
  assert.equal(held.effort,null);
  assert.equal(inspectPen(priorOne,priorTwo,latestClean).flag,'No flag');
  assert.equal(inspectPen(priorOne,priorTwo,latestConflict).flag,'Conflicting effort entries');
  assert.equal(inspectPen(priorOne,priorTwo,noEffortOnlyLocation).flag,'Effort not logged');
  assert.equal(inspectPen(priorOne,priorMixed,latestClean).flag,'Need 2 similar-effort dates');
  assert.equal(inspectPen(priorOne,priorTwo,latestClean.slice(0,4)).flag,'Fewer than 5 usable pitches');
  const recovered=run("penStats(merge([...base,...pack('2027-01-03',90,null)],pack('2027-01-03',90,90)).rows,'four-seam').get('one').at(-1).flag");
  assert.equal(recovered,'High','explicit effort on every exact duplicate reconciles missing values');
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
  node('athlete').value='TrackMan:'+JSON.stringify(['','name','rivera, alex']);node('athlete').handlers.change();
  assert.equal(node('history').children[0].children[4].textContent,'2,300 rpm');
  assert.equal(node('pens').children[0].children[6].textContent,'Effort not logged');
  node('athlete').value='TrackMan:'+JSON.stringify(['','name','lee, jordan']);node('athlete').handlers.change();
  assert.equal(node('history').children[0].children[4].textContent,'—');
  node('metric').value='spin';node('metric').handlers.change();

  const submit=(_tier,_name,_body)=>{
    node('plan-tier').value=_tier;node('plan-name').value=_name;node('plan-body').value=_body;
    node('plan-form').handlers.submit({preventDefault(){}});
  };
  submit('High','Light A','10 easy throws\nCoach check-in');
  submit('High',' light   a ','ignored');
  assert.match(node('plan-status').textContent,/already exists/);
  submit('High','Light B','Alternate instructions');
  submit('High','Light C','Another option');
  submit('High','Light D','Do not save');
  assert.match(node('plan-status').textContent,/already has three/);
  assert.equal(JSON.parse(st.get(run('PLAN_KEY'))).length,3);
  const upload=node('plan-upload');
  await upload.handlers.change({target:{value:'',files:[{name:'wrong.pdf',size:4,text:async()=>''}]}});
  assert.match(node('plan-status').textContent,/Choose a .txt/);
  node('plan-name').value='';node('plan-body').value='';
  await upload.handlers.change({target:{value:'',files:[{name:'Regular.txt',size:19,text:async()=>'One line\r\nNext line'}]}});
  assert.equal(node('plan-name').value,'Regular');
  assert.equal(node('plan-body').value,'One line\nNext line');
  submit('No flag',node('plan-name').value,node('plan-body').value);
  node('sample').handlers.click();node('type').value='four-seam';node('type').handlers.change();
  const findRow=name=>node('review-roster').children.find(tr=>tr.children[0].textContent===name);
  const jordan=findRow('Jordan Lee');
  assert.match(jordan.children[2].textContent,/High/);
  assert.match(findRow('Casey Brooks').children[2].textContent,/Needs review/);
  assert.equal(findRow('Casey Brooks').children[3].children.length,0);
  const dropdown=jordan.children[3].children[0];
  assert.equal(dropdown.children.length,4);
  assert.equal(node('plan-preview').value,'');
  dropdown.value=dropdown.children[1].value;dropdown.handlers.change();
  assert.match(node('plan-preview').value,/SYNTHETIC SAMPLE ROSTER[\s\S]+To: Jordan Lee[\s\S]+Light A[\s\S]+Coach check-in/);
  assert.match(node('draft-count').textContent,/1 draft.+Nothing sent/);
  const high=node('plan-library').children[3];
  high.children[1].children[1].handlers.click();
  assert.equal(node('plan-name').value,'Light A');
  submit('High','Updated Light A','Revised plan');
  assert.equal(node('plan-preview').value,'');
  assert.match(node('plan-library').children[3].children[1].children[0].textContent,/Updated/);
  node('plan-library').children[3].children[2].children[2].handlers.click();
  assert.equal(JSON.parse(st.get(run('PLAN_KEY'))).length,3);
  run('plans=[];loadPlans()');
  assert.deepEqual(report('plans.map(p=>p.name)'),['Updated Light A','Light C','Regular']);
  const ambiguous=report("planReview([...base,...pack('2027-01-03',89,95,6,'a'),...pack('2027-01-03',89,95,6,'b')], new Map(), 'four-seam')[0]");
  assert.equal(ambiguous.reason,'Multiple sessions on latest date');
  const stale=report("planReview([...base,...pack('2027-01-03',89,95,6).map(p=>({...p,type:'Slider'}))], penStats(base,'four-seam'),'four-seam')[0]");
  assert.equal(stale.reason,'Selected pitch absent on latest date');
  assert.equal(stale.tier,null);
  node('type').value='';node('type').handlers.change();
  assert.match(findRow('Jordan Lee').children[2].textContent,/Select a named pitch type/);
  node('real').handlers.click();
  assert.equal(node('plan-preview').value,'');
  console.log('Passed coach plan tests: limits, uploads, edits, reload, per-player selection, synthetic preview, and review holds.');

  assert.equal(run("singleMailbox('player+baseball@example.test')"),'player+baseball@example.test');
  for(const bad of ['a@example.test,b@example.test','a@example.test?bcc=b@example.test','a\n@example.test','a@@example.test','a..b@example.test','a@-domain.test']){
    assert.equal(run('singleMailbox('+JSON.stringify(bad)+')'),null,bad);
  }
  const url=run('emailDraftLink("player+baseball@example.test","Line 1\\nLine 2? &bcc=none")');
  const parsedMail=new URL(url);
  assert.equal(parsedMail.protocol,'mailto:');
  assert.equal(parsedMail.pathname,'player%2Bbaseball@example.test');
  assert.deepEqual([...parsedMail.searchParams.keys()],['subject','body']);
  assert.equal(parsedMail.searchParams.get('body'),'Line 1\r\nLine 2? &bcc=none');
  assert.equal(run('emailDraftLink("player@example.test","x".repeat(2500))'),null);
  assert.match(node('email-intro').textContent,/Choose a plan/);
  assert.equal(node('email-drafts').children.length,0);
  console.log('Passed practice-plan email tests: single-recipient validation, safe message encoding, and long-draft fallback.');

  const identityCSV=[
    'PitchNo,Date,Pitcher,PitcherId,PitcherTeam,RelSpeed,SpinRate,TaggedPitchType,SessionId,effort_pct',
    '1,2027-02-10,"Morgan, Avery",00101,T1,91,2300,Four-Seam,game,90',
    '1,2027-02-10,"Morgan, Avery",00202,T2,85,2100,Four-Seam,game,90',
    '1,2027-02-10,"Morgan, Avery",,T1,88,2100,Four-Seam,game,90',
    '1,2027-02-11,"Morgan, A.",00101,T1,92,2350,Four-Seam,next,90',
    '1,2027-02-11,"Morgan, A.",00101,T1,92,2350,Four-Seam,next,90',
    '1,2027-02-12,"Different, Player",00101,T2,87,2150,Four-Seam,next,90'
  ].join('\n');
  run('const identityRows=parseFile('+JSON.stringify(identityCSV)+',"identities.csv").rows; const separated=merge([],identityRows);');
  assert.deepEqual(report('identityRows.slice(0,3).map(r=>r.source.id)'),['00101','00202','']);
  assert.equal(run('separated.count'),5);
  assert.equal(run('separated.duplicates'),1);
  assert.equal(run('separated.flags.length'),0);
  assert.deepEqual(report("stats(separated.rows,'four-seam').map(p=>p.days.map(d=>d.velo))"),[[91,92],[87],[85],[88]]);
  assert.deepEqual(report("Array.from(penStats(separated.rows,'four-seam').values()).map(s=>s.map(p=>p.velo))"),[[91,92],[85],[88],[87]]);
  const identities=report('Array.from(rosterIdentity(separated.rows).values())');
  assert.deepEqual(identities.map(i=>i.collision),[true,true,true,false]);
  assert.equal(identities[0].label,'Morgan, A. (T1 · ID 00101)');
  assert.equal(identities[1].label,'Morgan, Avery (T2 · ID 00202)');
  const reviewById=report("planReview(separated.rows,penStats(separated.rows,'four-seam'),'four-seam')");
  for(const row of reviewById.filter(p=>p.name.startsWith('Morgan'))){
    assert.equal(row.tier,null);
    assert.equal(row.reason,'Name matches multiple roster entries');
  }
  assert.equal(run("planReview([identityRows[2]],new Map(),'four-seam')[0].reason"),'TrackMan pitcher ID is missing');
  assert.equal(run("planReview([identityRows[0],identityRows[3]],new Map(),'four-seam').length"),1);
  run('realRows=[];showSample=false;render()');
  file.files=[{name:'identity.csv',size:identityCSV.length,text:async()=>identityCSV}];
  await file.handlers.change({target:file});
  assert.match(node('identity-notice').textContent,/3 roster entries need identity review/);
  assert.equal(node('roster').children.length,4);
  assert.equal(node('review-roster').children.filter(tr=>tr.children[2].textContent.includes('Name matches multiple roster entries')).length,3);
  assert.equal(node('email-drafts').children.length,0);
  console.log('Passed TrackMan identity tests: distinct IDs and teams, alternate spellings, missing IDs, deduplication, and coach review holds.');

  const nativeWithId='athlete,athlete_id,date,pitch,velocity,spin,pitch_type,session,effort_pct\nOne,P-01,2027-03-01,1,89,2300,Four-seam,pen,90';
  run('realRows=parseFile('+JSON.stringify(nativeWithId)+',"native.csv").rows;showSample=false;persist();render()');
  assert.equal(run('realRows[0].source.id'),'P-01');
  assert.equal(run('contactEligible(rosterIdentity(realRows).values().next().value)'),true);
  assert.equal(run("contactEligible(rosterIdentity([{...realRows[0],source:null}]).values().next().value)"),false);
  assert.equal(run("contactEligible(rosterIdentity([{...realRows[0],source:{kind:'trackman',id:'987',team:''}}]).values().next().value)"),false);
  node('contact-address').value='player@example.test';
  node('contact-form').handlers.submit({preventDefault(){}});
  assert.match(node('contact-status').textContent,/confirm/);
  node('contact-consent').checked=true;
  node('contact-form').handlers.submit({preventDefault(){}});
  assert.match(node('contact-status').textContent,/Saved on this browser/);
  const stored=JSON.parse(st.get(legacyKey));
  assert.equal(stored.contacts[0][1].email,'player@example.test');
  assert.equal(stored.rows[0].athlete,'One');
  assert.equal(run("matchedContact(rosterIdentity(realRows).values().next().value)?.email"),'player@example.test');
  assert.equal(run("matchedContact(rosterIdentity([{...realRows[0],athlete:'Different Name'}]).values().next().value)"),null);
  assert.equal(run("matchedContact(rosterIdentity([...realRows,{...realRows[0],source:{kind:'roster',id:'P-02'}}]).values().next().value)"),null);
  assert.equal(run("readContacts([['x',{email:'bad address',name:'One'}]]).size"),0);
  st.set(legacyKey,JSON.stringify({...stored,contacts:[]}));
  assert.equal(run("matchedContact(rosterIdentity(realRows).values().next().value)"),null);
  assert.equal(run("persist()"),false);
  st.set(legacyKey,JSON.stringify(stored));
  node('contact-list').children[0].children[1].handlers.click();
  assert.equal(JSON.parse(st.get(legacyKey)).contacts.length,0);
  console.log('Passed saved roster email tests: opt-in, stable ID, identity change, concurrent storage guard, and removal.');

  const cards=node('inbox-cards');
  node('sample').handlers.click();
  assert.equal(node('inbox-type').value,'four-seam','sample opens with a named pitch selected');
  node('inbox-type').value='';node('inbox-type').handlers.change();
  assert.match(node('inbox-status').textContent,/Choose a named pitch type/);
  node('inbox-type').value='four-seam';node('inbox-type').handlers.change();
  assert.equal(node('type').value,'four-seam');
  assert.equal(node('inbox-mode').textContent,'Synthetic sample');
  const results=report("inboxEntries(review,penStats(demoRows(),'four-seam'),'four-seam').map(x=>[x.player.name,x.state])");
  assert.deepEqual(results,[['Jordan Lee','flagged'],['Casey Brooks','ungraded'],['Alex Rivera','routine']]);
  assert.deepEqual(cards.children.map(x=>x.children[0].textContent),['Jordan Lee','Casey Brooks']);
  assert.match(cards.children[0].children[2].textContent,/similar-effort baseline/);
  assert.match(cards.children[1].children[2].textContent,/No plan suggested/);
  node('inbox-filter').value='all';node('inbox-filter').handlers.change();
  assert.equal(cards.children.length,3);
  const inboxPlan=cards.children[0].children.at(-1).children[0];
  assert.equal(inboxPlan.children.length>=2,true);
  inboxPlan.value=inboxPlan.children[1].value;inboxPlan.handlers.change();
  assert.match(node('inbox-drafts').textContent,/\(1\)/);
  assert.match(node('plan-preview').value,/Jordan Lee/);
  const tablePlan=node('review-roster').children.find(tr=>tr.children[0].textContent==='Jordan Lee').children[3].children[0];
  assert.equal(tablePlan.value,inboxPlan.value);
  tablePlan.value='';tablePlan.handlers.change();
  assert.equal(inboxPlan.value,'');
  assert.equal(node('plan-preview').value,'');
  node('inbox-filter').value='ungraded';node('inbox-filter').handlers.change();
  assert.deepEqual(cards.children.map(x=>x.children[0].textContent),['Casey Brooks']);
  const priorSaved=st.get(legacyKey);
  const priorCount=JSON.parse(priorSaved).rows.length;
  rosterLimit=priorSaved.length;
  const extra=nativeWithId.replace('2027-03-01','2027-03-02');
  file.files=[{name:'next.csv',size:extra.length,text:async()=>extra}];
  await file.handlers.change({target:file});
  assert.equal(run('realRows.length'),priorCount+1);
  assert.equal(st.get(legacyKey),priorSaved);
  assert.match(node('roster-save-status').textContent,/storage is full.*previous saved roster was not changed.*only in this tab/i);
  assert.equal(node('retry-roster-save').hidden,false);
  node('sample').handlers.click();
  assert.match(node('roster-save-status').textContent,/storage is full/i);
  node('real').handlers.click();
  rosterLimit=Infinity;
  node('retry-roster-save').handlers.click();
  assert.equal(JSON.parse(st.get(legacyKey)).rows.length,priorCount+1);
  assert.match(node('roster-save-status').textContent,/Saved in this browser: 2 usable pitches/);
  assert.equal(node('retry-roster-save').hidden,true);
  node('remember').checked=false;
  node('remember').handlers.change();
  assert.equal(st.has(legacyKey),false);
  assert.match(node('roster-save-status').textContent,/saving is off/i);
  console.log('Passed roster durability tests: quota failure keeps old snapshot, warning survives view changes, retry saves, and turning off Remember clears storage.');
  console.log('Passed Coach Inbox tests: named pitch scope, attention vs routine, reasons, and shared draft selections.');
  console.log('Passed TrackMan and native import tests covering batch and combined demo import, original trends, effort parsing, invalid input, read-only effort, legacy storage migration, all severity levels, minimum sample, matching and duplicate dates.');
})().catch(e=>{console.error(e);process.exit(1)});
