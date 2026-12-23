// Hudson Bipagem — painel web
const sb = supabase.createClient(window.HUDSON.SUPABASE_URL, window.HUDSON.SUPABASE_KEY);
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const NOMES = { saca: 'Saca', recebimento: 'Em estoque', expedicao: 'Com entregador', entrega: 'Entregue', devolucao: 'Devolução', problema: 'Problema', outro: 'Outro' };
const DIAS = 60;           // janela carregada
const PARADA_H = 48;       // horas sem movimento = parada

let bipagens = [];         // todas as bipagens da janela (antigas -> novas)
let encomendas = new Map(); // codigo -> resumo

// ---------- auth ----------

let administrador = false;
async function entrarPorCodigo(codigo){
  const r=await fetch('/api/entrar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({codigo}),cache:'no-store'});
  if(!r.ok)return {error:{status:r.status}};
  return sb.auth.setSession(await r.json());
}
function modoLogin(codigo) {
  $('#login-erro').textContent = '';
  $('#form-login').hidden = codigo;
  $('#form-hudson').hidden = !codigo;
  $('#login-senha').value = $('#hudson-codigo').value = '';
  $('#modo-email').setAttribute('aria-pressed', String(!codigo));
  $('#modo-codigo').setAttribute('aria-pressed', String(codigo));
  $(codigo ? '#hudson-codigo' : '#login-email').focus();
}
$('#modo-email').onclick = () => modoLogin(false);
$('#modo-codigo').onclick = () => modoLogin(true);
function falhaLogin(mensagem) {
  $('#tela-app').hidden = true;
  $('#tela-login').hidden = false;
  $('#login-erro').textContent = mensagem;
}
async function iniciar() {
  try {
    const {data} = await sb.auth.getSession();
    if (data.session) await entrar(data.session);
    else $('#tela-login').hidden = false;
  } catch { falhaLogin('Não foi possível consultar o acesso. Tente novamente.'); }
}
async function autenticar(ev) {
  ev.preventDefault();
  const codigo = ev.currentTarget.id === 'form-hudson';
  const credenciais = { email: $('#login-email').value.trim(), password: $('#login-senha').value };
  $('#login-erro').textContent = '';
  const botoes = $$('#tela-login button');
  botoes.forEach(b => b.disabled = true);
  try {
    const {data,error} = codigo ? await entrarPorCodigo($("#hudson-codigo").value.trim()) : await sb.auth.signInWithPassword(credenciais);
    if (error?.status===429) return falhaLogin('Muitas tentativas. Aguarde e tente novamente.');
    if (error && (!error.status || error.status >= 500)) return falhaLogin('Serviço de login indisponível. Confira a conexão e tente novamente.');
    if (error || !data.session) return falhaLogin(codigo ? 'Não foi possível entrar. Confira o código.' : 'Confira o e-mail e a senha.');
    await entrar(data.session);
  } catch { falhaLogin('Não foi possível consultar o acesso. Tente novamente.'); }
  finally {
    $('#login-senha').value = $('#hudson-codigo').value = '';
    botoes.forEach(b => b.disabled = false);
  }
}
$('#form-login').onsubmit = $('#form-hudson').onsubmit = autenticar;
$('#btn-sair').onclick = async () => {
  $('#tela-app').hidden = true;
  await sb.auth.signOut({scope:'local'});
  location.reload();
};
const nomesEquipe = new Map();
function responsavel(email) {
  return nomesEquipe.get(email) || (/^base\.[^@]+@example\.com$/i.test(email||'') ? 'Funcionário não identificado' : email || 'Não informado');
}
async function entrar(sessao, codigo = false) {
  const {data: perfil, error} = await sb.rpc('hudson_perfil');
  if (error || !['admin','hudson','operador'].includes(perfil) || (codigo && perfil !== codigo)) {
    await sb.auth.signOut({scope:'local'});
    return falhaLogin(error ? 'Não foi possível conferir as permissões. Fale com o administrador.' : 'Acesso não liberado. Fale com o administrador.');
  }
  administrador = perfil === 'admin' || perfil === 'hudson';
  if (!administrador) {
    $$('[data-admin], #aba-entregadores, #aba-desempenho, #aba-auditoria').forEach(el => el.remove());
  } else {
    $$('[data-admin]').forEach(el => el.hidden = false);
  }
  const meta = sessao.user.user_metadata || {};
  const nomeUsuario = [meta.full_name, meta.name, meta.display_name, sessao.user.email].find(v => typeof v === 'string' && v.trim()) || (perfil === 'hudson' ? 'Hudson' : 'Operador');
  $('#usuario-email').textContent = nomeUsuario + (administrador ? ' · Admin' : ' · Operador');
  $('#usuario-email').title = 'Usuário conectado ao Hudson: ' + nomeUsuario;
  $('#tela-login').hidden = true;
  $('#tela-app').hidden = false;
  sb.auth.onAuthStateChange((evento, atual) => {
    if (evento === 'SIGNED_OUT' || (atual && atual.user.id !== sessao.user.id)) {
      $('#tela-app').hidden = true;
      location.reload();
    }
  });
  sb.rpc('hudson_auditar_acesso').then(({error})=>{if(error)console.warn('Auditoria de acesso indisponível:',error.message);});
  const {data: nomes, error: erroNomes} = await sb.rpc('hudson_nomes_equipe');
  if (!erroNomes) for (const item of nomes || []) nomesEquipe.set(item.email,item.nome);
  if (sessao.user.email && nomeUsuario !== sessao.user.email) nomesEquipe.set(sessao.user.email,nomeUsuario);
  await carregar();
  await carregarEntregadores();
  aoVivo();
  restaurarFila(sessao.user.id);
}

// ---------- dados ----------
async function carregar() {
  const desde = new Date(Date.now() - DIAS * 864e5).toISOString();
  const todas = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from('bipagens').select('*').gte('criado_em', desde)
      .order('criado_em', { ascending: true }).range(de, de + 999);
    if (error) { $('#status-ao-vivo').textContent='Falha ao carregar histórico. Recarregue a página.'; return; }
    todas.push(...data);
    if (data.length < 1000) break;
  }
  bipagens = todas;
  recalcular();
}

