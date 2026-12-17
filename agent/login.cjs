const {execFileSync}=require('node:child_process');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const dir=path.join(os.homedir(),'.hudson-agent');
function protect(value,decrypt=false){
 const script=decrypt?'$s=[Console]::In.ReadToEnd(); $v=ConvertTo-SecureString $s; [Console]::Write([System.Net.NetworkCredential]::new("",$v).Password)':'$s=[Console]::In.ReadToEnd(); [Console]::Write((ConvertTo-SecureString $s -AsPlainText -Force | ConvertFrom-SecureString))';
 return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{input:value,encoding:'utf8',windowsHide:true,stdio:['pipe','pipe','pipe']});
}
module.exports=async function setup(ctx,logins){
 const panel=await ctx.newPage();
 const bases=[...logins.keys()];
 const file=path.join(dir,'credentials.dpapi');
 let saved={};
 try{saved=JSON.parse(protect(fs.readFileSync(file,'utf8'),true));}catch{}
 async function connect(base,account,password){
  const p=logins.get(base);
  if(!p||p.isClosed())return 'Janela fechada; reinicie o agente.';
  if(new URL(p.url()).origin==='https://ds.imile.com')return 'Sessão aberta; confira a identidade da base na iMile.';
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
   return 'Sessão aberta; confira a identidade da base.';
  }catch{return 'Login não confirmado. Confira a janela, CAPTCHA ou autenticação adicional.';}
 }
 await panel.exposeBinding('configureBase',async ({page,frame},data)=>{
  if(page!==panel||frame!==panel.mainFrame()||frame.url()!=='about:blank'||!bases.includes(data.base))return 'Origem inválida.';
  const {base,account,password,remember}=data;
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
   if(!otp||await otp.count()!==6){await p.bringToFront();return 'Não encontrei os seis quadradinhos dentro da verificação. Digite o código na iMile.';}
   for(let i=0;i<6;i++){
    if(new URL(p.url()).origin!=='https://ds-login.imile.com'||!await p.getByText('Email Verification',{exact:true}).isVisible())throw Error('Tela alterada');
    const field=otp.nth(i);
    await field.click({timeout:3000});
    await field.press('ControlOrMeta+a');
    await field.press(data.code[i],{timeout:3000});
   }
   await p.waitForURL(u=>u.origin==='https://ds.imile.com',{timeout:15000});
   return 'Sessão aberta; confira a identidade da base.';
  }catch{return 'Verificação não confirmada. Confira a janela da iMile antes de tentar novamente.';}
 });
 await panel.setContent('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'"><title>Hudson Agent | Conexões</title><style>body{font:16px system-ui;background:#f1f5f9;color:#172b40;max-width:800px;margin:40px auto;padding:20px}section{background:white;border:1px solid #ccd5df;border-radius:12px;padding:20px;margin:15px 0}input,button{font:inherit;padding:10px;margin:6px;border:1px solid #aab6c4;border-radius:6px}button{background:#17334c;color:white}small{display:block}</style><h1>Hudson Agent</h1><p>Conexões independentes da iMile</p>'+bases.map(base=>'<section><h2>'+base+'</h2><form data-base="'+base+'"><input name="account" placeholder="Usuário" required autocomplete="off"><input name="password" type="password" placeholder="Senha" required autocomplete="off"><label><input type="checkbox" name="remember">Salvar neste Windows</label><button>Conectar</button><small role="status"></small><div><input name="otp" placeholder="Código de 6 dígitos" inputmode="numeric" maxlength="6" autocomplete="off"><button type="button" class="verify">Verificar código</button></div></form></section>').join('')+'<script>for(const f of document.forms){f.querySelector(".verify").onclick=async()=>{const b=f.querySelector(".verify"),s=f.querySelector("small");b.disabled=true;try{s.textContent=await window.verifyBase({base:f.dataset.base,code:f.otp.value});}catch{s.textContent="Falha na verificação";}finally{f.otp.value="";b.disabled=false;}};f.onsubmit=async e=>{e.preventDefault();const b=f.querySelector("button"),s=f.querySelector("small");b.disabled=true;s.textContent="Conectando...";try{s.textContent=await window.configureBase({base:f.dataset.base,account:f.account.value,password:f.password.value,remember:f.remember.checked});}catch{s.textContent="Falha na conexão";}finally{f.password.value="";b.disabled=false;}};}</script>');
 await panel.bringToFront();
 for(const base of bases){if(saved[base]){const result=await connect(base,saved[base].account,saved[base].password);await panel.evaluate(({base,result})=>{document.querySelector('form[data-base="'+base+'"] small').textContent=result;},{base,result});}}
};
