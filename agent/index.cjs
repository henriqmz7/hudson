// Hudson Agent — execução local, sem extensão.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const WEB='https://hudson-bipagem.vercel.app';
const IMILE='https://ds.imile.com/';
const LAB=WEB+'/imile-teste.html';
const routes={saca:'#/DSOperation/OperationManagement/dsOffloadingScan',recebimento:'#/DSOperation/OperationManagement/arrivalScan',expedicao:'#/DSOperation/DispatchManagement/assignDA',cep:'#/DSOperation/WaybillManagement/dsTrackQuery',cadastro:'#/BasicInfo/DSAuthorityManagement/DriverManageCenter'};
const source=fs.readFileSync(path.join(process.env.HUDSON_EXTENSION_DIR||path.join(__dirname,'../extensao'),'content.js'),'utf8');
const begin=source.indexOf('  async function digitar(campo, codigo) {');
const end=source.indexOf('\n  // mensagens',begin);
if(begin<0||end<0)throw Error('Adaptador incompatível com content.js');
const worker=source.slice(0,begin)+`  async function digitar(campo,codigo) {
    campo.setAttribute('data-hudson-agent-scan','1');
    try { await window.hudsonNativeScan(codigo); }
    finally { campo.removeAttribute('data-hudson-agent-scan'); }
  }
`+source.slice(end);
const bridge=fs.readFileSync(path.join(process.env.HUDSON_EXTENSION_DIR||path.join(__dirname,'../extensao'),'hudson.js'),'utf8');
(async()=>{
 const ctx=await chromium.launchPersistentContext(path.join(os.homedir(),'.hudson-agent','profile'),{headless:false});
 const bases=['Imperatriz','Balsas','Estreito'];
 const contexts=new Map(), queues=new Map();
 const pages=new Map(), logins=new Map();
 for(const base of bases){
   const c=await chromium.launchPersistentContext(path.join(os.homedir(),'.hudson-agent','bases',base),{headless:false});
   contexts.set(base,c);
   const login=c.pages()[0]||await c.newPage();
   await login.goto(IMILE);
   logins.set(base,login);
   console.log('Faça login na base '+base+' na janela recém-aberta.');
 }
 const allowed=new Set();
 async function getPage(key,url,context){
   let p=pages.get(key);
   if(!p||p.isClosed()){
     p=await context.newPage();pages.set(key,p);
     await p.exposeBinding('hudsonNativeScan',async ({frame},codigo)=>{
       if(frame!==p.mainFrame()||p.url()!==url||!/^[A-Z0-9-]{6,40}$/.test(codigo))throw Error('Tela ou código inválido');
       const field=p.locator('[data-hudson-agent-scan="1"]');
       if(await field.count()!==1)throw Error('Campo ambíguo');
       await field.fill(codigo,{timeout:5000});
       if(await field.inputValue()!==codigo||p.url()!==url)throw Error('Campo alterado');
       await field.press('Enter',{timeout:5000});
     });
   }
   if(p.url()!==url)await p.goto(url,{waitUntil:'domcontentloaded'});
   if(p.url()!==url)throw Error('Entre na iMile e tente novamente.');
   await p.evaluate(()=>{if(!window.hudsonAgentListener){window.chrome=window.chrome||{};window.chrome.runtime={onMessage:{addListener:fn=>window.hudsonAgentListener=fn}};}});
   await p.evaluate(worker);
   return p;
 }
 async function execute(msg,lab,base){
   const key=msg.tipo==='buscarCep'?'cep':msg.tipo==='cadastrarMotorista'?'cadastro':msg.etapa;
   if(!Object.hasOwn(routes,key)||!['buscarCep','cadastrarMotorista','lancarNaImile'].includes(msg.tipo))throw Error('Operação ainda não migrada');
   if(lab&&(key==='cadastro'||!/^TEST-[A-Z0-9-]{1,30}$/.test(msg.codigo||'')))throw Error('Use códigos fictícios no laboratório');
   if(key!=='cadastro'&&!/^[A-Z0-9-]{6,40}$/.test(msg.codigo||''))throw Error('Código inválido');
   const url=(lab?LAB:IMILE)+routes[key];
   const p=await getPage((lab?'lab:':base+':')+key,url,lab?ctx:contexts.get(base));
   const payload=key==='cep'?{tipo:'consultarCep',codigo:msg.codigo}:key==='cadastro'?{tipo:'cadastrarMotorista',dados:msg.dados}:{tipo:'digitar',codigo:msg.codigo,etapa:key,entregador:msg.entregador,jaNaTela:true,origem:url};
   // Nunca reenviar automaticamente uma operação sem confirmação.
   return p.evaluate(msg=>new Promise(resolve=>{const timer=setTimeout(()=>resolve({ok:false,motivo:'Sem confirmação. Confira a iMile antes de repetir.'}),120000);window.hudsonAgentListener(msg,{},r=>{clearTimeout(timer);resolve(r);});}),payload);
 }
 await ctx.exposeBinding('hudsonAgentRequest',({page,frame},msg)=>{
   if(!allowed.has(page)||frame!==page.mainFrame()||new URL(frame.url()).origin!==WEB)return {ok:false,motivo:'Origem não autorizada'};
   const lab=new URL(frame.url()).pathname==='/teste-hudson.html';
   const base=msg.base;
   if(!lab&&!contexts.has(base))return {ok:false,motivo:'Selecione a base antes de enviar.'};
   const key=lab?'lab':base;
   const task=(queues.get(key)||Promise.resolve()).then(()=>execute(msg,lab,base)).catch(e=>({ok:false,motivo:e.message}));
   queues.set(key,task.then(()=>{}));return task;
 });
 const hudson=await ctx.newPage();allowed.add(hudson);
 await hudson.addInitScript(({bridge,web})=>{
   if(location.origin!==web||window.top!==window)return;
   window.chrome=window.chrome||{};
   window.chrome.runtime={id:'hudson-agent',getManifest:()=>({version:'4.3.0'}),sendMessage:(msg,cb)=>{const sel=document.querySelector('#hudson-agent-base');const base=sel?.value||'';if(base&&sel)sel.disabled=true;return window.hudsonAgentRequest({...msg,base}).then(cb,e=>cb({ok:false,motivo:e.message}));}};
   const init=()=>{if(document.documentElement)(0,eval)(bridge);};
   document.addEventListener('DOMContentLoaded',()=>{
     const panel=document.createElement('label');panel.textContent='Base iMile: ';panel.style.cssText='position:fixed;bottom:12px;left:12px;z-index:2147483647;background:white;color:black;padding:10px;border:1px solid #777;border-radius:8px;font:14px system-ui';
     const select=document.createElement('select');select.id='hudson-agent-base';
     for(const name of ['', 'Imperatriz','Balsas','Estreito'])select.add(new Option(name||'Selecione a base',name));
     panel.append(select);document.body.append(panel);
   },{once:true});
   if(document.documentElement)init();else document.addEventListener('DOMContentLoaded',init,{once:true});
 },{bridge,web:WEB});
 await hudson.goto(WEB);
 await require('./login.cjs')(ctx,logins,hudson);
 
 console.log('Hudson Agent aberto. Entre no Hudson e nas três janelas da iMile. Não use a extensão junto.');
})().catch(e=>{console.error(e);process.exitCode=1;});
