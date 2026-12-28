const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {loginHudson,readCredentials}=require('../hudson-login.cjs');
const {createStore}=require('../credential-store.cjs');

const baseUrl='https://hudson-bipagem.vercel.app/';
function fakePage({active=false,result='success',url=baseUrl,redirectOnMode=false}={}){
 const state={url,mode:'code',app:active,error:false,fills:[],clicks:[]};
 return {
  state,url:()=>state.url,
  locator(selector){
   const visible=()=>selector==='#tela-app'?state.app:selector==='#tela-login'?!state.app:true;
   const handle={
    async click(){state.clicks.push(selector);if(selector.includes('#modo-')){state.mode=selector.includes('email')?'email':'code';if(redirectOnMode)state.url='https://example.invalid/';}
     if(selector.includes('button[type="submit"]')){if(result==='success')state.app=true;else if(result==='failure')state.error=true;}
    },
    async fill(value){state.fills.push({selector,value,url:state.url});},
    async dispose(){}
   };
   const loc={first:()=>loc,isVisible:async()=>visible(),count:async()=>1,elementHandle:async()=>handle,
    async waitFor(){if(selector.includes('#login-erro')&&!state.app&&!state.error)throw Error('timeout');if(!visible())throw Error('not visible');}
   };
   return loc;
  }
 };
}
test('Hudson recognizes both independent login modes; blank input reuses the session',()=>{
 assert.equal(readCredentials({mode:'code',code:''}).state,'session');
 assert.equal(readCredentials({mode:'email',email:'',password:''}).state,'session');
 assert.equal(readCredentials({mode:'code',code:'1234'}).state,'invalid');
 assert.equal(readCredentials({mode:'email',email:'x@example.test',password:''}).state,'invalid');
});
test('Hudson reuses a live session without typing credentials or switching accounts',async()=>{
 const p=fakePage({active:true});
 assert.equal(await loginHudson(p,{mode:'code',code:''}),'Hudson conectado.');
 assert.match(await loginHudson(p,{mode:'code',code:'01234567890'}),/sessão ativa mantida/i);
 assert.equal(p.state.fills.length,0);assert.equal(p.state.clicks.length,0);
});
test('Hudson uses its official code form then observes the authenticated UI',async()=>{
 const p=fakePage();
 assert.equal(await loginHudson(p,{mode:'code',code:'01234567890'}),'Hudson conectado.');
 assert.deepEqual(p.state.fills.filter(x=>x.value).map(x=>x.selector),['#form-hudson #hudson-codigo']);
 assert.equal(p.state.fills.filter(x=>x.value).every(x=>x.url===baseUrl),true);
 assert.equal(p.state.fills.at(-1).value,'');
 assert.equal(p.state.clicks.filter(x=>x.includes('submit')).length,1);
});
test('Hudson email form submits only the separate email and password',async()=>{
 const p=fakePage();
 assert.equal(await loginHudson(p,{mode:'email',email:'operator@example.test',password:'fake-only'}),'Hudson conectado.');
 assert.deepEqual(p.state.fills.filter(x=>x.value).map(x=>x.selector),['#form-login #login-email','#form-login #login-senha']);
 assert.equal(p.state.clicks.filter(x=>x.includes('submit')).length,1);
});
test('Hudson refuses foreign origins and redirects before entering credentials',async()=>{
 const p=fakePage({url:'https://example.invalid/'});
 assert.match(await loginHudson(p,{mode:'code',code:'01234567890'}),/oficial/i);
 assert.equal(p.state.fills.length,0);
 const redirected=fakePage({redirectOnMode:true});
 assert.match(await loginHudson(redirected,{mode:'code',code:'01234567890'}),/não confirmado/i);
 assert.equal(redirected.state.fills.length,0);
});
test('Hudson rejects ordinary login failure and waits for user if another challenge appears',async()=>{
 const failed=fakePage({result:'failure'});
 assert.match(await loginHudson(failed,{mode:'code',code:'01234567890'}),/não confirmado/i);
 const challenge=fakePage({result:'challenge'});
 assert.match(await loginHudson(challenge,{mode:'code',code:'01234567890'}),/CAPTCHA|autenticação adicional/i);
 assert.equal(challenge.state.clicks.filter(x=>x.includes('submit')).length,1);
 assert.equal(challenge.state.fills.at(-1).value,'');
 const blank=fakePage();
 assert.match(await loginHudson(blank,{mode:'code',code:''}),/sessão expirada ou ausente/i);
 assert.equal(blank.state.clicks.length,0);
});
function fakeFiles(initial={}){
 const map=new Map(Object.entries(initial));
 return {map,existsSync:k=>map.has(k),readFileSync(k){if(!map.has(k))throw Error('missing');return map.get(k);},
  mkdirSync(){},writeFileSync(k,v){map.set(k,v);},renameSync(a,b){map.set(b,map.get(a));map.delete(a);},
  unlinkSync(k){map.delete(k);}
 };
}
function fakeStorage(available=true){
 const protectedValues=new Map();let serial=0;
 return {isEncryptionAvailable:()=>available,encryptString(value){const key='encrypted-'+(++serial);protectedValues.set(key,value);return key;},
  decryptString(key){if(!protectedValues.has(key))throw Error('invalid');return protectedValues.get(key);}
 };
}
test('iMile safeStorage migrates legacy data only after encrypted write and scopes records to base',()=>{
 const dir='/agent-test',legacy=path.join(dir,'credentials.dpapi'),encrypted=path.join(dir,'credentials.safestorage');
 const files=fakeFiles({[legacy]:'legacy-encrypted'}),safeStorage=fakeStorage();
 const store=createStore({dir,bases:['Imperatriz','Balsas'],files,safeStorage,platform:'win32',
  readLegacy:()=>JSON.stringify({Imperatriz:{account:'TEST_IMT',password:'fake-legacy-pass'}})});
 assert.equal(files.map.has(legacy),false);
 assert.match(files.map.get(encrypted),/^encrypted-/);
 assert.equal(store.get('Imperatriz').account,'TEST_IMT');
 assert.equal(store.get('Balsas'),null);
 assert.equal(store.remember('Balsas',{account:'TEST_BLS',password:'fake-balsas'}),true);
 const reloaded=createStore({dir,bases:['Imperatriz','Balsas'],files,safeStorage,platform:'win32',readLegacy:()=>{throw Error('unused');}});
 assert.equal(reloaded.get('Balsas').account,'TEST_BLS');
 assert.equal(reloaded.remember('Imperatriz',null),true);
 assert.equal(reloaded.get('Imperatriz'),null);
 assert.equal(reloaded.get('Balsas').account,'TEST_BLS');
});
test('iMile keeps encrypted legacy data if safeStorage is unavailable; never writes plaintext',()=>{
 const dir='/agent-test',legacy=path.join(dir,'credentials.dpapi'),encrypted=path.join(dir,'credentials.safestorage');
 const files=fakeFiles({[legacy]:'legacy-encrypted'});
 const store=createStore({dir,bases:['Imperatriz'],files,safeStorage:fakeStorage(false),platform:'win32',
  readLegacy:()=>JSON.stringify({Imperatriz:{account:'TEST_IMT',password:'fake-only'}})});
 assert.equal(store.get('Imperatriz').account,'TEST_IMT');
 assert.equal(store.remember('Imperatriz',{account:'new',password:'fake-new'}),false);
 assert.equal(files.map.get(legacy),'legacy-encrypted');
 assert.equal(files.map.has(encrypted),false);
});
test('iMile avoids overwriting an unreadable encrypted store',()=>{
 const dir='/agent-test',encrypted=path.join(dir,'credentials.safestorage'),files=fakeFiles({[encrypted]:'unknown-encrypted'});
 const store=createStore({dir,bases:['Imperatriz'],files,safeStorage:fakeStorage(),platform:'win32',readLegacy:()=>{throw Error('unused');}});
 assert.equal(store.get('Imperatriz'),null);
 assert.equal(store.remember('Imperatriz',{account:'new',password:'fake-new'}),false);
 assert.equal(files.map.get(encrypted),'unknown-encrypted');
});


