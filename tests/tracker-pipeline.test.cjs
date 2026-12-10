'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),zlib=require('node:zlib');
const P=require('../public/shared/tracker-file-pipeline.js'),C=require('../public/shared/tracker-worker-client.js');
const Q=require('../public/shared/data-quality.js'), E=require('../public/shared/tracker-engine.js');
const base=path.resolve(__dirname,'../public/shared');
const csv='\uFEFFma,ngay,gia_mo_cua,h,l,gia_dong_cua,khoi_luong,Sàn,nganh\r\nFPT,08/12/2026,89,91,87,90,"300,000",HSX,"Số hóa, ""Cloud"""\r\nFPT,2026-12-09,89000,91000,87000,90000,400000,,"Dòng 1\nDòng 2"';
test('CSV parser keeps old separators, Vietnamese aliases, inferred floor and price units off-main-thread',()=>{
  const seen=[];
  const rows=P.parseCsvBytes(Buffer.from(csv),n=>seen.push(n));
  assert.deepEqual(rows,[{ticker:'FPT',exchange:'HOSE',sector:'Số hóa, "Cloud"',date:'2026-12-08',open:89000,high:91000,low:87000,close:90000,volume:300000},{ticker:'FPT',exchange:'HOSE',sector:'Dòng 1\nDòng 2',date:'2026-12-09',open:89000,high:91000,low:87000,close:90000,volume:400000}]);
  assert.equal(seen.at(-1),100);assert.throws(()=>P.parseCsv('ticker,date\n"AAA'),/chưa đóng/);
});
test('Data Center merge preserves sorted rows and later slot duplicate override',()=>{
  const [x,y]=P.parseCsv(csv),other={...x,exchange:'HNX',close:90010};
  assert.deepEqual(P.merge([[y,x],[other]]),{rows:[other,y],sourceRows:3,duplicateAcross:1,latestDate:'2026-12-09',tickers:['FPT']});
});
function harness(){
  let event;
  const context=vm.createContext({
    TextDecoder,TextEncoder,Uint8Array,URL,ArrayBuffer,
    location:{href:'https://example.test/shared/tracker-worker.js?v=test'},
    crypto:crypto.webcrypto,
    postMessage:data=>event(data)
  });
  context.self=context;
  function runFile(name){return vm.runInContext(fs.readFileSync(path.join(base,name),'utf8'),context);}
  context.importScripts=(...names)=>names.forEach(n=>runFile(n.replace(/^\.\//,'').split('?')[0]));
  runFile('tracker-worker.js');
  return (task,payload,cb)=>{event=cb;return context.onmessage({data:{task,payload}});};
}
async function runInHarness(task,payload){
  const events=[];await harness()(task,structuredClone(payload),data=>events.push(structuredClone(data)));return events;
}
function fixture(){
  const rows=[];let day='2026-12-09';
  while(rows.length<220){
    if(Q.trading(day))rows.unshift([day,10000,11000,9000,10000,100000]);
    day=new Date(Date.parse(day+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  }
  return {meta:{schema:'shared-market-v1',isDemo:false,asOf:'2026-12-09',source:'DNSE · fixture',sourceProviders:['DNSE'],snapshotKind:'EOD',symbolCount:2,rowCount:440,coverage:{attempted:2,failedTickers:[]}},
    symbols:[{ticker:'VNINDEX',exchange:'INDEX',rows},{ticker:'AAA',exchange:'HOSE',rows:structuredClone(rows)}]};
}
test('Worker decodes CSV Blob and validates gzip fixture with original canonical hash',async()=>{
  const csvResults=await runInHarness('csv',{blob:new Blob([csv])});
  assert.deepEqual(csvResults.at(-1),{type:'result',result:P.parseCsv(csv)});
  const payload=fixture(),json=JSON.stringify(payload);
  const market=await runInHarness('market-snapshot',{name:'market.json',blob:new Blob([zlib.gzipSync(json)])});
  const result=market.at(-1);
  assert.equal(result.type,'result',JSON.stringify(result));
  assert.equal(result.result.rows.length,440);
  assert.equal(result.result.meta.snapshotId,'sha256:'+crypto.createHash('sha256').update(json).digest('hex'));
  assert.ok(market.some(x=>x.phase==='unpacking'));
  const wrong=await runInHarness('market-snapshot',{name:'market.json',blob:new Blob([JSON.stringify({...payload,meta:{...payload.meta,isDemo:true}})])});
  assert.equal(wrong.at(-1).type,'error');
  assert.match(wrong.at(-1).message,/demo/);
});
test('Large CSV worker result is compact and reconstructs without changing the row schema',async()=>{
  const fixture='ticker,date,open,high,low,close,volume,exchange\n'+'FPT,2026-12-09,89000,91000,87000,90000,400000,HOSE\n'.repeat(16500);
  const out=(await runInHarness('csv',{blob:new Blob([fixture])})).at(-1);
  assert.equal(out.packedCsv.count,16500);
  assert.equal(out.result,undefined);
  assert.deepEqual(await P.unpackCsvRows(out.packedCsv),P.parseCsv(fixture));
  const oversized=[{...P.parseCsv(fixture)[0],adjustedDate:'2026-12-09'},...P.parseCsv(fixture)];
  assert.equal(P.canPackRows(oversized),false);
});
test('Worker returns the same engine metrics and market regime, without repeating data bars',async()=>{
  const data=fixture(),series=new Map(data.symbols.map(s=>[s.ticker,s.rows.map(([date,open,high,low,close,volume])=>({date,open,high,low,close,volume,ticker:s.ticker,exchange:s.exchange,sector:'Test'}))]));
  const input={series,cfg:{...E.DEFAULTS},quality:{byTicker:new Map([['AAA',{status:'D0'}]])}};
  const wanted=P.analyze(input,E),output=(await runInHarness('analyze',input)).at(-1);
  assert.equal(output.type,'result',JSON.stringify(output));
  assert.equal(output.result.metrics.length,1);
  assert.ok(!Object.hasOwn(output.result.metrics[0],'rows'));
  output.result.metrics.forEach(m=>{m.rows=series.get(m.ticker);});
  assert.deepEqual(output.result,wanted);
});
function stubFactory(handler){
  const instances=[];
  return {instances,factory:()=>{
    const worker={postMessage:m=>handler(worker,m),terminate(){this.ended=true;}};
    instances.push(worker);return worker;
  }};
}
test('Compatibility fallback is used for unavailable Worker, not for bad user data',async()=>{
  const first=C.create({workerFactory:()=>{throw Error('unsupported');}});
  const updates=[];
  assert.equal(await first.run('wrong',{value:7},x=>x.value,{onProgress:x=>updates.push(x)}),7);
  assert.equal(updates[0].phase,'fallback');
  const bad=stubFactory(w=>queueMicrotask(()=>w.onmessage({data:{type:'error',message:'Dữ liệu hỏng'}})));
  const client=C.create({workerFactory:bad.factory});
  await assert.rejects(client.run('csv',{},()=>assert.fail('Must not retry bad data')),/Dữ liệu hỏng/);
  assert.equal(bad.instances[0].ended,true);
});
test('Cancelled active and queued work cannot publish stale output',async()=>{
  const stub=stubFactory(()=>{});
  const client=C.create({workerFactory:stub.factory,maxConcurrent:1});
  const a=new AbortController(),b=new AbortController(),events=[];
  const first=client.run('csv',{},null,{signal:a.signal,onProgress:x=>events.push(x)});
  const second=client.run('csv',{},null,{signal:b.signal});
  b.abort();a.abort();
  await assert.rejects(second,{name:'AbortError'});await assert.rejects(first,{name:'AbortError'});
  assert.equal(stub.instances.length,1);assert.ok(stub.instances[0].ended);
});

test('Optional matched-price VND column survives compact CSV worker transport without fabricating missing data',async()=>{
  const line='FPT,2026-12-09,89000,91000,87000,90000,400000,HOSE,89555.5\n';
  const no='FPT,2026-12-08,88000,91000,87000,89500,400000,HOSE,\n';
  const invalid='FPT,2026-12-07,88000,91000,87000,89300,400000,HOSE,93000\n';
  const fixture='ticker,date,open,high,low,close,volume,exchange,avg_matched_price_vnd\n'+line.repeat(16400)+no+invalid;
  const result=(await runInHarness('csv',{blob:new Blob([fixture])})).at(-1);
  assert.equal(result.packedCsv.stride,6);
  const unpacked=await P.unpackCsvRows(result.packedCsv);
  assert.deepEqual(unpacked,P.parseCsv(fixture));
  assert.equal(unpacked[0].avgMatchedPriceVnd,89555.5);
  assert.ok(!Object.hasOwn(unpacked.at(-2),'avgMatchedPriceVnd'));
  assert.ok(!Object.hasOwn(unpacked.at(-1),'avgMatchedPriceVnd'));
  assert.equal(P.canPackRows(unpacked),true);
});

test('Trading CSV only consumes explicit true turnover and end-of-session order book fields',async()=>{
  const pipeline=require('../public/shared/tracker-file-pipeline.js');
  const head='ticker,date,exchange,open,high,low,close,volume,value,value_matched_vnd,floor_price_vnd,close_buy_volume,close_sell_volume';
  const rows=pipeline.parseCsv(head+'\nABC,2026-12-09,HOSE,10200,10600,10000,10400,2000000,20800000000,20500000000,9500,0,1000\nXYZ,2026-12-09,HOSE,10200,10600,10000,10400,2000000,20800000000,,11000,-1,NaN');
  assert.equal(rows[0].valueMatchedVnd,20500000000);
  assert.equal(rows[0].closeBuyVolume,0);
  assert.equal(rows[0].floorPriceVnd,9500);
  assert.equal(rows[0].closeSellVolume,1000);
  assert.ok(!Object.hasOwn(rows[1],'valueMatchedVnd')&&!Object.hasOwn(rows[1],'floorPriceVnd')&&!Object.hasOwn(rows[1],'closeBuyVolume'));
  const packed=pipeline.packCsvRows(rows);
  assert.equal(packed.stride,10);
  assert.deepEqual(await pipeline.unpackCsvRows(packed),rows);
});
