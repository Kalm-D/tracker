'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {prepare}=require('./prepare-pages.cjs');
const base=path.resolve(__dirname,'..');
const target=prepare(path.resolve(base,process.argv[2]||'work/tracker-ui-preview'),{
  version:'ui-preview-local-20261210',marketDataMode:'personal-file-only',publicMarketSnapshots:false,automaticEod:false
});
const index=path.join(target,'index.html');
const html=fs.readFileSync(index,'utf8');
if(!html.includes('<script src="./ai/config.js"></script>')||!html.includes('window.TRACKER_UI_ENHANCEMENTS=true'))throw Error('Thiếu điểm nối bản thử.');
fs.writeFileSync(index,html.replace('window.TRACKER_UI_ENHANCEMENTS=true;', 'window.TRACKER_UI_ENHANCEMENTS=true; window.TRACKER_UI_PORTABLE=true;').replace('<title>Tracker v2.0.1 — Evidence Research Platform</title>', '<title>Tracker v2.0.1 · Bản thử 10/12/2026</title>').replace('<script src="./ai/config.js"></script>',`<script>window.TRACKER_AI_CONFIG=Object.freeze({enabled:false,launchUrl:'https://tracker-ai-free.onrender.com/'});</script>`));
fs.writeFileSync(path.join(target,'deployment-policy.json'),JSON.stringify({version:'ui-preview-local-20261210',marketDataMode:'personal-file-only',publicMarketSnapshots:false,automaticEod:false},null,2)+'\n');
if(fs.existsSync(path.join(target,'data'))||fs.existsSync(path.join(target,'backtest')))throw Error('Bản thử không được có snapshot hoặc mã Backtest riêng.');
console.log(target);
