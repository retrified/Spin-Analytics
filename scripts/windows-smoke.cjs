const assert = require('node:assert/strict');
const {spawn, spawnSync} = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const {setTimeout: sleep} = require('node:timers/promises');

if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true') {
  throw Error('This smoke test is for a clean Windows GitHub runner only.');
}

async function until(label, fn, timeout = 20000) {
  const stop = Date.now() + timeout;
  let error;
  while (Date.now() < stop) {
    try { const found = await fn(); if (found) return found; }
    catch (err) { error = err; }
    await sleep(250);
  }
  throw Error('Timed out: ' + label, {cause: error});
}

async function unusedPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const {port} = server.address();
  await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
  return port;
}

async function connect(port) {
  const url = await until('desktop dashboard', async () => {
    const response = await fetch('http://127.0.0.1:' + port + '/json/list',
      {signal: AbortSignal.timeout(2000)});
    const pages = await response.json();
    return pages.find(page => page.type === 'page' &&
      page.url.split('#')[0].endsWith('/Pitcher_Tracker.html'))?.webSocketDebuggerUrl;
  });
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', e => {
    const value = JSON.parse(e.data);
    pending.get(value.id)?.(value);
  });
  await until('test browser connection', () => ws.readyState === WebSocket.OPEN, 5000);
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const seq = ++id;
    const timer = setTimeout(() => {
      pending.delete(seq);
      reject(Error(method + ' timed out'));
    }, 3000);
    pending.set(seq, value => {
      clearTimeout(timer);
      pending.delete(seq);
      if (value.error) reject(Error(value.error.message));
      else resolve(value.result);
    });
    ws.send(JSON.stringify({id: seq, method, params}));
  });
  const js = async (fn, input) => {
    const value = await send('Runtime.evaluate', {
      expression: '(' + fn.toString() + ')(' + JSON.stringify(input) + ')',
      returnByValue: true,
    });
    if (value.exceptionDetails) throw Error(value.result.description || value.exceptionDetails.text);
    return value.result.value;
  };
  return {ws, send, js};
}

function fixture(file, dates) {
  const lines = ['athlete,date,pitch,velocity,spin,pitch_type,session,effort_pct,athlete_id'];
  for (const [day, speed] of dates) {
    for (let i = 1; i <= 5; i++) {
      lines.push(['Synthetic Pitcher',day,i,speed,2250,'Four-seam','pen',90,'synthetic-1'].join(','));
    }
  }
  fs.writeFileSync(file, lines.join('\n'));
}

async function runApp(exe, profile, verify) {
  const port = await unusedPort();
  const child = spawn(exe, ['--user-data-dir=' + profile, '--remote-debugging-port=' + port,
    '--remote-debugging-address=127.0.0.1'], {stdio:'ignore',windowsHide:true});
  const exited = new Promise(resolve => child.once('close', resolve));
  let client;
  try {
    await new Promise((resolve,reject) => {child.once('spawn',resolve);child.once('error',reject)});
    client = await connect(port);
    await until('loaded Staffline desktop', () => client.js(() =>
      document.querySelector('h1')?.textContent === 'Staffline' &&
      typeof window.stafflineDesktop?.getItem === 'function'));
    await verify(client);
  } finally {
    client?.ws.close();
    if (child.pid && child.exitCode === null) child.kill();
    await exited;
  }
}

async function uploadInput(client, file, selector) {
  const {root} = await client.send('DOM.getDocument');
  const {nodeId} = await client.send('DOM.querySelector',{nodeId:root.nodeId,selector});
  assert.ok(nodeId);
  await client.send('DOM.setFileInputFiles',{nodeId,files:[file]});
}

async function upload(client,file,rows){
  await uploadInput(client,file,'#files');
  await until('saved ' + rows + ' pitches', () => client.js(n =>
    document.querySelector('#roster-save-status').textContent.includes('Saved in this app: ' + n + ' usable pitches'), rows));
}

async function navigate(app,id,view) {
  await app.js(link=>document.querySelector(link).click(),id);
  await until('workspace view '+view,()=>app.js(name=>{
    const visible=[...document.querySelectorAll('.view:not([hidden])')];
    const nav=name==='pitchers'?'overview':name;
    return visible.length===1&&visible[0].id===name&&
      document.getElementById('nav-'+nav).getAttribute('aria-current')==='page';
  },view));
}

