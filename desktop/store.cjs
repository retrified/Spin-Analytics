const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');
const names = new Map([
  ['spin-analytics-pitcher-tracker-v2', 'roster.json'],
  ['spin-analytics-coach-plans-v1', 'plans.json'],
  ['staffline-private-test-player', 'test-player.json'],
  ['staffline-mail-audit', 'mail-audit.json'],
]);
const max = 128 * 1024 * 1024;

function writeAtomic(file,value) {
  const tmp=file+'.tmp';
  try {
    fs.writeFileSync(tmp,value,{mode:0o600,flush:true});
    fs.renameSync(tmp,file);
  } catch(e) {
    try{fs.rmSync(tmp,{force:true})}catch{}
    throw e;
  }
}
const coachKeys = [...names.keys()].slice(0,2);
function makeStore(dir) {
  const pointer = path.join(dir,'coach-state');
  function current() {
    try {
      const generation=fs.readFileSync(pointer,'utf8');
      if(!/^coach-[0-9a-f-]{36}$/.test(generation))throw Error('Invalid local storage pointer');
      return path.join(dir,generation);
    }catch(e){if(e.code==='ENOENT')return dir;throw e}
  }
  function store(method, key, value) {
    if (!names.has(key)) throw new Error('Unknown storage key');
    const target = coachKeys.includes(key)?current():dir;
    const file = path.join(target, names.get(key));
    if (method === 'get' || method === 'remove') {
      try {
        if (method === 'remove') return fs.unlinkSync(file);
        if (fs.statSync(file).size > max) throw new Error('Saved file exceeds storage limit');
        return fs.readFileSync(file, 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    }
    if (method !== 'set' || typeof value !== 'string') throw new Error('Invalid storage operation');
    if (Buffer.byteLength(value) > max) throw Object.assign(new Error('Storage limit reached'), {name:'QuotaExceededError'});
    JSON.parse(value);
    fs.mkdirSync(target,{recursive:true,mode:0o700});
    writeAtomic(file,value);
  }
  // Publish both files at once. Until the pointer is written, the old data is untouched.
  store.replaceCoachData = (roster,plans) => {
    const old=current();
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const generation='coach-'+randomUUID(), next=path.join(dir,generation);
    fs.mkdirSync(next,{mode:0o700});
    try {
      for (const [i,value] of [roster,plans].entries()) {
        if(value===null)continue;
        if(typeof value!=='string'||Buffer.byteLength(value)>max)throw Error('Backup exceeds local storage limit');
        JSON.parse(value);
        writeAtomic(path.join(next,names.get(coachKeys[i])),value);
      }
      writeAtomic(pointer,generation);
    } catch(e) { fs.rmSync(next,{recursive:true,force:true}); throw e; }
    // No automatic retention of prior contacts. The coach saves a contact-free recovery file.
    try {
      if(old!==dir)fs.rmSync(old,{recursive:true,force:true});
      else for(const key of coachKeys)fs.rmSync(path.join(old,names.get(key)),{force:true});
      return true;
    }catch{return false}
  };
  return store;
}
module.exports = {makeStore, coachKeys, max};
