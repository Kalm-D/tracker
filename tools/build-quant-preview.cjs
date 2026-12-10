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
  .replace('<title>Tracker v2.0.1 — Evidence Research Platform</title>','<title>Tracker · Bản thử Trading</title>')
  .replace(ai,'<script>window.TRACKER_AI_CONFIG=Object.freeze({enabled:false,launchUrl:"https://tracker-ai-free.onrender.com/"});</script>'));
fs.writeFileSync(path.join(target,'deployment-policy.json'),JSON.stringify(policy,null,2)+'\n');
// Sandbox-only, reproducible inputs for a manual Trading example. Never a Pages asset.
const sample=require('../tests/helpers/trading.cjs');
const methods=['breakout','pullback','bollinger','divergence'];
const metrics=methods.map((key,i)=>{
  const m=sample[key](),ticker='Z0'+(i+1);
  return {...m,ticker,rows:m.rows.map(row=>({...row,ticker}))};
});
const watch=metrics[0];
metrics.push({...watch,ticker:'Z05',setupSummary:'Chờ xác nhận khối lượng',rows:watch.rows.map(row=>({...row,ticker:'Z05',volume:220000}))});
const example={...sample.runInput(metrics),isDemo:true,dataStatus:'INVALID',meta:{isDemo:true,snapshotKind:'DEMO',asOf:sample.ending}};
const scanner=require('../public/shared/tracker-trading-engine.js');
const result=scanner.scan(example);
if(result.status!=='demo'||new Set(result.plans.map(x=>x.setup)).size!==methods.length)throw Error('Thiếu mẫu minh họa Trading.');
fs.writeFileSync(path.join(target,'shared/tracker-trading-example.json'),JSON.stringify(example));
if(fs.existsSync(path.join(target,'data'))||fs.existsSync(path.join(target,'backtest')))throw Error('Bản thử không được có snapshot hoặc mã Backtest riêng.');
console.log(target);
