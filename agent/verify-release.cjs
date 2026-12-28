const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { version } = require('./package.json');

async function main() {
  const name = 'HudsonSetup-' + version + '.exe';
  const dist = path.join(__dirname, 'dist');
  const feed = fs.readFileSync(path.join(dist, 'win-unpacked', 'resources', 'app-update.yml'), 'utf8');
  if (!feed.includes('provider: github') || !feed.includes('owner: henriqmz7') || !feed.includes('repo: hudson')) throw new Error('Canal de atualizações inválido');
  const manifest = fs.readFileSync(path.join(dist, 'latest.yml'), 'utf8');
  const hash = createHash('sha512');
  for await (const chunk of fs.createReadStream(path.join(dist, name))) hash.update(chunk);
  const digest = hash.digest('base64');
  if (!manifest.includes('version: ' + version) ||
      !manifest.includes(name) || !manifest.includes('sha512: ' + digest)) {
    throw new Error('latest.yml não corresponde ao instalador gerado');
  }
  if (!fs.statSync(path.join(dist, name + '.blockmap')).size) throw new Error('Blockmap vazia');
  console.log('Instalador, versão e SHA-512 verificados:', name);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