const vm=require('node:vm');
const fs=require('node:fs');
const imileSource=fs.readFileSync(require.resolve('../login.cjs'),'utf8');

function fakeImile({active=false,station='DS IMT',outcome='success',initialUrl}={}){
 const state={url:initialUrl||(active?'https://ds.imile.com/':'https://ds-login.imile.com/'),station,
  challenge:false,fills:[],clicks:[],otp:[]};
 function credentialLocator(field){
  return {count:async()=>1,waitFor:async()=>{},elementHandle:async()=>({
   async fill(value){state.fills.push({field,value,url:state.url});},
   async click(){state.clicks.push(field);if(outcome==='success')state.url='https://ds.imile.com/';else if(outcome==='mfa')state.challenge=true;}
  })};
 }
 return {state,isClosed:()=>false,url:()=>state.url,bringToFront:async()=>{},
  getByText(value){
   if(value instanceof RegExp||typeof value!=='string')return {allTextContents:async()=>[state.station+' | BRA']};
   assert.equal(value,'Email Verification');
   return {isVisible:async()=>state.challenge,async waitFor(){if(!state.challenge)throw Error('no challenge');}};
  },
  getByPlaceholder(value){return credentialLocator(value==='Please enter username'?'account':'password');},
  getByRole(){return credentialLocator('login');},
  async waitForURL(f){if(!f(new URL(state.url)))throw Error('URL not ready');},
  locator(selector){
   assert.match(selector,/dialog/i);
   const otp={count:async()=>6,nth:i=>({click:async()=>{},async press(value){
    if(value==='ControlOrMeta+a')return;
    state.otp.push(value);
    if(i===5){state.challenge=false;state.url='https://ds.imile.com/';}
   }})};
   return {filter:()=>({count:async()=>1,locator:()=>otp})};
  }
 };
}
async function controller({imile=fakeImile(),hudson=fakePage(),saved={}}={}){
 const bases=['Imperatriz','Balsas','Estreito'],bindings=new Map(),opened=[],selected=[],remembered=[],modes=[];
 const records={...saved};
 const frame={url:()=> 'about:blank'};
 const panel={mainFrame:()=>frame,exposeBinding:async(name,fn)=>bindings.set(name,fn),setContent:async()=>{},bringToFront:async()=>{},evaluate:async()=>{}};
 const mod={exports:{}},pmap=new Map();
 const deps={
  './native-panel.cjs':async()=>panel,
  './credential-store.cjs':{createStore:()=>({
   get:base=>records[base]?{...records[base]}:null,
   remember(base,data){remembered.push({base,hasData:!!data});if(data)records[base]={...data};else delete records[base];return true;}
  })},
  './hudson-login.cjs':{loginHudson,readCredentials},
  './panel.cjs':()=>'<main></main>',
  electron:{safeStorage:{}},
  'node:child_process':{execFileSync(){throw Error('legacy file must not be read in test');}}
 };
 vm.runInNewContext(imileSource,{module:mod,exports:mod.exports,require:name=>deps[name]??require(name),
  URL,Date,Promise,setTimeout,clearTimeout,setInterval:()=>({unref(){}}),process:{versions:{electron:'test'}}});
 await mod.exports(bases,pmap,async base=>{opened.push(base);pmap.set(base,imile);return imile;},
  async()=>hudson,async base=>selected.push(base),async (base,visible)=>{modes.push({base,visible});return 'Modo alterado';});
 const source={page:panel,frame};
 return {opened,selected,remembered,modes,bindings,source,
  call:(name,data,ctx=source)=>bindings.get(name)(ctx,data)
 };
}
const mockImileLogin={account:'TEST_IMILE',password:'synthetic-imile-pass',remember:true};
const mockHudsonLogin={mode:'code',code:'01234567890'};
test('native connection IPC sends independent credentials to only the selected base and official Hudson',async()=>{
 const imile=fakeImile(),hudson=fakePage(),c=await controller({imile,hudson});
 await c.call('selectBase','Imperatriz');
 const status=await c.call('connectBoth',{base:'Imperatriz',imile:mockImileLogin,hudson:mockHudsonLogin});
 assert.match(status.imile,/Conectado · DS IMT/);
 assert.equal(status.hudson,'Hudson conectado.');
 assert.deepEqual(c.selected,['Imperatriz']);assert.equal(c.opened.every(x=>x==='Imperatriz'),true);
 assert.deepEqual(imile.state.fills.map(x=>x.field),['account','password']);
 assert.equal(imile.state.fills.every(x=>x.url==='https://ds-login.imile.com/'),true);
 assert.equal(imile.state.fills[0].value,mockImileLogin.account);
 assert.equal(imile.state.fills[1].value,mockImileLogin.password);
 assert.equal(hudson.state.fills.filter(x=>x.value)[0].value,mockHudsonLogin.code);
 assert.deepEqual(c.remembered,[{base:'Imperatriz',hasData:true}]);
});
test('native connection rejects unselected bases and untrusted IPC origins',async()=>{
 const imile=fakeImile(),hudson=fakePage(),c=await controller({imile,hudson});
 await c.call('selectBase','Imperatriz');
 const result=await c.call('connectBoth',{base:'Balsas',imile:mockImileLogin,hudson:mockHudsonLogin});
 assert.match(result.imile,/Selecione a base/);
 const bad=await c.call('connectBoth',{base:'Imperatriz',imile:mockImileLogin,hudson:mockHudsonLogin},{page:{},frame:c.source.frame});
 assert.match(bad.imile,/Selecione a base/);
 assert.equal(imile.state.fills.length,0);assert.equal(hudson.state.fills.length,0);
});
test('existing iMile and Hudson sessions are kept, even when new credentials were typed',async()=>{
 const imile=fakeImile({active:true}),hudson=fakePage({active:true}),c=await controller({imile,hudson});
 await c.call('selectBase','Imperatriz');
 const result=await c.call('connectBoth',{base:'Imperatriz',imile:mockImileLogin,hudson:mockHudsonLogin});
 assert.match(result.imile,/Sessão existente mantida/);assert.match(result.hudson,/sessão ativa mantida/);
 assert.equal(imile.state.fills.length,0);assert.equal(hudson.state.fills.length,0);assert.equal(c.remembered.length,0);
});
test('iMile MFA requires user verification before saving and does not prompt again for Hudson',async()=>{
 const imile=fakeImile({outcome:'mfa'}),hudson=fakePage(),c=await controller({imile,hudson});
 await c.call('selectBase','Imperatriz');
 const result=await c.call('connectBoth',{base:'Imperatriz',imile:mockImileLogin,hudson:mockHudsonLogin});
 assert.match(result.imile,/2FA/);assert.match(result.hudson,/aguardando a verificação/);assert.equal(c.remembered.length,0);
 assert.equal(hudson.state.clicks.length,0);
 assert.match((await c.call('verifyBase',{base:'Balsas',code:'123456'})).imile,/Código inválido/);
 const verify=await c.call('verifyBase',{base:'Imperatriz',code:'123456'});
 assert.match(verify.imile,/Conectado · DS IMT/);assert.equal(verify.hudson,'Hudson conectado.');assert.deepEqual(imile.state.otp,['1','2','3','4','5','6']);
 assert.deepEqual(c.remembered,[{base:'Imperatriz',hasData:true}]);assert.equal(hudson.state.clicks.filter(x=>x.includes('submit')).length,1);
});
test('wrong/unknown iMile station remains blocked and no credentials are saved for it',async()=>{
 const imile=fakeImile({station:'DS OTHER'}),hudson=fakePage(),c=await controller({imile,hudson});
 await c.call('selectBase','Imperatriz');
 const result=await c.call('connectBoth',{base:'Imperatriz',imile:mockImileLogin,hudson:mockHudsonLogin});
 assert.match(result.imile,/Base incorreta/);assert.equal(c.remembered.length,0);assert.match(result.hudson,/valide a base/);assert.equal(hudson.state.clicks.length,0);
});
test('invalid Hudson access does not block the independent iMile login',async()=>{
 const imile=fakeImile(),hudson=fakePage(),c=await controller({imile,hudson});
 await c.call('selectBase','Imperatriz');
 const result=await c.call('connectBoth',{base:'Imperatriz',imile:mockImileLogin,hudson:{mode:'code',code:'123'}});
 assert.match(result.imile,/Conectado/);assert.match(result.hudson,/código válido/);assert.equal(hudson.state.fills.length,0);
});
test('foreign iMile page never receives credentials; automatic Hudson login is deferred',async()=>{
 const imile=fakeImile({initialUrl:'https://example.invalid/'}),hudson=fakePage(),c=await controller({imile,hudson});
 await c.call('selectBase','Imperatriz');
 const result=await c.call('connectBoth',{base:'Imperatriz',imile:mockImileLogin,hudson:mockHudsonLogin});
 assert.match(result.imile,/tela oficial/);assert.equal(imile.state.fills.length,0);assert.match(result.hudson,/valide a base/);assert.equal(hudson.state.clicks.length,0);
});

