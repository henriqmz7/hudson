// Roda dentro da página da iMile: copia as respostas JSON das consultas (rastreamento/pedido)
// para a extensão ler o CEP do destinatário sem depender da tela.
(() => {
  if (window.__hudsonHook) return; window.__hudsonHook = true;
  const QUER = /track|waybill|awb|order|detail|query|consignee|receiver|recipient/i;
  const avisar = (url, corpo) => {
    if (typeof corpo !== 'string' || corpo.length > 400000 || corpo[0] !== '{' && corpo[0] !== '[') return;
    window.postMessage({ hudsonResposta: true, url: String(url), corpo }, location.origin);
  };
  const abrir = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (m, url, ...r) { this.__hudsonUrl = url; return abrir.call(this, m, url, ...r); };
  const enviar = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a) {
    if (QUER.test(this.__hudsonUrl || '')) this.addEventListener('load', () => { try { if (!this.responseType || this.responseType === 'text') avisar(this.__hudsonUrl, this.responseText); else if (this.responseType === 'json') avisar(this.__hudsonUrl, JSON.stringify(this.response)); } catch {} });
    return enviar.apply(this, a);
  };
  const f = window.fetch;
  if (f) window.fetch = function (...a) {
    const p = f.apply(this, a);
    const url = typeof a[0] === 'string' ? a[0] : a[0]?.url || '';
    if (QUER.test(url)) p.then((r) => r.clone().text().then((t) => avisar(url, t))).catch(() => {});
    return p;
  };
})();
