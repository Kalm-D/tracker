'use strict';
const fs=require('node:fs'),path=require('node:path');
const {prepare}=require('./prepare-pages.cjs');
const base=path.resolve(__dirname,'..');
const policy={version:'quant-preview-local-20261210',marketDataMode:'personal-file-only',publicMarketSnapshots:false,automaticEod:false};
const target=prepare(path.resolve(base,process.argv[2]||'work/tracker-quant-preview'),policy);
const index=path.join(target,'index.html'),html=fs.readFileSync(index,'utf8');
const marker='window.TRACKER_UI_ENHANCEMENTS=true;',ai='<script src="./ai/config.js"></script>';
if(!html.includes(marker)||!html.includes(ai))throw Error('Thiếu điểm nối bản thử.');
fs.writeFileSync(index,html
  .replace(marker,marker+' window.TRACKER_UI_PORTABLE=true; window.TRACKER_QUANT_ENABLED=true;')
  .replace('<title>Tracker v2.0.1 — Evidence Research Platform</title>','<title>Tracker · Bản thử Quant 10/12/2026</title>')
  .replace(ai,'<script>window.TRACKER_AI_CONFIG=Object.freeze({enabled:false,launchUrl:"https://tracker-ai-free.onrender.com/"});</script>'));
fs.writeFileSync(path.join(target,'deployment-policy.json'),JSON.stringify(policy,null,2)+'\n');
if(fs.existsSync(path.join(target,'data'))||fs.existsSync(path.join(target,'backtest')))throw Error('Bản thử không được có snapshot hoặc mã Backtest riêng.');
console.log(target);