function adicionar(b) {
  if (bipagens.some((x) => x.id === b.id)) return;
  bipagens.push(b);
  clearTimeout(adicionar.t); adicionar.t = setTimeout(recalcular, 400);
}
const ORDEM = { saca: 0, recebimento: 1, expedicao: 2, problema: 3, devolucao: 3, entrega: 4, outro: 0 };

function recalcular() {
  encomendas = new Map();
  for (const b of bipagens) {
    let e = encomendas.get(b.codigo);
    if (!e) { e = { codigo: b.codigo, eventos: [], primeira: b.criado_em, lote: null }; encomendas.set(b.codigo, e); }
    e.eventos.push(b);
    // lista importada não "volta" o status de uma encomenda que já está mais adiante
    if (!(b.origem === 'importado' && e.situacao && ORDEM[b.tipo] < ORDEM[e.situacao])) e.situacao = b.tipo;
    e.ultima = b.criado_em; e.por = responsavel(b.usuario_email); e.origem = b.origem;
    if (b.lote) e.lote = b.lote;
  }
  const agora = Date.now();
  for (const e of encomendas.values()) {
    e.parada = ['recebimento', 'devolucao'].includes(e.situacao) && agora - new Date(e.ultima) > PARADA_H * 36e5;
    const porTipo = {};
    for (const ev of e.eventos) porTipo[ev.tipo] = (porTipo[ev.tipo] || 0) + 1;
    e.repetida = Object.values(porTipo).some((n) => n > 1);
  }
  desenharPainel();
  desenharHistorico();
  if (administrador && !$('#aba-auditoria')?.hidden) desenharAuditoria();
  atualizarLotes();
  resumoCarga();
}

const filtros = {
  recebimento: (e) => e.situacao === 'recebimento',
  expedicao: (e) => e.situacao === 'expedicao',
  entrega: (e) => e.situacao === 'entrega',
  devolucao: (e) => e.situacao === 'devolucao',
  problema: (e) => e.situacao === 'problema',
  paradas: (e) => e.parada,
  repetidas: (e) => e.repetida,
  divergentes: (e) => e.parada || e.repetida || e.situacao === 'problema',
  'estoque-total': (e) => ['recebimento', 'devolucao'].includes(e.situacao),
  'rota-total': (e) => ['expedicao', 'entrega', 'problema'].includes(e.situacao),
};
const contar = (f) => [...encomendas.values()].filter(filtros[f]).length;

// ---------- painel ----------
function desenharPainel() {
  const n = Object.fromEntries(Object.keys(filtros).map((k) => [k, contar(k)]));
  const set = (id, v) => ($(id).textContent = v);
  set('#n-divergentes', n.divergentes);
  set('#n-paradas', n.paradas); set('#n-problema', n.problema); set('#n-repetidas', n.repetidas);
  const maxDiv = Math.max(1, n.paradas, n.problema, n.repetidas);
  for (const k of ['paradas', 'problema', 'repetidas']) $('#b-' + k).style.width = (n[k] / maxDiv) * 100 + '%';

  set('#p-problema', n.problema); set('#p-paradas', n.paradas); set('#p-devolucao', n.devolucao);
  set('#n-inventario', n['estoque-total']); set('#n-estoque', n.recebimento); set('#n-devol', n.devolucao);

  const rota = n['rota-total'];
  set('#n-rota', rota); set('#n-entregue', n.entrega); set('#n-expedicao', n.expedicao); set('#n-prob2', n.problema);
  const pct = rota ? (n.entrega / rota) * 100 : 0;
  $('#prog-entregue').style.width = pct + '%';
  set('#pct-entregue', rota ? pct.toFixed(1) + '%' : '');

  const hoje = new Date().toDateString();
  const deHoje = bipagens.filter((b) => new Date(b.criado_em).toDateString() === hoje);
  set('#h-bip', deHoje.length);
  set('#h-imile', deHoje.filter((b) => b.origem !== 'manual').length);
  set('#h-manual', deHoje.filter((b) => b.origem === 'manual').length);

  // recebimentos agrupados por lote (ou dia quando não tem lote)
  const grupos = new Map();
  for (const b of bipagens) {
    if (b.tipo !== 'recebimento') continue;
    const chave = b.lote || 'Dia ' + new Date(b.criado_em).toLocaleDateString('pt-BR');
    const g = grupos.get(chave) || { chave, inicio: b.criado_em, fim: b.criado_em, codigos: new Set() };
    g.fim = b.criado_em; g.codigos.add(b.codigo);
    grupos.set(chave, g);
  }
  const linhas = [...grupos.values()].sort((a, b) => new Date(b.fim) - new Date(a.fim)).slice(0, 12);
  $('#tb-recebimento').innerHTML = linhas.length ? linhas.map((g) => {
    const ativo = Date.now() - new Date(g.fim) < 30 * 6e4;
    return `<tr><td>${esc(g.chave)}</td><td>${dataHora(g.inicio)}</td><td>${g.codigos.size}</td>
      <td><span class="tag ${ativo ? 'expedicao' : 'entrega'}">${ativo ? 'Recebendo' : 'Concluído'}</span></td></tr>`;
  }).join('') : '<tr><td colspan="4" class="rotulo">Nenhum recebimento ainda.</td></tr>';
}

// clique nos números abre o histórico filtrado
$$('[data-filtro]').forEach((el) => el.addEventListener('click', () => {
  $('#hist-filtro').value = el.dataset.filtro; $('#hist-busca').value = '';
  abrirAba('historico'); desenharHistorico();
}));

