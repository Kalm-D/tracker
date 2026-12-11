'use strict';
const {createHmac,randomUUID}=require('node:crypto');
const HOST='https://openapi.dnse.com.vn', LIMIT=200, MAX_SOCKET=10, PAGE=100;
const scope={STO:'HOSE',STX:'HNX',UPX:'UPCOM'};
const EMPTY=Object.freeze([]);
function plan(universe){
 const entries=Object.entries(universe).sort(([a],[b])=>a.localeCompare(b));
 const shards=[];let i=0;
 for(let j=0;j<MAX_SOCKET&&i<entries.length;j++){
  const size=LIMIT-(j===0?1:0);shards.push(Object.fromEntries(entries.slice(i,i+size)));i+=size;
 }
 return {shards,uncovered:Math.max(0,entries.length-i)};
}
function signedHeaders({key,secret,path,now=Date.now(),nonce=randomUUID().replaceAll('-','')}){
 if(!/^[-\w.]{1,256}$/.test(key))throw Error('KEY_FORMAT');
 const date=new Date(now).toUTCString().replace('GMT','+0000');
 const sig=encodeURIComponent(createHmac('sha256',secret).update('(request-target): get '+path+'\ndate: '+date+'\nnonce: '+nonce).digest('base64'));
 return {'X-API-Key':key,Date:date,version:'2026-07-23',Accept:'application/json',
  'X-Signature':'Signature keyId="'+key+'",algorithm="hmac-sha256",headers="(request-target) date",signature="'+sig+'",nonce="'+nonce+'"'};
}
async function pullRoster(get){
 const next=Object.create(null),count={HOSE:0,HNX:0,UPCOM:0};
 for(const [marketId,exchange] of Object.entries(scope)){
  let total=0, seen=0;
  for(let page=1;page<=40;page++){
   const json=await get('/market/instruments',{marketId,securityGroupId:'ST',limit:String(PAGE),page:String(page)});
   if(!Array.isArray(json?.data)||!Number.isSafeInteger(json.total)||json.total<1||json.total>4000||json.page!==page||
    (page>1&&json.total!==total)||!json.data.length||json.data.length>PAGE)throw Error('ROSTER_SCHEMA');
   total=json.total;
   for(const r of json.data){
    if(r.marketId!==marketId||r.securityGroupId!=='ST'||!/^[A-Z0-9]{3}$/.test(r.symbol)||Object.hasOwn(next,r.symbol))throw Error('ROSTER_INCONSISTENT');
    next[r.symbol]=exchange;seen++;count[exchange]++;
   }
   if(seen===total)break;
   if(seen>total)throw Error('ROSTER_INCONSISTENT');
  }
  if(seen!==total)throw Error('ROSTER_INCOMPLETE');
 }
 return {next,count};
}
function create({key,secret,buildFeed,Core,BASE,now=Date.now,fetcher=globalThis.fetch,log=console.log}){
 let universe=Object.create(null),group=[],coverage={},skipped=0,message='Đang tải danh mục DNSE',loadedDay='',pending=false,retry=0,stopped=false,lastBoot=0,seedBusy=false,seedError='',settled=0;
 const assigned=new Map(), barMemo=new Map();
 const endpoint={instruments:'/market/instruments',bars:'/price/ohlc'};
 let tradePause=0,calls=[];
 async function get(route,query){
  if(route!==endpoint.instruments&&route!==endpoint.bars&&!/^\/price\/[A-Z0-9]{3}\/trades\/latest$/.test(route))throw Error('ROUTE');
  const url=new URL(route,HOST);for(const [k,v] of Object.entries(query))url.searchParams.set(k,v);
  let r;
  try{r=await fetcher(url,{headers:signedHeaders({key,secret,path:route,now:now()}),redirect:'error',signal:AbortSignal.timeout(4500)});}
  catch{throw Error('DNSE_NETWORK');}
  if(!r.ok)throw Error('DNSE_HTTP_'+r.status);
  const length=Number(r.headers.get('Content-Length')||0);
  if(length>1500000)throw Error('DNSE_SIZE');
  const body=await r.text();if(body.length>1500000)throw Error('DNSE_SIZE');
  try{return JSON.parse(body);}catch{throw Error('DNSE_JSON');}
 }
 function boot(when){
  pending=true;
  pullRoster(get).then(({next,count})=>{
   if(stopped)return;
   for(const feeder of group)feeder.stop();
   universe=next;coverage=count;assigned.clear();settled=0;seedError='';
   const parts=plan(next);skipped=parts.uncovered;
   group=parts.shards.map((items,i)=>{
    const feed=buildFeed({key,secret,now,universe:items,mode:'wide',index:i===0,log:()=>{}});
    for(const symbol of Object.keys(items))assigned.set(symbol,feed);
    return feed;
   });
   loadedDay=when;lastBoot=now();message='Danh mục DNSE đã tải; đang nối luồng giá';
   log('[DNSE] '+Object.keys(universe).length+' mã · '+group.length+' kết nối · '+skipped+' vượt giới hạn');
  }).catch(e=>{message='Không tải được danh mục DNSE ('+e.message+'). Chưa thể xác minh đủ mã.';log('[DNSE] '+message);retry=now()+600000;})
   .finally(()=>{pending=false;});
 }
 async function seed(){
  if(seedBusy||stopped||now()<tradePause||!group.length)return;
  const have=new Set(group.flatMap(g=>g.readQuotes().quotes.map(q=>q.symbol)));
  const missing=[...assigned.keys()].filter(s=>!have.has(s));
  if(!missing.length)return;
  const session=Core.day(now()),started=now();
  seedBusy=true;let cursor=0,stop=false;
  async function worker(){
   while(!stop&&!stopped&&cursor<missing.length&&Core.day(now())===session&&Core.session(new Date(now())).open){
    const symbol=missing[cursor++];
    calls=calls.filter(t=>t>now()-3600000);
    // At most 2,000 REST seed requests/hour per process. Prices thereafter come by push.
    if(calls.length>=2000){stop=true;tradePause=calls[0]+3600000;break;}
    if(assigned.get(symbol)?.readQuotes(new Set([universe[symbol]+':'+symbol])).quotes.length)continue;
    calls.push(now());
    try{
     const out=await get('/price/'+symbol+'/trades/latest',{boardId:'G1'});
     if(Array.isArray(out?.trades))for(const q of out.trades.slice(0,100))if(q.symbol===symbol)assigned.get(symbol)?.acceptForTest(q);
     settled++;
    }catch(e){
     seedError='REST khởi tạo: '+e.message;
     if(/(HTTP_429|HTTP_401|HTTP_403|HTTP_400|HTTP_404)/.test(e.message)){stop=true;tradePause=now()+3600000;}
    }
    await new Promise(r=>setTimeout(r,220));
   }
  }
  await Promise.all(Array.from({length:4},()=>worker()));seedBusy=false;if(!tradePause)tradePause=started+900000;
 }
 function tick(){
  if(stopped)return;
  const day=Core.day(now());
  if(!pending&&(!loadedDay||loadedDay!==day)&&now()>=retry)boot(day);
  // Space connections out; DNSE cap is per user, not just this program.
  group.forEach((g,i)=>{if(now()-lastBoot>=i*1500)g.tick();});
  if(Core.session(new Date(now())).open&&now()-lastBoot>=15000)void seed();
 }
 const directory=()=>({schema:'tracker-dnse-directory/1',day:loadedDay||null,marketCounts:coverage,
  symbols:Object.entries(universe).map(([symbol,exchange])=>({symbol,exchange})),uncovered:skipped});
 const snapshot=()=>({...BASE,schema:'tracker-dnse-book/1',day:Core.day(now()),
  expected:Object.keys(universe).length,requested:assigned.size,streams:group.length,
  active:group.filter(g=>g.status().startsWith('Đã đăng ký')).length,uncovered:skipped,seedChecked:settled,
  status:seedError||message,quotes:group.flatMap(g=>g.readQuotes().quotes)});
 const readQuotes=keys=>({...BASE,quotes:snapshot().quotes.filter(q=>keys.has(q.exchange+':'+q.symbol))});
 async function readBars(symbol,exchange,resolution,from,to){
  const result={...BASE,symbol,exchange,resolution,bars:EMPTY};
  if(!(universe[symbol]===exchange||symbol==='VNINDEX'&&exchange==='INDEX'))return result;
  const bucket=exchange+':'+symbol+':'+resolution+':'+from;
  const prev=barMemo.get(bucket);
  if(prev&&now()<prev.expire)return prev.promise;
  const promise=(async()=>{
   const res=await get('/price/ohlc',{symbol,type:exchange==='INDEX'?'INDEX':'STOCK',resolution:resolution==='60'?'1h':resolution,from:String(from),to:String(to)});
   if(!Array.isArray(res.t)||!['o','h','l','c','v'].every(k=>Array.isArray(res[k])&&res[k].length===res.t.length)||res.t.length>5000)throw Error('BARS_SCHEMA');
   const price=v=>Number.isFinite(v)&&v>0?(exchange==='INDEX'?v:Math.round(v*1000)):0;
   const bars=new Map();
   for(let i=0;i<res.t.length;i++){
    const time=res.t[i],open=price(res.o[i]),high=price(res.h[i]),low=price(res.l[i]),close=price(res.c[i]),volume=res.v[i];
    if(Number.isSafeInteger(time)&&time>=from&&time<=to&&low>0&&high>=Math.max(open,close,low)&&low<=Math.min(open,close)&&Number.isSafeInteger(volume)&&volume>=0)bars.set(time,{time,open,high,low,close,volume});
   }
   return {...result,bars:[...bars.values()].sort((a,b)=>a.time-b.time).slice(-2500)};
  })();
  if(barMemo.size>=24)barMemo.delete(barMemo.keys().next().value);
  barMemo.set(bucket,{promise,expire:now()+20000});return promise;
 }
 return {wide:true,tick,status:()=>message,directory,snapshot,readQuotes,readBars,stop:()=>{stopped=true;for(const g of group)g.stop();}};
}
module.exports={plan,signedHeaders,pullRoster,create};
