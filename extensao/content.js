// Roda na iMile: recebe o código bipado no Hudson e "digita" no campo de bipagem, como o leitor faria.
(() => {
  if (globalThis.hudsonConteudo) return;
  globalThis.hudsonConteudo = true;
  const ehCampoTexto = (el) => el && el.tagName === 'INPUT' && /^(text|search|tel|number|)$/i.test(el.type) && !el.disabled && !el.readOnly;
  const visivel = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  const DICA = /bip|scan|leitur|etiqueta|rastrei|tracking|waybill|c[óo]digo|pedido|n[úu]mero|awb/i;
  const textoRotulo = (i) => { const f = i.closest('label, .el-form-item, .ant-form-item, [class*="form-item"]'); return f ? (f.innerText ?? f.textContent) : ''; };
  let ultimoFocado = null;
  const ehBuscaTopo = (i) => /^tracking/i.test(i.placeholder || '') || !!i.closest('header, .navbar, [class*="header"], [class*="Header"]');
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  // etapa do Hudson -> item do menu Operação da iMile
  const TELA = { saca: 'Descarregamento', recebimento: 'Recebimento', expedicao: 'Scan de saída', devolucao: 'Devolução', entrega: 'Entregue', problema: 'Problema' };
  // botão que algumas telas (ex.: Chegada) pedem antes de aceitar o bipe
  const botaoIniciar = () => [...document.querySelectorAll('button, [role="button"], .el-button, .ant-btn, div, span, p')]
    .find((b) => visivel(b) && !b.disabled && /^comecar leitura$|^iniciar leitura$|^start scan/.test(norm(b.innerText ?? b.textContent)));
  async function esperarCampo(ms, etapa) {
    const fim=Date.now()+ms; let iniciou=false;
    while(Date.now()<fim){
      const c = campoEtapa(etapa);
      const inicio = botaoIniciar();
      if (inicio && !iniciou) { iniciou=true; inicio.click(); await espera(600); continue; }
      if (c && !inicio) return c;
      // campo travado: tenta "Começar Leitura"
      const b = botaoIniciar();
      const travado = [...document.querySelectorAll('input')].some((i) => visivel(i) && (i.disabled || i.readOnly) && DICA.test([i.placeholder, textoRotulo(i)].join(' ')));
      if (b && travado && !iniciou) { iniciou=true; b.click(); await espera(600); continue; }
      await espera(250);
    }
    return null;
  }

  function itensMenu(nome) {
    const alvo = norm(nome);
    return [...document.querySelectorAll('li, a, span, div, p, button, [role=tab]')].filter((e) => e.childElementCount <= 3 && norm(e.innerText ?? e.textContent) === alvo || (alvo==='scan de saida' && /^(outbound scan|departure scan|dispatch scan|scan out)$/.test(norm(e.innerText))));
  }
  const noMenu = (e) => e.closest('aside, nav, [role="menu"], [role="menuitem"], [class*="menu"], [class*="Menu"], [class*="sider"], [class*="sidebar"]');
  function itemMenu(nome) {
    const els = itensMenu(nome);
    return els.find((e) => visivel(e) && noMenu(e)) || els.find(visivel) || null;
  }
  async function expandirAte(nome) {
    // item existe mas está escondido num submenu fechado: abre os submenus por cima dele
    const escondido = itensMenu(nome).find((e) => noMenu(e));
    if (escondido) {
      const pais = [];
      for (let p = escondido.parentElement; p; p = p.parentElement) if (/submenu|sub-menu/i.test(p.className || '')) pais.unshift(p);
      for (const p of pais) {
        const titulo = p.querySelector(':scope > [class*="title"], :scope > div, :scope > span');
        if (titulo && visivel(titulo)) { titulo.click(); await espera(400); }
      }
      if (itemMenu(nome)) return;
    }
    for (const grupo of ['Operações', 'Operação','Operations','Operation']) { const g = itemMenu(grupo); if (g) { g.click(); await espera(500); } if (itemMenu(nome)) return; }
  }
  async function abrirTela(nome, jaNaTela) {
    if (!nome) return 'sem-tela';
    if (jaNaTela) return 'url';
    let item = itemMenu(nome);
    const jaAberta = item?.closest('.is-active, .ant-menu-item-selected, .router-link-active, [class*="active"], [aria-current]');
    if (jaAberta) return 'aberta';
    const fim=Date.now()+35000;
    while(!item && Date.now()<fim){
      await expandirAte(nome);
      item=itemMenu(nome);
      if(!item) await espera(600);
    }
    if (!item) return 'sem-menu';
    const anterior=acharCampo(true);
    item.click();
    ultimoFocado = null;
    const limite=Date.now()+30000;
    while(anterior && anterior===acharCampo(true)){
      if(Date.now()>limite) return 'sem-menu';
      await espera(250);
    }
    await espera(300);
    return 'menu';
  }

  // lembra o último campo de texto que você clicou na iMile
  document.addEventListener('focusin', (e) => { const el = e.composedPath?.()[0] || e.target; if (ehCampoTexto(el)) ultimoFocado = el; }, true);

  function acharCampo(soDica) {
    const ativo = document.activeElement;
    if (!soDica && ehCampoTexto(ativo) && visivel(ativo) && !ehBuscaTopo(ativo)) return ativo;
    if (!soDica && ultimoFocado && ultimoFocado.isConnected && visivel(ultimoFocado)) return ultimoFocado;
    const campos = [...document.querySelectorAll('input')].filter((i) => ehCampoTexto(i) && visivel(i) && !ehBuscaTopo(i));
    const texto = (i) => [i.placeholder, i.name, i.id, i.getAttribute('aria-label'), textoRotulo(i)].join(' ');
    return campos.find((i) => DICA.test(texto(i))) || null;
  }

  function campoEtapa(etapa) {
    const re=({saca:/palete.*saca.*awb/,recebimento:/pedido.*saca/,expedicao:/etiqueta.*referencia/})[etapa];
    const campos=[...document.querySelectorAll('input')].filter(i=>ehCampoTexto(i)&&visivel(i)&&!/^tracking/i.test(i.placeholder||''));
    const exatos=campos.filter(i=>i.name==='scanNumber');
    if(exatos.length) return exatos.length===1?exatos[0]:null;
    const candidatos=campos.filter(i=>{
      if(i.closest('#scanNumber')) return true;
      for(let el=i.parentElement,n=0;el&&n<5;el=el.parentElement,n++){
        if(el.querySelectorAll('input:not([type=hidden])').length!==1)break;
        if(re?.test(norm(el.innerText)))return true;
      }
      return false;
    });
    return candidatos.length===1?candidatos[0]:null;
  }
  async function prepararSaida(entregador) {
    const codigo=String(entregador?.codigo||'').toUpperCase();
    if(!/^D\d+$/.test(codigo) || !location.hash.endsWith('/assignDA')) throw Error('Confira o código D do entregador e a tela de atribuição.');
    const aguardar=async fn=>{const fim=Date.now()+30000;while(Date.now()<fim){const v=fn();if(v)return v;await espera(200);}throw Error('Não foi possível confirmar o entregador ou o OFD automático.');};
    const contem=el=>el && (el.innerText||'').toUpperCase().split(/[^A-Z0-9]+/).includes(codigo);
    const raiz=await aguardar(()=>document.querySelector('#daCode')||[...document.querySelectorAll('label,span,div')].filter(e=>visivel(e)&&/^motorista\s*\*?$/.test(norm(e.innerText))).map(e=>e.parentElement).find(e=>e.getBoundingClientRect().width>100&&e.getBoundingClientRect().height<150));
    if(!contem(raiz)){
      (raiz.querySelector('[role="combobox"], [aria-haspopup], input')||raiz).click();
      await espera(300);
      const buscas=[...document.querySelectorAll('[role="tooltip"] input, [role="listbox"] input, .el-select-dropdown input, .ant-select-dropdown input, [class*="dropdown"] input, [class*="popover"] input')].filter(i=>visivel(i)&&ehCampoTexto(i)); const busca=buscas.length===1?buscas[0]:null;
      if(busca){Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(busca,codigo);busca.dispatchEvent(new Event('input',{bubbles:true}));}
      const opcao=await aguardar(()=>{const itens=[...document.querySelectorAll('[role="menuitem"], [role="option"], .el-select-dropdown__item, .ant-select-item-option, [class*="dropdown"] li, [class*="popover"] li')].filter(e=>visivel(e)&&contem(e));return itens.length===1?itens[0]:null;});
      opcao.click();
      await aguardar(()=>contem(raiz)&&!document.querySelector('[role="tooltip"] [role="menuitem"]'));
    }
    const chave=re=>{
      const rotulo=[...document.querySelectorAll('span,p,label,div')].find(e=>e.childElementCount===0&&re.test(norm(e.innerText)));
      for(let el=rotulo,i=0;el&&i<4;el=el.parentElement,i++){
        const inputs=el.querySelectorAll('input[type="checkbox"], [role="switch"], .ant-switch, .el-switch');
        if(inputs.length===1)return inputs[0];
      }
    };
    const ligado=el=>el?.checked===true||el?.getAttribute('aria-checked')==='true'||el?.classList.contains('is-checked')||el?.classList.contains('ant-switch-checked');
    const ofd=await aguardar(()=>chave(/^(ofd autom.*|auto ofd|automatic ofd|auto ofd scan)$/));
    const forcar=chave(/^(forcar.*|force assign|force assignment)$/);
    if(!forcar)throw Error('Não foi possível verificar Forçar atribuição.');
    if(ligado(forcar))throw Error('Desative Forçar atribuição antes de enviar.');
    if(!ligado(ofd)){ofd.click();await aguardar(()=>ligado(ofd));}
    const inicio=botaoIniciar(); if(inicio){inicio.click();await espera(600);}
    const campo=await aguardar(()=>campoEtapa('expedicao'));
    if(!ehCampoTexto(campo)||campo.value||!contem(raiz)||!ligado(ofd))throw Error('A saída não está pronta para receber a encomenda.');
    return campo;
  }

  function digitar(campo, codigo) {
    campo.focus();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(campo, codigo);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
    for (const tipo of ['keydown', 'keypress', 'keyup']) {
      campo.dispatchEvent(new KeyboardEvent(tipo, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    }
    // A tela recebe Enter uma única vez.
  }

  // mensagens que a iMile mostra depois do bipe (sucesso, "não pertence a esta base", etc.)
  const SEL_MSG = '.el-message, .el-notification, .ant-message-notice, .ant-notification-notice, .arco-message, [role="alert"], .el-form-item__error, .ant-form-item-explain-error, [class*="toast"], [class*="Toast"], [class*="message-content"]';
  

  // ---------- consulta de CEP (tela Rastreamento da AWB) ----------
  const soDig = (x) => String(x || '').replace(/\D/g, '');
  // A iMile pode envolver rótulo e valor em componentes separados.
  function valorDoCampo(re, validar) {
    const textos = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n, distanciaDestino = Infinity;
    while ((n = textos.nextNode())) {
      const rotulo = norm(n.nodeValue).replace(/\s*:$/, '');
      if (!rotulo || !visivel(n.parentElement)) continue;
      if (/^(cidade|estado|pais) do destinatario$/.test(rotulo)) distanciaDestino = 0;
      else if (/remetente|sender|shipper/.test(rotulo)) distanciaDestino = Infinity;
      else distanciaDestino++;
      if (!re.test(rotulo) && !(distanciaDestino <= 6 && /^c\.?e\.?p\.?$/.test(rotulo) && re.test('receiving zip code'))) continue;
      let el = n.parentElement;
      for (let i = 0; el && i < 4; i++, el = el.parentElement) {
        const linhas = el.innerText.trim().split(/\n+/).map(x=>x.trim()).filter(Boolean);
        const valor = linhas.length === 2 ? linhas[1] : el.nextElementSibling?.innerText?.trim();
        if (valor && validar(valor)) return valor;
        if (linhas.length > 2) break;
      }
    }
    return '';
  }
  let acordar = null;
  // espera a página mudar (MutationObserver não é atrasado quando a aba está em segundo plano)
  const esperarMudanca = (ms) => new Promise((ok) => {
    const fim = () => { mo.disconnect(); clearTimeout(t); acordar = null; ok(); };
    const mo = new MutationObserver(fim);
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const t = setTimeout(fim, ms);
    acordar = fim;
  });
  async function consultarCep(codigo) {
    const limite = Date.now() + 60000;
    if (!location.hash.includes('dsTrackQuery') || !/^[A-Z0-9-]{6,40}$/i.test(codigo))
      return {ok:false,motivo:'Confira o login e a tela de rastreamento.'};
    let campo, modo;
    while (Date.now() < limite) {
      // O painel azul também tem "header" no nome. Excluir apenas a busca global.
      modo = [...document.querySelectorAll('button,li,span,div,p,label,a,[role=tab]')]
        .find(x=>visivel(x) && /^(awb|by waybill no\.?|por numero da awb)$/.test(norm(x.innerText)) && !x.closest('nav,aside'));
      if (modo) {
        const rect = modo.getBoundingClientRect();
        campo = [...document.querySelectorAll('input,textarea')].filter(x=>{
          const r=x.getBoundingClientRect();
          return visivel(x) && !x.disabled && !x.readOnly && /^(text|search|textarea|tel|number)$/.test(x.type)
            && !/^tracking|^rastrear/i.test(x.placeholder) && r.top>=rect.top-5 && r.top<rect.bottom+180;
        }).sort((a,b)=>b.offsetWidth-a.offsetWidth)[0];
        if(campo) break;
      }
      await esperarMudanca(350);
    }
    if (!campo) return {ok:false,motivo:modo?'Campo de pesquisa da AWB não localizado':'Aba AWB / By Waybill No. não localizada'};
    modo.click();
    if (!campo.isConnected) return {ok:false,motivo:'A tela mudou. Repita a consulta.'};
    campo.focus();
    const proto = campo.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(campo, codigo);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
    for (const tipo of ['keydown', 'keypress', 'keyup']) campo.dispatchEvent(new KeyboardEvent(tipo, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
    const botao = [...document.querySelectorAll('button')].find(b=>visivel(b)&&/^(pesquisar|buscar|consultar|search|query)$/.test(norm(b.innerText)));
    if (botao && !document.body.innerText.includes(codigo)) botao.click();
    campo.blur();
    let abriuInfo = false;
    while (Date.now() < limite) {
      // Aceitar somente campos do destinatário no resultado da AWB consultada.
      const texto = document.body.innerText ?? document.body.textContent;
      if (texto.split(/[^A-Za-z0-9-]+/).filter(v=>v===codigo).length >= (abriuInfo ? 1 : 2)) {
        if (!abriuInfo) {
          // em "Detalhes do Pedido", o endereço fica na aba "Informação do Cliente"
          const alvoInfo = [...document.querySelectorAll('[role="tab"], .el-tabs__item, .ant-tabs-tab, button, li, span, div')]
            .filter((e) => e.childElementCount <= 2 && visivel(e))
            .find((e) => /^(informacao do cliente|informacao cliente|customer info|destinatario|recebedor|receiver|consignee)$/.test(norm(e.innerText ?? e.textContent)));
          if (!alvoInfo) { await esperarMudanca(400); continue; }
          alvoInfo.click(); abriuInfo = true;
          continue;
        }
        const cep = valorDoCampo(/^(?:receiving|receiver|consignee|recipient|delivery) (?:zip|postal)(?: code)?$|^(?:cep|codigo postal) (?:do destinatario|de destino|de entrega|de recebimento|do recebedor|de recepcao)$/,v=>/^\d{5}-?\d{3}$/.test(v));
        const cidade = valorDoCampo(/^(?:(?:receiving|receiver|consignee|recipient|delivery) city|cidade (?:do destinatario|de destino|de entrega|de recebimento|do recebedor))$/,v=>/^[\p{L} .'-]{2,55}$/u.test(v));
        if (cep) return {ok:true,cep:soDig(cep),cidade:cidade||null,via:'tela'};
      }
      await esperarMudanca(700);
    }
    return { ok: false, motivo: 'Não foi possível confirmar o CEP do destinatário desta AWB' };
  }

  chrome.runtime.onMessage.addListener((msg, _s, responder) => {
    if(msg.tipo==='pronto'){ responder(location.href); return; }
    if (msg.tipo === 'consultarCep' && window.top === window) { consultarCep(msg.codigo).then(responder, () => responder({ ok: false, motivo: 'erro ao consultar' })); return true; }
    if (msg.tipo === 'cadastrarMotorista' && window.top === window) {
      (async () => {
        if (location.href !== 'https://ds.imile.com/#/BasicInfo/DSAuthorityManagement/DriverManageCenter') throw Error();
        const d = msg.dados || {};
        let modal;
        const normv = (x) => norm(x || '');
        const vis = (e) => visivel(e) && !e.disabled && !e.readOnly;
        const porRotulo = (re) => [...modal.querySelectorAll('input:not([type=file]), textarea')].find(i => vis(i) && re.test(normv(textoRotulo(i) + ' ' + i.placeholder + ' ' + i.name + ' ' + i.id)));
        const setv = (i, v) => { if (!i || !v) return; const s = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(i), 'value')?.set; if (s) s.call(i, v); else i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); };
        const setfile = async (i, f) => { if (!i || !f?.dados) return; const bin = atob(f.dados), bytes = new Uint8Array(bin.length); for (let n = 0; n < bin.length; n++) bytes[n] = bin.charCodeAt(n); const file = new File([bytes], f.nome || 'cnh.jpg', { type: f.tipo || 'image/jpeg' }); const dt = new DataTransfer(); dt.items.add(file); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); };
        const aguardar = async fn => {
          for(let n=0;n<30;n++){const item=fn(); if(item)return item; await espera(250);}
          throw Error();
        };
        const bot = await aguardar(()=>[...document.querySelectorAll('button,[role="button"]')].find(b=>vis(b)&&/^\+?\s*(adicionar|add)$/.test(norm(b.innerText))));
        bot.click();
        modal = await aguardar(()=>[...document.querySelectorAll('dialog,[role=dialog],.el-dialog,.ant-modal,.el-drawer,.arco-modal,.ant-drawer-content')].find(x=>visivel(x)&&x.querySelector('input')));
        const nome=await aguardar(()=>porRotulo(/driver name|nome do motorista|drivername/));
        const fone=porRotulo(/numero de celular|phone|mobile|telefone/);
        if(!fone || !d.nome || !d.celular || !d.frente?.dados || !d.verso?.dados) throw Error();
        setv(nome,d.nome);setv(fone,d.celular);
        const fornecedor=porRotulo(/fornecedor de pertinencia|supplier|vendor/);
        if(fornecedor) setv(fornecedor,d.fornecedor);
        const arquivos=()=>[...modal.querySelectorAll('input[type=file]:not(:disabled)')];
        const lado=re=>arquivos().find(i=>re.test(norm([i.name,i.id,i.getAttribute('aria-label'),textoRotulo(i),i.parentElement.innerText].join(' '))));
        const frente=lado(/front|frente/), verso=lado(/back|verso/);
        if(!frente || !verso || frente===verso || nome.value!==d.nome || soDig(fone.value)!==soDig(d.celular))
          return responder({ok:false,motivo:'Confira os campos e anexe a CNH manualmente. Não foi possível identificar os dois lados com segurança.'});
        await setfile(frente,d.frente);
        await setfile(lado(/back|verso/),d.verso);
        return responder({ok:true,motivo:'Arquivos encaminhados ao formulário. Confira os dois anexos, fornecedor e funções na iMile antes de confirmar. Cadastro ainda não confirmado.'});
      })().catch(() => responder({ ok: false, motivo: 'não consegui abrir o formulário de motorista' }));
      return true;
    }
    if (msg.tipo !== 'digitar' || window.top !== window) return;
    if (!TELA[msg.etapa] || /DriverManageCenter|dsTrackQuery/.test(location.href)) {
      responder({ok:false,motivo:'Sem tela de bipagem configurada para esta etapa.'});return;
    }
    if ([...document.querySelectorAll('input[type="password"]')].some(visivel)) { responder({ ok: false, motivo: 'entre (faça login) na iMile' }); return; }
    (async () => {
      if(location.href!==msg.origem) return responder({ok:false,motivo:'A aba mudou antes da leitura.'});
      const nome = TELA[msg.etapa];
      const como = await abrirTela(nome, msg.jaNaTela);
      const rota=location.href;
      let campo = msg.etapa==='expedicao' ? await prepararSaida(msg.entregador) : como === 'sem-menu' ? null : await esperarCampo(45000,msg.etapa);
      const livre=Date.now()+15000;
      while(campo?.value && Date.now()<livre){await espera(250);campo=campoEtapa(msg.etapa);}
      if(campo?.value || location.href!==rota || /DriverManageCenter|dsTrackQuery/.test(rota))
        return responder({ok:false,motivo:'Campo ocupado ou tela alterada. Confira a iMile.'});
      if (!campo) {
        const motivo = como === 'sem-menu'
          ? `abra 1 vez a tela "${nome}" na iMile e bipe de novo (eu aprendo o caminho)`
          : 'não achei o campo de bipar na tela da iMile';
        return responder({ ok: false, motivo });
      }
      // Detectar um novo aviso mesmo quando o texto de sucesso se repete.
      const novas=new Set();
      const observar=registros=>{
        for(const m of registros){
          for(const n of (m.type==='characterData'?[m.target]:m.addedNodes)){
            const el=n.nodeType===1?n:n.parentElement;
            const aviso=el?.closest(SEL_MSG)||el?.querySelector(SEL_MSG);
            if(aviso && visivel(aviso) && aviso.innerText.trim()) novas.add(aviso.innerText.trim());
          }
        }
      };
      const monitor=new MutationObserver(observar);
      monitor.observe(document.body,{subtree:true,childList:true,characterData:true});
      try {
        digitar(campo,msg.codigo);
        observar(monitor.takeRecords());
        const fim=Date.now()+30000;
        while(!novas.size && Date.now()<fim) await esperarMudanca(fim-Date.now());
      } finally { monitor.disconnect(); }
      const url=location.href===rota?rota:'';
      const resposta=[...novas].join(' | ').slice(0,300);
      const ok=/sucesso|success|realizad[oa]|registrad[oa]/i.test(resposta) && !/erro|falh|invalid|inválid|não|fora da|fail|unsuccess|sem sucesso/i.test(resposta);
      responder({ ok, resposta, motivo:ok?'':resposta||'Sem confirmação da iMile. Confira antes de repetir.', url });
    })().catch(e=>responder({ok:false,motivo:e.message||"Sem confirmação. Confira antes de repetir."}));
    return true;
  });
})();
