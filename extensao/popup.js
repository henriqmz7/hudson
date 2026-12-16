const $ = (s) => document.querySelector(s);
async function mostrar() {
  const d = await chrome.storage.local.get(['ativo', 'contagem', 'ultimo']);
  $('#ativo').checked = d.ativo !== false;
  const hoje = d.contagem?.dia === new Date().toDateString() ? d.contagem : {};
  $('#hoje').textContent = hoje.n || 0; $('#falhas').textContent = hoje.falhas || 0;
  if (d.ultimo) { const u = $('#ultimo'); u.textContent = d.ultimo.codigo + (d.ultimo.ok ? '' : ' (' + d.ultimo.motivo + ')'); u.className = d.ultimo.ok ? 'ok' : 'ruim'; }
  chrome.runtime.sendMessage({ tipo: 'statusImile' }, (r) => { const a = $('#aba'); a.textContent = r?.aberta ? 'aberta' : 'não encontrada'; a.className = r?.aberta ? 'ok' : 'ruim'; });
}
chrome.storage.local.get('telas').then(({ telas = {} }) => { const k = Object.keys(telas); $('#telas').textContent = k.length ? k.join(', ') : 'nenhuma'; });
$('#esquecer').onclick = async () => { await chrome.storage.local.remove('telas'); $('#telas').textContent = 'nenhuma'; };
$('#ativo').onchange = (e) => chrome.storage.local.set({ ativo: e.target.checked });
mostrar();
document.title += ' v' + chrome.runtime.getManifest().version;
const v = document.createElement('p'); v.textContent = 'Versão ' + chrome.runtime.getManifest().version; v.style.cssText = 'margin:8px 0 0;font-size:11px;color:#666'; document.body.appendChild(v);
