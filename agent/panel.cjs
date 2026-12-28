module.exports=bases=>{
const icon=(d)=>'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+d+'</svg>';
const building=icon('<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M9 21v-4h6v4M8 7h1m6 0h1M8 11h1m6 0h1"/>');
const globe=icon('<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>');
const version=require('./package.json').version;
return `<!doctype html>
<html lang="pt-BR"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>Hudson Agent</title><style>*{box-sizing:border-box}body{margin:0;background:#f6f7f9;color:#182433;font:14px Segoe UI,system-ui,sans-serif}main{max-width:520px;margin:auto;padding:24px}header{display:flex;align-items:center;gap:12px;margin-bottom:24px}.logo{display:grid;place-items:center;background:#17334c;color:white;width:44px;height:44px;border-radius:12px;font-size:25px;font-weight:700}h1{font-size:20px;margin:0}p{margin:3px 0;color:#687583;font-size:12px}h2{font-size:14px;margin:0 0 12px}section[hidden]{display:none}.choices{display:grid;gap:10px;margin-bottom:16px}.choice{display:flex;align-items:center;gap:10px;text-align:left;background:white;padding:16px}.choice svg{color:#52677b}.choice.active{border-color:#17334c;background:#eaf0f5}section{background:white;border:1px solid #dfe4e9;border-radius:12px;padding:15px;margin-bottom:12px}.heading{display:flex;align-items:center;gap:9px;margin-bottom:12px}.heading svg{color:#52677b}.status{margin-left:auto;font-size:11px;color:#687583}.status:before{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#a1aab5;margin-right:5px}input:not([type=checkbox]),button{width:100%;font:inherit;border-radius:7px;padding:10px;border:1px solid #d9dfe5;margin:0 0 8px}input:focus{outline:2px solid #8ca8bf;outline-offset:1px}button{cursor:pointer;font-weight:600;background:#edf1f5;color:#17334c}button:disabled{opacity:.5;cursor:wait}label{display:flex;align-items:center;gap:7px;font-size:12px;color:#586575;margin:4px 0 10px}small{display:block;color:#586575;line-height:1.4}.otp{margin-top:10px}.primary{background:#17334c;color:white;display:flex;align-items:center;justify-content:center;gap:8px;padding:12px}footer{margin-top:18px}hr{border:0;border-top:1px solid #dfe4e9;margin:16px 0}select{width:100%;font:inherit;border:1px solid #d9dfe5;border-radius:7px;padding:10px;margin:0 0 8px;background:#fff}.hint{margin-bottom:12px}.primary[hidden]{display:none}[hidden]{display:none!important}</style>
<main><header><div class="logo">H</div><div><h1>Hudson Agent</h1><p>Central de integração · v${version}</p></div></header>
<h2>Escolha sua base</h2><div class="choices">${bases.map(base=>'<button type="button" class="choice" data-choice="'+base+'">'+building+'<span>'+base+'</span></button>').join('')}</div>
<p class="hint">Se as sessões já estiverem ativas ou o acesso da iMile foi salvo, deixe os campos vazios. Os acessos da iMile e do Hudson são independentes.</p>
<form id="connect-form" hidden>
${bases.map(base=>'<section hidden data-section="'+base+'"><div class="heading">'+building+'<strong>'+base+' · iMile</strong><span class="status">Aguardando conexão</span></div><div class="imile-fields"><input name="account" placeholder="Usuário iMile" aria-label="Usuário iMile" autocomplete="off"><input name="password" type="password" placeholder="Senha iMile" aria-label="Senha iMile" autocomplete="off"><label><input type="checkbox" name="remember">Salvar acesso iMile neste Windows</label><div class="otp"><input name="otp" placeholder="Código de 6 dígitos se solicitado" aria-label="Código de verificação" inputmode="numeric" maxlength="6" autocomplete="off"><button type="button" class="verify">Verificar código iMile</button></div></div><small role="status" class="imile-result"></small><button type="button" class="manual">Abrir iMile manualmente</button><button type="button" class="background">Voltar ao segundo plano</button><small class="mode-note"></small></section>').join('')}
<section><div class="heading">${globe}<strong>Hudson Web</strong></div>
<label for="hudson-mode">Forma de acesso Hudson</label><select id="hudson-mode"><option value="code">Código</option><option value="email">E-mail e senha</option></select>
<div id="hudson-code-fields"><input id="hudson-code" type="password" inputmode="numeric" maxlength="11" aria-label="Código Hudson" placeholder="Código Hudson" autocomplete="off"></div>
<div id="hudson-email-fields" hidden><input id="hudson-email" type="email" aria-label="E-mail Hudson" placeholder="E-mail Hudson" autocomplete="off"><input id="hudson-password" type="password" aria-label="Senha Hudson" placeholder="Senha Hudson" autocomplete="off"></div>
<small>O Hudson mantém a sessão no navegador. O código e a senha não são armazenados separadamente pelo Agent.</small><small role="status" id="hudson-result"></small></section>
<button class="primary" id="connect" type="submit">${globe}Conectar iMile e Hudson</button></form>
<footer><hr><button type="button" id="open">Abrir Hudson Web manualmente</button><label><input type="checkbox" id="startup">Iniciar automaticamente com o Windows</label><small id="note"></small></footer></main>
<script>
let base='',busy=false;
const form=document.getElementById('connect-form');
const button=document.getElementById('connect');
const mode=document.getElementById('hudson-mode');
const hudsonResult=document.getElementById('hudson-result');
const note=document.getElementById('note');
function section(){return [...document.querySelectorAll('section[data-section]')].find(x=>x.dataset.section===base);}
function setBusy(on){busy=on;for(const x of document.querySelectorAll('button,input,select'))x.disabled=on;button.disabled=on||!base;}
function clearHudson(){for(const id of ['hudson-code','hudson-email','hudson-password'])document.getElementById(id).value='';}
mode.onchange=()=>{clearHudson();document.getElementById('hudson-code-fields').hidden=mode.value!=='code';document.getElementById('hudson-email-fields').hidden=mode.value!=='email';};
for(const b of document.querySelectorAll('.choice'))b.onclick=async()=>{
 if(busy)return;
 const target=b.dataset.choice;
 setBusy(true);note.textContent='Abrindo iMile...';
 try{
  const label=await window.selectBase(target);
  if(label==='Aguarde a conexão atual.'||label==='Base inválida.'||label==='Base não selecionada. Tente novamente.'){note.textContent=label;return;}
  if(base!==target){
   for(const x of document.querySelectorAll('section[data-section] input')){if(x.type==='checkbox')x.checked=false;else x.value='';}
   clearHudson();hudsonResult.textContent='';
  }
  base=target;form.hidden=false;
  for(const x of document.querySelectorAll('.choice'))x.classList.toggle('active',x===b);
  for(const x of document.querySelectorAll('section[data-section]'))x.hidden=x.dataset.section!==base;
  section().querySelector('.imile-result').textContent=label;note.textContent='';
 }catch{note.textContent='Não foi possível abrir a base.';}
 finally{setBusy(false);}
};
form.onsubmit=async e=>{
 e.preventDefault();if(busy||!base)return;
 const s=section(),result=s.querySelector('.imile-result');
 const imile={account:s.querySelector('[name=account]').value,password:s.querySelector('[name=password]').value,remember:s.querySelector('[name=remember]').checked};
 const hudson=mode.value==='code'?{mode:'code',code:document.getElementById('hudson-code').value}:{mode:'email',email:document.getElementById('hudson-email').value,password:document.getElementById('hudson-password').value};
 const payload={base,imile,hudson};
 setBusy(true);result.textContent='Conectando iMile...';hudsonResult.textContent='Conectando Hudson...';
 try{
  const pending=window.connectBoth(payload);
  s.querySelector('[name=account]').value=s.querySelector('[name=password]').value='';
  clearHudson();
  const status=await pending;
  result.textContent=status.imile;hudsonResult.textContent=status.hudson;
 }catch{result.textContent='Falha na conexão. Confira a iMile.';hudsonResult.textContent='Confira o Hudson Web.';}
 finally{setBusy(false);}
};
for(const s of document.querySelectorAll('section[data-section]')){
  for(const [selector,visible] of [['.manual',true],['.background',false]]){
   s.querySelector(selector).onclick=async()=>{
    if(busy||s.dataset.section!==base)return;
    setBusy(true);const note=s.querySelector('.mode-note');
    note.textContent='Aguardando operações em andamento...';
    try{
     note.textContent=await window.toggleManual({base,visible});
     hudsonResult.textContent='Se necessário, conecte novamente após verificar a iMile.';
    }catch{note.textContent='Não foi possível trocar o modo.';}
    finally{setBusy(false);}
   };
  }
 s.querySelector('.verify').onclick=async()=>{
  if(busy||s.dataset.section!==base)return;
  const input=s.querySelector('[name=otp]'),result=s.querySelector('.imile-result');
  setBusy(true);const code=input.value;input.value='';
  try{const status=await window.verifyBase({base,code});result.textContent=status.imile;if(status.hudson)hudsonResult.textContent=status.hudson;}catch{result.textContent='Falha na verificação.';}
  finally{setBusy(false);}
 };
}
document.getElementById('open').onclick=async()=>{
 if(busy)return;
 try{if(!await window.openHudson())note.textContent='Não foi possível abrir o Hudson.';}catch{note.textContent='Não foi possível abrir o Hudson.';}
};
document.getElementById('startup').onchange=async e=>{try{e.target.checked=await window.startup(e.target.checked);note.textContent='Configuração de inicialização atualizada.';}catch{note.textContent='Configuração indisponível.';}};
</script></html>`;
};