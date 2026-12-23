# Atualizações do Hudson Agent
A primeira versão com o atualizador exige uma instalação manual no Windows.
Depois disso, ao abrir o Agent, ele consulta as versões estáveis do GitHub.
Se houver versão nova, o usuário pode atualizar antes de abrir a operação
ou continuar na versão instalada. O programa não atualiza durante as bipagens
e não instala automaticamente ao fechar ou desligar o computador.

## Preparar a versão
1. Atualize a versão de `agent/package.json` e `agent/package-lock.json` (por exemplo, `npm version 4.3.3 --no-git-tag-version` dentro de `agent`).
2. Rode o workflow **Hudson Agent - preparar instalador Windows** no GitHub Actions ou, localmente no Windows, execute `npm ci`, `npm test`, `npm run dist` e `node verify-release.cjs` dentro de `agent`.
3. O workflow apenas gera o instalador, a blockmap e o arquivo latest.yml. Ele não publica releases nem altera o link do site.
4. Baixe o artefato e teste em um computador Windows autorizado, antes de disponibilizar ao restante da empresa.
5. Recomenda-se assinar digitalmente o instalador com o certificado da empresa antes do rollout automático. Não desative a verificação de assinatura.
6. Após aprovação, crie a release estável `v<versão>` e anexe os três arquivos da mesma compilação: `HudsonSetup-<versão>.exe`, `HudsonSetup-<versão>.exe.blockmap` e `latest.yml`. Não marque como pré-release ou rascunho na distribuição final.
7. Confirme os assets, a versão e o hash, e só depois atualize o link de download público.

## Piloto
- Primeiro, confirme que a nova versão abre e que a correção de idioma funciona no PC que apresentou o problema.
- Teste uma atualização real de uma versão anterior com o atualizador instalado para outra versão estável superior.
- Teste sem internet, recusa e cancelamento; a versão instalada deve permanecer usável.
- Nunca publique uma release de teste que possa ser recebida por computadores de produção.
- O atualizador não apaga os perfis Chromium, base, fila ou histórico do Hudson.

O GitHub é o canal de distribuição; proteja as credenciais da conta e os direitos de publicação de releases. Sem um certificado do Windows, o checksum detecta corrupção no download, mas não substitui a verificação de identidade do editor.
