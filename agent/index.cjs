// Hudson Agent — execução local, sem extensão.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {randomUUID}=require('node:crypto');
const agentVersion=require('./package.json').version;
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
 let ctx, hudson, webOpening, selectedBase='', baseChanging=false;
 const {inspect}=require('./login.cjs');
 const bases=['Imperatriz','Balsas','Estreito'];
 const contexts=new Map(), queues=new Map();
 const pages=new Map(), logins=new Map();
 const opening=new Map(), manualBases=new Set(), switching=new Set();
 async function openBase(base){
   if(!bases.includes(base))throw Error('Base inválida');
   if(opening.has(base))return opening.get(base);
   const task=(async()=>{
     let c=contexts.get(base);
     if(!c){c=await chromium.launchPersistentContext(path.join(os.homedir(),'.hudson-agent','bases',base),{headless:!manualBases.has(base),channel:'chromium',locale:'pt-BR'});contexts.set(base,c);c.on('close',()=>{contexts.delete(base);logins.delete(base);});}
     let p=logins.get(base);
     if(!p||p.isClosed()){p=c.pages().find(x=>x.url()==='about:blank')||await c.newPage();logins.set(base,p);await p.goto(IMILE,{waitUntil:'domcontentloaded'});}
     if(manualBases.has(base))await p.bringToFront();if(new URL(p.url()).origin===new URL(IMILE).origin)await ensurePortuguese(p).catch(()=>{});return p;
   })();
   opening.set(base,task);try{return await task;}finally{opening.delete(base);}
 }
 async function toggleManual(base,visible){
   if(!bases.includes(base)||typeof visible!=='boolean')throw Error('Base inválida');
   if(switching.has(base))throw Error('Aguarde a troca de modo.');
   switching.add(base);
   try{
     await Promise.all([...queues].filter(([k])=>k.startsWith(base+':')).map(([,v])=>v));
     if(opening.has(base))await opening.get(base);
     if(manualBases.has(base)!==visible){
       if(base===selectedBase)await refreshWebBase('');
       const c=contexts.get(base);
       if(c)await c.close();
       for(const k of pages.keys())if(k.startsWith(base+':'))pages.delete(k);
       if(visible)manualBases.add(base);else manualBases.delete(base);
     }
     await openBase(base);
     if(base===selectedBase)await refreshWebBase(await verifiedBase(base));
     return visible?'iMile aberta manualmente.':'iMile em segundo plano.';
   }finally{switching.delete(base);}
 }
 async function ensurePortuguese(p){
   const pt=p.getByText(/^Português(?:\s*\(Brasil\))?$/i).filter({visible:true});
   const other=p.getByText(/^(English|Español|Spanish|中文|简体中文|Chinese)$/i).filter({visible:true});
   const deadline=Date.now()+15000;
   while(Date.now()<deadline){
     if(await pt.count()>0)return;
     // The language label can be split across nested elements.
     const headerPt=await p.evaluate(()=>Array.from(document.querySelectorAll('header,[role="banner"],body *')).some(el=>{
       const r=el.getBoundingClientRect();
       if(r.top<0||r.top>180||r.width<=0||r.height<=0||r.height>65)return false;
       const st=getComputedStyle(el);
       return st.visibility==='visible'&&st.display!=='none'&&/^Português(?:\s*\(Brasil\))?$/i.test((el.innerText||'').trim());
     }));
     if(headerPt)return;
     if(await other.count()===1){
       await other.click({timeout:5000});
       await pt.first().waitFor({state:'visible',timeout:10000});
       await pt.first().click({timeout:5000});
       await p.waitForLoadState('domcontentloaded');
       continue;
     }
     await new Promise(r=>setTimeout(r,250));
   }
   throw Error('Não foi possível confirmar o idioma Português na iMile.');
 }
 const allowed=new Set();
 const awbPorReferencia=new Map();
 async function verifiedBase(base){
  try{return (await inspect(logins.get(base),base)).state==='ok'?base:'';}catch{return '';}
 }
 async function refreshWebBase(base){
  if(!hudson||hudson.isClosed()||new URL(hudson.url()).origin!==WEB)return;
  await hudson.evaluate(base=>{
   try{sessionStorage.setItem('hudson-agent-base-label',base);}catch{}
   const el=document.querySelector('#hudson-agent-base');
   if(el)el.textContent=base?'Base iMile: '+base:'';
  },base);
 }
 async function selectBase(base){
  if(!bases.includes(base))throw Error('Base inválida');
  if(base!==selectedBase){
   baseChanging=true;
   try{
   if(queues.size)await Promise.all([...queues.values()]);
   // Clear the previous base label before switching. The web queue is
   // allowed to resume only when the selected station is actually verified.
   await refreshWebBase('');
   selectedBase=base;
   }finally{baseChanging=false;}
  }
  await refreshWebBase(await verifiedBase(base));
 }
 async function assertBase(p,base,wait=0){
 const deadline=Date.now()+wait;
 let status;
 do{
   status=await inspect(p,base);
   if(status.state==='ok')return;
   if(status.state!=='pending'||Date.now()>=deadline)break;
   await new Promise(r=>setTimeout(r,350));
 }while(true);
 throw Error(status.label+' — operação bloqueada.');
 }

 async function getPage(key,url,context,base){
   let p=pages.get(key);
   if(!p||p.isClosed()){
     p=await context.newPage();pages.set(key,p);
     await p.exposeBinding('hudsonNativeScan',async ({frame},codigo)=>{
       if(frame!==p.mainFrame()||p.url()!==url||!/^[A-Z0-9-]{6,40}$/.test(codigo))throw Error('Tela ou código inválido');
       if(base)await assertBase(p,base);
       const field=p.locator('[data-hudson-agent-scan="1"]');
       await field.waitFor({state:'visible',timeout:30000});
       if(await field.count()!==1)throw Error('Campo ambíguo');
       await field.fill(codigo,{timeout:30000});
       if(await field.inputValue()!==codigo||p.url()!==url)throw Error('Campo alterado');
       await field.press('Enter',{timeout:5000});
     });
   }
   if(p.url()!==url)await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});

   await p.waitForLoadState('load',{timeout:60000});
   await p.waitForURL(url,{timeout:30000});
   if(p.url()!==url)throw Error('Entre na iMile e tente novamente.');
   await p.evaluate(()=>{if(!window.hudsonAgentListener){window.chrome=window.chrome||{};window.chrome.runtime={onMessage:{addListener:fn=>window.hudsonAgentListener=fn}};}});
   if(base){await assertBase(p,base,45000);await ensurePortuguese(p);await p.waitForURL(url,{timeout:30000});await assertBase(p,base,30000);}
   await p.evaluate(()=>{if(!window.hudsonAgentListener){window.chrome=window.chrome||{};window.chrome.runtime={onMessage:{addListener:fn=>window.hudsonAgentListener=fn}};}});
   await p.evaluate(worker);
   return p;
 }
 async function execute(msg,lab,base){
   const key=msg.tipo==='buscarCep'?'cep':msg.tipo==='cadastrarMotorista'?'cadastro':msg.etapa;
   if(!Object.hasOwn(routes,key)||!['buscarCep','cadastrarMotorista','lancarNaImile'].includes(msg.tipo))throw Error('Operação ainda não migrada');
   if(lab&&(key==='cadastro'||!/^TEST-[A-Z0-9-]{1,30}$/.test(msg.codigo||'')))throw Error('Use códigos fictícios no laboratório');
   if(key!=='cadastro'&&!/^[A-Z0-9-]{6,40}$/.test(msg.codigo||''))throw Error('Código inválido');
   if(!lab)await assertBase(logins.get(base),base,30000);
   const url=(lab?LAB:IMILE)+routes[key];
   const prefix=lab?'lab:':base+':';
   const context=lab?ctx:contexts.get(base);
   const pageKey=prefix+(key==='cep'?(/^KW/i.test(msg.codigo)?'cep-referencia':'cep-awb'):key);
   const p=await getPage(pageKey,url,context,lab?null:base);
   const payload=key==='cep'?{tipo:'consultarCep',codigo:msg.codigo}:key==='cadastro'?{tipo:'cadastrarMotorista',dados:msg.dados}:{tipo:'digitar',codigo:msg.codigo,awb:awbPorReferencia.get(prefix+msg.codigo),etapa:key,entregador:msg.entregador,jaNaTela:true,origem:url};
   // Nunca reenviar automaticamente uma operação sem confirmação.
   const result=await p.evaluate(msg=>new Promise(resolve=>{const timer=setTimeout(()=>resolve({ok:false,motivo:'Sem confirmação. Confira a iMile antes de repetir.'}),120000);window.hudsonAgentListener(msg,{},r=>{clearTimeout(timer);resolve(r);});}),payload);
   if(key==='cep' && /^KW/i.test(msg.codigo)){awbPorReferencia.delete(prefix+msg.codigo);if(result.ok && /^\d{10,20}$/.test(result.awb||''))awbPorReferencia.set(prefix+msg.codigo,result.awb);}
   if(key==='expedicao')awbPorReferencia.delete(prefix+msg.codigo);
   if(key==='expedicao' && !result.ok){
     // Descartar somente a tela local, nunca repetir a operação incerta.
     // A próxima encomenda terá uma página limpa e motorista revalidado.
     pages.delete(pageKey);
     await p.close().catch(()=>{});
   }
   return result;
 }
 async function openWeb(){
 if(webOpening)return webOpening;
 if(hudson&&!hudson.isClosed()){
  await refreshWebBase(await verifiedBase(selectedBase));
  await hudson.bringToFront();return hudson;
 }
 webOpening=(async()=>{
 if(!ctx){ctx=await chromium.launchPersistentContext(path.join(os.homedir(),'.hudson-agent','profile'),{headless:false});ctx.on('close',()=>{ctx=null;hudson=null;});
 await ctx.exposeBinding('hudsonAgentRequest',async ({page,frame},msg)=>{
   if(!allowed.has(page)||frame!==page.mainFrame()||new URL(frame.url()).origin!==WEB)return {ok:false,motivo:'Origem não autorizada'};
   const lab=new URL(frame.url()).pathname==='/teste-hudson.html';
   const base=selectedBase;
   if(!lab&&(baseChanging||switching.has(base)))return {ok:false,motivo:'Aguarde a troca do modo do navegador.'};
   if(!lab&&!await page.locator('#tela-app').isVisible().catch(()=>false))return {ok:false,motivo:'Entre no Hudson antes de enviar.'};
   if(new URL(frame.url()).origin!==WEB||(!lab&&base!==selectedBase))return {ok:false,motivo:'A tela ou base mudou; confira antes de enviar.'};
   if(!lab&&(baseChanging||switching.has(base)))return {ok:false,motivo:'Aguarde a troca do modo do navegador.'};
   if(!lab&&!contexts.has(base))return {ok:false,motivo:'Conecte a base selecionada no Hudson Agent antes de enviar.'};
   const key=(lab?'lab':base)+(msg.tipo==='buscarCep'?(/^KW/i.test(msg.codigo)?':cep-ref':':cep-awb'):':operacoes');
   const task=(queues.get(key)||Promise.resolve()).then(()=>execute(msg,lab,base)).catch(e=>({ok:false,motivo:e.message}));
   queues.set(key,task.then(()=>{}));return task;
 });
 }
 hudson=ctx.pages().find(p=>p.url()==='about:blank')||await ctx.newPage();allowed.add(hudson);
 await hudson.addInitScript(({bridge,web,base,instance,agentVersion})=>{
   if(location.origin!==web||window.top!==window)return;
   window.chrome=window.chrome||{};
   window.chrome.runtime={id:'hudson-agent',getManifest:()=>({version:agentVersion}),sendMessage:(msg,cb)=>{return window.hudsonAgentRequest(msg).then(cb,e=>cb({ok:false,motivo:e.message}));}};
   const init=()=>{if(document.documentElement)(0,eval)(bridge);};
   // Keep the latest verified base on reloads of this Agent browser page.
   // A new page instance clears stale labels and does not persist account secrets.
   try{
    if(sessionStorage.getItem('hudson-agent-base-instance')!==instance){
     sessionStorage.setItem('hudson-agent-base-instance',instance);
     sessionStorage.setItem('hudson-agent-base-label',base);
    }
   }catch{}
   document.addEventListener('DOMContentLoaded',()=>{
     const panel=document.createElement('label');panel.style.cssText='position:fixed;bottom:12px;left:12px;z-index:2147483647;background:white;color:black;padding:10px;border:1px solid #777;border-radius:8px;font:14px system-ui';
     let verified='';try{verified=sessionStorage.getItem('hudson-agent-base-label')||'';}catch{}
     panel.id='hudson-agent-base';panel.textContent=verified?'Base iMile: '+verified:'';document.body.append(panel);
   },{once:true});
   if(document.documentElement)init();else document.addEventListener('DOMContentLoaded',init,{once:true});
 },{bridge,web:WEB,base:await verifiedBase(selectedBase),instance:randomUUID(),agentVersion});
 await hudson.goto(WEB);
 await refreshWebBase(await verifiedBase(selectedBase));
 await hudson.bringToFront();
 return hudson;
 })();try{return await webOpening;}finally{webOpening=null;}
 }
 await require('./login.cjs')(bases,logins,openBase,openWeb,selectBase,toggleManual);
 
 console.log('Hudson Agent aberto. Escolha uma base para conectar.');
})().catch(e=>{console.error(e);process.exitCode=1;});
