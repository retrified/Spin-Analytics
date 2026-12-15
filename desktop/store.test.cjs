const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {makeStore}=require('./store.cjs');
test('Large roster persists, appends, and reopens separately from plans',()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'staffline-store-'));
  const roster='spin-analytics-pitcher-tracker-v2', plans='spin-analytics-coach-plans-v1';
  try{
    const s=makeStore(dir);
    const rows=Array.from({length:32700},(_,i)=>({i,velocity:91,synthetic:'x'.repeat(220)}));
    const first=JSON.stringify({rows});
    assert.ok(Buffer.byteLength(first)>5*1024*1024);
    s('set',roster,first);
    s('set',plans,'[]');
    const second=makeStore(dir);
    const reopened=JSON.parse(second('get',roster));
    reopened.rows.push({i:32700});
    second('set',roster,JSON.stringify(reopened));
    assert.equal(JSON.parse(makeStore(dir)('get',roster)).rows.length,32701);
    assert.throws(()=>s('set',roster,'bad JSON'));
    assert.equal(JSON.parse(s('get',roster)).rows.length,32701);
    assert.throws(()=>s('get','../../bad'));
    s('remove',roster);
    assert.equal(s('get',roster),null);
    assert.equal(s('get',plans),'[]');
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
});