test('expired iMile session uses saved base credentials and reuses the Hudson session',async()=>{
 const imile=fakeImile(),hudson=fakePage({active:true}),c=await controller({imile,hudson,saved:{Imperatriz:{account:'TEST_SAVED_IMT',password:'fake-saved'}}});
 await c.call('selectBase','Imperatriz');
 const result=await c.call('connectBoth',{base:'Imperatriz',imile:{account:'',password:'',remember:false},hudson:{mode:'code',code:''}});
 assert.match(result.imile,/Conectado/);assert.equal(result.hudson,'Hudson conectado.');
 assert.equal(imile.state.fills[0].value,'TEST_SAVED_IMT');
 assert.equal(hudson.state.fills.length,0);assert.equal(c.remembered.length,0);
});


const indexSource=fs.readFileSync(require.resolve('../index.cjs'),'utf8');
async function mockIndex(){
 const webState={url:'about:blank',authenticated:false,labels:[],init:null,binding:null};
 const basePages=new Map();
 const webFrame={url:()=>webState.url};
 const webPage={
  url:()=>webState.url,isClosed:()=>false,mainFrame:()=>webFrame,bringToFront:async()=>{},
  async addInitScript(fn,args){webState.init={fn,args};},
  async goto(url){webState.url=url+'/';},
  async evaluate(fn,base){webState.labels.push(base);},
  locator(selector){assert.equal(selector,'#tela-app');return {isVisible:async()=>webState.authenticated};}
 };
 function baseContext(base){
  const state={url:'about:blank',status:'login'};
  const page={state,isClosed:()=>false,url:()=>state.url,
   async goto(url){state.url=url;},
   bringToFront:async()=>{},getByText:()=>({filter:()=>({count:async()=>1})})};
  basePages.set(base,page);
  return {pages:()=>[],newPage:async()=>page,on(){}};
 }
 const chromium={launchPersistentContext:async dir=>{
  if(path.basename(path.dirname(dir))==='bases')return baseContext(path.basename(dir));
  return {pages:()=>[],newPage:async()=>webPage,on(){},async exposeBinding(name,fn){if(name==='hudsonAgentRequest')webState.binding=fn;}};
 }};
 let resolveReady;const ready=new Promise(r=>{resolveReady=r;});
 const setup=async(bases,logins,openBase,openWeb,selectBase)=>resolveReady({openBase,openWeb,selectBase});
 setup.inspect=async(p)=>p?{state:p.state.status,label:p.state.status}:{state:'closed',label:'Desconectado'};
 const deps={
  playwright:{chromium},'./login.cjs':setup,'./package.json':{version:'4.3.3'},'node:os':{homedir:()=>'/agent-test'},
  'node:fs':{readFileSync:path=>path.endsWith('content.js')?'  async function digitar(campo, codigo) {}\n  // mensagens':' '}
 };
 vm.runInNewContext(indexSource,{require:name=>deps[name]??require(name),__dirname:'/agent-test',URL,process:{env:{},exitCode:0},console:{log(){},error(){}}});
 const api=await ready;
 return {...api,webState,webPage,webFrame,basePages};
}
test('Agent opens manual Hudson with blank base when iMile is unverified; IPC rejects unauthenticated Hudson',async()=>{
 const x=await mockIndex();
 await x.selectBase('Imperatriz');await x.openBase('Imperatriz');
 assert.equal(await x.openWeb(),x.webPage);
 assert.equal(x.webState.init.args.base,'');
 assert.equal(x.webState.labels.at(-1),'');
 const result=await x.webState.binding({page:x.webPage,frame:x.webFrame},{tipo:'lancarNaImile',etapa:'expedicao',codigo:'TEST123'});
 assert.equal(result.ok,false);assert.match(result.motivo,/Entre no Hudson/);
 x.basePages.get('Imperatriz').state.status='ok';
 assert.equal(await x.openWeb(),x.webPage);assert.equal(x.webState.labels.at(-1),'Imperatriz');
 x.webState.authenticated=true;
 await x.selectBase('Balsas');
 assert.equal(x.webState.labels.at(-1),'');
 const noBase=await x.webState.binding({page:x.webPage,frame:x.webFrame},{tipo:'lancarNaImile',etapa:'expedicao',codigo:'TEST123'});
 assert.equal(noBase.ok,false);assert.match(noBase.motivo,/Conecte a base selecionada/);
});
test('Agent new web page created after iMile verification uses only that verified station',async()=>{
 const x=await mockIndex();
 await x.selectBase('Imperatriz');await x.openBase('Imperatriz');
 x.basePages.get('Imperatriz').state.status='ok';
 assert.equal(await x.openWeb(),x.webPage);
 assert.equal(x.webState.init.args.base,'Imperatriz');
 assert.equal(x.webState.labels.at(-1),'Imperatriz');
});

