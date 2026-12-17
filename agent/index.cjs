// Hudson Agent — execução local, sem extensão.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const WEB='https://hudson-bipagem.vercel.app';
const IMILE='https://ds.imile.com/';
const LAB=WEB+'/imile-teste.html';
const routes={saca:'#/DSOperation/OperationManagement/dsOffloadingScan',recebimento:'#/DSOperation/OperationManagement/arrivalScan',expedicao:'#/DSOperation/DispatchManagement/assignDA',cep:'#/DSOperation/WaybillManagement/dsTrackQuery',cadastro:'#/BasicInfo/DSAuthorityManagement/DriverManageCenter'};
const source=fs.readFileSync(path.join(__dirname,'../extensao/content.js'),'utf8');
const begin=source.indexOf('  async function digitar(campo, codigo) {');
const end=source.indexOf('\n  // mensagens',begin);
if(begin<0||end<0)throw Error('Adaptador incompatível com content.js');
const worker=source.slice(0,begin)+`  async function digitar(campo,codigo) {
    campo.setAttribute('data-hudson-agent-scan','1');
    try { await window.hudsonNativeScan(codigo); }
    finally { campo.removeAttribute('data-hudson-agent-scan'); }
  }
`+source.slice(end);
const bridge=fs.readFileSync(path.join(__dirname,'../extensao/hudson.js'),'utf8');
(async()=>{
 const ctx=await chromium.launchPersistentContext(path.join(os.homedir(),'.hudson-agent','profile'),{headless:false});
 const pages=new Map(); let queue=Promise.resolve();
 const allowed=new Set();
 async function getPage(key,url){
   let p=pages.get(key);
   if(!p||p.isClosed()){
     p=await ctx.newPage();pages.set(key,p);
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
 async function execute(msg,lab){
   const key=msg.tipo==='buscarCep'?'cep':msg.tipo==='cadastrarMotorista'?'cadastro':msg.etapa;
   if(!Object.hasOwn(routes,key)||!['buscarCep','cadastrarMotorista','lancarNaImile'].includes(msg.tipo))throw Error('Operação ainda não migrada');
   if(lab&&(key==='cadastro'||!/^TEST-[A-Z0-9-]{1,30}$/.test(msg.codigo||'')))throw Error('Use códigos fictícios no laboratório');
   if(key!=='cadastro'&&!/^[A-Z0-9-]{6,40}$/.test(msg.codigo||''))throw Error('Código inválido');
   const url=(lab?LAB:IMILE)+routes[key];
   const p=await getPage((lab?'lab:':'prod:')+key,url);
   const payload=key==='cep'?{tipo:'consultarCep',codigo:msg.codigo}:key==='cadastro'?{tipo:'cadastrarMotorista',dados:msg.dados}:{tipo:'digitar',codigo:msg.codigo,etapa:key,entregador:msg.entregador,jaNaTela:true,origem:url};
   // Nunca reenviar automaticamente uma operação sem confirmação.
   return p.evaluate(msg=>new Promise(resolve=>{const timer=setTimeout(()=>resolve({ok:false,motivo:'Sem confirmação. Confira a iMile antes de repetir.'}),120000);window.hudsonAgentListener(msg,{},r=>{clearTimeout(timer);resolve(r);});}),payload);
 }
 await ctx.exposeBinding('hudsonAgentRequest',({page,frame},msg)=>{
   if(!allowed.has(page)||frame!==page.mainFrame()||new URL(frame.url()).origin!==WEB)return {ok:false,motivo:'Origem não autorizada'};
   const lab=new URL(frame.url()).pathname==='/teste-hudson.html';
   const task=queue.then(()=>execute(msg,lab)).catch(e=>({ok:false,motivo:e.message}));
   queue=task.then(()=>{});return task;
 });
 const hudson=await ctx.newPage();allowed.add(hudson);
 await hudson.addInitScript(({bridge,web})=>{
   if(location.origin!==web||window.top!==window)return;
   window.chrome=window.chrome||{};
   window.chrome.runtime={id:'hudson-agent',getManifest:()=>({version:'4.0.0'}),sendMessage:(msg,cb)=>window.hudsonAgentRequest(msg).then(cb,e=>cb({ok:false,motivo:e.message}))};
   const init=()=>{if(document.documentElement)(0,eval)(bridge);};
   if(document.documentElement)init();else document.addEventListener('DOMContentLoaded',init,{once:true});
 },{bridge,web:WEB});
 await hudson.goto(WEB);
 const login=await ctx.newPage();await login.goto(IMILE);
 console.log('Hudson Agent aberto. Entre na iMile e no Hudson neste navegador. Não use a extensão junto.');
})().catch(e=>{console.error(e);process.exitCode=1;});