// ---------- histórico ----------
function listaFiltrada() {
  const f = $('#hist-filtro').value, q = $('#hist-busca').value.trim().toUpperCase();
  return [...encomendas.values()]
    .filter((e) => (!f || filtros[f](e)) && (!q || e.codigo.toUpperCase().includes(q)))
    .sort((a, b) => new Date(b.ultima) - new Date(a.ultima));
}
function desenharHistorico() {
  const lista = listaFiltrada();
  $('#tb-hist').innerHTML = lista.slice(0, 500).map((e) => `<tr class="click" data-cod="${esc(e.codigo)}">
    <td><b>${esc(e.codigo)}</b>${e.parada ? ' ⏱' : ''}${e.repetida ? ' ↻' : ''}</td>
    <td><span class="tag ${e.situacao}">${NOMES[e.situacao] || e.situacao}</span></td>
    <td>${esc(e.lote || '')}</td><td>${dataHora(e.ultima)}</td><td>${esc(e.por || '')}</td><td>${e.eventos.length}</td></tr>`).join('');
  $('#hist-info').textContent = `${lista.length} encomenda(s)` + (lista.length > 500 ? ' (mostrando 500; use a busca ou exporte o CSV)' : '') + ` · últimos ${DIAS} dias`;
  $$('#tb-hist tr').forEach((tr) => tr.onclick = () => detalhe(tr.dataset.cod));
}
$('#hist-busca').oninput = desenharHistorico;
$('#hist-filtro').onchange = desenharHistorico;
$('#busca-topo').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  $('#hist-busca').value = e.target.value; $('#hist-filtro').value = '';
  abrirAba('historico'); desenharHistorico();
  const exato = encomendas.get(e.target.value.trim().toUpperCase()); if (exato) detalhe(exato.codigo);
});

function detalhe(cod) {
  const e = encomendas.get(cod); if (!e) return;
  $('#detalhe').hidden = false; $('#det-codigo').textContent = cod;
  $('#det-lista').innerHTML = [...e.eventos].reverse().map((b) => `<li><b>${NOMES[b.tipo] || b.tipo}</b>
    <small>${new Date(b.criado_em).toLocaleString('pt-BR')} · ${esc(responsavel(b.usuario_email))}${b.observacao ? ' · ' + esc(b.observacao) : ''}${b.cep ? ' · CEP ' + esc(b.cep) : ''}${b.lote ? ' · carga ' + esc(b.lote) : ''}${b.imile_ok === true ? ' · lançado na iMile' : b.imile_ok === false ? ' · NÃO lançado na iMile' : ''}${b.imile_resposta ? ' (' + esc(b.imile_resposta) + ')' : ''}</small>${administrador ? `<button type="button" class="apagar-bip" data-id="${esc(b.id)}">Apagar bipagem</button>` : ''}</li>`).join('');
}

