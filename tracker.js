const KEY='spin-analytics-pitcher-tracker-v2';
const ROSTER_SCHEMA=3;
const HEADER='athlete,date,pitch,velocity,spin,pitch_type,session,effort_pct';
const UNTAGGED='__untagged__';
const SAMPLE=[
['Alex Rivera','2027-01-05',[[88,2180],[89,2240],[90,2280]]],['Alex Rivera','2027-01-12',[[89,2240],[90,2290],[91,2330]]],['Alex Rivera','2027-01-19',[[90,2290],[91,2340],[92,2390]]],
['Jordan Lee','2027-01-05',[[91,2340],[92,2350],[93,2360]]],['Jordan Lee','2027-01-12',[[90,2310],[91,2340],[92,2360]]],['Jordan Lee','2027-01-19',[[89.5,2300],[90.5,2330],[91.5,2360]]],
['Casey Brooks','2027-01-19',[[87,2150],[88,2190],[89,2220]]]
];
function norm(x){return x.trim().replace(/\s+/g,' ').toLowerCase()}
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
  const idx=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,col(...names)]));
  if(idx.pitch<0||idx.velocity<0||idx.spin<0&&!trackman)throw Error('Missing a pitch, velocity or spin column. For TrackMan, use a pitch-by-pitch CSV with PitchNo, Pitcher and RelSpeed.');
  const fallbackDate=trackman&&col('localdatetime','utcdate')>=0;
  const f=name.match(/^(.+?)__(\d{4}-\d{2}-\d{2})\.csv$/i);
  if((idx.athlete<0||(idx.date<0&&!fallbackDate))&&!f)throw Error('Include athlete and date columns, or use Athlete Name__YYYY-MM-DD.csv.');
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
const athleteKey=r=>r.source?.kind==='trackman'?
  'TrackMan:'+JSON.stringify([norm(r.source.team),r.source.id?'id':'name',r.source.id||norm(r.athlete)]):
  r.source?.kind==='roster'?'Roster:'+JSON.stringify(r.source.id):norm(r.athlete);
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
  return {rows:[...map.values()],count,duplicates,flags};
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
    const k=penKey(r), s=groups.get(k)??{key:k,athlete:athleteKey(r),date:r.date,session:r.session,n:0,velo:0,efforts:new Set(),missingEffort:0};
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
      if(!type){no('Select one pitch type');continue}
      if(s.conflict){no('Conflicting effort entries');continue}
      if(s.partial){no('Effort missing on some pitches');continue}
      if(s.effort==null){no('Effort not logged');continue}
      if(s.n<5){no('Fewer than 5 usable pitches');continue}
      const matching=new Map();
      for(const earlier of sessions.slice(0,i).reverse()){
        if(earlier.date>=s.date||matching.has(earlier.date)||earlier.n<5||earlier.effort==null||Math.abs(earlier.effort-s.effort)>10)continue;
        matching.set(earlier.date,earlier);
        if(matching.size===3)break;
      }
      const values=[...matching.values()].map(x=>x.velo).sort((a,b)=>a-b);
      if(values.length<2){no('Need 2 similar-effort dates');continue}
      const m=Math.floor(values.length/2);
      s.baseline=values.length%2?values[m]:(values[m-1]+values[m])/2;
      s.baselineCount=values.length;
      s.delta=s.velo-s.baseline;
      const drop=-s.delta,t=1e-9;
      [s.flag,s.level]=drop>=2-t?['High','high']:drop>=1-t?['Notable','notable']:drop>=.5-t?['Mild','warn']:['No flag','up'];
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
let savedSnapshot=null,savedRows=null,savedContacts=new Map(),saveFailure=null;
try{
  const saved=storage.getItem(KEY);
  if(saved){
    const v=JSON.parse(saved);
    const rows=Array.isArray(v)?v:v.rows;
    if(!Array.isArray(rows))throw Error('Invalid saved roster.');
    savedSnapshot=saved;realRows=rows;savedRows=rows;$('remember').checked=true;
    legacyRoster=realRows.length>0&&(v.rosterSchema!==ROSTER_SCHEMA||v.legacyRoster===true);
    savedContacts=readContacts(v.contacts);
    message='Saved roster loaded. '+realRows.length+' usable pitches.';
  }
}catch{saveFailure='load'}
function snapshotCurrent(){
  try{return storage.getItem(KEY)===savedSnapshot}catch{return false}
}
function persist(contacts=savedContacts){
  try{
    if(storage.getItem(KEY)!==savedSnapshot){saveFailure='changed';renderSaveState();return false}
    if($('remember').checked){
      const next=JSON.stringify({rosterSchema:ROSTER_SCHEMA,legacyRoster,rows:realRows,contacts:[...contacts]});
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
  $('roster-save-status').className=saveFailure?'warn':'muted';
  $('retry-roster-save').hidden=!(keep&&dirty&&['quota','unavailable'].includes(saveFailure));
  $('retry-roster-save').disabled=pending;
}
function create(tag,text='',cls=''){const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el}
function opts(id,items){const select=$(id),was=select.value;select.replaceChildren(...items.map(([v,t])=>{const o=create('option',t);o.value=v;return o}));if(items.some(x=>x[0]===was))select.value=was}
const mph=v=>v==null?'—':v.toFixed(1)+' mph', rpm=v=>v==null?'—':Math.round(v).toLocaleString('en-US')+' rpm';
const signed=(v,fmt)=>v==null?'—':(v>0?'+':'')+fmt(v);
function tableRow(row,cells){for(const x of cells)row.append(Array.isArray(x)?create('td',x[0],x[1]):create('td',String(x)))}
function plot(allDays,metric){
  const days=allDays.filter(d=>Number.isFinite(d[metric]));
  const svg=$('chart');svg.replaceChildren();svg.hidden=!days.length;if(!days.length)return;
  svg.setAttribute('aria-label',(metric==='velo'?'Average velocity':'Average spin')+' by date; values are also in the table.');
  const stamp=d=>Date.parse(d.date), base=stamp(days[0]), span=stamp(days.at(-1))-base, vals=days.map(d=>d[metric]), lo=Math.min(...vals),hi=Math.max(...vals);
  const pad=metric==='velo'?Math.max(1,(hi-lo)*.22):Math.max(50,(hi-lo)*.22), bottom=lo-pad,top=hi+pad;
  const x=d=>span?76+(stamp(d)-base)*499/span:326;
  const y=v=>139-(v-bottom)*116/(top-bottom);
  function node(tag,attrs,txt){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);if(txt)n.textContent=txt;svg.append(n);return n}
  for(const v of [bottom,(bottom+top)/2,top]){
    node('line',{x1:76,x2:575,y1:y(v),y2:y(v),stroke:'var(--chart-line)','stroke-opacity':'.55'});
    node('text',{x:69,y:y(v)+4,'text-anchor':'end',fill:'var(--muted)','font-size':12},metric==='velo'?v.toFixed(1):Math.round(v).toLocaleString('en-US'));
  }
  let segment=[];
  const drawSegment=()=>{if(segment.length>1)node('polyline',{points:segment.join(' '),fill:'none',stroke:'currentColor','stroke-width':3,'stroke-linejoin':'round'});segment=[]};
  for(const d of allDays){if(Number.isFinite(d[metric]))segment.push(x(d)+','+y(d[metric]));else drawSegment()}
  drawSegment();
  days.forEach(d=>{const dot=node('circle',{cx:x(d),cy:y(d[metric]),r:5,fill:'currentColor'});const title=document.createElementNS('http://www.w3.org/2000/svg','title');title.textContent=d.date+': '+(metric==='velo'?mph(d.velo):rpm(d.spin));dot.append(title)});
  const ends=span?[days[0],days.at(-1)]:[days[0]];
  ends.forEach(d=>node('text',{x:x(d),y:161,'text-anchor':'middle',fill:'var(--muted)','font-size':12},d.date));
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
  const type=$('type').value, pens=penStats(rows,type);
  const identities=rosterIdentity(rows),roster=stats(rows,type);
  const label=p=>identities.get(p.key)?.label??p.name;
  const uncertain=[...identities.values()].filter(p=>p.collision||(p.source&&!p.source.id)).length;
  const identityNotes=[];
  if(uncertain)identityNotes.push(uncertain+' roster entries need identity review. Check the original player IDs and team codes before sharing a plan.');
  if(legacyRoster&&!showSample)identityNotes.push('If this saved roster includes older TrackMan imports, clear it and re-import the original files to restore pitcher IDs.');
  $('identity-notice').hidden=!identityNotes.length;
  $('identity-notice').textContent=identityNotes.join(' ');
  const scope=JSON.stringify([showSample,type]);
  if(scope!==reviewScope){reviewScope=scope;clearDraft()}
  review=planReview(rows,pens,type);
  if(!review.some(player=>player.key===activePitcher))activePitcher=review[0]?.key??null;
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
  plot(days,$('metric').value);
  $('pens').replaceChildren(...(pens.get(activePitcher)??[]).slice().reverse().map(s=>{
    const tr=create('tr');
    const effort=s.conflict?['Conflicting values','warn']:s.partial?['Partly logged','warn']:s.effort==null?['Not logged','muted']:s.effort+'%';
    tableRow(tr,[s.date+(s.session?' / '+s.session:''),s.n,mph(s.velo),effort]);
    tableRow(tr,[s.baseline==null?'—':mph(s.baseline)+' ('+s.baselineCount+' dates)',signed(s.delta,mph),[s.flag,s.level+' severity']]);return tr;
  }));
  renderContacts(identities);
  renderPlanLibrary();
  renderPlayer(player,pens.get(activePitcher)?.at(-1));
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
  const priorType=$('type').value,quick=uploadedFromTop;
  uploadedFromTop=false;$('staff-import-status').hidden=true;
  clearDraft();resetCorrections();pitchPickerReady=!!priorType;pending=true;$('files').disabled=true;showSample=false;notes=[];render();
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
$('sample').addEventListener('click',()=>{showSample=true;activePitcher=null;$('staff-import-status').hidden=true;render('four-seam');if(globalThis.location)document.getElementById('heading-overview').focus()});
$('real').addEventListener('click',()=>{showSample=false;activePitcher=null;pitchPickerReady=false;render();if(globalThis.location)location.hash='overview'});
$('type').addEventListener('change',()=>{pitchPickerReady=true;render()});$('metric').addEventListener('change',render);
$('remember').addEventListener('change',()=>{
  const enabled=$('remember').checked;
  if(!enabled&&savedContacts.size&&!confirm('Turn off local roster saving and remove all saved roster emails?')){
    $('remember').checked=true;return;
  }
  message=enabled?'Saving the real roster in '+storagePlace+'.':'Turning off roster saving.';
  if(persist()){message=enabled?'Roster saved in '+storagePlace+'.':'Local saving turned off. Saved roster emails removed.';emailEntries.clear()}
  else{$('remember').checked=!enabled;message=enabled?'Roster saving could not be turned on.':'Roster saving is still on.'}
  render();
});
$('clear').addEventListener('click',()=>{
  if(pending||!confirm('Clear the real roster and its saved emails? Original CSVs are unchanged.'))return;
  const before=realRows,wasLegacy=legacyRoster;
  realRows=[];legacyRoster=false;message='Clearing the real roster.';
  if(persist(new Map())){clearDraft();resetCorrections();$('staff-import-status').hidden=true;notes=[];message='Roster and saved emails cleared.'}
  else{realRows=before;legacyRoster=wasLegacy;message='Roster was not cleared.'}
  render();
});

const PLAN_KEY='spin-analytics-coach-plans-v1';
const PLAN_TIERS=['No flag','Mild','Notable','High'];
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
let activePitcher=null,activePlan=null,review=[],reviewScope='',planUploadVersion=0,pitchPickerReady=false;
function clearDraft(){activePlan=null;emailEntries.clear()}
function selectPitcher(key){
  if(key!==activePitcher){activePitcher=key;clearDraft();$('session-details').open=false}
  render();
}
function cleanPlan(p){
  if(!p||!PLAN_TIERS.includes(p.tier)||typeof p.name!=='string'||typeof p.body!=='string')return null;
  const name=p.name.trim(),body=p.body.replace(/\r\n?/g,'\n').trim();
  return name&&name.length<=80&&body&&body.length<=8000&&!body.includes('\0')?{tier:p.tier,name,body}:null;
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
  editingPlan=null;$('plan-name').value='';$('plan-body').value='';$('plan-upload').value='';
  $('plan-save').textContent='Save plan';$('plan-cancel').hidden=true;
}
function planReview(rows,pens,type){
  const identities=rosterIdentity(rows);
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
    group.append(create('p',tier+' ('+list.length+'/3)', 'muted'));
    for(const p of list){
      const row=create('div','','bar plan-entry'),edit=create('button','Edit'),remove=create('button','Remove');
      edit.type=remove.type='button';
      edit.setAttribute('aria-label','Edit '+p.name);remove.setAttribute('aria-label','Remove '+p.name);
      edit.addEventListener('click',()=>{
        resetPlanForm();editingPlan=p.id;$('plan-tier').value=p.tier;$('plan-name').value=p.name;$('plan-body').value=p.body;
        $('plan-save').textContent='Update plan';$('plan-cancel').hidden=false;$('plan-name').focus();
      });
      remove.addEventListener('click',()=>{
        if(!confirm('Remove “'+p.name+'” from the practice plan library?'))return;
        plans=plans.filter(x=>x.id!==p.id);
        if(editingPlan===p.id)resetPlanForm();
        savePlans('Plan removed.');render();
      });
      row.append(create('strong',p.name),edit,remove);group.append(row);
    }
    return group;
  }));
}
function draftPreview(){
  const player=review.find(p=>p.key===activePitcher);
  const plan=player?.tier?plans.find(p=>p.id===activePlan&&p.tier===player.tier):null;
  if(!plan)clearDraft();
  renderEmailDraft(player,plan);
}
function renderPlayer(player,pen){
  const status=$('player-review-status'),reason=$('player-review-reason'),choice=$('player-plan-choice');
  choice.replaceChildren();
  status.textContent=player?[player.date,player.reason?'Needs review':player.tier==='No flag'?'No drop flagged':player.tier+' velocity flag'].join(' · '):'';
  status.className=player?.reason?'warn':player?.tier==='No flag'?'muted':'down';
  reason.textContent=player?.reason??(player&&pen?.baseline!=null?
    mph(pen.velo)+' at '+pen.effort+'% effort · '+(pen.delta<0?mph(-pen.delta)+' below ':pen.delta>0?mph(pen.delta)+' above ':'matches ')+mph(pen.baseline)+' baseline ('+pen.baselineCount+' dates).':'');
  if(player?.tier){
    const choices=plans.filter(p=>p.tier===player.tier);
    if(choices.length){
      const label=create('label','Practice plan '),select=create('select');
      select.id='player-plan';
      select.append(create('option','Choose a plan…'));select.children[0].value='';
      for(const item of choices){const o=create('option',item.name);o.value=item.id;select.append(o)}
      select.value=choices.some(p=>p.id===activePlan)?activePlan:'';
      select.addEventListener('change',()=>{clearDraft();activePlan=select.value||null;draftPreview()});
      label.htmlFor=select.id;label.append(select);choice.append(label);
    }else{
      const add=create('a','Add a plan for '+player.tier.toLowerCase());
      add.setAttribute('href','#plans');add.addEventListener('click',()=>{$('plan-tier').value=player.tier});
      choice.append(add);
    }
  }
  draftPreview();
}
$('plan-form').addEventListener('submit',e=>{
  e.preventDefault();
  const clean=cleanPlan({tier:$('plan-tier').value,name:$('plan-name').value,body:$('plan-body').value});
  const say=m=>{$('plan-status').textContent=m};
  if(!clean)return say('Enter a valid name and plan text (up to 80 and 8,000 characters).');
  const others=plans.filter(p=>p.id!==editingPlan&&p.tier===clean.tier);
  if(others.length>=3)return say('This flag already has three plans. Edit or remove one first.');
  if(others.some(p=>norm(p.name)===norm(clean.name)))return say('A plan with that name already exists for this flag.');
  if(editingPlan){
    const id=editingPlan;
    plans=plans.map(p=>p.id===id?{...clean,id}:p);
    if(activePlan===id)clearDraft();
  }else plans.push({...clean,id:nextPlanId()});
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
$('contact-form').addEventListener('submit',e=>{
  e.preventDefault();
  const note=m=>{$('contact-status').textContent=m};
  const player=rosterIdentity(realRows).get($('contact-player').value);
  const email=singleMailbox($('contact-address').value);
  if(pending||showSample||!$('remember').checked||!savedSnapshot||!contactEligible(player))return note('This player isn’t eligible for a saved email.');
  if(!email||!$('contact-consent').checked)return note('Enter one address and confirm the player’s identity and opt-in.');
  if([...savedContacts].some(([key,p])=>key!==player.key&&p.email.toLowerCase()===email.toLowerCase()))return note('That address is already saved for another roster player.');
  if(savedContacts.size>=500&&!savedContacts.has(player.key))return note('Remove an existing saved email before adding another.');
  const next=new Map(savedContacts);next.set(player.key,{name:player.name,email});
  if(!persist(next))return note('Email wasn’t saved. Check browser storage or reload the tracker.');
  emailEntries.delete(player.key);render();note(desktop?'Saved on this PC only.':'Saved on this browser only.');
});


function playerEmailBody(name,plan){
  return 'Hi '+name.replace(/\s+/g,' ').trim()+',\n\nPractice plan: '+plan.name.replace(/\s+/g,' ')+'\n\n'+plan.body;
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
    consentLabel.append(approved,create('span','I verified this address and the player agreed to receive practice plans.'));
    preview.readOnly=true;preview.rows=4;preview.value=body;
    copy.type='button';copy.addEventListener('click',async()=>{
      try{await navigator.clipboard.writeText(body);status.textContent='Email text copied.'}
      catch{preview.focus();preview.select();status.textContent='Email text selected. Copy it into your email app.'}
    });
    const update=()=>{
      const valid=singleMailbox(address.value),url=valid&&approved.checked?emailDraftLink(valid,body):null;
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
      approved.checked=false;usesSaved=false;
      emailEntries.set(player.key,{address:address.value,approved:false,edited:true});
      update();
    });
    approved.addEventListener('change',()=>{
      emailEntries.set(player.key,{address:address.value,approved:approved.checked,edited:!usesSaved});
      update();
    });
    link.addEventListener('click',e=>{
      if(usesSaved&&matchedContact(player.identity)?.email!==address.value){
        e.preventDefault();emailEntries.delete(player.key);draftPreview();return;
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
        if(usesSaved&&matchedContact(player.identity)?.email!==address.value){
          emailEntries.delete(player.key);draftPreview();return;
        }
        const to=singleMailbox(address.value);
        if(!to||!approved.checked)return;
        sending=true;direct.disabled=true;
        try{status.textContent=(await desktop.sendMail({kind:'roster',to,text:body,date:player.date})).message}
        catch{status.textContent='Send result unavailable. Check Gmail Sent before retrying.'}
        finally{sending=false;direct.disabled=!singleMailbox(address.value)||!approved.checked}
      });
      actions.append(direct);
    }
    item.append(addressLabel,address,consentLabel,create('p','Subject: '+EMAIL_SUBJECT,'muted'),previewLabel,preview,actions,status);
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
function renderStaff(pens,type){
  const entries=pending?[]:inboxEntries(review,pens,type);
  $('inbox-welcome').hidden=review.length>0||pending;
  $('coach-inbox').hidden=pending;
  $('inbox-status').textContent=pending?'Reading CSVs…':entries.length?
    entries.length+' pitcher'+(entries.length===1?'':'s')+
    (type&&type!==UNTAGGED?' · '+entries.filter(x=>x.state==='flagged').length+' flagged':' · choose a pitch type to see flags'):'';
  $('inbox-cards').replaceChildren(...entries.map(({player,pen,state})=>{
    const link=create('a','','staff-row');
    link.setAttribute('href','#pitcher-history');
    link.setAttribute('aria-label','Review '+player.label);
    const lead=create('div','','staff-player');
    lead.append(create('strong',player.label),create('small',player.date));
    const flag=!type||type===UNTAGGED?'':state==='ungraded'?'Needs review':state==='routine'?'No drop flagged':player.tier+' flag';
    link.append(lead,create('span',pen?mph(pen.velo):'','staff-speed'),
      create('span',flag,'staff-flag '+(state==='ungraded'?'warn':state==='routine'?'muted':'down')),
      create('span','›','staff-chevron'));
    link.children[3].setAttribute('aria-hidden','true');
    link.addEventListener('click',e=>{
      if(e?.metaKey||e?.ctrlKey||e?.shiftKey||e?.altKey)return;
      selectPitcher(player.key);
    });
    return link;
  }));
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
    $('staff-controls').hidden=!staff;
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
