const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createMail,mailbox,sampleSubject,sampleBody}=require('./mail.cjs');
const target={kind:'roster',to:'player@example.test',text:'Synthetic plan only',date:'2027-01-18'};

function fixture(){
  const state={log:{},confirmed:[],sent:[],allow:true,error:null};
  const server=()=>createMail({
    transport:()=>({sendMail:async message=>{
      state.sent.push(message);
      if(state.error)throw Object.assign(Error(),{code:state.error});
      return {accepted:[message.to]};
    }}),
    confirm:async m=>{state.confirmed.push(m);return state.allow},
    readLog:()=>({...state.log}),writeLog:log=>{state.log={...log}},
    now:()=>Date.UTC(2027,0,19),
  });
  const set=mail=>mail.configure('coach@gmail.com','abcdefghijklmnop');
  return {state,server,set};
}
test('single mailbox validation prevents extra recipients and header injection',()=>{
  for(const value of ['a@foo.test,b@bar.test','a@b.test\r\nBcc:x@y.test','x <a@b.test>','a@-bad.test','a@a..test'])
    assert.equal(mailbox(value),null);
});
test('sender is explicit; cancellation means no external transport call; accepted duplicates are held across restart',async()=>{
  const {state,server,set}=fixture(),m=server();
  assert.equal((await m.send(target)).ok,false);
  assert.equal(set(m).ok,true);
  state.allow=false;
  assert.match((await m.send(target)).message,/Cancelled/);
  assert.equal(state.sent.length,0);
  state.allow=true;
  assert.equal((await m.send(target)).ok,true);
  assert.deepEqual(state.sent[0],{from:'coach@gmail.com',to:target.to,subject:'Your practice plan',text:target.text});
  const next=server();set(next);
  assert.match((await next.send(target)).message,/already accepted/);
  assert.equal(state.sent.length,1);
});
test('test never sends to a different address; private sample text matches the renderer',async()=>{
  const {state,server,set}=fixture(),m=server();set(m);
  assert.equal((await m.send({kind:'test',to:target.to,name:'Test'})).ok,false);
  assert.equal(state.sent.length,0);
  assert.equal((await m.send({kind:'test',to:'coach@gmail.com',name:'Test'})).ok,true);
  assert.equal(state.sent[0].subject,sampleSubject);
  assert.equal(state.sent[0].text,sampleBody('Test'));
  assert.ok(fs.readFileSync('Pitcher_Tracker.html','utf8').includes(sampleBody('Test').split('Hi Test,')[1].replace(/\n/g,'\\n')));
});
test('unknown send result is held; rejected Gmail auth allows corrected credentials',async()=>{
  const {state,server,set}=fixture(),m=server();set(m);
  state.error='ETIMEDOUT';
  assert.match((await m.send(target)).message,/No automatic retry/);
  assert.match((await m.send(target)).message,/already attempted/);
  const next={...target,date:'2027-01-20'};
  state.error='EAUTH';
  assert.match((await m.send(next)).message,/rejected the sender/);
  state.error=null;
  assert.equal((await m.send(next)).ok,true);
});
