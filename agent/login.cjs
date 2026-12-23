const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const dir=path.join(os.homedir(),'.hudson-agent');
function protect(value,decrypt=false){
 const script=decrypt?'$s=[Console]::In.ReadToEnd(); $v=ConvertTo-SecureString $s; [Console]::Write([System.Net.NetworkCredential]::new("",$v).Password)':'$s=[Console]::In.ReadToEnd(); [Console]::Write((ConvertTo-SecureString $s -AsPlainText -Force | ConvertFrom-SecureString))';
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
 const file=path.join(dir,'credentials.dpapi');
 let saved={};
 try{saved=JSON.parse(protect(fs.readFileSync(file,'utf8'),true));}catch{}
 async function connect(base,account,password){
  let p;try{p=await openBase(base);}catch{return 'Não foi possível abrir a base.';}
  if(new URL(p.url()).origin==='https://ds.imile.com')return (await inspect(p,base)).label;
  if(new URL(p.url()).origin!=='https://ds-login.imile.com')return 'Abra a tela oficial de login.';
  const user=p.getByPlaceholder('Please enter username',{exact:true});
  const pass=p.getByPlaceholder('Please enter password',{exact:true});
  const button=p.getByRole('button',{name:'Login',exact:true});
  try{
   await user.waitFor({timeout:10000});
   if(new URL(p.url()).origin!=='https://ds-login.imile.com')throw Error();
   await user.fill(account);await pass.fill(password);
   if(new URL(p.url()).origin!=='https://ds-login.imile.com')throw Error();
   await button.click({timeout:10000});
   await Promise.race([p.waitForURL(u=>u.origin==='https://ds.imile.com',{timeout:20000}),p.getByText('Email Verification',{exact:true}).waitFor({timeout:20000})]);
   if(new URL(p.url()).origin==='https://ds-login.imile.com')return '2FA: Código enviado ao e-mail. Digite os seis números abaixo.';
   return (await inspect(p,base)).label;
  }catch{return 'Login não confirmado. Use Abrir iMile manualmente se houver CAPTCHA ou autenticação adicional.';}
 }
 await panel.exposeBinding('selectBase',async ({page,frame},base)=>{
 if(page!==panel||frame!==panel.mainFrame()||frame.url()!=='about:blank'||!bases.includes(base))return 'Base inválida.';
 try{await selectBase(base);const p=await openBase(base);return (await inspect(p,base)).label;}catch{return 'Não foi possível abrir a base.';}
 });
 await panel.exposeBinding('configureBase',async ({page,frame},data)=>{
  if(page!==panel||frame!==panel.mainFrame()||frame.url()!=='about:blank'||!bases.includes(data.base))return 'Origem inválida.';
  const {base,account,password,remember}=data;
  if(!account&&!password&&saved[base])return connect(base,saved[base].account,saved[base].password);
  if(!account&&!password){try{await openBase(base);return 'Preencha usuário e senha ou use Abrir iMile manualmente.';}catch{return 'Não foi possível abrir a base.';}}
  if(typeof account!=='string'||typeof password!=='string'||!account||!password||account.length>256||password.length>512)return 'Preencha usuário e senha.';
  try{
   if(remember)saved[base]={account,password};else delete saved[base];
   fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(file,protect(JSON.stringify(saved)));
  }catch{return 'Não foi possível proteger as credenciais no Windows.';}
  return connect(base,account,password);
 });
 await panel.exposeBinding('verifyBase',async ({page,frame},data)=>{
  if(page!==panel||frame!==panel.mainFrame()||frame.url()!=='about:blank'||!bases.includes(data.base)||typeof data.code!=='string'||!/^\d{6}$/.test(data.code))return 'Código inválido.';
  const p=logins.get(data.base);
  try{
   if(!p||p.isClosed()||new URL(p.url()).origin!=='https://ds-login.imile.com')return 'Tela de verificação indisponível.';
   if(!await p.getByText('Email Verification',{exact:true}).isVisible())return 'Abra a verificação na iMile.';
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
   if(!otp||await otp.count()!==6){return 'Não encontrei os seis campos. Use Abrir iMile manualmente.';}
   for(let i=0;i<6;i++){
    if(new URL(p.url()).origin!=='https://ds-login.imile.com'||!await p.getByText('Email Verification',{exact:true}).isVisible())throw Error('Tela alterada');
    const field=otp.nth(i);
    await field.click({timeout:3000});
    await field.press('ControlOrMeta+a');
    await field.press(data.code[i],{timeout:3000});
   }
   await p.waitForURL(u=>u.origin==='https://ds.imile.com',{timeout:15000});
   return (await inspect(p,data.base)).label;
  }catch{return 'Verificação não confirmada. Use Abrir iMile manualmente para conferir antes de tentar novamente.';}
 });
 await panel.exposeBinding('toggleManual',async ({page,frame},data)=>{
  if(page!==panel||frame!==panel.mainFrame()||frame.url()!=='about:blank'||!data||!bases.includes(data.base)||typeof data.visible!=='boolean')return 'Origem inválida.';
  return toggleManual(data.base,data.visible);
 });
 await panel.exposeBinding('openHudson',async ({page,frame})=>{if(page===panel&&frame===panel.mainFrame()&&frame.url()==='about:blank')await openWeb();});
 await panel.exposeBinding('startup',async ({page,frame},enabled)=>{if(page!==panel||frame!==panel.mainFrame()||frame.url()!=='about:blank'||typeof enabled!=='boolean'||!process.versions.electron)return false;const {app}=require('electron');if(!app.isPackaged)return false;app.setLoginItemSettings({openAtLogin:enabled});return app.getLoginItemSettings().openAtLogin;});
 await panel.setContent(require('./panel.cjs')(bases));
 await panel.bringToFront();
 let checking=false;
 const timer=setInterval(async()=>{
 if(checking)return;checking=true;
 try{for(const base of bases){const p=logins.get(base);if(!p)continue;const status=await inspect(p,base).catch(()=>({state:'pending',label:'Verificando sessão'}));await panel.evaluate(({base,status})=>{const section=document.querySelector('section[data-section="'+base+'"]');const badge=section.querySelector('.status');badge.textContent=status.label;badge.style.color=status.state==='ok'?'#16803d':status.state==='wrong'?'#b42318':'';for(const el of section.querySelectorAll('form > input, form > label, form > button, .otp'))el.hidden=status.state==='ok';},{base,status});}}catch{}finally{checking=false;}
 },1500);timer.unref();

};

module.exports.inspect=inspect;
