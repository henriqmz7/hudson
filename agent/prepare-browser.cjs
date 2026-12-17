const {execFileSync}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const manifest=require.resolve('playwright/package.json');
const pkg=JSON.parse(fs.readFileSync(manifest,'utf8'));
const cli=path.resolve(path.dirname(manifest),typeof pkg.bin==='string'?pkg.bin:pkg.bin.playwright);
execFileSync(process.execPath,[cli,'install','--no-shell','chromium'],{stdio:'inherit',env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:path.join(__dirname,'browser-runtime')}});
