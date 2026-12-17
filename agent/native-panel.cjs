const {BrowserWindow,ipcMain}=require('electron');
const path=require('node:path');
module.exports=async()=>{
 const win=new BrowserWindow({width:520,height:850,minWidth:440,minHeight:550,title:'Hudson Agent',backgroundColor:'#f6f7f9',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 const handlers=new Map();
 const frame={url:()=> 'about:blank'};
 const panel={mainFrame:()=>frame,exposeBinding:async(name,fn)=>handlers.set(name,fn),setContent:async html=>win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html)),bringToFront:async()=>{if(!win.isDestroyed()){win.show();win.focus();}},evaluate:async(fn,arg)=>{if(!win.isDestroyed())return win.webContents.executeJavaScript('('+fn.toString()+')('+JSON.stringify(arg)+')');}};
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',e=>e.preventDefault());
 ipcMain.handle('hudson-panel',async(event,name,data)=>{if(win.isDestroyed()||event.sender!==win.webContents||event.senderFrame!==win.webContents.mainFrame||!event.senderFrame.url.startsWith('data:text/html;charset=utf-8,')||!handlers.has(name))throw Error('Origem inválida');return handlers.get(name)({page:panel,frame},data);});
 win.on('closed',()=>{ipcMain.removeHandler('hudson-panel');require('electron').app.quit();});
 return panel;
};