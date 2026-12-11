'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), {createHmac}=require('node:crypto');
const {plan,signedHeaders,pullRoster,create}=require('../tools/dnse-local/market-wide.cjs');
const Core=require('../public/shared/tracker-market-live.js');
const {buildFeed,localApp}=require('../tools/dnse-local/Tracker-DNSE-Live.cjs');
const now=Date.parse('2026-12-11T07:00:00Z'), vn=['STO','STX','UPX'], exchanges=['HOSE','HNX','UPCOM'];
const sym=i=>i.toString(36).padStart(3,'0').toUpperCase();
function api(url){
 const q=url.searchParams,mark=q.get('marketId'),i=vn.indexOf(mark),page=Number(q.get('page')),limit=100;
 const roster=Array.from({length:600},(_,j)=>({symbol:sym(j+i*600),marketId:mark,securityGroupId:'ST'}));
 return {total:roster.length,page,data:roster.slice((page-1)*limit,page*limit)};
}
test('capacity covers 1800/1800 stocks without hard-coding any ticker, reserves one index stream',()=>{
 const keys=Object.fromEntries(Array.from({length:1800},(_,i)=>[sym(i),exchanges[i%3]])), p=plan(keys);
 assert.equal(p.uncovered,0);assert.equal(p.shards.length,10);
 assert.equal(Object.keys(p.shards[0]).length,199);assert(p.shards.every(x=>Object.keys(x).length<=200));
 assert.equal(new Set(p.shards.flatMap(Object.keys)).size,1800);
 assert.equal(plan(Object.fromEntries(Array.from({length:2001},(_,i)=>[sym(i),'HOSE']))).uncovered,2);
});
test('signed roster is paginated on all three exchanges; rejects duplicates and incomplete pages',async()=>{
 const paths=[],data=await pullRoster(async(path,q)=>{paths.push(path);return api(new URL('https://dummy.test/?'+new URLSearchParams(q)));});
 assert.equal(paths.length,18);assert(paths.every(x=>x==='/market/instruments'));assert.equal(Object.keys(data.next).length,1800);
 assert.deepEqual(data.count,{HOSE:600,HNX:600,UPCOM:600});
 await assert.rejects(pullRoster(async(_path,q)=>({total:3,page:Number(q.page),data:[{symbol:'AAA',marketId:q.marketId,securityGroupId:'ST'}]})),/INCONSISTENT/);
 await assert.rejects(pullRoster(async()=>({total:200,page:1,data:[]})),/SCHEMA/);
 const a=signedHeaders({key:'fixture-test',secret:'fixture-secret',path:'/market/instruments',now,nonce:'1'.repeat(32)});
 const expected=encodeURIComponent(createHmac('sha256','fixture-secret').update('(request-target): get /market/instruments\ndate: Fri, 11 Dec 2026 07:00:00 +0000\nnonce: '+'1'.repeat(32)).digest('base64'));
 assert(a['X-Signature'].includes(expected));assert(!JSON.stringify(a).includes('fixture-secret'));
});
test('quote cache and private book return all 1800 requested stocks; no publication and no 50/500 cap',async()=>{
 const phases=[],processTime=()=>now;
 const f=create({key:'fixture-key',secret:'fixture-secret',Core,now:processTime,log:()=>{},BASE:{source:'DNSE',priceUnit:'VND',volumeUnit:'shares'},
  buildFeed:({universe,index})=>{
   const quotes=Object.entries(universe).map(([symbol,exchange])=>({symbol,exchange,time:now/1000-30,price:40000,volume:5000}));
   if(index)quotes.push({symbol:'VNINDEX',exchange:'INDEX',time:now/1000-30,price:1900,volume:500000});
   const ready={status:()=> 'Đã đăng ký',tick:()=>{},stop:()=>{},readQuotes:()=>({quotes})};
   phases.push(ready);return ready;
  },fetcher:async(url)=>new Response(JSON.stringify(api(url)),{headers:{'Content-Type':'application/json'}})});
 f.tick();
 for(let i=0;i<30&&!f.directory().symbols.length;i++)await new Promise(r=>setImmediate(r));
 const snapshot=f.snapshot(), directory=f.directory();
 assert.equal(snapshot.expected,1800);assert.equal(snapshot.requested,1800);assert.equal(snapshot.quotes.length,1801);
 const ids=new Set(['INDEX:VNINDEX',...directory.symbols.map(x=>x.exchange+':'+x.symbol)]);
 assert.equal(Core.parseQuotes(snapshot,ids,now).length,1801);
 const server=localApp(f,'fixture-read-proof');await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const host='http://127.0.0.1:'+server.address().port;
 try{
  assert.equal((await fetch(host+'/official/v1/book')).status,403);
  const d=await fetch(host+'/official/v1/book',{headers:{Origin:'https://kalm-d.github.io','X-Tracker-Local':'fixture-read-proof'}});
  assert.equal(d.status,200);assert.equal((await d.json()).quotes.length,1801);
 }finally{await new Promise(r=>server.close(r));f.stop();}
});
test('realtime and last-trade seed validate date, source exchange, and stale updates',()=>{
 const f=buildFeed({key:'x',secret:'x',now:()=>now,log:()=>{},mode:'wide',index:true,universe:{PVT:'HOSE'}});
 const row={symbol:'PVT',marketId:'STO',boardId:'G1',matchPrice:23.5,totalVolumeTraded:6000,time:'2026-12-11 13:59:59.500'};
 f.acceptForTest(row);
 f.acceptForTest({...row,time:'2026-12-11 13:59:50.200',matchPrice:23.4});
 f.acceptForTest({...row,time:'2026-12-10 13:59:59.500',matchPrice:77});
 f.acceptForTest({...row,marketId:'UPX',matchPrice:77});
 assert.equal(f.readQuotes().quotes[0].price,23500);assert.equal(f.readQuotes().quotes[0].volume,6000);
 f.acceptForTest({indexName:'VNINDEX',time:row.time,valueIndexes:1730.22,totalVolumeTraded:1000000});
 assert.equal(f.readQuotes().quotes[1].price,1730.22);
});
