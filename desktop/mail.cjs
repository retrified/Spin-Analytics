const {createHash}=require('node:crypto');

function mailbox(value){
  if(typeof value!=='string'||value.length>254||!/^[-a-z0-9.!#$%&'*+/=?^_`{|}~]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(value))return null;
  const [local,domain]=value.split('@');
  if(local.length>64||local.startsWith('.')||local.endsWith('.')||value.includes('..')||
     domain.split('.').some(x=>x.startsWith('-')||x.endsWith('-')))return null;
  return value;
}
const sampleSubject='Staffline test: Sample practice plan';
const sampleBody=name=>'Hi '+name+',\n\nPractice plan: Easy catch and command work\n\nStart with an easy catch play warm-up, then work on fastball command at comfortable effort. This is a sample to verify email delivery, not a change to your throwing program.';
const bad=(message)=>({ok:false,message});

function createMail({transport,confirm,readLog,writeLog,now=Date.now}){
  let sender=null,busy=false;
  return {
    configure(email, password){
      if(busy)return bad('Wait for the current send.');
      const pass=typeof password==='string'?password.replace(/\s+/g,''):'';
      if(!mailbox(email)||!/@gmail\.com$/i.test(email)||!/^[a-z]{16}$/i.test(pass))
        return bad('Use a Gmail address and a 16-character Google app password.');
      sender={email,password:pass};
      return {ok:true,message:'Sender set for this session. Gmail will verify it on the first send.'};
    },
    disconnect(){if(busy)return bad('Wait for the current send.');sender=null;return {ok:true,message:'Sender disconnected.'}},
    async send({to,text,kind,date,name}={}){
      const settings=sender;
      if(!settings)return bad('Set up a Gmail sender first, or open the draft in your email app.');
      if(busy)return bad('A message is already being handled.');
      const sample=kind==='test';
      if(!mailbox(to)||!['test','roster'].includes(kind))return bad('Check the email address.');
      if(sample){
        if(to.toLowerCase()!==settings.email.toLowerCase()||typeof name!=='string'||!/^[^\r\n]{1,80}$/.test(name))
          return bad('A sample can only go to the Gmail sender address.');
        text=sampleBody(name);
        date=new Date(now()).toISOString().slice(0,10);
      }
      if(typeof text!=='string'||!text.trim()||text.length>10000||typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))
        return bad('The draft or session date is invalid.');
      const subject=sample?sampleSubject:'Your practice plan';
      const key=createHash('sha256').update(JSON.stringify([settings.email.toLowerCase(),to.toLowerCase(),date,subject,text.replace(/\r\n/g,'\n')])).digest('hex');
      busy=true;
      let log;
      let marked=false;
      try{
        log=readLog();
        if(log[key])return bad(log[key]==='sent'?'This copy was already accepted by Gmail.':'A send was already attempted. Check Sent before trying again.');
        const message={from:settings.email,to,subject,text};
        if(!await confirm(message))return bad('Cancelled. No email was sent.');
        log[key]='attempted';
        writeLog(log);
        marked=true;
        const result=await transport(settings).sendMail(message);
        if(!result.accepted?.some(x=>typeof x==='string'&&x.toLowerCase()===to.toLowerCase()))
          return bad('Gmail acceptance was not confirmed. Check Sent; it won’t retry automatically.');
        log[key]='sent';
        writeLog(log);
        return {ok:true,message:'Gmail accepted this email. Check the inbox for delivery.'};
      }catch(error){
        if(marked&&error.code==='EAUTH'){
          delete log[key];
          try{writeLog(log)}catch{}
          return bad('Gmail rejected the sender credentials. Check the account and app password.');
        }
        return bad(marked?'Delivery could not be confirmed. Check Gmail Sent. No automatic retry.':'Email could not be prepared. No send was attempted.');
      }finally{busy=false}
    }
  };
}
module.exports={createMail,mailbox,sampleSubject,sampleBody};
