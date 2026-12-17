const {app,dialog}=require('electron');
const path=require('node:path');
if(!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('window-all-closed',()=>{});
 app.whenReady().then(()=>{
  if(app.isPackaged){process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(process.resourcesPath,'browser-runtime');process.env.HUDSON_EXTENSION_DIR=path.join(process.resourcesPath,'extensao');}
  require('./index.cjs');
 }).catch(()=>{dialog.showErrorBox('Hudson Agent','Não foi possível iniciar o agente.');app.quit();});
}
