// Leva o código bipado no Hudson até a aba da iMile.
const get = (k) => chrome.storage.local.get(k);
const set = (o) => chrome.storage.local.set(o);
const IMILE = ['*://*.imile.com/*', '*://*.imile-inc.com/*'];

const URL_CONSULTA = 'https://ds.imile.com/#/DSOperation/WaybillManagement/dsTrackQuery';
const ehConsulta = (a) => (a.url || '').includes('dsTrackQuery');
async function abaImile() {
  // a aba da iMile que você usou por último (nunca a aba de consulta de CEP da extensão)
  const { abaConsultaId } = await chrome.storage.session.get('abaConsultaId');
  const abas = (await chrome.tabs.query({ url: IMILE })).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  return abas.find((a) => a.id !== abaConsultaId && !ehConsulta(a) && !a.url.includes('DriverManageCenter')) || null;
}

// Cada tarefa usa sua própria aba, sem navegar nas abas do usuário.
const URL_IMILE = 'https://ds.imile.com/';
const espera = ms => new Promise(resolve => setTimeout(resolve, ms));
const CHAVES = ['abaSacaId','abaRecebimentoId','abaSaidaId','abaConsultaId','abaBipagemId'];
async function preparar(chave, url, consulta=false) {
  const id = (await chrome.storage.session.get(chave))[chave];
  let aba = id && await chrome.tabs.get(id).catch(()=>null);
  if (!aba || !aba.url?.startsWith(URL_IMILE) || ehConsulta(aba)!==consulta ||
      aba.url.includes('DriverManageCenter')) {
    const reservas = await chrome.storage.session.get(CHAVES);
    const ocupadas = new Set(CHAVES.filter(k=>k!==chave).map(k=>reservas[k]));
    // Reaproveita uma aba já aberta na rota exata, inclusive após reiniciar o navegador.
    const abertas = await chrome.tabs.query({url: IMILE});
    aba = url!==URL_IMILE && abertas.find(a=>a.url===url && !ocupadas.has(a.id));
    if (!aba) aba = await chrome.tabs.create({url, active:false});
    await chrome.storage.session.set({[chave]:aba.id});
  } else if (aba.discarded) {
    await chrome.tabs.update(aba.id,{url});
    await chrome.tabs.reload(aba.id);
  } else if (aba.url!==url && (consulta || url!==URL_IMILE)) {
    await chrome.tabs.update(aba.id,{url});
  }
  await chrome.tabs.update(aba.id,{autoDiscardable:false}).catch(()=>{});
  const fim=Date.now()+90000;
  let injetou=false;
  while(Date.now()<fim){
    const atual=await chrome.tabs.get(aba.id);
    if(atual.status==='complete' && atual.url?.startsWith(URL_IMILE) &&
       (url===URL_IMILE || atual.url===url)){
      const pronto=await chrome.tabs.sendMessage(aba.id,{tipo:'pronto'}, {frameId:0}).catch(()=>null);
      if(pronto===atual.url) return atual;
      if(!injetou){
        injetou=true;
        await chrome.scripting.executeScript({target:{tabId:aba.id},files:['content.js']}).catch(()=>{});
      }
    }
    await espera(400);
  }
  throw Error('A iMile demorou a abrir. Confira a conexão e o login.');
}
async function buscarCep(codigo){
  const aba=await preparar('abaConsultaId',URL_CONSULTA,true);
  return chrome.tabs.sendMessage(aba.id,{tipo:'consultarCep',codigo},{frameId:0});
}
async function esperarCarregar(id, ms) {
  const fim = Date.now() + ms;
  while (Date.now() < fim) { await espera(300); const t = await chrome.tabs.get(id).catch(() => null); if (!t || t.status === 'complete') return; }
}

async function lancar(codigo, etapa, entregador) {
  const {ativo=true,telasV4={}}=await get(['ativo','telasV4']);
  if(!ativo) return {ignorado:true};
  if(etapa==='expedicao' && !/^D\d+$/i.test(entregador?.codigo||'')) return {ok:false,motivo:'Cadastre o código D do entregador da iMile no Hudson.'};
  const url=({saca:URL_IMILE+'#/DSOperation/OperationManagement/dsOffloadingScan',recebimento:URL_IMILE+'#/DSOperation/OperationManagement/arrivalScan',expedicao:URL_IMILE+'#/DSOperation/DispatchManagement/assignDA'})[etapa];
  const destino=url?.startsWith(URL_IMILE)?url:URL_IMILE;
  const chave = ({saca:'abaSacaId',recebimento:'abaRecebimentoId',expedicao:'abaSaidaId'})[etapa] || 'abaBipagemId';
  const aba=await preparar(chave,destino);
  // Após enviar, nunca repetir automaticamente, mesmo se a resposta se perder.
  const msg={tipo:'digitar',codigo,etapa,entregador,jaNaTela:destino!==URL_IMILE,origem:aba.url};
  const r=await chrome.tabs.sendMessage(aba.id,msg,{frameId:0}).catch(()=>null)
    || {ok:false,motivo:'Sem confirmação. Confira a iMile antes de repetir.'};
  if(r.url?.startsWith(URL_IMILE+'#') && r.url!==URL_IMILE+'#/' && !/DriverManageCenter|dsTrackQuery|login/i.test(r.url) && r.url=== (await chrome.tabs.get(aba.id).catch(()=>null))?.url){
    telasV4[etapa]=r.url;
    await set({telasV4});
  }
  const hoje = new Date().toDateString();
  const { contagem = {} } = await get('contagem');
  const c = contagem.dia === hoje ? contagem : { dia: hoje, n: 0, falhas: 0 };
  r.ok ? c.n++ : c.falhas = (c.falhas || 0) + 1;
  await set({ contagem: c, ultimo: { codigo, ok: r.ok, motivo: r.motivo || '' } });
  return r;
}
async function cadastrarMotorista(dados) {
  const url = 'https://ds.imile.com/#/BasicInfo/DSAuthorityManagement/DriverManageCenter';
  const aba = await chrome.tabs.create({url,active:true});
  await esperarCarregar(aba.id,15000);
  await espera(1200);
  if ((await chrome.tabs.get(aba.id)).url !== url) return {ok:false,motivo:'Confira o login e a permissão de cadastro na iMile.'};
  const r = await chrome.tabs.sendMessage(aba.id,{tipo:'cadastrarMotorista',dados},{frameId:0}).catch(()=>null);
  return r || { ok: false, motivo: 'não consegui falar com a tela da iMile' };
}

