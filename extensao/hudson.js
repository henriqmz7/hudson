// Roda no site do Hudson: quando você bipa na aba "Bipar", manda o mesmo código pra aba da iMile.
(() => {
  if (globalThis.hudsonAtivo) return;
  globalThis.hudsonAtivo = true;
  document.documentElement.dataset.hudsonCadastro = '1';
  // v3: o site do Hudson decide o que vai para a iMile (ex.: bloqueia saída com CEP fora da área)
  document.documentElement.dataset.hudsonExtensao = '3';
  document.documentElement.dataset.hudsonCep = '1';
  document.documentElement.dataset.hudsonVersao = chrome.runtime.getManifest().version;
  const responderCep = (id, r) => window.dispatchEvent(new CustomEvent('hudson-cep-resp', { detail: JSON.stringify({ id, ...(r || { ok: false }) }) }));
  // o site pede o CEP de uma encomenda: a extensão consulta no Rastreamento da iMile
  window.addEventListener('hudson-cep', (e) => {
    let d; try { d = JSON.parse(e.detail); } catch { return; }
    if (!chrome.runtime?.id) return responderCep(d.id, { ok: false, motivo: 'a extensão foi atualizada: aperte F5 nesta página' });
    try {
      chrome.runtime.sendMessage({ tipo: 'buscarCep', codigo: d.codigo }, (r) => {
        if (chrome.runtime.lastError) r = { ok: false, motivo: 'a extensão foi atualizada: aperte F5 nesta página' };
        responderCep(d.id, r);
      });
    } catch { responderCep(d.id, { ok: false, motivo: 'a extensão foi atualizada: aperte F5 nesta página' }); }
  });
  window.addEventListener('hudson-lancar', (e) => {
    let d; try { d = JSON.parse(e.detail); } catch { return; }
    const codigo = String(d.codigo || '').trim().toUpperCase(), etapa = d.etapa || '';
    if (!codigo) return;
    if (!chrome.runtime?.id) return aviso('⚠ Extensão atualizada: aperte F5 nesta página', false);
    chrome.runtime.sendMessage({ tipo: 'lancarNaImile', codigo, etapa, entregador: d.entregador }, (r) => {
      if (chrome.runtime.lastError) return aviso('⚠ Extensão: recarregue esta página (F5)', false);
      if (!r || r.ignorado) r = {ok:false,motivo:'Extensão pausada ou sem resposta'};
      // avisa o site do Hudson (ele grava o retorno junto da bipagem)
      window.dispatchEvent(new CustomEvent('hudson-imile', { detail: JSON.stringify({ codigo, ok: !!r.ok, motivo: r.motivo || '', resposta: r.resposta || '' }) }));
      if (!r.ok) aviso(`✗ iMile: ${r.motivo || 'não lançou'} (${codigo})`, false);
    });
  });
  window.addEventListener('hudson-cadastrar-motorista', (e) => {
    let d; try { d = JSON.parse(e.detail); } catch { return; }
    chrome.runtime.sendMessage({ tipo: 'cadastrarMotorista', dados: d }, (r) => {
      const detail = chrome.runtime.lastError || !r ? {ok:false,motivo:'Recarregue o Hudson e a iMile.'} : r;
      window.dispatchEvent(new CustomEvent('hudson-cadastro-resp',{detail}));
    });
  });

  if(location.pathname==='/teste-hudson.html'){
    window.addEventListener('hudson-lab',e=>{
      let d;try{d=JSON.parse(e.detail)}catch{return}
      chrome.runtime.sendMessage({tipo:d.etapa==='cep'?'buscarCep':'lancarNaImile',codigo:d.codigo,etapa:d.etapa,entregador:d.entregador},r=>{
        const erro=chrome.runtime.lastError;
        window.dispatchEvent(new CustomEvent('hudson-lab-resp',{detail:JSON.stringify({id:d.id,...(erro?{ok:false,motivo:erro.message}:r||{ok:false,motivo:'Sem resposta'})})}));
      });
    });
  }
  function aviso(txt, ok) {
    const d = document.createElement('div');
    d.textContent = txt;
    Object.assign(d.style, { position: 'fixed', right: '16px', bottom: '16px', zIndex: 2147483647, padding: '10px 16px',
      borderRadius: '8px', font: '600 14px system-ui', color: '#fff', background: ok ? '#0f766e' : '#dc2626', boxShadow: '0 4px 12px #0003' });
    document.body.appendChild(d);
    setTimeout(() => d.remove(), ok ? 1800 : 4000);
  }
})();
