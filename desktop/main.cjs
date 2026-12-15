const {app,BrowserWindow,ipcMain,session,shell} = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {makeStore} = require('./store.cjs');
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
    const store=makeStore(path.join(app.getPath('userData'),'staffline-data'));
    ipcMain.on('staffline:storage',(event,...args)=>{
      try{
        if(!isTracker(event))throw Error('Forbidden');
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
