const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const dir=path.join(os.homedir(),'.hudson-agent');
function readLegacy(value){
 // Existing releases used Windows DPAPI via PowerShell. Input is encrypted;
 // only the local Agent migrates it, and neither values nor errors are logged.
 const script='$s=[Console]::In.ReadToEnd(); $v=ConvertTo-SecureString $s; [Console]::Write([System.Net.NetworkCredential]::new("",$v).Password)';
 return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{input:value,encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe']});
}
const expected={Imperatriz:'DS IMT'};
async function inspect(p,base){
 if(!p||p.isClosed())return {state:'closed',label:'Desconectado'};
 if(new URL(p.url()).origin!=='https://ds.imile.com')return {state:'login',label:'Aguardando login'};
 const labels=await p.getByText(/^DS\s+[A-Z0-9-]+\s*\|\s*BRA$/i).allTextContents();
 const unique=[...new Set(labels.map(x=>x.trim().replace(/\s+/g,' ')))];
 if(unique.length!==1)return {state:'pending',label:'Verificando sessão'};
 const station=unique[0].split('|')[0].trim().toUpperCase();
 if(!expected[base])return {state:'unknown',label:'Base não validada: '+station};
 return station===expected[base]?{state:'ok',label:'Conectado · '+station}:{state:'wrong',label:'Base incorreta · '+station};
}
module.exports=async function setup(bases,logins,openBase,openWeb,selectBase,toggleManual){
 const panel=await require('./native-panel.cjs')();
 const {safeStorage}=require('electron');
 const {createStore}=require('./credential-store.cjs');
 const {loginHudson,readCredentials}=require('./hudson-login.cjs');
 const store=createStore({dir,bases,safeStorage,readLegacy});
 let activeBase='',busy=false;
 const pending=new Map();
 let deferredHudson=null;
 function clearDeferred(){if(deferredHudson)clearTimeout(deferredHudson.timer);deferredHudson=null;}
 function deferHudson(base,input){
  clearDeferred();
  const credentials=readCredentials(input);
  if(credentials.state==='invalid')return 'Hudson: preencha um código válido ou e-mail e senha.';
  const data=credentials.state==='session'?{mode:'code',code:''}:credentials.mode==='code'?{mode:'code',code:credentials.code}:{mode:'email',email:credentials.email,password:credentials.password};
  const timer=setTimeout(clearDeferred,5*60*1000);timer.unref?.();
  deferredHudson={base,data,timer};
  return 'Hudson: aguardando a verificação da base na iMile.';
 }
 async function openAndLoginHudson(input){try{return await loginHudson(await openWeb(),input);}catch{return 'Hudson: não foi possível abrir o site.';}}
 async function finishDeferred(base){
  if(deferredHudson?.base!==base)return null;
  const data=deferredHudson.data;clearDeferred();
  return openAndLoginHudson(data);
 }
 const trusted=({page,frame})=>page===panel&&frame===panel.mainFrame()&&frame.url()==='about:blank';
 function clearPending(base){
  const old=pending.get(base);
  if(old)clearTimeout(old.timer);
  pending.delete(base);
 }
 function finishRemember(base,status,request){
  if(status.state!=='ok'||!request||request.fromSaved)return status.label;
  if(!request.remember&&!store.get(base))return status.label;
  const saved=store.remember(base,request.remember?{account:request.account,password:request.password}:null);
  return saved?status.label:status.label+' · A proteção de credenciais não pôde ser atualizada no Windows.';
 }
 async function inspectWhenReady(p,base,ms=12000){
  const deadline=Date.now()+ms;
  let status;
  do{
   status=await inspect(p,base);
   if(status.state!=='pending'||Date.now()>=deadline)return status;
   await new Promise(r=>setTimeout(r,250));
  }while(true);
 }
 function loginOrigin(p){try{return new URL(p.url()).origin==='https://ds-login.imile.com';}catch{return false;}}
 async function credentialHandle(p,locator){
  if(!loginOrigin(p))throw Error('Origem alterada');
  await locator.waitFor({state:'visible',timeout:10000});
  if(!loginOrigin(p)||await locator.count()!==1)throw Error('Campo indisponível');
  const handle=await locator.elementHandle({timeout:3000});
  if(!loginOrigin(p)||!handle)throw Error('Campo indisponível');
  return handle;
 }
 async function connect(base,data){
  if(!data||typeof data.account!=='string'||typeof data.password!=='string'||typeof data.remember!=='boolean')return 'iMile: dados inválidos.';
  const account=data.account.trim(),password=data.password;
  const explicit=Boolean(account||password);
  if(explicit&&(!account||!password||account.length>256||password.length>512))return 'iMile: preencha usuário e senha.';
  const request=explicit?{account,password,remember:data.remember,fromSaved:false}:store.get(base);
  if(request&&!explicit)request.fromSaved=true;
  let p;
  try{
   p=await openBase(base);
   if(new URL(p.url()).origin==='https://ds.imile.com'){
    const status=await inspectWhenReady(p,base);
    return explicit&&status.state==='ok'?status.label+' · Sessão existente mantida. Saia na iMile para trocar de conta.':status.label;
   }
   if(!loginOrigin(p))return 'Abra a tela oficial de login da iMile.';
   if(await p.getByText('Email Verification',{exact:true}).isVisible())return '2FA: digite o código enviado ao e-mail, sem repetir o login.';
   if(!request)return 'iMile: preencha usuário e senha ou faça login na janela oficial.';
   clearPending(base);
   // Pin inputs to the current official document; never follow a redirect with a secret.
   const user=await credentialHandle(p,p.getByPlaceholder('Please enter username',{exact:true}));
   const pass=await credentialHandle(p,p.getByPlaceholder('Please enter password',{exact:true}));
   const button=await credentialHandle(p,p.getByRole('button',{name:'Login',exact:true}));
   if(!loginOrigin(p))throw Error('Origem alterada');
   await user.fill(request.account,{timeout:3000});
   if(!loginOrigin(p))throw Error('Origem alterada');
   await pass.fill(request.password,{timeout:3000});
   if(!loginOrigin(p))throw Error('Origem alterada');
   await button.click({timeout:10000});
   await Promise.any([p.waitForURL(u=>u.origin==='https://ds.imile.com',{timeout:20000}),p.getByText('Email Verification',{exact:true}).waitFor({timeout:20000})]);
   if(loginOrigin(p)&&await p.getByText('Email Verification',{exact:true}).isVisible()){
    if(explicit){
     const timer=setTimeout(()=>clearPending(base),5*60*1000);
     timer.unref?.();
     pending.set(base,{request,timer});
    }
    return '2FA: Código enviado ao e-mail. Digite os seis números abaixo.';
   }
   // Store only after a successful login to the actual selected station.
   return finishRemember(base,await inspectWhenReady(p,base),request);
  }catch{return 'iMile: login não confirmado. Confira a janela, CAPTCHA ou autenticação adicional.';}
 }
 await panel.exposeBinding('selectBase',async (source,base)=>{
  if(!trusted(source)||!bases.includes(base))return 'Base inválida.';
  if(busy)return 'Aguarde a conexão atual.';
  busy=true;
  try{
   if(activeBase!==base){clearPending(activeBase);clearDeferred();}
   await selectBase(base);activeBase=base;
   const p=await openBase(base);return (await inspect(p,base)).label;
  }catch{return activeBase===base?'Não foi possível abrir a base.':'Base não selecionada. Tente novamente.';}
  finally{busy=false;}
 });
 await panel.exposeBinding('connectBoth',async (source,data)=>{
  if(!trusted(source)||!data||!bases.includes(data.base)||data.base!==activeBase)
   return {imile:'Selecione a base antes de conectar.',hudson:'Hudson não iniciado.'};
  if(busy)return {imile:'Aguarde a conexão atual.',hudson:'Aguarde.'};
  busy=true;
  clearDeferred();
  try{
   const imile=await connect(data.base,data.imile);
   // Do not open/login the operational web app before the iMile base is verified:
   // the site can otherwise restore queued scans while the station is unconfirmed.
   const p=logins.get(data.base);
   const status=await inspect(p,data.base).catch(()=>({state:'closed'}));
   let hudson;
   if(status.state==='ok')hudson=await openAndLoginHudson(data.hudson);
   else if(p&&loginOrigin(p)&&await p.getByText('Email Verification',{exact:true}).isVisible().catch(()=>false))
    hudson=deferHudson(data.base,data.hudson);
   else hudson='Hudson: valide a base iMile para conectar. Para consultar o painel, abra o site manualmente.';
   return {imile,hudson};
  }catch{return {imile:'iMile: não foi possível confirmar a conexão.',hudson:'Hudson: aguardando a base.'};}
  finally{busy=false;}
 });
 await panel.exposeBinding('verifyBase',async (source,data)=>{
  if(!trusted(source)||!data||!bases.includes(data.base)||data.base!==activeBase||typeof data.code!=='string'||!/^\d{6}$/.test(data.code))return {imile:'Código inválido.'};
  if(busy)return {imile:'Aguarde a conexão atual.'};
  busy=true;
  const p=logins.get(data.base);
  try{
   if(!p||p.isClosed()||new URL(p.url()).origin!=='https://ds-login.imile.com')return {imile:'Tela de verificação indisponível.'};
   if(!await p.getByText('Email Verification',{exact:true}).isVisible())return {imile:'Abra a verificação na iMile.'};
   const dialogs=p.locator('[role="dialog"]:visible, .MuiDialog-paper:visible').filter({hasText:'Email Verification'});
   const scoped=dialogs.count().then(async n=>n===1?dialogs.locator('input[type="text"]:visible'):null);
   let otp=await scoped;
   if(!otp||await otp.count()!==6){
    // MUI may render the dialog without an accessible role. Find the nearest
    // ancestor of the verification heading containing exactly six text inputs.
    const heading=p.getByText('Email Verification',{exact:true});
    const depth=await heading.evaluate(el=>{for(let i=0;i<12&&el;i++,el=el.parentElement){const inputs=[...el.querySelectorAll('input[type="text"]')].filter(x=>x.getClientRects().length&&!x.disabled&&!x.readOnly);if(inputs.length===6)return i;if(inputs.length>6)break;}return -1;});
    if(depth>=0)otp=heading.locator('xpath='+ (depth?Array(depth).fill('..').join('/') : '.')).locator('input[type="text"]:visible:not(:disabled):not([readonly])');
   }
   if(!otp||await otp.count()!==6){await p.bringToFront();return {imile:'Não encontrei os seis quadradinhos dentro da verificação. Digite o código na iMile.'};}
   for(let i=0;i<6;i++){
    if(new URL(p.url()).origin!=='https://ds-login.imile.com'||!await p.getByText('Email Verification',{exact:true}).isVisible())throw Error('Tela alterada');
    const field=otp.nth(i);
    await field.click({timeout:3000});
    await field.press('ControlOrMeta+a');
    await field.press(data.code[i],{timeout:3000});
   }
   await p.waitForURL(u=>u.origin==='https://ds.imile.com',{timeout:15000});
   const status=await inspectWhenReady(p,data.base);
   const request=pending.get(data.base)?.request;
   clearPending(data.base);
   const imile=finishRemember(data.base,status,request);
   let hudson=null;
   if(status.state==='ok')hudson=await finishDeferred(data.base);
   else if(status.state==='wrong'||status.state==='unknown')clearDeferred();
   return {imile,hudson};
  }catch{return {imile:'Verificação não confirmada. Confira a janela da iMile antes de tentar novamente.'};}
  finally{busy=false;}
 });
 await panel.exposeBinding('toggleManual',async (source,data)=>{
  if(!trusted(source)||!data||!bases.includes(data.base)||data.base!==activeBase||typeof data.visible!=='boolean')return 'Origem inválida.';
  if(busy)return 'Aguarde a conexão atual.';
  busy=true;
  try{
   // Relaunching the browser may invalidate an in-flight challenge. Never reuse
   // a submitted OTP or pending credentials across the mode switch.
   clearPending(data.base);clearDeferred();
   return await toggleManual(data.base,data.visible);
  }catch{return 'Não foi possível trocar o modo da iMile.';}
  finally{busy=false;}
 });
 await panel.exposeBinding('openHudson',async source=>{if(trusted(source)&&!busy){try{await openWeb();return true;}catch{return false;}}return false;});
 await panel.exposeBinding('startup',async ({page,frame},enabled)=>{if(page!==panel||frame!==panel.mainFrame()||frame.url()!=='about:blank'||typeof enabled!=='boolean'||!process.versions.electron)return false;const {app}=require('electron');if(!app.isPackaged)return false;app.setLoginItemSettings({openAtLogin:enabled});return app.getLoginItemSettings().openAtLogin;});
 await panel.setContent(require('./panel.cjs')(bases));
 await panel.bringToFront();
 let checking=false;
 const timer=setInterval(async()=>{
 if(checking||busy)return;checking=true;
 try{
  for(const base of bases){
   const p=logins.get(base);if(!p)continue;
   const status=await inspect(p,base).catch(()=>({state:'pending',label:'Verificando sessão'}));
   await panel.evaluate(({base,status})=>{
    const section=document.querySelector('section[data-section="'+base+'"]');
    const badge=section.querySelector('.status');
    badge.textContent=status.label;
    badge.style.color=status.state==='ok'?'#16803d':status.state==='wrong'?'#b42318':'';
    section.querySelector('.imile-fields').hidden=status.state==='ok';
   },{base,status});
   // Also handle verification completed manually in the official browser.
   if(!busy&&base===activeBase&&status.state==='ok'&&deferredHudson?.base===base){
    busy=true;
    try{
     const request=pending.get(base)?.request;
     clearPending(base);
     const imile=finishRemember(base,status,request);
     const hudson=await finishDeferred(base);
     await panel.evaluate(({base,imile,hudson})=>{
      document.querySelector('section[data-section="'+base+'"] .imile-result').textContent=imile;
      if(hudson)document.getElementById('hudson-result').textContent=hudson;
     },{base,imile,hudson});
    }finally{busy=false;}
   }
  }
 }catch{}finally{checking=false;}
 },1500);timer.unref();

};

module.exports.inspect=inspect;