// Only capture the built-in fictional roster on a new, isolated Windows profile.
async function checkSampleViews(app) {
  const out=path.resolve('dist','sample-views');
  fs.mkdirSync(out,{recursive:true});
  async function capture(name,width,height){
    await app.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false});
    await until('layout fits '+name,()=>app.js(w=>
      window.innerWidth===w && document.documentElement.scrollWidth<=w &&
      !document.querySelector('#workspace-state').hidden,width));
    const shot=await app.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
      clip:{x:0,y:0,width,height,scale:1}});
    fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(shot.data,'base64'));
  }
  await app.js(()=>document.querySelector('#sample').click());
  await until('sample roster',()=>app.js(()=>document.querySelectorAll('.staff-row').length===3));
  await app.js(()=>{
    const filter=document.querySelector('#trend-filter');
    filter.value='Rising';
    filter.dispatchEvent(new Event('change'));
  });
  await until('trend filter selects only the rising example',()=>app.js(()=>
    document.querySelectorAll('.staff-row').length===1 &&
    document.querySelector('.staff-row').textContent.includes('Alex Rivera')));
  await app.js(()=>document.querySelector('#clear-filter').click());
  await capture('staff',1200,800);
  await capture('staff-small',375,900);
  await navigate(app,'.staff-row','pitchers');
  await until('sample comparison and assignment controls',()=>app.js(()=>
    document.querySelector('#heading-pitchers').textContent==='Jordan Lee' &&
    document.querySelector('#coach-read')?.value==='Falling'));
  assert.deepEqual(await app.js(()=>Array.from(document.querySelectorAll('#chart text'),t=>t.textContent).slice(3)),
    ['Jan 5','Jan 12','Jan 19','Jan 26']);
  await capture('pitcher-small',375,1640);
  await capture('pitcher',1200,900);
  await app.js(()=>document.querySelector('#assign-plan').click());
  await until('sample assignment never offers a live recipient',()=>app.js(()=>
    document.querySelector('#assigned-plan').textContent.includes('Check-in and review') &&
    !document.querySelector('#email-address')));
  await app.js(()=>document.querySelector('#next-player').click());
  await until('next eligible pitcher',()=>app.js(()=>
    document.querySelector('#heading-pitchers').textContent==='Alex Rivera' &&
    document.querySelector('#coach-read')?.value==='Rising'));
  await navigate(app,'#nav-overview','overview');
  await capture('assigned',1200,800);
  await app.send('Emulation.clearDeviceMetricsOverride');
  await app.js(()=>document.querySelector('#real').click());
  await until('clean roster after sample',()=>app.js(()=>!document.querySelector('.staff-row')));
}