let filaCep=Promise.resolve();
let filaEnvio = Promise.resolve();
chrome.runtime.onMessage.addListener((msg, _s, responder) => {
  if (_s.url?.split(/[?#]/)[0] === 'https://hudson-bipagem.vercel.app/teste-hudson.html') {
    if (!['lancarNaImile','buscarCep'].includes(msg.tipo)) { responder({ok:false,motivo:'Operação indisponível no laboratório.'}); return; }
    filaLab=filaLab.catch(()=>{}).then(()=>executarLab(msg));
    filaLab.then(responder,e=>responder({ok:false,motivo:e.message||'Erro no laboratório'})); return true;
  }

  if (msg.tipo === 'lancarNaImile') { filaEnvio = filaEnvio.catch(()=>{}).then(()=>lancar(msg.codigo,msg.etapa,msg.entregador)); filaEnvio.then(responder, e => responder({ ok: false, motivo: e.message || 'erro na extensão' })); return true; }
  if (msg.tipo === 'buscarCep') { filaCep=filaCep.catch(()=>{}).then(()=>buscarCep(msg.codigo)); filaCep.then(responder, () => responder({ ok: false, motivo: 'erro na extensão' })); return true; }
  if (msg.tipo === 'statusImile') { abaImile().then((a) => responder({ aberta: !!a, titulo: a?.title || '' })); return true; }
  if (msg.tipo === 'cadastrarMotorista') { if (!_s.url?.startsWith('https://hudson-bipagem.vercel.app/')) return; cadastrarMotorista(msg.dados || {}).then(responder, () => responder({ ok: false, motivo: 'erro ao abrir cadastro' })); return true; }
});

// ao instalar/atualizar a extensão, a aba do Hudson que já estava aberta fica com o script antigo "morto".
// Recoloca o script nela, sem precisar de F5.
chrome.runtime.onInstalled.addListener(async () => {
  const abas = await chrome.tabs.query({ url: 'https://hudson-bipagem.vercel.app/*' }).catch(() => []);
  for (const a of abas) chrome.scripting.executeScript({ target: { tabId: a.id }, files: ['hudson.js'] }).catch(() => {});
  const imile = await chrome.tabs.query({ url: IMILE }).catch(() => []);
  for (const a of imile) chrome.scripting.executeScript({ target: { tabId: a.id, allFrames: true }, files: ['content.js'] }).catch(() => {});
});

/* Laboratório isolado: nunca usa URLs, reservas ou contadores de produção. */
const LAB = 'https://hudson-bipagem.vercel.app/imile-teste.html';
const LAB_ROTAS = {saca:'#/DSOperation/OperationManagement/dsOffloadingScan',recebimento:'#/DSOperation/OperationManagement/arrivalScan',expedicao:'#/DSOperation/DispatchManagement/assignDA',cep:'#/DSOperation/WaybillManagement/dsTrackQuery'};
let filaLab=Promise.resolve();
async function executarLab(msg){
  const etapa=msg.tipo==='buscarCep'?'cep':msg.etapa;
  if(!Object.hasOwn(LAB_ROTAS,etapa)||!/^TEST-[A-Z0-9-]{1,30}$/.test(msg.codigo||'')) return {ok:false,motivo:'Use somente códigos fictícios TEST-... no laboratório.'};
  const url=LAB+LAB_ROTAS[etapa], chave='lab_'+etapa;
  const id=(await chrome.storage.session.get(chave))[chave];
  let aba=id&&await chrome.tabs.get(id).catch(()=>null);
  if(!aba||aba.url!==url){
    aba=(await chrome.tabs.query({url:LAB+'*'})).find(a=>a.url===url);
    if(!aba) aba=await chrome.tabs.create({url,active:false});
    await chrome.storage.session.set({[chave]:aba.id});
  }
  await chrome.tabs.update(aba.id,{autoDiscardable:false}).catch(()=>{});
  const fim=Date.now()+30000;
  while(Date.now()<fim){
    const atual=await chrome.tabs.get(aba.id);
    if(atual.url===url&&atual.status==='complete'){
      const pronto=await chrome.tabs.sendMessage(aba.id,{tipo:'pronto'},{frameId:0}).catch(()=>null);
      if(pronto===url){
        return await chrome.tabs.sendMessage(aba.id,etapa==='cep'?{tipo:'consultarCep',codigo:msg.codigo}:{tipo:'digitar',codigo:msg.codigo,etapa,entregador:msg.entregador,jaNaTela:true,origem:url},{frameId:0});
      }
      await chrome.scripting.executeScript({target:{tabId:aba.id},files:['content.js']}).catch(()=>{});
    }
    await espera(300);
  }
  return {ok:false,motivo:'Simulador não respondeu.'};
}