let apagandoBipagem = false;
$('#det-lista').addEventListener('click', async ev => {
  const botao = ev.target.closest('.apagar-bip');
  if (!botao || !administrador || apagandoBipagem) return;
  const id = botao.dataset.id;
  const b = bipagens.find(x => String(x.id) === id);
  if (!b || pendentesImile.has(b.codigo)) return alert('Aguarde o envio pendente antes de apagar.');
  if (!confirm('Apagar definitivamente a bipagem de ' + b.codigo + ' (' + (NOMES[b.tipo] || b.tipo) + ')? O desempenho será recalculado. Isso não desfaz a operação na iMile.')) return;
  apagandoBipagem = true; botao.disabled = true;
  try {
    const {data,error} = await sb.from('bipagens').delete().eq('id',id).select('id');
    if(error || !data?.length) throw Error(error?.message || 'Exclusão não autorizada. Confira a política de exclusão no Supabase.');
    bipagens = bipagens.filter(x => String(x.id) !== id);
    recalcular();
    if(encomendas.has(b.codigo)) detalhe(b.codigo); else $('#detalhe').hidden = true;
    await desempenho();
  } catch(e) { alert('Não foi possível apagar: ' + e.message); }
  finally { apagandoBipagem = false; botao.disabled = false; }
});
$('#btn-csv').onclick = () => {
  const linhas = [['codigo', 'situacao', 'lote', 'primeira_bipagem', 'ultima_bipagem', 'ultimo_usuario', 'total_bipagens']];
  for (const e of listaFiltrada()) linhas.push([e.codigo, NOMES[e.situacao] || e.situacao, e.lote || '', e.primeira, e.ultima, e.por || '', e.eventos.length]);
  const csv = linhas.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv' }));
  a.download = `encomendas-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
};

// ---------- bipar ----------
const ETAPA = { saca: 'Saca', recebimento: 'Recebimento', expedicao: 'Saída entregador', entrega: 'Entregue', devolucao: 'Devolução', problema: 'Problema' };
const CIDADE_ERRADA = /cidade|abrang|pertenc|outra base|outro ds|wrong|n[ãa]o [ée] (d|desta)|fora da [áa]rea|range/i;
$('#bip-lote').value = localStorage.getItem('hudson-lote') || '';
$('#bip-tipo').value = localStorage.getItem('hudson-etapa') || 'recebimento';
const ajustarEtapa = () => { $('#lbl-cidade-entregador').hidden = $('#lbl-entregador').hidden = $('#bip-tipo').value !== 'expedicao'; localStorage.setItem('hudson-etapa', $('#bip-tipo').value); resumoCarga(); };
$('#bip-tipo').onchange = ajustarEtapa;
$('#bip-lote').oninput = (e) => { localStorage.setItem('hudson-lote', e.target.value.trim()); resumoCarga(); };
$('#bip-entregador').onchange = (e) => { localStorage.setItem('hudson-entregador-id', e.target.value); };
setTimeout(() => {
  const v = document.documentElement.dataset.hudsonExtensao;
  const ok = v === '3';
  $('#ext-status').textContent = ok ? '· lançando na iMile automaticamente' : v ? '· atualize a extensão (baixe de novo no login)' : '· extensão da iMile não detectada (só grava no Hudson)';
  $('#ext-status').style.color = ok ? 'var(--verde)' : 'var(--vermelho)';
}, 800);

function resumoCarga() {
  const lote = $('#bip-lote').value.trim();
  if (!lote) return ($('#bip-resumo').textContent = 'Informe a carga para o relatório e a conferência.');
  const daCarga = bipagens.filter((b) => b.lote === lote);
  const enc = new Set(daCarga.filter((b) => b.tipo === 'recebimento').map((b) => b.codigo)).size;
  const sacas = new Set(daCarga.filter((b) => b.tipo === 'saca').map((b) => b.codigo)).size;
  $('#bip-resumo').textContent = `Carga ${lote}: ${sacas} saca(s) e ${enc} encomenda(s) recebidas até agora.`;
}

// ---------- entregadores e cidades ----------
let entregadores = [];
function entregadorValido(e) {
  return e.ativo && /^D\d+$/i.test(String(e.codigo || '').trim()) && Array.isArray(e.cidades) && e.cidades.some(c => normTxt(c));
}
function filtrarEntregadores(atual = '') {
  const cidade = $('#bip-cidade-entregador').value;
  const sel = $('#bip-entregador');
  const pesquisa = normTxt($('#bip-pesquisa-entregador').value);
  const lista = entregadores.filter(e => entregadorValido(e) && cidade && e.cidades.some(c => normTxt(c) === cidade) && normTxt(e.nome).includes(pesquisa));
  sel.innerHTML = '<option value="">Escolha o entregador</option>';
  for (const e of lista) sel.add(new Option(e.nome, String(e.id)));
  sel.value = lista.some(e => String(e.id) === atual) ? atual : '';
  localStorage.setItem('hudson-entregador-id', sel.value);
}
$('#bip-pesquisa-entregador').oninput = () => filtrarEntregadores($('#bip-entregador').value);
$('#bip-pesquisa-entregador').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#bip-entregador').focus(); } };
$('#bip-cidade-entregador').onchange = (e) => {
  $('#bip-pesquisa-entregador').value = '';
  localStorage.setItem('hudson-cidade-entregador', e.target.value);
  filtrarEntregadores();
};
async function carregarEntregadores() {
  const { data, error } = await sb.from('entregadores').select(administrador ? '*' : 'id,codigo,nome,cidades,ativo').order('nome');
  if (error) { console.error(error); msgBip('Erro ao carregar entregadores: ' + error.message, false); return; }
  entregadores = data || [];
  const cidades = new Map();
  for (const e of entregadores.filter(entregadorValido)) {
    for (const c of e.cidades) if (normTxt(c)) cidades.set(normTxt(c), c.trim());
  }
  const sel = $('#bip-cidade-entregador');
  const atual = localStorage.getItem('hudson-entregador-id') || '';
  const anterior = localStorage.getItem('hudson-cidade-entregador') || '';
  const ent = entregadores.find(e => entregadorValido(e) && String(e.id) === atual);
  sel.innerHTML = '<option value="">Escolha a cidade</option>';
  for (const [chave, nome] of [...cidades].sort((a,b) => a[1].localeCompare(b[1], 'pt-BR'))) sel.add(new Option(nome, chave));
  sel.value = cidades.has(anterior) ? anterior : ent ? normTxt(ent.cidades.find(c => normTxt(c))) : cidades.has('imperatriz') ? 'imperatriz' : '';
  localStorage.setItem('hudson-cidade-entregador', sel.value);
  filtrarEntregadores(atual);
  if (administrador) desenharEntregadores();
}
const normTxt = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
// ---------- bipar ----------
let ultimoCod = '', ultimoT = 0;
let filaQtd = 0;
let chaveFila = null;
let registrosFila = [];
const baseFila = () => document.querySelector('#hudson-agent-base')?.textContent.trim() || '';
function salvarFila(){localStorage.setItem(chaveFila,JSON.stringify(registrosFila));}
function restaurarFila(uid){
  chaveFila='hudson-fila-v1:'+uid;
  try{registrosFila=JSON.parse(localStorage.getItem(chaveFila)||'[]');}catch(e){msgBip('Fila local ilegível. Não foi apagada.',false);chaveFila=null;return;}
  const pendentes=registrosFila.filter(x=>x.estado==='aguardando');
  const revisar=registrosFila.filter(x=>x.estado!=='aguardando');
  if(revisar.length)alert('Confira na iMile antes de repetir estas bipagens interrompidas: '+revisar.map(x=>x.codigo).join(', '));
  if(pendentes.length){
    if(!baseFila()||pendentes.some(x=>x.base!==baseFila())){msgBip('Fila salva: '+pendentes.length+' encomendas. Selecione a base original no Agent e recarregue.',false);return;}
    for(const item of pendentes) enfileirarSalvo(item);
  }
}
function enfileirarSalvo(item){
  const {codigo:lido,tipo,lote,entId}=item;
  filaQtd++; atualizarFila();
  const modoFila=tipo==='expedicao' && /^KW/i.test(lido)?'kwai':'normal';
  const anterior=filasBipagem.get(modoFila)||Promise.resolve();
  const tarefa=anterior.then(async()=>{
    if(!baseFila()||baseFila()!==item.base){msgBip('Fila preservada: selecione a base original e recarregue.',false);return;}
    item.estado='processando';salvarFila();
    await processar(lido,tipo,lote,entId);
    if(pendentesImile.has(lido))return;
    registrosFila=registrosFila.filter(x=>x.id!==item.id);salvarFila();
  }).catch(err=>{msgBip('Erro: '+err.message+' · confira '+lido,false);}).finally(()=>{filaQtd=Math.max(0,filaQtd-1);atualizarFila();});
  filasBipagem.set(modoFila,tarefa);
}
window.addEventListener('beforeunload',e=>{if(filaQtd){e.preventDefault();e.returnValue='';}});
const filasBipagem = new Map();
function atualizarFila() { const el = $('#bip-fila'); if (el) el.textContent = filaQtd ? `Na fila: ${filaQtd} · filas AWB e Kwai independentes` : 'Fila vazia'; }
const pendentesImile = new Map(); // codigo -> {id, linha}
const msgBip = (txt, ok) => { const m = $('#bip-msg'); m.className = 'msg ' + (ok ? 'ok' : 'ruim'); m.textContent = txt; };
// o site é quem decide se manda para a iMile (a extensão espera este aviso)
const lancarNaImile = (codigo, etapa, entregador) => window.dispatchEvent(new CustomEvent('hudson-lancar', { detail: JSON.stringify({ codigo, etapa, entregador: entregador ? {codigo: entregador.codigo, nome: entregador.nome} : null }) }));

async function gravar({ codigo, tipo, lote, ent = null, cep = null, cidade = null, area = '' }) {
  const jaTinha = encomendas.get(codigo)?.eventos.some((x) => x.tipo === tipo);
  const linha = document.createElement('tr');
  linha.innerHTML = `<td>${new Date().toLocaleTimeString('pt-BR')}</td><td>${esc(codigo)}${ent ? `<br><small>${esc(ent.nome)}${cidade ? ' · ' + esc(cidade) : ''}</small>` : ''}</td><td><span class="tag ${tipo}">${ETAPA[tipo]}</span></td><td class="imile">…</td>`;
  $('#bip-lista').prepend(linha);
  const { data, error } = await sb.from('bipagens').insert({ codigo, tipo, lote, observacao: ent?.nome || null, entregador_id: ent?.id || null, cep, cidade, origem: 'manual' }).select().single();
  if (error) { linha.querySelector('.imile').textContent = 'não enviado'; msgBip('Erro ao salvar ' + codigo + ': ' + error.message, false); linha.classList.add('alerta'); bip(false); return; }
  msgBip((jaTinha ? '⚠ Já tinha sido bipado como ' : '✓ ') + ETAPA[tipo] + ': ' + codigo + (area ? ' · ' + area : ''), !jaTinha);
  bip(!jaTinha);
  if (document.documentElement.dataset.hudsonExtensao === '3') {
    let concluir;
    const retornoImile=new Promise(resolve=>{concluir=resolve});
    const timer = setTimeout(() => {
      if (pendentesImile.get(codigo)?.id !== data.id) return;
      linha.querySelector('.imile').textContent = 'Sem confirmação. Verifique a iMile antes de repetir.';
      linha.classList.add('alerta');
      concluir();
    }, 300000);
    pendentesImile.set(codigo, { id: data.id, linha, timer, concluir });
    lancarNaImile(codigo, tipo, ent);
    adicionar(data); resumoCarga();
    return retornoImile;
  } else linha.querySelector('.imile').textContent = 'Só no Hudson';
  adicionar(data);
  resumoCarga();
}
async function processar(codigo, tipo, lote, entId) {
  if (pendentesImile.has(codigo)) return msgBip('Já existe um envio pendente para ' + codigo + '. Confira a iMile antes de repetir.', false);
  const anteriores = encomendas.get(codigo)?.eventos || [];
  if (anteriores.some(x => x.tipo === tipo && x.imile_ok === true && (tipo !== 'expedicao' || String(x.entregador_id) === String(entId)))) {
    msgBip('Já bipado e confirmado na iMile: ' + codigo + '. Próxima encomenda.', false);
    bip(false);
    return;
  }
  if (tipo !== 'expedicao') return gravar({ codigo, tipo, lote });
  const ent = entregadores.find(x => entregadorValido(x) && String(x.id) === entId);
  if (!ent) { msgBip('Escolha o entregador antes de bipar a saída.', false); bip(false); $('#bip-entregador').focus(); return; }
  // O destino é validado pela própria iMile; o Hudson não consulta CEP antes da saída.
  await gravar({ codigo, tipo, lote, ent });
}

// captura no window: roda antes de qualquer outro ouvinte (inclusive extensão antiga)
window.addEventListener('submit', (e) => {
  if (e.target?.id !== 'form-bip') return;
  e.preventDefault(); e.stopImmediatePropagation();
  const inp = $('#bip-codigo');
  const lido = inp.value.trim().toUpperCase(); inp.value = '';
  if (!lido) return;
  if (lido === ultimoCod && Date.now() - ultimoT < 3000) return;
  ultimoCod = lido; ultimoT = Date.now();
  const tipo = $('#bip-tipo').value, lote = $('#bip-lote').value.trim() || null, entId = $('#bip-entregador').value;
  if(!chaveFila||!baseFila()){inp.value=lido;return msgBip('Conecte a base no Agent antes de bipar.',false);}
  if(registrosFila.some(x=>x.codigo===lido&&x.tipo===tipo&&x.entId===entId)){return msgBip('Código já está na fila ou precisa de conferência: '+lido,false);}
  const item={id:crypto.randomUUID(),codigo:lido,tipo,lote,entId,base:baseFila(),estado:'aguardando'};
  registrosFila.push(item);
  try{salvarFila();}catch(e){registrosFila.pop();inp.value=lido;return msgBip('Não foi possível salvar a fila local.',false);}
  enfileirarSalvo(item);
}, true);

// ---------- aba Entregadores ----------
function linhaEnt(e) {
  return `<tr data-id="${e.id ?? ''}"><td><input class="e-cod" value="${esc(e.codigo || '')}" placeholder="D2105..."></td>
    <td><input class="e-nome" value="${esc(e.nome || '')}" placeholder="nome"></td>
    <td><input class="e-cid" list="lista-bases" value="${esc((e.cidades || []).join(', '))}" placeholder="Imperatriz, Estreito ou Balsas"></td>
    <td><input type="checkbox" class="e-at" ${e.ativo !== false ? 'checked' : ''}></td>
    <td><button class="e-salvar">Salvar</button> <button class="e-imile">Enviar iMile</button></td></tr>`;
}
function desenharEntregadores() { if (!administrador) return; $('#tb-ent').innerHTML = entregadores.map(linhaEnt).join(''); }
$('#ent-novo').onclick = () => { if (!administrador) return; $('#tb-ent').insertAdjacentHTML('afterbegin', linhaEnt({ ativo: true })); $('#tb-ent .e-nome').focus(); };
$('#tb-ent').addEventListener('click', async (ev) => {
  if (ev.target.classList.contains('e-imile')) {
    const tr = ev.target.closest('tr'), q = (c) => tr.querySelector(c);
    for (const i of $$('#ent-cadastro input')) i.value = '';
    $('#cad-cod').value = q('.e-cod').value.trim(); $('#cad-nome').value = q('.e-nome').value.trim();
    $('#ent-cadastro').hidden = false; $('#cad-msg').textContent = ''; $('#cad-nome').focus(); return;
  }
  if (!administrador || !ev.target.classList.contains('e-salvar')) return;
  const tr = ev.target.closest('tr'), q = (c) => tr.querySelector(c);
  const reg = { codigo: q('.e-cod').value.trim() || null, nome: q('.e-nome').value.trim(),
    cidades: q('.e-cid').value.split(',').map((x) => x.trim()).filter(Boolean), 
    ativo: q('.e-at').checked, atualizado_em: new Date().toISOString() };
  const m = $('#ent-msg');
  if (!reg.nome) { m.className = 'msg ruim'; m.textContent = 'Preencha o nome.'; return; }
  if (!reg.cidades.length) { m.className = 'msg ruim'; m.textContent = 'Preencha a cidade (Imperatriz, Estreito ou Balsas).'; return; }
  const id = tr.dataset.id;
  const { error } = id ? await sb.from('entregadores').update(reg).eq('id', id) : await sb.from('entregadores').insert(reg);
  m.className = 'msg ' + (error ? 'ruim' : 'ok'); m.textContent = error ? 'Erro: ' + error.message : '✓ Salvo: ' + reg.nome;
  if (!error) carregarEntregadores();
});
async function arquivoBase64(input) {
  const f = input.files?.[0]; if (!f) return null;
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok({ nome: f.name, tipo: f.type, dados: String(r.result).split(',')[1] }); r.onerror = no; r.readAsDataURL(f); });
}
$('#cad-cancelar').onclick = () => {
  for (const i of $$('#ent-cadastro input')) i.value = '';
  $('#ent-cadastro').hidden = true;
};
let esperaCadastro;
function retornoCadastro(ok, texto) {
  clearTimeout(esperaCadastro);
  $('#cad-enviar').disabled = false;
  $('#cad-msg').className = 'msg ' + (ok ? 'ok' : 'ruim');
  $('#cad-msg').textContent = texto;
  if (ok) $('#cad-frente').value = $('#cad-verso').value = '';
}
window.addEventListener('hudson-cadastro-resp', e => {
  if (administrador) retornoCadastro(e.detail.ok, e.detail.motivo);
});
$('#cad-enviar').onclick = async () => {
  if (!administrador) return;
  const nome = $('#cad-nome').value.trim(); if (!nome) { $('#cad-msg').textContent = 'Informe o nome.'; return; }
  if (document.documentElement.dataset.hudsonCadastro !== '1') return retornoCadastro(false,'Atualize a extensão para 3.7.0 e recarregue a página.');
  if (!$('#cad-fone').value.trim() || !$('#cad-forn').value.trim()) return retornoCadastro(false,'Informe celular e fornecedor.');
  for (const i of [$('#cad-frente'),$('#cad-verso')]) {
    const f=i.files[0];
    if (!f || !/^image\/(jpeg|png|webp)$/.test(f.type) || f.size > 8*1024*1024) return retornoCadastro(false,'Selecione frente e verso da CNH em JPG, PNG ou WebP de até 8 MB cada.');
  }
  $('#cad-enviar').disabled = true;
  try {
  const frente = await arquivoBase64($('#cad-frente')), verso = await arquivoBase64($('#cad-verso'));
  const pacote = { codigo: $('#cad-cod').value.trim(), nome, celular: $('#cad-fone').value.trim(), fornecedor: $('#cad-forn').value.trim(), frente, verso };
  $('#cad-msg').className = 'msg ok'; $('#cad-msg').textContent = 'Abrindo o cadastro da iMile…';
  esperaCadastro = setTimeout(()=>retornoCadastro(false,'Sem retorno. Confira a aba da iMile antes de repetir.'),40000);
  window.dispatchEvent(new CustomEvent('hudson-cadastrar-motorista', { detail: JSON.stringify(pacote) }));
  } catch { retornoCadastro(false,'Erro ao ler os anexos.'); }
};

// retorno da extensão: o código foi (ou não) lançado na iMile
window.addEventListener('hudson-imile', async (ev) => {
  let r; try { r = JSON.parse(ev.detail); } catch { return; }
  const p = pendentesImile.get(r.codigo);
  const texto = r.ok ? ('✓ lançado' + (r.resposta ? ' · ' + r.resposta : '')) : ('✗ ' + r.motivo);
  const cidadeErrada = !r.ok && CIDADE_ERRADA.test(r.resposta || '');
  if (p) {
    clearTimeout(p.timer); p.concluir();
    p.linha.querySelector('.imile').textContent = texto;
    if (!r.ok) msgBip('Salvo no Hudson. iMile · ' + r.codigo + ' · ' + r.motivo,false);
    if (!r.ok || cidadeErrada) p.linha.classList.add('alerta');
    const retorno = { imile_ok: r.ok, imile_resposta: (r.resposta || r.motivo || '').slice(0, 300) || null };
    Object.assign(bipagens.find((x) => x.id === p.id) || {}, retorno);
    pendentesImile.delete(r.codigo);
    const {error} = await sb.from('bipagens').update(retorno).eq('id', p.id);
    if(error) p.linha.querySelector('.imile').textContent += ' · retorno não salvo';
  }
  if (cidadeErrada) { const m = $('#bip-msg'); m.className = 'msg ruim'; m.textContent = `⚠ ${r.codigo}: a iMile diz "${r.resposta}". Confira se é desta cidade.`; bip(false); }
  else if (!r.ok) bip(false);
});

// ---------- desempenho dos entregadores ----------
const hojeISO = () => new Date().toLocaleDateString('sv-SE');
let consultaDesempenho = 0;
async function desempenho() {
  if (!administrador) return;
  const consulta = ++consultaDesempenho;
  if (!$('#des-de').value) { $('#des-de').value = hojeISO(); $('#des-ate').value = hojeISO(); }
  const de = new Date($('#des-de').value + 'T00:00:00'), ate = new Date($('#des-ate').value + 'T00:00:00');
  $('#des-csv').disabled = true;
  desempenho.linhas = [];
  $('#des-grafico').textContent = $('#des-tabela').textContent = '';
  if (!(de <= ate)) { $('#des-resumo').textContent = 'Confira o intervalo de datas.'; return; }
  ate.setDate(ate.getDate()+1);
  $('#des-resumo').textContent = 'Consultando saídas…';
  const {data: linhas, error} = await sb.rpc('hudson_desempenho', {inicio: de.toISOString(), fim: ate.toISOString()});
  if (consulta !== consultaDesempenho) return;
  if (error || !linhas) { $('#des-resumo').textContent = 'Relatório indisponível. Confira seu acesso.'; return; }
  $('#des-csv').disabled = !linhas.length;
  const max = Math.max(1, ...linhas.map((l) => l.total));
  const tot = linhas.reduce((a, l) => ({ total: a.total + l.total, entregue: a.entregue + l.entregue }), { total: 0, entregue: 0 });
  $('#des-resumo').textContent = linhas.length ? `${tot.total} saída(s) · ${tot.entregue} entregue(s) · ${tot.total ? Math.round(tot.entregue / tot.total * 100) : 0}% no período` : 'Nenhuma saída para entregador nesse período.';
  $('#des-grafico').innerHTML = linhas.map((l) => {
    const seg = (n, cls, rot) => n ? `<span class="seg ${cls}" style="flex:${n}" title="${esc(l.nome)}: ${n} ${rot}"></span>` : '';
    const pct = l.total ? Math.round(l.entregue / l.total * 100) : 0;
    return `<div class="des-linha"><span class="des-nome">${esc(l.nome)}</span>
      <span class="des-barra"><span class="des-preenche" style="width:${l.total / max * 100}%">${seg(l.entregue, 'ok', 'entregue(s)')}${seg(l.problema, 'ruim', 'com problema/devolução')}${seg(l.pendente, 'pend', 'pendente(s)')}</span></span>
      <span class="des-num">${l.entregue}/${l.total} · ${pct}%</span></div>`;
  }).join('');
  $('#des-tabela').innerHTML = linhas.map((l) => `<tr><td>${esc(l.nome)}</td><td>${l.total}</td><td>${l.entregue}</td><td>${l.problema}</td><td>${l.pendente}</td><td>${l.total ? Math.round(l.entregue / l.total * 100) : 0}%</td></tr>`).join('')
    || '<tr><td colspan="6" class="rotulo">Nada no período.</td></tr>';
  desempenho.linhas = linhas;
}
$('#des-de').onchange = $('#des-ate').onchange = desempenho;
$('#des-csv').onclick = () => administrador && desempenho.linhas?.length && baixarCsv([['entregador', 'saidas', 'entregues', 'problema_devolucao', 'pendentes', 'percentual'],
  ...(desempenho.linhas || []).map((l) => [l.nome, l.total, l.entregue, l.problema, l.pendente, (l.total ? Math.round(l.entregue / l.total * 100) : 0) + '%'])],
  `desempenho-${$('#des-de').value}-a-${$('#des-ate').value}.csv`);

// ---------- conferir carga ----------
function atualizarLotes() {
  if (!$('#conf-lote')) return;
  const lotes = [...new Set(bipagens.map((b) => b.lote).filter(Boolean))].reverse();
  $('#lista-lotes').innerHTML = lotes.map((l) => `<option value="${esc(l)}">`).join('');
  if (!$('#conf-lote').value) $('#conf-lote').value = $('#bip-lote').value || lotes[0] || '';
}
$('#btn-conferir').onclick = () => {
  const lote = $('#conf-lote').value.trim();
  const codigos = [...new Set($('#conf-lista').value.toUpperCase().split(/[\s,;]+/).filter((c) => /^(?=.*\d)[A-Z0-9-]{6,40}$/.test(c)))];
  const bipados = new Map();
  for (const b of bipagens) if ((b.tipo === 'recebimento' || b.tipo === 'saca') && (!lote || b.lote === lote) && !bipados.has(b.codigo)) bipados.set(b.codigo, b);
  const sim = codigos.filter((c) => bipados.has(c)), nao = codigos.filter((c) => !bipados.has(c));
  $('#conf-res').hidden = false;
  $('#conf-n1').textContent = sim.length; $('#conf-n2').textContent = nao.length;
  $('#conf-t1').innerHTML = sim.map((c) => { const b = bipados.get(c); return `<tr><td><b>${esc(c)}</b></td><td>${new Date(b.criado_em).toLocaleString('pt-BR')}</td><td>${esc(responsavel(b.usuario_email))}</td><td>${esc(b.imile_resposta || (b.imile_ok ? 'lançado' : ''))}</td></tr>`; }).join('') || '<tr><td colspan="4" class="rotulo">Nenhum.</td></tr>';
  $('#conf-t2').value = nao.join('\n');
};
$('#btn-rel-carga').onclick = () => {
  const lote = $('#conf-lote').value.trim();
  if (!lote) return alertaConf('Escolha a carga.');
  const linhas = [['codigo', 'etapa', 'bipado_em', 'usuario', 'entregador', 'cep', 'lancado_imile', 'retorno_imile']];
  for (const b of bipagens.filter((x) => x.lote === lote)) linhas.push([b.codigo, ETAPA[b.tipo] || b.tipo, new Date(b.criado_em).toLocaleString('pt-BR'), responsavel(b.usuario_email), b.tipo === 'expedicao' ? b.observacao || '' : '', b.cep || '', b.imile_ok === true ? 'sim' : b.imile_ok === false ? 'não' : '', b.imile_resposta || '']);
  baixarCsv(linhas, `carga-${lote}.csv`);
};
function alertaConf(t) { $('#conf-res').hidden = false; $('#conf-t1').innerHTML = `<tr><td class="rotulo">${esc(t)}</td></tr>`; }
function baixarCsv(linhas, nome) {
  const csv = linhas.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv' }));
  a.download = nome; a.click();
}

let audio;
function bip(ok) {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = ok ? 1200 : 300; g.gain.value = 0.1;
    o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (ok ? 0.08 : 0.3));
  } catch {}
}

// ---------- tempo real ----------
function aoVivo() {
  sb.channel('bipagens').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'bipagens' }, (p) => adicionar(p.new))
    .on('postgres_changes', {event:'DELETE',schema:'public',table:'bipagens'}, p => {
      const cod = $('#det-codigo').textContent;
      bipagens = bipagens.filter(b => String(b.id) !== String(p.old.id));
      recalcular();
      if (!$('#detalhe').hidden) { if(encomendas.has(cod)) detalhe(cod); else $('#detalhe').hidden=true; }
      if(administrador && !$('#aba-desempenho').hidden) desempenho();
    })
    .subscribe((st) => $('#status-ao-vivo').classList.toggle('off', st !== 'SUBSCRIBED'));
  setInterval(recalcular, 5 * 6e4); // atualiza "paradas" com o passar do tempo
}

// ---------- util ----------
function abrirAba(nome) {
  if (!administrador && ['desempenho','entregadores','auditoria'].includes(nome)) return;
  $$('.aba').forEach((s) => (s.hidden = s.id !== 'aba-' + nome));
  $$('.lateral button').forEach((b) => b.classList.toggle('ativo', b.dataset.aba === nome));
  if (nome === 'bipar') { ajustarEtapa(); $('#bip-codigo').focus(); }
  if (nome === 'desempenho') desempenho();
  if (nome === 'auditoria') { atualizarLotes(); desenharAuditoria(); carregarTrilha(); }
}
$$('.lateral button').forEach((b) => (b.onclick = () => abrirAba(b.dataset.aba)));
function dataHora(iso) { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function linhasAuditoria() {
  if (!administrador) return [];
  const linhas = [];
  const incluir = (b, tipo, motivo, evidencia) => {
    const eventos = encomendas.get(b.codigo)?.eventos || [];
    const pos = eventos.indexOf(b);
    const saida = b.tipo === 'expedicao' ? b : ['entrega','problema','devolucao'].includes(b.tipo) && pos >= 0 ? eventos.slice(0,pos+1).reverse().find(x=>x.tipo==='expedicao' && x.imile_ok===true) : null;
    const entregador = saida ? (saida.observacao || entregadores.find(x=>saida.entregador_id!=null && String(x.id)===String(saida.entregador_id))?.nome || 'Não identificado') : '—';
    linhas.push({b,tipo,motivo,evidencia,entregador});
  };
  for (const e of encomendas.values()) {
    const vistos = new Set();
    for (const b of e.eventos) {
      if (b.imile_ok === false) incluir(b,'falha','Envio não confirmado',b.imile_resposta || 'Retorno negativo registrado');
      if (b.imile_ok == null && b.origem === 'manual' && ['saca','recebimento','expedicao'].includes(b.tipo) && Date.now()-new Date(b.criado_em)>300000) incluir(b,'pendente','Sem retorno registrado','Mais de 5 minutos sem confirmação');
      if (vistos.has(b.tipo)) incluir(b,'repetida','Etapa repetida','Existe registro anterior da mesma etapa; conferir legitimidade');
      vistos.add(b.tipo);
    }
    const ultimo = e.eventos[e.eventos.length-1];
    if (!ultimo) continue;
    if (e.parada) incluir(ultimo,'estoque','Estoque parado +48h','Sem movimentação registrada no Hudson');
    if (e.situacao==='expedicao' && Date.now()-new Date(e.ultima)>172800000) incluir(ultimo,'rota','Em rota +48h','Sem baixa registrada no Hudson; não comprova extravio');
    if (e.situacao==='problema') incluir(ultimo,'problema','Problema registrado',ultimo.observacao || 'Conferir histórico');
  }
  const ini=$('#aud-inicio').value, fim=$('#aud-fim').value, tipo=$('#aud-tipo').value, q=normTxt($('#aud-busca').value);
  return linhas.filter(({b,tipo:t,motivo,evidencia,entregador})=>{
    const d=new Date(b.criado_em), dia=d.toLocaleDateString('en-CA');
    const localDia=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    return (!ini||localDia>=ini)&&(!fim||localDia<=fim)&&(!tipo||t===tipo)&&normTxt([b.codigo,responsavel(b.usuario_email),b.usuario_email,b.observacao,b.lote,motivo,evidencia,entregador].join(' ')).includes(q);
  }).sort((a,b)=>new Date(b.b.criado_em)-new Date(a.b.criado_em));
}
function desenharAuditoria() {
  if (!administrador || !$('#aud-tabela')) return;
  const linhas=linhasAuditoria();
  $('#aud-resumo').textContent=linhas.length+' ocorrência(s) · '+new Set(linhas.map(x=>x.b.codigo)).size+' encomenda(s) afetada(s)';
  $('#aud-tabela').innerHTML=linhas.slice(0,500).map(({b,motivo,evidencia,entregador})=>'<tr><td>'+esc(b.codigo)+'</td><td>'+esc(motivo)+'</td><td>'+esc(ETAPA[b.tipo]||b.tipo)+'</td><td>'+esc(responsavel(b.usuario_email))+'</td><td>'+esc(entregador)+'</td><td>'+esc(dataHora(b.criado_em))+'</td><td>'+esc(evidencia)+'</td></tr>').join('')||'<tr><td colspan="7">Nenhuma ocorrência nos filtros atuais.</td></tr>';
  $('#aud-info').textContent='Histórico carregado: últimos '+DIAS+' dias. '+(linhas.length>500?'Exibindo 500; CSV inclui todos os resultados filtrados.':'');
}
for (const id of ['aud-inicio','aud-fim','aud-busca','aud-tipo']) $('#'+id).addEventListener('input',desenharAuditoria);
$('#aud-csv').onclick=()=>{
  if (!administrador) return;
  const seguro=v=>/^[\s]*[=+@-]/.test(String(v??''))?"'"+v:String(v??'');
  baixarCsv([['codigo','ocorrencia','etapa','responsavel','entregador','horario','evidencia'],...linhasAuditoria().map(({b,motivo,evidencia,entregador})=>[b.codigo,motivo,b.tipo,responsavel(b.usuario_email),entregador,b.criado_em,evidencia].map(seguro))],'auditoria-hudson.csv');
};
async function carregarTrilha(){
 if(!administrador || !$('#aud-log')) return;
 $('#aud-log-status').textContent='Consultando trilha de auditoria...';
 const {data,error}=await sb.from('hudson_auditoria').select('*').order('ocorrido_em',{ascending:false}).order('id',{ascending:false}).limit(200);
 if(error){$('#aud-log-status').textContent='Trilha indisponível. Confira a migração de auditoria no Supabase.';return;}
 $('#aud-log-status').textContent='Últimos '+data.length+' registros (até 200). Acessos representam abertura de sessão no Hudson.';
 $('#aud-log').innerHTML=data.map(b=>'<tr><td>'+esc(dataHora(b.ocorrido_em))+'</td><td>'+esc(b.ator_email ? responsavel(b.ator_email) : 'Sistema / não identificado')+'</td><td>'+esc(({INSERT:'Criação',UPDATE:'Alteração',DELETE:'Exclusão',LOGIN:'Acesso'})[b.acao]||b.acao)+'</td><td>'+esc(b.tabela+' '+(b.registro_id||''))+'</td><td><details><summary>Conferir</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">'+esc(JSON.stringify({antes:b.antes,depois:b.depois},null,2))+'</pre></details></td></tr>').join('');
}
$('#aud-log-atualizar').onclick=carregarTrilha;
iniciar();
