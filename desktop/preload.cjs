const {contextBridge, ipcRenderer} = require('electron');
function storage(method, key, value) {
  const result = ipcRenderer.sendSync('staffline:storage', method, key, value);
  if (!result?.ok) throw Object.assign(new Error('Staffline storage could not be accessed'),{name:result?.name || 'Error'});
  return result.value;
}
contextBridge.exposeInMainWorld('stafflineDesktop', {
  getItem: key => storage('get', key),
  setItem: (key,value) => storage('set',key,value),
  removeItem: key => storage('remove',key),
  openDraft: url => ipcRenderer.invoke('staffline:mail',url),
});
