'use strict';
// Gate artifact cá nhân thay kiểm tra snapshot vì artifact không được chứa snapshot.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');fs.mkdirSync(path.join(root,'work'),{recursive:true});
const parent=fs.mkdtempSync(path.join(root,'work/personal-pages-check-')),target=path.join(parent,'site');
cp.execFileSync(process.execPath,[path.join(root,'tools/prepare-pages.cjs'),target]);
assert.equal(fs.existsSync(path.join(target,'data')),false);assert.equal(fs.existsSync(path.join(target,'backtest')),false);
const html=fs.readFileSync(path.join(target,'index.html'),'utf8');
assert.ok(!html.includes('window.TRACKER_UI_PORTABLE=true'));
assert.ok(html.includes('window.TRACKER_UI_ENHANCEMENTS=true'));
for (const asset of ['shared/ui-preview-onboarding.js','shared/ui-preview-chart.js','vendor/lightweight-charts-5.0.9/lightweight-charts.standalone.production.js','vendor/lightweight-charts-5.0.9/LICENSE','vendor/lightweight-charts-5.0.9/NOTICE']) assert.ok(fs.existsSync(path.join(target,asset)), asset);
const policy=JSON.parse(fs.readFileSync(path.join(root,'public/deployment-policy.json'),'utf8'));
if(policy.marketDataMode==='dnse-owner-private'){assert.ok(html.includes('window.TRACKER_PRIVATE_MARKET_WEB = true'));assert.ok(html.includes('shared/private-market-ui.js'));assert.equal(policy.publicMarketSnapshots,false);assert.ok(html.includes('window.TRACKER_QUANT_ENABLED=true'));assert.ok(!html.includes('window.TRACKER_UI_PORTABLE=true'));}
else {assert.ok(html.includes('window.TRACKER_PERSONAL_WEB = true'));assert.ok(!html.includes('refreshTrackerSharedMarketData()'));}
for(const name of ['personal-data.js','personal-worker.js','personal-ui.js','fflate.min.js'])assert.ok(fs.existsSync(path.join(target,'shared',name)));
console.log(JSON.stringify({policy:policy.marketDataMode,publicSnapshot:false,backtestAssetsPublic:false,artifact:target}));
