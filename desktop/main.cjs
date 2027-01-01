const {app,BrowserWindow,ipcMain,session,shell,dialog} = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {makeStore} = require('./store.cjs');
const backup = require('./backup.cjs');
const {createMail} = require('./mail.cjs');
const nodemailer = require('nodemailer');
const base = path.join(__dirname,'..');
const tracker = pathToFileURL(path.join(base,'Pitcher_Tracker.html')).href;
const recap = pathToFileURL(path.join(base,'Single_Session.html')).href;
let win;
const page = raw => raw?.split('#')[0];
const isTracker = event => event.sender === win?.webContents &&
  event.senderFrame?.top === event.senderFrame && page(event.senderFrame?.url) === tracker;

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance',()=>{if(win?.isMinimized())win.restore();win?.focus()});
  app.on('window-all-closed',()=>app.quit());
  app.whenReady().then(()=>{
    session.defaultSession.setPermissionCheckHandler(()=>false);
    session.defaultSession.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','ws://*/*','wss://*/*']},(_details,cb)=>cb({cancel:true}));
    const dataDir=path.join(app.getPath('userData'),'staffline-data');
    const store=makeStore(dataDir);
    let backupBusy=false;
    const filters=[{name:'Staffline backups',extensions:['staffline-backup']}];
    async function chooseBackup(data,prefix){
      const date=new Date().toISOString().slice(0,19).replace(/:/g,'-');
      const target=await dialog.showSaveDialog(win,{
        title:prefix==='recovery'?'Save a recovery copy before replacing this roster':'Save Staffline backup',
        defaultPath:'Staffline-'+prefix+'-'+date+'.staffline-backup',filters,
      });
      if(target.canceled||!target.filePath)return false;
      const rel=path.relative(dataDir,path.resolve(target.filePath));
      if(!rel||(!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel)))
        throw Error('Choose a folder outside Staffline app storage.');
      backup.save(target.filePath,data);
      return true;
    }
    const audit='staffline-mail-audit';
    const mail=createMail({
      transport: ({email,password})=>nodemailer.createTransport({
        host:'smtp.gmail.com',port:465,secure:true,auth:{user:email,pass:password},
        disableFileAccess:true,disableUrlAccess:true,connectionTimeout:12000,
        greetingTimeout:12000,socketTimeout:20000,tls:{minVersion:'TLSv1.2'},
      }),
      readLog:()=>JSON.parse(store('get',audit)||'{}'),
      writeLog:state=>store('set',audit,JSON.stringify(state)),
      confirm:async ({from,to,subject,text})=>{
        const choice=await dialog.showMessageBox(win,{
          type:'question',title:'Confirm email',message:'Send this email?',
          detail:'From: '+from+'\nTo: '+to+'\nSubject: '+subject+'\n\n'+text,
          buttons:['Cancel','Send email'],defaultId:0,cancelId:0,noLink:true,
        });
        return choice.response===1;
      }
    });
    ipcMain.handle('staffline:configure-sender',(e,email,pass)=>isTracker(e)?mail.configure(email,pass):null);
    ipcMain.handle('staffline:disconnect-sender',e=>isTracker(e)?mail.disconnect():null);
    ipcMain.handle('staffline:send-mail',(e,request)=>isTracker(e)&&request&&typeof request==='object'?mail.send(request):null);
    ipcMain.handle('staffline:backup',async(e,action)=>{
      if(!isTracker(e)||backupBusy||!['export','restore'].includes(action))return 'Unavailable';
      backupBusy=true;
      try{
        const current=backup.snapshot(store);
        if(action==='export')return await chooseBackup(current,'backup')?'Exported':'Cancelled';
        const picked=await dialog.showOpenDialog(win,{title:'Choose a Staffline backup',properties:['openFile'],filters});
        if(picked.canceled||!picked.filePaths[0])return 'Cancelled';
        let next;
        try{next=backup.load(picked.filePaths[0])}catch{return 'Invalid'}
        const count=data=>(data.roster?.rows.length??0).toLocaleString('en-US')+' pitches, '+(data.roster?.assignments?.length??0)+' assignments and '+data.plans.length+' templates';
        const replace=await dialog.showMessageBox(win,{type:'warning',title:'Restore Staffline backup',
          message:'Replace the roster, assignments, coach notes and templates?',
          detail:'On this PC: '+count(current)+'.\nFrom backup: '+count(next)+'.\n\nThis replaces, not merges. Saved roster emails must be added and verified again. Email send history and test player are unchanged.',
          buttons:['Cancel','Continue'],defaultId:0,cancelId:0,noLink:true});
        if(replace.response!==1)return 'Cancelled';
        if((current.roster||current.plans.length)&&!await chooseBackup(current,'recovery'))return 'Cancelled';
        const removed=backup.restore(store,next);
        mail.disconnect();
        return removed?'Restored':'RestoredCleanupWarning';
      }catch(err){return err.code==='EEXIST'?'Exists':'Unavailable'}
      finally{backupBusy=false}
    });
    ipcMain.on('staffline:storage',(event,...args)=>{
      try{
        if(!isTracker(event)||args[1]===audit||(backupBusy&&args[0]!=='get'))throw Error('Forbidden');
        event.returnValue={ok:true,value:store(...args)};
      }catch(e){event.returnValue={ok:false,name:e.name}}
    });
    ipcMain.handle('staffline:mail',async(event,url)=>{
      if(!isTracker(event)||typeof url!=='string'||url.length>1800||
         !/^mailto:[^?\s]+\?subject=[^&]*&body=[^&]*$/.test(url)||
         /[\r\n]/.test(url)||/%0[ad]/i.test(url.split('&body=')[0]))return false;
      try{await shell.openExternal(url);return true}catch{return false}
    });
    win=new BrowserWindow({width:1200,height:850,minWidth:360,minHeight:520,autoHideMenuBar:true,
      webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',(e,url)=>{if(![tracker,recap].includes(page(url)))e.preventDefault()});
    win.loadFile(path.join(base,'Pitcher_Tracker.html'));
  });
}
