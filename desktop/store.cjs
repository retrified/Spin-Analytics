const fs = require('node:fs');
const path = require('node:path');
const names = new Map([
  ['spin-analytics-pitcher-tracker-v2', 'roster.json'],
  ['spin-analytics-coach-plans-v1', 'plans.json'],
  ['staffline-private-test-player', 'test-player.json'],
  ['staffline-mail-audit', 'mail-audit.json'],
]);
const max = 128 * 1024 * 1024;

function makeStore(dir) {
  return (method, key, value) => {
    if (!names.has(key)) throw new Error('Unknown storage key');
    const file = path.join(dir, names.get(key));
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
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const tmp = file + '.tmp';
    try {
      fs.writeFileSync(tmp,value,{mode:0o600,flush:true});
      fs.renameSync(tmp,file);
    } finally {
      fs.rmSync(tmp,{force:true});
    }
  };
}
module.exports = {makeStore};
