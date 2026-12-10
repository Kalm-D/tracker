'use strict';
// Artifact Pages không chứa chương trình Backtest; backend kiểm tra quyền tại route thật.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
function prepare(target=path.resolve(root,'work/pages'),policy=JSON.parse(fs.readFileSync(path.join(root,'public/deployment-policy.json'),'utf8'))){
target=path.resolve(target);
if(!target.startsWith(path.join(root,'work')+path.sep)||fs.existsSync(target))throw Error('Đích Pages phải là thư mục mới trong work.');
const privateDnse=policy.marketDataMode==='dnse-owner-private'&&policy.sourceProvider==='DNSE'&&policy.automaticEod===true&&policy.apiBase==='https://tracker-ai-free.onrender.com';
if(policy.publicMarketSnapshots!==false||!privateDnse&&(policy.marketDataMode!=='personal-file-only'||policy.automaticEod!==false))throw Error('Chưa có policy bản web cá nhân.');
fs.cpSync(path.join(root,'public'),target,{recursive:true,filter:src=>!['backtest','data'].includes(path.relative(path.join(root,'public'),src).split(path.sep)[0])});
if(privateDnse){
  const file=path.join(target,'index.html'),source=fs.readFileSync(file,'utf8');
  const marker='window.TRACKER_UI_ENHANCEMENTS=true;';
  if(!source.includes(marker))throw Error('Thiếu điểm nối giao diện Tracker.');
  const html=require('../server/ai/private-market.cjs').renderIndex(source,{apiBase:policy.apiBase})
    .replace(marker,marker+' window.TRACKER_QUANT_ENABLED=true;')
    .replace('Tracker v2.0.1 — Evidence Research Platform','Tracker v2.1 · Quant')
    .replace('./shared/private-market-ui.js"','./shared/private-market-ui.js?v=quant-20261210"')
    .replace('./shared/automatic-data.js"','./shared/automatic-data.js?v=quant-20261210"');
  fs.writeFileSync(file,html);
}
console.log('Đã chuẩn bị Pages; Backtest chỉ phục vụ tại backend có quyền.');
return target;
}
if(require.main===module)prepare(path.resolve(root,process.argv[2]||'work/pages'));
module.exports={prepare};