const panelHtml=require('../panel.cjs')(['Imperatriz','Balsas','Estreito']);
test('native panel renders the candidate version and drives one combined sign-in IPC',async()=>{
 assert.match(panelHtml,/v4\.3\.3/);
 assert.match(panelHtml,/Conectar iMile e Hudson/);
 const script=panelHtml.match(/<script>([\s\S]+?)<\/script>/)[1];
 const element=()=>({value:'',textContent:'',hidden:false,disabled:false,checked:false,dataset:{},classList:{toggle(){}}});
 const ids=new Map(['connect-form','connect','hudson-mode','hudson-result','note','hudson-code','hudson-email','hudson-password','hudson-code-fields','hudson-email-fields','open','startup'].map(k=>[k,element()]));
 ids.get('hudson-mode').value='code';
 const makeSection=base=>{
  const map=new Map(['.manual','.background','.mode-note','.verify','.imile-result','[name=account]','[name=password]','[name=remember]','[name=otp]'].map(k=>[k,element()]));
  map.get('[name=remember]').type='checkbox';
  return {dataset:{section:base},querySelector:s=>map.get(s),inputs:[...map.values()]};
 };
 const sections=['Imperatriz','Balsas','Estreito'].map(makeSection),choices=sections.map(s=>({...element(),dataset:{choice:s.dataset.section}}));
 const doc={getElementById:k=>ids.get(k),querySelectorAll(s){
  if(s==='.choice')return choices;if(s==='section[data-section]')return sections;
  if(s==='section[data-section] input')return sections.flatMap(x=>x.inputs);
  return [...ids.values(),...choices,...sections.flatMap(x=>x.inputs)];
 }};
 let submitted,verification,modeChange;
 const win={selectBase:async()=> 'Aguardando login',connectBoth:async data=>{submitted=JSON.parse(JSON.stringify(data));return {imile:'2FA',hudson:'Aguardando base'};},
  toggleManual:async data=>{modeChange=JSON.parse(JSON.stringify(data));return 'Modo alterado';},verifyBase:async data=>{verification=JSON.parse(JSON.stringify(data));return {imile:'Conectado',hudson:'Hudson conectado.'};}};
 vm.runInNewContext(script,{window:win,document:doc});
 await choices[0].onclick();
 const chosen=sections[0];
 chosen.querySelector('[name=account]').value='TEST_IMILE';
 chosen.querySelector('[name=password]').value='fake-pass';
 chosen.querySelector('[name=remember]').checked=true;
 ids.get('hudson-code').value='01234567890';
 await ids.get('connect-form').onsubmit({preventDefault(){}});
 assert.equal(submitted.base,'Imperatriz');
 assert.equal(submitted.imile.password,'fake-pass');
 assert.equal(submitted.hudson.code,'01234567890');
 assert.equal(chosen.querySelector('[name=password]').value,'');
 assert.equal(ids.get('hudson-code').value,'');
 assert.equal(ids.get('hudson-result').textContent,'Aguardando base');
 chosen.querySelector('[name=otp]').value='654321';
 await chosen.querySelector('.verify').onclick();
 assert.equal(verification.base,'Imperatriz');assert.equal(verification.code,'654321');
 assert.equal(chosen.querySelector('[name=otp]').value,'');assert.equal(ids.get('hudson-result').textContent,'Hudson conectado.');
 await chosen.querySelector('.manual').onclick();assert.deepEqual(modeChange,{base:'Imperatriz',visible:true});
 await chosen.querySelector('.background').onclick();assert.deepEqual(modeChange,{base:'Imperatriz',visible:false});
});

test('manual browser mode retained, only trusted selected base can change it',async()=>{
 const c=await controller();
 await c.call('selectBase','Imperatriz');
 assert.match(await c.call('toggleManual',{base:'Balsas',visible:true}),/Origem inv/);
 assert.match(await c.call('toggleManual',{base:'Imperatriz',visible:true},{page:{},frame:c.source.frame}),/Origem inv/);
 assert.equal(await c.call('toggleManual',{base:'Imperatriz',visible:true}),'Modo alterado');
 assert.equal(await c.call('toggleManual',{base:'Imperatriz',visible:false}),'Modo alterado');
 assert.deepEqual(c.modes,[{base:'Imperatriz',visible:true},{base:'Imperatriz',visible:false}]);
});
