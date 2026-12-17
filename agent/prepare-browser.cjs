const {execFileSync}=require('node:child_process');
const path=require('node:path');
execFileSync(process.execPath,[require.resolve('playwright/cli'),'install','--no-shell','chromium'],{stdio:'inherit',env:{...process.env,PLAYWRIGHT_BROWSERS_PATH:path.join(__dirname,'browser-runtime')}});
