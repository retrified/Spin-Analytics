const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync('tracker.js','utf8');
const st=new Map(),nodes=new Map();
let rosterLimit=Infinity,confirmed=true;
const legacyKey=src.match(/KEY='([^']+)'/)[1];
st.set(legacyKey,JSON.stringify({rows:[],effortOverrides:{legacy:72}}));
function el(){return {value:'',textContent:'',handlers:{},children:[],append(...n){this.children.push(...n)},replaceChildren(...n){this.children=n;if(n[0]?.value!==undefined)this.value=n[0].value},setAttribute(){},removeAttribute(){},focus(){},addEventListener(k,v){this.handlers[k]=v}}}
function find(root,id){
  if(root.id===id)return root;
  for(const child of root.children??[]){
    const match=find(child,id);
    if(match)return match;
  }
}
const ui=id=>find(node('player-plan-choice'),id);
const assign=()=>node('player-plan-choice').children[0].handlers.submit({preventDefault(){}});
const node=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
const ctx=vm.createContext({Planning:require('./planning.js'),document:{getElementById:id=>ui(id)??node(id),createElement:el,createElementNS:el},confirm:()=>confirmed,localStorage:{getItem:k=>st.get(k)??null,setItem:(k,v)=>{if(k===legacyKey&&v.length>rosterLimit){const e=Error("Full");e.name="QuotaExceededError";throw e}st.set(k,v)},removeItem:k=>st.delete(k)}});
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
  node('type').value='four-seam';node('type').handlers.change();run("selectPitcher("+JSON.stringify('jordan lee')+")");
  node('remember').checked=true;node('remember').handlers.change();
  const cell=node('pens').children[0].children[3];
  assert.equal(cell.textContent,'93%');
  assert.equal(cell.children.length,0);
  assert.equal(node('pens').children[0].children[6].textContent,'Mild');
  assert.equal(Object.hasOwn(JSON.parse([...st.values()][0]),'effortOverrides'),false);

  // Malformed headers must not quietly pick the first value for a coaching decision.
  const diagnostic=(text,name='A__2027-01-05.csv')=>run('parseFile('+JSON.stringify(text)+','+JSON.stringify(name)+')');
  assert.throws(()=>diagnostic('pitch,velocity,spin,Effort Pct,effort_pct\n1,90,2200,90,70'),/Repeated "effort_pct"/);
  assert.throws(()=>diagnostic('pitch,velocity,spin,effort_pct,perceived_effort\n1,90,2200,90,70'),/More than one perceived-effort column/);
  assert.throws(()=>diagnostic('pitch,velocity,Velocity,spin\n1,90,86,2200'),/Repeated "velocity"/);
  assert.throws(()=>diagnostic('pitch,velocity,spin\n \n'),/No pitch records/);
  // Alternate spellings are just as ambiguous as identical headers.
  assert.throws(()=>diagnostic('pitch,velocity,velocity_mph,spin\n1,90,86,2200'),/More than one velocity column/);
  assert.throws(()=>diagnostic('pitch,velocity,spin,spin_rpm\n1,90,2200,1000'),/More than one spin rate column/);
  assert.throws(()=>diagnostic('athlete,pitcher,date,pitch,velocity,spin\nSam,Alex,2027-01-05,1,90,2200'),/More than one pitcher column/);
  assert.throws(()=>diagnostic('PitchNo,Pitcher,RelSpeed,PitcherId,pitcher_id,Date\n1,Fictional,90,001,002,2027-01-05','trackman.csv'),/More than one pitcher ID column/);
  assert.throws(()=>diagnostic('PitchNo,Pitcher,RelSpeed,PitcherId,athlete_id,Date\n1,Fictional,90,001,002,2027-01-05','trackman.csv'),/TrackMan file contains athlete_id/);
  assert.equal(diagnostic('pitch_number,velocity_mph,spin_rpm,session_id,effort_percent\n1,90,2200,pen,90').rows[0].velo,90);

  // Vendor columns unrelated to the tracker and the manual/automatic tag pair still import.
  assert.equal(diagnostic('pitch,velocity,spin,other,other\n1,90,2200,x,y').rows.length,1);
  assert.throws(()=>diagnostic('PitchNo,Pitcher,RelSpeed,PitcherID,PitcherId,Date\n1,Fictional,90,001,002,2027-01-05','trackman.csv'),/Repeated "pitcherid"/);
  const priorRoster=st.get(legacyKey);
  const malformed='pitch,velocity,spin,effort,effort_pct\n1,90,2200,90,70';
  file.files=[{name:'Ambiguous__2027-01-05.csv',size:malformed.length,text:async()=>malformed}];
  await file.handlers.change({target:file});
  assert.match(node('import').textContent,/Added 0 usable.+1 note/);
  assert.equal(node('issues').open,true,'import errors are immediately visible');
  assert.match(node('issueList').children[0].textContent,/More than one perceived-effort column/);
  assert.equal(st.get(legacyKey),priorRoster,'rejected file does not alter the saved roster');
  file.files=files;await file.handlers.change({target:file});assert.match(node('import').textContent,/Added 0 usable.+220 identical/);

  const demo=fs.readdirSync('demo')[0];
  const raw=fs.readFileSync('demo/'+demo,'utf8');
  file.files=[{name:demo,size:raw.length,text:async()=>raw}];await file.handlers.change({target:file});
  assert.match(node('import').textContent,/Added 2200 usable.+0 note/);
  run("selectPitcher("+JSON.stringify('jack holloway')+")");
  assert.deepEqual(node('pens').children[0].children.slice(2).map(c=>c.textContent),['88.5 mph','94%','91.1 mph (3 dates)','-2.6 mph','High']);
  run("selectPitcher("+JSON.stringify('tyler brooks')+")");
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
  run("selectPitcher("+JSON.stringify('TrackMan:'+JSON.stringify(['','name','rivera, alex']))+")");
  assert.equal(node('history').children[0].children[4].textContent,'2,300 rpm');
  assert.equal(node('pens').children[0].children[6].textContent,'Effort not logged');
  run("selectPitcher("+JSON.stringify('TrackMan:'+JSON.stringify(['','name','lee, jordan']))+")");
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
  run("selectPitcher('casey brooks')");
  assert.match(node('player-review-status').textContent,/Needs review/);
  assert.equal(node('player-plan-choice').children.length,0);
  run("selectPitcher('jordan lee')");
  assert.match(node('player-review-status').textContent,/High/);
  const axisLabels=()=>node('chart').children.map(el=>el.textContent).filter(Boolean).slice(3);
  assert.deepEqual(axisLabels(),['Jan 5','Jan 12','Jan 19','Jan 26']);
  run("plot([{date:'2026-12-31',velo:91},{date:'2027-01-03',velo:92}],'velo')");
  assert.deepEqual(axisLabels(),['2026-12-31','2027-01-03']);
  run("plot(chartDays,$('metric').value)");
  const dropdown=ui('player-plan');
  assert.equal(dropdown.children[0].children.length,3);
  assert.equal(dropdown.children[0].label,'Matching plans');
  assert.equal(node('email-drafts').children.length,0);
  dropdown.value=dropdown.children[0].children[0].value;dropdown.handlers.change();
  assert.equal(ui('assignment-body').value,'10 easy throws\nCoach check-in');
  const unchanged=st.get(legacyKey);
  ui('private-note').value='staff eyes only';
  assign();
  assert.equal(st.get(legacyKey),unchanged);
  const sample=node('email-drafts').children[0];
  assert.match(sample.children[0].textContent,/Sample preview · sending disabled/);
  assert.match(sample.children[1].textContent,/Jordan Lee[\s\S]+Light A[\s\S]+Coach check-in/);
  assert.doesNotMatch(sample.children[1].textContent,/staff eyes only|High|Falling/);
  const high=node('plan-library').children[3];
  high.children[1].children[1].handlers.click();
  assert.equal(node('plan-name').value,'Light A');
  submit('High','Updated Light A','Revised plan');
  assert.match(node('email-drafts').children[0].children[1].textContent,/Light A[\s\S]+Coach check-in/,'editing a template does not rewrite assigned instructions');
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
  assert.match(node('player-review-reason').textContent,/Select a named pitch type/);
  node('real').handlers.click();
  assert.equal(node('email-drafts').children.length,0);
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
  assert.equal(node('inbox-cards').children.length,4);
  assert.equal(run("review.filter(p=>p.reason==='Name matches multiple roster entries').length"),3);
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
  assert.equal(node('type').value,'four-seam','sample opens with a pitch selected');
  assert.equal(node('workspace-state').hidden,false);
  const results=report("inboxEntries(review,penStats(demoRows(),'four-seam'),'four-seam').map(x=>[x.player.name,x.state])");
  assert.deepEqual(results,[['Jordan Lee','flagged'],['Casey Brooks','ungraded'],['Alex Rivera','routine']]);
  assert.deepEqual(cards.children.map(row=>row.children[0].children[0].textContent),['Jordan Lee','Casey Brooks','Alex Rivera']);
  node('trend-filter').value='Falling';node('trend-filter').handlers.change();
  assert.equal(cards.children.length,1);
  assert.equal(cards.children[0].children[0].children[0].textContent,'Jordan Lee');
  cards.children[0].handlers.click({});
  assert.equal(node('next-player').hidden,true);
  node('clear-filter').handlers.click();
  assert.equal(node('next-player').hidden,false);
  assert.equal(node('heading-pitchers').textContent,'Jordan Lee');
  assert.match(node('player-review-reason').textContent,/baseline/);
  const picker=ui('player-plan');
  picker.value=picker.children[0].children[1].value;picker.handlers.change();
  assert.equal(ui('assignment-body').value,'Another option');
  confirmed=false;
  node('next-player').handlers.click();
  assert.equal(node('heading-pitchers').textContent,'Jordan Lee');
  node('type').value='';node('type').handlers.change();
  assert.equal(node('type').value,'four-seam');
  assert.equal(ui('assignment-body').value,'Another option');
  confirmed=true;
  assert.equal(node('email-drafts').children.length,0);
  cards.children[1].handlers.click({});
  assert.equal(node('heading-pitchers').textContent,'Casey Brooks');
  assert.equal(node('player-plan-choice').children.length,0);
  assert.equal(node('email-drafts').children.length,0);
  cards.children[0].handlers.click({});
  assert.equal(ui('assignment-body').value,'Revised plan','switching pitchers discards the previous draft');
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
  // Verified TrackMan corrections must not silently leave a false High or replace the roster.
  const correctionHeader=effortHeader;
  const originalLast=trackPen('2027-01-22',Array(6).fill(88),Array(6).fill(90));
  const updatedCSV=[correctionHeader,...latestClean].join('\n');
  const originalCSV=[correctionHeader,...priorOne,...priorTwo,...originalLast].join('\n');
  const twoVersions=[...latestClean,latestClean[0].replace(',91,',',92,')];
  const setCorrection=async text=>node('correction-file').handlers.change({target:{files:[{name:'verified.csv',size:text.length,text:async()=>text}]}});
  run('realRows=parseFile('+JSON.stringify(originalCSV)+',"original.csv").rows;showSample=false;');
  node('remember').checked=true;
  run("savedContacts=new Map([[athleteKey(realRows[0]),{name:realRows[0].athlete,email:'pitcher@example.test'}]]);persist();render('four-seam')");
  const beforeCorrection=st.get(legacyKey);
  assert.match(node('inbox-cards').children[0].children[2].children[0].textContent,/High/);
  // Normal import keeps originals, with a review note.
  file.files=[{name:'verified.csv',size:updatedCSV.length,text:async()=>updatedCSV}];
  await file.handlers.change({target:file});
  assert.match(node('issueList').children[0].textContent,/Original kept/);
  assert.equal(st.get(legacyKey),beforeCorrection);
  for(const [invalid,error] of [
    [[correctionHeader,...twoVersions].join('\n'),/repeats/],
    [updatedCSV.replaceAll(',00101,',',00999,'),/did not match/],
    [updatedCSV.replaceAll(',pen,',',,'),/explicit session/],
    [updatedCSV.replaceAll(',TEST,',',,'),/PitcherTeam/],
  ]){
    await setCorrection(invalid);
    assert.equal(node('correction-preview').hidden,true);
    assert.match(node('correction-status').textContent,error);
    assert.equal(st.get(legacyKey),beforeCorrection);
  }
  const metricOnly=updatedCSV.replaceAll(',pen,90,',',pen,,');
  await setCorrection(metricOnly);
  assert.equal(node('correction-preview').hidden,false);
  assert.equal(node('correction-rows').children.length,6);
  assert.equal(node('correction-rows').children[0].children[3].textContent,'88.0 mph → 91.0 mph');
  assert.equal(st.get(legacyKey),beforeCorrection);
  confirmed=false;node('correction-apply').handlers.click();confirmed=true;
  assert.equal(st.get(legacyKey),beforeCorrection);
  rosterLimit=1;node('correction-apply').handlers.click();rosterLimit=Infinity;
  assert.equal(st.get(legacyKey),beforeCorrection);
  assert.match(node('correction-status').textContent,/could not be saved/);
  node('correction-apply').handlers.click();
  const corrected=JSON.parse(st.get(legacyKey)), original=JSON.parse(beforeCorrection);
  assert.equal(corrected.rows.length,22);
  assert.deepEqual(corrected.contacts,original.contacts);
  assert.deepEqual(corrected.rows.slice(0,16),original.rows.slice(0,16));
  assert.ok(corrected.rows.slice(16).every(p=>p.velo===91&&p.effort===90));
  assert.match(node('inbox-cards').children[0].children[2].children[0].textContent,/No drop flagged/);
  await setCorrection(metricOnly);
  assert.match(node('correction-status').textContent,/already current/);
  const Planning=require('./planning.js');
  const trend=(...values)=>Planning.direction(values.map(velo=>({velo})));
  assert.equal(trend(90,90.25,90.5),'Rising');
  assert.equal(trend(90,89.75,89.50),'Falling');
  assert.equal(trend(90,89.51,90),'Steady');
  assert.equal(trend(90,90,88),'Mixed');
  assert.equal(trend(91,92,91.5),'Mixed');
  assert.equal(trend(90,92),null);
  assert.equal(trend(92,90,91,92),'Rising');
  run("const twoPens=[...base,...pack('2027-01-03',88,90,5,'AM'),...pack('2027-01-03',96,90,5,'PM'),...pack('2027-01-04',90,90)]");
  assert.deepEqual(report("penStats(twoPens,'four-seam').get('one').at(-1).points.map(p=>p.date)"),['2027-01-01','2027-01-02','2027-01-04']);
  assert.equal(run("penStats(twoPens,'four-seam').get('one').at(-1).baseline"),92);
  // Save a player-specific variant. A failed save or declined replacement must leave the original intact.
  const act=(id,value,event='input')=>{const input=ui(id);input.value=value;input.handlers[event]()};
  const clickButton=(root,label)=>{
    function button(el){return el.textContent===label?el:el.children?.map(button).find(Boolean)}
    button(node(root)).handlers.click();
  };
  node('plan-trend').value='Mixed';
  submit('No flag','Review session','Template text');
  assert.equal(ui('coach-read').value,'Steady');
  assert.equal(ui('assignment-body').value,'One line\nNext line');
  act('coach-read','Mixed','change');
  assert.equal(ui('assignment-body').value,'Template text');
  act('assignment-body','Individual instructions.');
  act('private-note','Ask about pitch 4');
  act('practice-date','2027-01-23');
  act('coach-read','Falling','change');
  assert.equal(ui('assignment-body').value,'Individual instructions.');
  assert.equal(run('review[0].pen.trend'),'Steady');
  assert.equal(run('review[0].tier'),'No flag');
  const beforeAssign=st.get(legacyKey);
  rosterLimit=1;assign();rosterLimit=Infinity;
  assert.equal(st.get(legacyKey),beforeAssign);
  assert.equal(run('assignments.length'),0);
  assert.equal(ui('private-note').value,'Ask about pitch 4');
  assert.match(node('assignment-feedback').textContent,/Couldn’t save/);
  assign();
  // The coach can save or update a verified address from the assigned plan without leaving it.
  const emailField=()=>find(node('email-drafts'),'email-address');
  const emailConsent=()=>find(node('email-drafts'),'email-confirm');
  const saveAddress=()=>find(node('email-drafts'),'email-save-contact');
  const contactFeedback=()=>find(node('email-drafts'),'email-contact-feedback');
  const typeAddress=value=>{emailField().value=value;emailField().handlers.input()};
  const optIn=()=>{emailConsent().checked=true;emailConsent().handlers.change()};
  assert.equal(saveAddress().hidden,true,'a saved matching address does not show another action');
  typeAddress('new@example.test');
  assert.equal(saveAddress().disabled,true);
  optIn();
  const priorContact=st.get(legacyKey);
  confirmed=false;saveAddress().handlers.click();confirmed=true;
  assert.equal(st.get(legacyKey),priorContact);
  rosterLimit=1;saveAddress().handlers.click();rosterLimit=Infinity;
  assert.equal(st.get(legacyKey),priorContact);
  assert.match(contactFeedback().textContent,/wasn’t saved/);
  st.set(legacyKey,priorContact+' ');
  saveAddress().handlers.click();
  assert.equal(st.get(legacyKey),priorContact+' ');
  st.set(legacyKey,priorContact);
  saveAddress().handlers.click();
  assert.equal(JSON.parse(st.get(legacyKey)).contacts[0][1].email,'new@example.test');
  assert.equal(emailConsent().checked,false,'saving is not sending consent');
  assert.equal(saveAddress().hidden,true);
  assert.match(contactFeedback().textContent,/Email saved locally/);
  assert.equal(run("matchedContact(review[0].identity).email"),'new@example.test');
  // Restore the original fixture address; a re-render should prefill it but require consent.
  typeAddress('pitcher@example.test');optIn();saveAddress().handlers.click();
  run('render()');
  assert.equal(emailField().value,'pitcher@example.test');
  assert.equal(emailConsent().checked,false);
  const afterAssign=st.get(legacyKey);
  const assigned=JSON.parse(afterAssign).assignments[0];
  assert.equal(assigned.note,'Ask about pitch 4');
  assert.equal(assigned.read,'Falling');
  assert.equal(assigned.body,'Individual instructions.');
  assert.equal(assigned.points.length,3);
  assert.equal(run('review[0].status'),'assigned');
  const draft=()=>find(node('email-drafts'),'email-text')?.value;
  assert.match(draft(),/Review session[\s\S]+2027-01-23[\s\S]+Individual instructions/);
  assert.doesNotMatch(draft(),/pitch 4|Mixed|Falling|Steady/);
  assert.equal(find(node('email-drafts'),'email-address').value,'pitcher@example.test');
  node('filter-open').handlers.click();
  assert.equal(cards.children.length,0);
  node('filter-assigned').handlers.click();
  assert.equal(cards.children.length,1);
  node('staff-search').value='No player';node('staff-search').handlers.input();
  assert.equal(cards.children.length,0);
  node('clear-filter').handlers.click();
  assert.equal(cards.children.length,1);
  // Load the actual serialized data into a fresh runtime.
  const freshNodes=new Map();
  const freshNode=id=>{if(!freshNodes.has(id))freshNodes.set(id,el());return freshNodes.get(id)};
  const reload=vm.createContext({document:{getElementById:freshNode,createElement:el,createElementNS:el},localStorage:ctx.localStorage,confirm:()=>true});
  vm.runInContext(fs.readFileSync('planning.js','utf8'),reload);
  vm.runInContext(src,reload);
  assert.equal(vm.runInContext('review[0].assigned?.note',reload),'Ask about pitch 4');
  assert.equal(vm.runInContext("plans.find(p=>p.trend==='Mixed').name",reload),'Review session');
  run('render()');
  clickButton('assigned-plan','Edit plan');
  act('assignment-body','New version');
  confirmed=false;assign();confirmed=true;
  assert.equal(st.get(legacyKey),afterAssign);
  rosterLimit=1;assign();rosterLimit=Infinity;
  assert.equal(st.get(legacyKey),afterAssign);
  assert.equal(run('review[0].assigned.body'),'Individual instructions.');
  assign();
  assert.equal(run('assignments.length'),1);
  assert.match(draft(),/New version/);
  assert.equal(find(node('email-drafts'),'email-confirm').checked,false);
  const withEdit=st.get(legacyKey);
  st.set(legacyKey,withEdit+' ');
  clickButton('assigned-plan','Remove');
  assert.equal(run('assignments.length'),1);
  assert.equal(st.get(legacyKey),withEdit+' ');
  st.set(legacyKey,withEdit);
  run("persist();render()");
  // Add sliders to the existing outing. The assigned fastball plan must be the only one.
  run("realRows=[...realRows,...realRows.map(p=>({...p,type:'Slider',pitch:p.pitch+20,velo:p.velo-10}))];clearDraft();persist();render('slider')");
  assert.equal(run('review[0].status'),'assigned');
  assert.equal(draft(),undefined);
  assert.equal(ui('player-plan'),undefined);
  clickButton('assigned-plan','Replace using Slider');
  act('player-plan','custom','change');
  act('assignment-name','Slider work');
  act('assignment-body','Target review');
  assign();
  assert.equal(run('assignments.length'),1);
  assert.equal(run('assignments[0].pitch'),'Slider');
  run("render('four-seam')");
  assert.equal(run('review[0].assigned.name'),'Slider work');
  assert.equal(draft(),undefined);
  clickButton('assigned-plan','View Slider plan');
  assert.match(draft(),/Target review/);
  // A velocity correction to a baseline date invalidates the old comparison, even if its tier stays the same.
  run("realRows=realRows.map((p,i)=>i===22?{...p,velo:90}:p);persist();clearDraft();render()");
  assert.equal(run('review[0].status'),'review');
  assert.equal(run('review[0].history.length'),1);
  assert.equal(draft(),undefined);
  assign();
  assert.equal(run('assignments.length'),1);
  assert.equal(run('review[0].status'),'assigned');
  run("realRows.push(...realRows.filter(p=>p.date==='2027-01-22').map(p=>({...p,date:'2027-01-29'})));clearDraft();persist();render()");
  assert.equal(run('review[0].status'),'open');
  assert.equal(run('review[0].history.length'),1);
  assert.equal(draft(),undefined);
  assert.match(node('past-plans').children[0].children[2].textContent,/Next comparable outing.*2027-01-29/);
  const prior=report('review[0].history[0]');
  const sessions=report('review[0].sessionsForPitch');
  const compare=(a,list=sessions,type='slider')=>Planning.followUp(a,list,type);
  assert.equal(compare(prior).delta,0);
  assert.equal(compare({...prior,practice:'2027-02-01'}),null);
  assert.equal(compare(prior,sessions,'four-seam'),null);
  assert.equal(compare(prior,[...sessions,sessions.at(-1)]),null);
  assert.equal(compare(prior,[...sessions.slice(0,-1),{...sessions.at(-1),effort:79}]),null);
  assert.equal(compare(prior,[...sessions.slice(0,-1),{...sessions.at(-1),effort:null}]),null);
  assert.equal(compare(prior,[...sessions.slice(0,-1),{...sessions.at(-1),n:4}]),null);
  assert.equal(compare({...prior,points:prior.points.map(p=>({...p,n:6}))}),null);
  assign();
  assert.equal(run('assignments.length'),2);
  clickButton('assigned-plan','Remove');
  assert.equal(run('assignments.length'),1);
  assert.equal(run('review[0].status'),'open');
  node('clear').handlers.click();
  assert.equal(JSON.parse(st.get(legacyKey)).assignments.length,0);
  assert.equal(run('assignments.length'),0);
  assert.equal(run('realRows.length'),0);
  // A synthetic falling raw history must remain ungraded after a manual plan.
  const manualPens=['2027-02-01','2027-02-08','2027-02-15'].flatMap((d,i)=>trackPen(d,Array(6).fill(91-i),[]));
  const importManual=async rows=>{
    const csv=[effortHeader,...rows].join('\n');
    file.files=[{name:'manual.csv',size:csv.length,text:async()=>csv}];
    await file.handlers.change({target:file});
    run("selectPitcher(athleteKey(realRows[0]))");
  };
  await importManual(manualPens);
  assert.equal(run('review[0].reason'),'Effort not logged');
  assert.equal(run('review[0].pen.velo'),89);
  assert.equal(ui('assign-plan'),undefined);
  clickButton('assignment-context','Create manual plan');
  assert.equal(ui('assignment-name').value,'');
  assert.equal(ui('assignment-body').value,'');
  assert.equal(ui('coach-read'),undefined);
  act('assignment-name','Coach check-in');
  act('assignment-body','Meet me at the field.');
  act('private-note','Staff only note');
  assign();
  assert.equal(run('review[0].tier'),null);
  assert.equal(run('review[0].pen.trend'),undefined);
  const manualSaved=JSON.parse(st.get(legacyKey)).assignments[0];
  assert.equal(manualSaved.read,null);
  assert.equal(manualSaved.manualSession,'pen');
  assert.deepEqual(manualSaved.points,[]);
  assert.match(node('player-review-status').textContent,/Needs review/);
  assert.equal(find(node('email-drafts'),'email-confirm').checked,false);
  assert.doesNotMatch(draft(),/Staff only note|Coach observation|No measured trend/);
  const backup=require('./desktop/backup.cjs');
  const manualBackup=backup.snapshot((op,key)=>key===legacyKey?st.get(key):null);
  const restoredManual=backup.parse(JSON.stringify(manualBackup)).roster;
  assert.deepEqual(restoredManual.assignments,[manualSaved]);
  assert.ok(restoredManual.rows.every(r=>r.effort===null));
  assert.throws(()=>Planning.validate({...manualSaved,read:'Falling'}));
  assert.throws(()=>Planning.validate({...manualSaved,manualSession:undefined}));
  const manualNodes=new Map();
  const manualReload=vm.createContext({Planning,document:{getElementById:id=>{
    if(!manualNodes.has(id))manualNodes.set(id,el());
    return manualNodes.get(id)
  },createElement:el,createElementNS:el},localStorage:ctx.localStorage,confirm:()=>true});
  vm.runInContext(src,manualReload);
  assert.equal(vm.runInContext('review[0].assigned?.name',manualReload),'Coach check-in');
  await importManual([manualPens.at(-1).replace(',pen,',',second,')]);
  assert.equal(run('review[0].reason'),'Multiple sessions on latest date');
  assert.equal(run('review[0].assigned'),undefined);
  assert.equal(draft(),undefined);
  node('clear').handlers.click();
  await importManual(manualPens.map(row=>row.replace(',00101,',',,')));
  assert.equal(run('review[0].reason'),'TrackMan pitcher ID is missing');
  assert.equal(node('assignment-context').children.some(c=>c.textContent==='Create manual plan'),false);
  // Different setups are explicit coach decisions, never inferred from speeds or labels.
  node('clear').handlers.click();
  const catcherOne=trackPen('2027-03-01',Array(6).fill(91),Array(6).fill(90));
  const catcherTwo=trackPen('2027-03-08',Array(6).fill(90),Array(6).fill(90));
  const net=trackPen('2027-03-15',Array(6).fill(86),Array(6).fill(90)).map(r=>r.replace(',pen,',',net,'));
  const other=net.map(r=>r.replace('Synthetic Pitcher','Other Pitcher').replace(',00101,',',00202,'));
  // Use exact source name from trackPen so names stay distinct.
  const otherRows=other.map(r=>r.split(',').map((v,i)=>i===2?'Other Pitcher':v).join(','));
  await importManual([...catcherOne,...catcherTwo,...net,...otherRows]);
  assert.equal(run("review.find(p=>p.key===activePitcher).tier"),'High');
  assign();
  assert.ok(run("review.find(p=>p.key===activePitcher).assigned"));
  confirmed=false;
  clickButton('outing-comparison-control','Exclude from comparisons');
  confirmed=true;
  assert.equal(run("review.find(p=>p.key===activePitcher).tier"),'High');
  rosterLimit=1;
  clickButton('outing-comparison-control','Exclude from comparisons');
  rosterLimit=Infinity;
  assert.equal(run("review.find(p=>p.key===activePitcher).tier"),'High');
  clickButton('outing-comparison-control','Exclude from comparisons');
  assert.equal(run("review.find(p=>p.key===activePitcher).reason"),'Excluded from comparisons');
  assert.equal(run("review.find(p=>p.key===activePitcher).assigned"),undefined);
  assert.equal(run("realRows.filter(r=>r.comparisonExcluded).length"),6);
  assert.equal(run("review.find(p=>p.key===activePitcher).pen.velo"),86);
  assert.equal(draft(),undefined);
  const excludedBackup=backup.snapshot((op,key)=>key===legacyKey?st.get(key):null);
  assert.equal(excludedBackup.version,3);
  assert.equal(backup.parse(JSON.stringify(excludedBackup)).roster.rows.filter(r=>r.comparisonExcluded).length,6);
  assert.throws(()=>backup.parse(JSON.stringify({...excludedBackup,version:2})),/version 3/);
  clickButton('outing-comparison-control','Include in comparisons');
  assert.equal(run("review.find(p=>p.key===activePitcher).tier"),'High');
  clickButton('outing-comparison-control','Exclude from comparisons');
  // A correction and an appended pitch preserve the coach's choice.
  await setCorrection([effortHeader,...net.map(r=>r.replace(',86,',',87,'))].join('\n'));
  node('correction-apply').handlers.click();
  assert.equal(run("realRows.filter(r=>r.comparisonExcluded&&r.velo===87).length"),6);
  await importManual([net[0].replace(/^1,/,'7,')]);
  assert.equal(run("realRows.filter(r=>r.comparisonExcluded).length"),7);
  assert.equal(run("review.find(p=>p.key===activePitcher).reason"),'Excluded from comparisons');
  clickButton('assignment-context','Create manual plan');
  act('assignment-name','Coach-design session');
  act('assignment-body','Review pitch shape together.');
  assign();
  assert.equal(run("review.find(p=>p.key===activePitcher).assigned.read"),null);
  await importManual(trackPen('2027-03-22',Array(6).fill(90),Array(6).fill(90)));
  assert.equal(run("review.find(p=>p.key===activePitcher).pen.baseline"),90.5);
  assert.equal(run("review.find(p=>p.key===activePitcher).tier"),'Mild');
  assert.deepEqual(report("review.find(p=>p.key===activePitcher).pen.points.map(p=>p.date)"),['2027-03-01','2027-03-08','2027-03-22']);
  assert.equal(run("realRows.filter(r=>r.comparisonExcluded&&r.source.id==='00202').length"),0);
  // The first excluded follow-up must be skipped, even with valid logged effort.
  assert.equal(compare(prior,[...sessions.slice(0,-1),{...sessions.at(-1),excluded:true}]),null);
  // Reject one malformed file in a batch without dropping the other coach export.
  const validNative='athlete,date,pitch,velocity,spin,pitch_type,session,effort_pct,athlete_id\nImport Pilot,2027-04-01,1,90,2250,Four-seam,pen,90,PILOT-1';
  const beforeMixed=run('realRows.length');
  file.files=[
    {name:'bad.csv',size:malformed.length,text:async()=>malformed},
    {name:'valid.csv',size:validNative.length,text:async()=>validNative}
  ];
  await file.handlers.change({target:file});
  assert.match(node('import').textContent,/Added 1 usable.+2 file.+1 note/);
  assert.equal(run('realRows.length'),beforeMixed+1);
  assert.equal(run("realRows.at(-1).athlete"),'Import Pilot');
  assert.equal(node('issues').open,true);
  await setCorrection(validNative.replace('effort_pct,athlete_id','effort_pct,athlete_id,effort').replace('PILOT-1','PILOT-1,70'));
  assert.equal(node('correction-preview').hidden,true);
  assert.match(node('correction-status').textContent,/More than one perceived-effort column/);
  console.log('Passed import diagnostics: repeated fields, ambiguous effort, empty files, valid mixed batch, and unsafe correction hold.');
  console.log('Passed session exclusions: raw history, independent plans, correction, append, backup and baseline isolation.');
  console.log('Passed manual plan tests: no measured trend, consent off, local restore, backup, and identity/session holds.');
  console.log('Passed assignment tests: trend thresholds, baseline ambiguity, template matching, edits, privacy, reload, filters, failures, cross-pitch replacement, corrections, history and removal.');
  console.log('Passed correction review: TrackMan false flag cleared, original pitches and contacts preserved, unsafe matches held.');
  console.log('Passed roster durability tests: quota failure keeps old snapshot, warning survives view changes, retry saves, and turning off Remember clears storage.');
  console.log('Passed staff review tests: ranked pitchers, inline plan previews, and draft isolation.');
  console.log('Passed TrackMan and native import tests covering batch and combined demo import, original trends, effort parsing, invalid input, read-only effort, legacy storage migration, all severity levels, minimum sample, matching and duplicate dates.');
})().catch(e=>{console.error(e);process.exit(1)});
