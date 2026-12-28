const {app,dialog,BrowserWindow}=require('electron');
const path=require('node:path');
if(!app.requestSingleInstanceLock()){app.quit();}else{
 app.on('window-all-closed',()=>{});
 app.whenReady().then(async()=>{
  if(app.isPackaged){
   process.env.PLAYWRIGHT_BROWSERS_PATH=path.join(process.resourcesPath,'browser-runtime');
   process.env.HUDSON_EXTENSION_DIR=path.join(process.resourcesPath,'extensao');
   try{
    if(process.platform==='win32'&&await require('./updater.cjs').checkAtStartup({
     app,dialog,BrowserWindow,updater:require('electron-updater').autoUpdater
    }))return;
   }catch(error){console.warn('Hudson: atualização ignorada:',error.message);}
  }
  require('./index.cjs');
 }).catch(()=>{dialog.showErrorBox('Hudson Agent','Não foi possível iniciar o agente.');app.quit();});
}
