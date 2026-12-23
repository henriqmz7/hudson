// Login through the official Hudson page; no credentials or tokens are persisted here.
const WEB='https://hudson-bipagem.vercel.app';
function official(page){
 try{const u=new URL(page.url());return u.origin===WEB&&u.pathname==='/'&&!u.username&&!u.password;}catch{return false;}
}
function readCredentials(input){
 if(!input||typeof input!=='object')return {state:'invalid'};
 if(input.mode==='code'&&typeof input.code==='string'){
  const code=input.code.trim();
  if(!code)return {state:'session'};
  return /^\d{10,11}$/.test(code)?{state:'ready',mode:'code',code}:{state:'invalid'};
 }
 if(input.mode==='email'&&typeof input.email==='string'&&typeof input.password==='string'){
  const email=input.email.trim(),password=input.password;
  if(!email&&!password)return {state:'session'};
  return email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&password.length>0&&password.length<=512?
   {state:'ready',mode:'email',email,password}:{state:'invalid'};
 }
 return {state:'invalid'};
}
async function field(page,selector){
 if(!official(page))throw Error('Origem alterada');
 const loc=page.locator(selector);
 await loc.waitFor({state:'visible',timeout:10000});
 if(!official(page)||await loc.count()!==1)throw Error('Campo indisponível');
 // An element handle belongs to one document. Do not use a locator that could
 // resolve again after a navigation when filling credentials.
 const handle=await loc.elementHandle({timeout:3000});
 if(!official(page)||!handle)throw Error('Campo indisponível');
 return handle;
}
async function loginHudson(page,input){
 const credentials=readCredentials(input);
 if(credentials.state==='invalid')return 'Hudson: preencha um código válido ou e-mail e senha.';
 if(!page||!official(page))return 'Hudson: abra a página principal oficial para entrar.';
 const login=page.locator('#tela-login');
 const app=page.locator('#tela-app');
 let secretFields=[];
 try{
  await page.locator('#tela-login:visible, #tela-app:visible').first().waitFor({state:'visible',timeout:15000});
  if(!official(page))throw Error('Origem alterada');
  if(await app.isVisible()&&!await login.isVisible())return credentials.state==='ready'
   ?'Hudson: sessão ativa mantida. Para trocar de conta, saia no site primeiro.'
   :'Hudson conectado.';
  if(!await login.isVisible()||await app.isVisible())throw Error('Tela ambígua');
  if(credentials.state!=='ready')return 'Hudson: sessão expirada ou ausente. Preencha o acesso no Agent ou entre no site.';
  const code=credentials.mode==='code';
  const mode=await field(page,code?'#modo-codigo':'#modo-email');
  await mode.click({timeout:3000});
  if(code){
   const secret=await field(page,'#form-hudson #hudson-codigo');
   secretFields.push(secret);
   if(!official(page))throw Error('Origem alterada');
   await secret.fill(credentials.code,{timeout:3000});
  }else{
   const email=await field(page,'#form-login #login-email');
   if(!official(page))throw Error('Origem alterada');
   await email.fill(credentials.email,{timeout:3000});
   const secret=await field(page,'#form-login #login-senha');
   secretFields.push(secret);
   if(!official(page))throw Error('Origem alterada');
   await secret.fill(credentials.password,{timeout:3000});
  }
  const submit=await field(page,(code?'#form-hudson':'#form-login')+' button[type="submit"]');
  if(!official(page))throw Error('Origem alterada');
  await submit.click({timeout:3000});
  // Only the app's visible authenticated UI counts; its normal Supabase
  // authentication and hudson_perfil authorization remain in control.
  await page.locator('#tela-app:visible, #login-erro:not(:empty):visible').first().waitFor({state:'visible',timeout:25000});
  return official(page)&&await app.isVisible()&&!await login.isVisible()
   ?'Hudson conectado.':'Hudson: login não confirmado. Confira os dados ou conclua a autenticação no site.';
 }catch{return 'Hudson: login não confirmado. Confira o site, CAPTCHA ou autenticação adicional.';}
 finally{
  for(const handle of secretFields){
   // Clear only the pinned elements still present on the official document.
   if(official(page))await handle.fill('',{timeout:1000}).catch(()=>{});
   await handle.dispose().catch(()=>{});
  }
 }
}
module.exports={loginHudson,readCredentials,official};