// Exercise the actual prior installer and then upgrade it in place, using only
// a fictional roster in an isolated app profile. The pinned baseline is built
// from source in CI so this check does not rely on a retiring artifact.
async function checkUpgrade(oldSetup,newSetup,baselineSource,installDir) {
  for(const file of [oldSetup,newSetup]) assert.ok(fs.existsSync(file),file);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'staffline-upgrade-'));
  const install=path.resolve(installDir),profile=path.join(temp,'profile');
  const exe=path.join(install,'Staffline.exe'),first=path.join(temp,'first.csv'), next=path.join(temp,'next.csv');
  const dataDir=path.join(profile,'staffline-data');
  const oldBackup=require(path.resolve(baselineSource,'desktop/backup.cjs'));
  const oldStore=require(path.resolve(baselineSource,'desktop/store.cjs'));
  const backup=require('../desktop/backup.cjs');
  const {makeStore}=require('../desktop/store.cjs');
  const before=oldStore.makeStore(dataDir);
  const read=(store,key)=>JSON.parse(store('get',key));
  const [rosterKey,planKey]=oldStore.coachKeys;
  function installVersion(setup){
    const result=spawnSync(path.resolve(setup),['/S','/D='+install],{stdio:'inherit',timeout:120000,windowsHide:true});
    assert.ifError(result.error);
    assert.equal(result.status,0,'Installer must complete successfully');
    assert.ok(fs.existsSync(exe),'Expected installed executable');
  }
  fixture(first,[['2027-01-04',91],['2027-01-11',91]]);
  fixture(next,[['2027-01-18',88]]);
  try{
    installVersion(oldSetup);
    await runApp(exe,profile,async app=>{
      assert.equal(await app.js(()=>!!document.querySelector('#plan-trend')),false,'Expected 0.1.6 editor');
      await navigate(app,'#nav-plans','plans');
      await app.js(()=>{
        document.querySelector('#plan-tier').value='High';
        document.querySelector('#plan-name').value='Prior-version template';
        document.querySelector('#plan-body').value='Synthetic coach instructions.';
        document.querySelector('#plan-form').requestSubmit();
      });
      await until('old plan saved',()=>app.js(()=>document.querySelector('#plan-library').textContent.includes('Prior-version template')));
      await navigate(app,'#nav-data','data');
      await app.js(()=>document.querySelector('#remember').click());
      await upload(app,first,10);
      await app.js(()=>{
        document.querySelector('#contact-section details').open=true;
        document.querySelector('#contact-address').value='upgrade@example.test';
        document.querySelector('#contact-consent').checked=true;
        document.querySelector('#contact-form').requestSubmit();
      });
      await until('old contact saved',()=>app.js(()=>document.querySelector('#contact-status').textContent.includes('Saved on this PC only.')));
    });
    const savedRoster=read(before,rosterKey),savedPlans=read(before,planKey);
    assert.equal(savedRoster.rows.length,10);
    assert.equal(savedRoster.contacts.length,1);
    assert.equal(savedRoster.contacts[0][1].email,'upgrade@example.test');
    assert.equal(savedPlans[0].name,'Prior-version template');
    const portable=oldBackup.snapshot(before);
    assert.equal(portable.version,1);
    assert.equal(portable.roster.contacts.length,0);
    const v1File=path.join(temp,'before-upgrade.staffline-backup');
    oldBackup.save(v1File,portable);
    installVersion(newSetup);
    const after=makeStore(dataDir);
    await runApp(exe,profile,async app=>{
      await until('new version loads the real prior roster and plans',()=>app.js(()=>
        !!document.querySelector('#plan-trend') &&
        document.querySelector('#import').textContent.includes('Saved roster loaded. 10 usable pitches') &&
        document.querySelector('#plan-library').textContent.includes('Prior-version template')));
      await navigate(app,'#nav-data','data');
      await app.js(()=>{
        document.querySelector('#desktop-backup').open=true;
        document.querySelector('#contact-section details').open=true;
      });
      assert.match(await app.js(()=>document.querySelector('#backup-version-warning').textContent),/Do not downgrade/);
      assert.equal(await app.js(()=>document.querySelector('#contact-address').value),'upgrade@example.test');
      assert.equal(await app.js(()=>document.querySelector('#contact-consent').checked),false);
      assert.deepEqual(read(after,rosterKey),savedRoster,'Upgrade must not rewrite old data on open');
      assert.deepEqual(read(after,planKey),savedPlans);
      await upload(app,first,10);
      await until('prior pitches still deduplicate',()=>app.js(()=>document.querySelector('#import').textContent.includes('10 identical duplicates skipped')));
      await upload(app,next,15);
      await navigate(app,'#nav-overview','overview');
      await navigate(app,'.staff-row','pitchers');
      await until('prior baselines and template give expected comparison',()=>app.js(()=>
        document.querySelector('#player-review-status').textContent.includes('High velocity flag') &&
        document.querySelector('#assignment-body')?.value==='Synthetic coach instructions.'));
      await app.js(()=>{document.querySelector('#assign-plan').click();document.querySelector('#share-plan').open=true});
      await until('saved recipient prefilled without consent',()=>app.js(()=>
        document.querySelector('#assigned-plan').textContent.includes('Prior-version template') &&
        document.querySelector('#email-drafts input[type=email]')?.value==='upgrade@example.test' &&
        document.querySelector('#email-drafts input[type=checkbox]')?.checked===false));
    });
    const upgradedRoster=read(after,rosterKey);
    assert.deepEqual(upgradedRoster.contacts,savedRoster.contacts);
    assert.equal(upgradedRoster.rows.length,15);
    assert.equal(upgradedRoster.assignments.length,1);
    const upgradedBackup=backup.snapshot(after);
    assert.equal(upgradedBackup.version,2);
    assert.equal(upgradedBackup.roster.contacts.length,0);
    assert.throws(()=>oldBackup.parse(JSON.stringify(upgradedBackup)),/supported Staffline backup/);
    await runApp(exe,profile,async app=>{
      await until('upgraded assignment preserved after restart',()=>app.js(()=>
        document.querySelector('#assigned-plan').textContent.includes('Prior-version template')));
    });
    const restoredProfile=path.join(temp,'restored-v1');
    const restoredStore=makeStore(path.join(restoredProfile,'staffline-data'));
    backup.restore(restoredStore,backup.load(v1File));
    await runApp(exe,restoredProfile,async app=>{
      await until('prior portable backup opens without real contact information',()=>app.js(()=>
        document.querySelector('#import').textContent.includes('Saved roster loaded. 10 usable pitches') &&
        document.querySelector('#plan-library').textContent.includes('Prior-version template')));
      await navigate(app,'#nav-data','data');
      assert.equal(await app.js(()=>document.querySelector('#contact-address').value),'');
      assert.equal(await app.js(()=>document.querySelector('#contact-consent').checked),false);
    });
    console.log('0.1.6 installer upgrade passed: same profile, prior rows, contacts, template, assignment after restart, and contact-free version 1 backup restore.');
  }finally{fs.rmSync(temp,{recursive:true,force:true,maxRetries:5})}
}

async function main() {
  const exe = path.resolve(process.argv[2]);
  assert.ok(fs.existsSync(exe), 'Installed Staffline.exe not found');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(),'staffline-smoke-'));
  const profile = path.join(temp,'profile');
  const first = path.join(temp,'first.csv');
  const next = path.join(temp,'next.csv');
  const mixed = path.join(temp,'mixed.csv');
  const corrected = path.join(temp,'corrected.csv');
  const net = path.join(temp,'net.csv');
  const catcher = path.join(temp,'catcher.csv');
  fixture(net,[['2027-02-01',86]]);
  fs.writeFileSync(net,fs.readFileSync(net,'utf8').replaceAll(',pen,',',net,'));
  fixture(catcher,[['2027-02-08',91]]);
  fixture(first,[['2027-01-04',91],['2027-01-11',91]]);
  fixture(next,[['2027-01-18',88]]);
  fixture(corrected,[['2027-01-18',91]]);
  fixture(mixed,[['2027-01-25',91]]);
  fs.appendFileSync(mixed,'\nSynthetic Pitcher,2027-01-25,6,80,2250,Four-seam,pen,,synthetic-1');

  try {
    await runApp(exe, profile, async app => {
      await until('default overview and loaded stylesheet',()=>app.js(()=>
        !document.querySelector('#overview').hidden && document.querySelector('#data').hidden &&
        getComputedStyle(document.querySelector('.app-shell')).display==='grid'));
      await checkSampleViews(app);
      await navigate(app,'#nav-plans','plans');
      await app.js(() => {
        document.querySelector('#plan-tier').value = 'High';
        document.querySelector('#plan-trend').value = 'Falling';
        document.querySelector('#plan-name').value = 'Synthetic review plan';
        document.querySelector('#plan-body').value = 'Review the next session together.';
        document.querySelector('#plan-form').requestSubmit();
      });
      await navigate(app,'#nav-data','data');
      await app.js(()=>document.querySelector('#remember').click());
      await upload(app,first,10);
    });
    await runApp(exe, profile, async app => {
      await until('saved plan and prior sessions restored', () => app.js(() =>
        document.querySelector('#import').textContent.includes('Saved roster loaded. 10 usable pitches') &&
        document.querySelector('#plan-library').textContent.includes('Synthetic review plan')));
      await navigate(app,'#nav-data','data');
      await upload(app,next,15);
      await navigate(app,'#nav-overview','overview');
      await until('expected velocity flag',()=>app.js(()=>
        document.querySelector('#inbox-cards').textContent.includes('High flag')));
      await navigate(app,'.staff-row','pitchers');
      await app.js(() => {
        const read=document.querySelector('#coach-read');
        read.value='Falling';
        read.dispatchEvent(new Event('change',{bubbles:true}));
      });
      await until('matched plan and separate coach read',()=>app.js(()=>
        document.querySelector('#assignment-body')?.value==='Review the next session together.' &&
        document.querySelector('#comparison').textContent.includes('Mixed') &&
        !document.querySelector('#email-drafts input')));
      await app.js(()=>{
        document.querySelector('#practice-date').value='2027-01-19';
        document.querySelector('#private-note').value='Staff only';
        document.querySelector('#assign-plan').click();
        document.querySelector('#share-plan').open=true;
      });
      await app.js(() => {
        const email = document.querySelector('#email-drafts input[type=email]');
        email.value = 'pitcher@example.test';
        email.dispatchEvent(new Event('input',{bubbles:true}));
        document.querySelector('#email-drafts input[type=checkbox]').click();
      });
      await until('inline contact can be saved without leaving pitcher',()=>app.js(()=>
        !document.querySelector('#pitchers').hidden &&
        !document.querySelector('#email-save-contact').hidden &&
        !document.querySelector('#email-save-contact').disabled));
      await app.js(()=>document.querySelector('#email-save-contact').click());
      await until('saved address and no send consent',()=>app.js(()=>
        document.querySelector('#email-contact-feedback').textContent.includes('Email saved locally') &&
        document.querySelector('#email-save-contact').hidden &&
        !document.querySelector('#email-confirm').checked &&
        !document.querySelector('#email-drafts a[href^="mailto:"]')));
      await app.js(()=>document.querySelector('#email-confirm').click());
      await until('draft without sending', () => app.js(() => {
        const drafts = document.querySelector('#email-drafts');
        return drafts.querySelector('textarea')?.value.includes('Review the next session together.') &&
          drafts.querySelector('textarea').value.includes('2027-01-19') &&
          !drafts.querySelector('textarea').value.includes('Staff only') &&
          !!drafts.querySelector('a[href^="mailto:pitcher@example.test?subject="]:not([hidden])');
      }));
    });
    await runApp(exe, profile, async app=>{
      await until('assignment restored after restart',()=>app.js(()=>
        document.querySelector('#inbox-cards').textContent.includes('Synthetic review plan') &&
        document.querySelector('#assigned-plan').textContent.includes('Staff only') &&
        document.querySelector('#email-address')?.value==='pitcher@example.test' &&
        !document.querySelector('#email-confirm')?.checked));
      await navigate(app,'#nav-data','data');
      await upload(app,next,15);
      await until('duplicate pitches skipped', () => app.js(() =>
        document.querySelector('#import').textContent.includes('5 identical duplicates skipped')));
      await app.js(()=>{document.querySelector('#correction-panel').open=true});
      await uploadInput(app,corrected,'#correction-file');
      await until('correction shows old and new measurements',()=>app.js(()=>
        !document.querySelector('#correction-preview').hidden &&
        document.querySelector('#correction-rows').textContent.includes('88.0 mph → 91.0 mph')));
      await app.js(()=>document.querySelector('#correction-cancel').click());
      await navigate(app,'#nav-overview','overview');
      assert.match(await app.js(()=>document.querySelector('#inbox-cards').textContent),/High flag/);
      await navigate(app,'#nav-data','data');
      await uploadInput(app,corrected,'#correction-file');
      await until('correction preview ready',()=>app.js(()=>!document.querySelector('#correction-preview').hidden));
      // Browser confirmation behavior is covered in unit tests; accept the synthetic fixture here.
      await app.js(()=>{
        window.confirm=()=>true;
        document.querySelector('#correction-apply').click();
      });
      await until('correction saved without adding rows',()=>app.js(()=>
        document.querySelector('#correction-status').textContent.includes('Corrected 5 pitches. Saved on this device.') &&
        document.querySelector('#roster-save-status').textContent.includes('15 usable pitches')));
      await navigate(app,'#nav-overview','overview');
      assert.match(await app.js(()=>document.querySelector('#inbox-cards').textContent),/No drop flagged/);
      await navigate(app,'.staff-row','pitchers');
      await until('correction retires outdated assignment and email',()=>app.js(()=>
        document.querySelector('#past-plans').textContent.includes('Synthetic review plan') &&
        !document.querySelector('#email-drafts input') &&
        document.querySelector('#coach-read')?.value==='Steady'));
      await app.js(()=>document.querySelector('#assign-plan').click());
      await until('fresh assignment',()=>app.js(()=>document.querySelector('#assigned-plan').textContent.includes('Command check')));
    });
    const backup = require('../desktop/backup.cjs');
    const {makeStore} = require('../desktop/store.cjs');
    const backupFile=path.join(temp,'roundtrip.staffline-backup');
    backup.save(backupFile,backup.snapshot(makeStore(path.join(profile,'staffline-data'))));
    const cleanProfile=path.join(temp,'clean-profile');
    backup.restore(makeStore(path.join(cleanProfile,'staffline-data')),backup.load(backupFile));
    await runApp(exe,cleanProfile,async app=>{
      await until('restored pitches and plan on a clean Windows profile',()=>app.js(()=>
        document.querySelector('#import').textContent.includes('Saved roster loaded. 15 usable pitches') &&
        document.querySelector('#plan-library').textContent.includes('Synthetic review plan') &&
        document.querySelector('#assigned-plan').textContent.includes('Command check') &&
        !document.querySelector('#desktop-backup').hidden));
      await navigate(app,'#nav-data','data');
      await upload(app,corrected,15);
      await until('restored session still deduplicates',()=>app.js(()=>
        document.querySelector('#import').textContent.includes('5 identical duplicates skipped')));
      await navigate(app,'#nav-data','data');
      await upload(app,mixed,21);
      await navigate(app,'#nav-overview','overview');
      await navigate(app,'.staff-row','pitchers');
      await until('partly logged effort stays ungraded without auto-suggesting a plan',()=>app.js(()=>
        document.querySelector('#player-review-reason').textContent==='Effort missing on some pitches' &&
        !document.querySelector('#player-plan') &&
        document.querySelector('#past-plans').textContent.includes('Command check') &&
        !document.querySelector('#email-drafts input') &&
        document.querySelector('#pens tr:first-child')?.textContent.includes('89.2 mph')));
    });
    await runApp(exe,cleanProfile,async app=>{
      await until('saved ungraded outing',()=>app.js(()=>
        document.querySelector('#player-review-reason').textContent==='Effort missing on some pitches'));
      await app.js(()=>{
        document.querySelector('#assignment-context button').click();
        const name=document.querySelector('#assignment-name'),body=document.querySelector('#assignment-body');
        name.value='Coach check-in';body.value='Meet me at the field.';
        for(const el of [name,body])el.dispatchEvent(new Event('input'));
        document.querySelector('#assign-plan').click();
      });
      await until('manual assignment and no consent',()=>app.js(()=>
        document.querySelector('#assigned-plan').textContent.includes('No measured trend') &&
        document.querySelector('#player-review-status').textContent.includes('Needs review') &&
        document.querySelector('#assignment-feedback').textContent.includes('No email sent') &&
        document.querySelector('#email-confirm')?.checked===false));
    });
    await runApp(exe,cleanProfile,async app=>{
      await until('manual assignment restored without a measured grade',()=>app.js(()=>
        document.querySelector('#assigned-plan').textContent.includes('Coach check-in') &&
        document.querySelector('#player-review-reason').textContent==='Effort missing on some pitches'));
    });
    await runApp(exe,cleanProfile,async app=>{
      await navigate(app,'#nav-data','data');
      await upload(app,net,26);
      await navigate(app,'#nav-overview','overview');
      await navigate(app,'.staff-row','pitchers');
      await until('net example triggers High until reviewed',()=>app.js(()=>
        document.querySelector('#player-review-status').textContent.includes('High velocity flag')));
      await app.js(()=>{
        window.confirm=()=>true;
        document.querySelector('#outing-comparison-control button').click();
      });
      await until('excluded outing keeps raw readings without auto plan',()=>app.js(()=>
        document.querySelector('#player-review-reason').textContent==='Excluded from comparisons' &&
        document.querySelector('#comparison').textContent.includes('86.0 mph') &&
        document.querySelector('#raw-history-note').hidden===false &&
        !document.querySelector('#coach-read')));
    });
    const exclusionBackup=backup.snapshot(makeStore(path.join(cleanProfile,'staffline-data')));
    assert.equal(exclusionBackup.version,3);
    const excludedProfile=path.join(temp,'excluded-profile');
    backup.restore(makeStore(path.join(excludedProfile,'staffline-data')),backup.parse(JSON.stringify(exclusionBackup)));
    await runApp(exe,excludedProfile,async app=>{
      await until('restored excluded outing',()=>app.js(()=>
        document.querySelector('#player-review-reason').textContent==='Excluded from comparisons'));
      await navigate(app,'#nav-data','data');
      await upload(app,catcher,31);
      await navigate(app,'#nav-overview','overview');
      await navigate(app,'.staff-row','pitchers');
      await until('next catcher outing ignores excluded net and partial effort',()=>app.js(()=>
        document.querySelector('#player-review-status').textContent.includes('No drop flagged') &&
        document.querySelector('#player-review-reason').textContent.includes('matches 91.0 mph baseline') &&
        document.querySelector('#pens').textContent.includes('Excluded from comparisons')));
    });
    console.log('Windows smoke passed: installed app, local roster and plan after relaunch, append, flag, duplicate prevention and backup restore on a clean profile.');
  } finally {
    fs.rmSync(temp,{recursive:true,force:true,maxRetries:5});
  }
}
const task=process.argv[2]==='--upgrade'?checkUpgrade(...process.argv.slice(3)):main();
task.catch(e => {console.error(e);process.exitCode=1});
