'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {createHmac,randomBytes}=require('node:crypto');
const {createInterface}=require('node:readline/promises'),{Writable}=require('node:stream');
const {spawn}=require('node:child_process');
const Core=fs.existsSync(path.join(__dirname,'shared/tracker-market-live.js'))?require('./shared/tracker-market-live.js'):require('../../public/shared/tracker-market-live.js');
const OFFICIAL_ORIGIN='https://kalm-d.github.io';
const TARGET='wss://ws-openapi.dnse.com.vn/v1/stream?encoding=json';
let streamNonce=0n;
const ALLOWED=Object.freeze({FPT:'HOSE',MSR:'UPCOM',MBS:'HNX'});
const MARKET={STO:'HOSE',STX:'HNX',UPX:'UPCOM'};
const CHANNELS={'1':'1','5':'5','15':'15','60':'1H'};
const BASE={source:'DNSE · Cá nhân',priceUnit:'VND',volumeUnit:'shares'};
const sec=v=>Number.isSafeInteger(v)?v:typeof v==='string'&&/^\d{10}$/.test(v)?Number(v):null;
const qty=v=>Number.isSafeInteger(v)&&v>=0?v:null;
const vnd=v=>typeof v==='number'&&v>0&&v<10000?Math.round(v*1000):null;
function buildFeed({key,secret,now=Date.now,Socket=globalThis.WebSocket,log=console.log,universe=ALLOWED,mode='pilot',index=false}){
 let ws=null,state='Đang chờ phiên giao dịch',retry=0,attempt=0,blocked=false,deadline=0,lastMessage=0,lastPing=0,venueDay='';
 const quotes=new Map(),bars=new Map();
 const symbols=Object.keys(universe);
 let current=()=>Core.day(now());
 function rollover(){
  const today=current();if(today!==venueDay){venueDay=today;quotes.clear();bars.clear();}
 }
 function accept(d){
  const rawTime=typeof d.time==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{1,3})?$/.test(d.time)?Date.parse(d.time.replace(' ','T')+'+07:00'):NaN;
  const t=sec(d.time)||sec(d.time?.Seconds)||(Number.isFinite(rawTime)?Math.floor(rawTime/1000):null);
  if(index&&!d.symbol&&d.indexName==='VNINDEX'&&t&&t<=Math.floor(now()/1000)+10&&Core.day(t*1000)===current()&&
   typeof d.valueIndexes==='number'&&d.valueIndexes>0&&qty(d.totalVolumeTraded)!=null&&(!quotes.has('VNINDEX')||t>=quotes.get('VNINDEX').time)){
   quotes.set('VNINDEX',{symbol:'VNINDEX',exchange:'INDEX',time:t,price:d.valueIndexes,volume:d.totalVolumeTraded,ns:0});return;
  }
  // Mã HNX (như MBS) chuyển sang HOSE từ 28/12/2026; DNSE khi đó gửi giá ở thị trường STO.
  const exchange=mode==='pilot'?Core.listedExchange(universe[d.symbol],now()):universe[d.symbol];
  if(!exchange||!t||t>Math.floor(now()/1000)+10||Core.day(t*1000)!==current())return;
  if(d.boardId==='G1'&&MARKET[d.marketId]===exchange&&d.matchPrice!=null){
   const price=vnd(d.matchPrice),volume=qty(d.totalVolumeTraded), ns=Number(d.time?.Nanos)||(Number.isFinite(rawTime)?rawTime%1000*1000000:0);
   const prior=quotes.get(d.symbol);
   if(price==null||volume==null||prior&&(t<prior.time||t===prior.time&&ns<prior.ns||volume<prior.volume))return;
   quotes.set(d.symbol,{symbol:d.symbol,exchange,time:t,price,volume,ns});return;
  }
  if(mode==='wide')return;
  const frame=Object.keys(CHANNELS).find(k=>CHANNELS[k]===String(d.resolution));
  if(d.type!=='STOCK'||!frame)return;
  const vals=[d.open,d.high,d.low,d.close].map(vnd),[open,high,low,close]=vals;
  const volume=qty(d.volume),updated=sec(d.lastUpdated);
  if(vals.includes(null)||high<Math.max(open,close,low)||low>Math.min(open,close)||volume==null||
     !updated||updated<t||updated>Math.floor(now()/1000)+10||Core.day(updated*1000)!==current())return;
  const id=d.symbol+':'+frame;
  if(!bars.has(id))bars.set(id,new Map());
  const m=bars.get(id),old=m.get(t);if(old&&updated<old.updated)return;
  m.set(t,{time:t,open,high,low,close,volume,updated});
  if(m.size>500)m.delete(Math.min(...m.keys()));
 }
 function label(s){if(s!==state){state=s;log('[DNSE] '+s);}}
 function disconnect({long=false,stop=false}={}){
  const prior=ws;ws=null;deadline=0;
  if(prior)try{prior.close();}catch{}
  retry=now()+(long?120000:Math.min(120000,4000*2**Math.min(5,attempt++)));
  if(stop)blocked=true;
 }
 function tick(){
  rollover();if(blocked)return;
  if(!Object.values(universe).some(e=>Core.session(new Date(now()),e).open)){
   if(ws)disconnect();label('Ngoài giờ hoặc ngày chưa xác minh lịch');return;
  }
  if(ws){
   if((deadline&&now()>deadline)||now()-lastMessage>200000){disconnect();label('Kết nối gián đoạn, sẽ tự thử lại');}
   else if(state.startsWith('Đã đăng ký')&&now()-lastPing>25000){try{ws.send(JSON.stringify({action:'ping'}));lastPing=now();}catch{disconnect();}}
   return;
  }
  if(now()<retry)return;
  let sock;try{sock=new Socket(TARGET);}catch{disconnect();label('Không mở được WebSocket DNSE');return;}
  ws=sock;lastMessage=now();deadline=now()+27000;label('Đang kết nối');
  const send=o=>{try{sock.send(JSON.stringify(o));}catch{disconnect();}};
  let phase='welcome';
  sock.addEventListener('message',e=>{
   if(ws!==sock||typeof e.data!=='string'||e.data.length>64000)return;
   let d;try{d=JSON.parse(e.data);}catch{return;}
   if(!d||typeof d!=='object')return;
   lastMessage=now();
   if(d.action==='welcome'&&phase==='welcome'){
    phase='auth';
    const timestamp=Math.floor(now()/1000), micros=BigInt(now())*1000n+process.hrtime.bigint()/1000n%1000n;
    streamNonce=micros>streamNonce?micros:streamNonce+1n; const nonce=streamNonce;
    const signature=createHmac('sha256',secret).update(key+':'+timestamp+':'+nonce).digest('hex');
    return send({action:'auth',api_key:key,timestamp,nonce:String(nonce),signature});
   }
   if(d.action==='auth_success'&&phase==='auth'){
    phase='subscribe';
    const channels=[{name:'tick.G1.json',symbols}];
    if(mode==='pilot')channels.push(...Object.values(CHANNELS).map(f=>({name:'ohlc.'+f+'.json',symbols})));
    if(index)channels.push({name:'market_index.VNINDEX.json',symbols:[]});
    return send({action:'subscribe',channels});
   }
   if(d.action==='subscribed'&&phase==='subscribe'){phase='open';deadline=0;attempt=0;lastPing=now();label('Đã đăng ký · chờ lệnh khớp/nến');return;}
   if(d.action==='ping')return send({action:'pong',...(typeof d.timestamp==='number'?{timestamp:d.timestamp}:{})});
   if(d.action==='connection_expired'){disconnect();label('Phiên DNSE hết hạn, sẽ tự kết nối lại');return;}
   if(d.action==='error'){
    const auth=d.code==='AUTH_FAILED'||d.code==='INVALID_SIGNATURE'||d.code==='INVALID_API_KEY';
    disconnect({long:true,stop:auth});
    label(auth?'DNSE từ chối xác thực. Kiểm tra khóa và giờ trên máy, rồi mở lại.':'DNSE trả lỗi, sẽ thử lại sau hai phút');return;
   }
   if(phase==='open')accept(d);
  });
  for(const event of ['close','error'])sock.addEventListener(event,()=>{if(ws===sock){disconnect();label('Mất kết nối DNSE, sẽ tự thử lại');}});
 }
 const readQuotes=keys=>{rollover();return {...BASE,quotes:[...quotes.values()].filter(q=>!keys||keys.has(q.exchange+':'+q.symbol)).map(({ns,...r})=>r)};};
 function readBars(symbol,exchange,resolution,from,to){
  rollover();const rows=[...(bars.get(symbol+':'+resolution)?.values()||[])].filter(x=>x.time>=from&&x.time<=to).sort((a,b)=>a.time-b.time).map(({updated,...r})=>r);
  return {...BASE,symbol,exchange,resolution,bars:rows};
 }
 return {tick,readQuotes,readBars,status:()=>state,stop:()=>disconnect({stop:true}),acceptForTest:d=>{rollover();accept(d);}};
}
function localApp(feed, token){
 const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
 let origin;
 const server=http.createServer((req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
  const json=(status,o)=>{res.writeHead(status,{'Content-Type':types['.json']});res.end(JSON.stringify(o));};
  if(!origin||req.headers.host!==new URL(origin).host||typeof req.url!=='string'||!req.url.startsWith('/')||req.url.startsWith('//'))return json(403,{error:'LOCAL_ONLY'});
  let url;try{url=new URL(req.url,origin);}catch{return json(400,{error:'URL'});}
  const official=/^\/official\/v1\/(status|quotes|bars|universe|book)$/.test(url.pathname);
  if(official){
   if(req.headers.origin!==OFFICIAL_ORIGIN)return json(403,{error:'LOCAL_ONLY'});
   res.setHeader('Access-Control-Allow-Origin',OFFICIAL_ORIGIN);
   res.setHeader('Vary','Origin');
   if(req.method==='OPTIONS'){
    const headers=String(req.headers['access-control-request-headers']||'').toLowerCase().split(',').map(s=>s.trim());
    if(req.headers['access-control-request-method']!=='GET'||!headers.includes('x-tracker-local')||headers.some(h=>h!=='x-tracker-local'&&h!=='accept'))return json(403,{error:'LOCAL_ONLY'});
    res.setHeader('Access-Control-Allow-Methods','GET');
    res.setHeader('Access-Control-Allow-Headers','X-Tracker-Local, Accept');
    res.setHeader('Access-Control-Max-Age','600');
    res.writeHead(204);return res.end();
   }
   url.pathname=url.pathname.replace('/official','');
  }else if(req.headers['sec-fetch-site']==='cross-site'||req.headers.origin&&req.headers.origin!==origin)return json(403,{error:'LOCAL_ONLY'});
  if(req.method!=='GET')return json(405,{error:'METHOD'});
  const p=url.searchParams;
  if(url.pathname.startsWith('/v1/')||url.pathname==='/local-config.js'){
   if(!official&&req.headers['sec-fetch-site']!=='same-origin')return json(403,{error:'LOCAL_ONLY'});
   if(url.pathname==='/local-config.js'){
    res.writeHead(200,{'Content-Type':types['.js']});
    return res.end('window.TRACKER_DNSE_LOCAL=true; window.TRACKER_DNSE_LOCAL_TOKEN='+JSON.stringify(token)+'; window.TRACKER_QUANT_ENABLED=true;');
   }
   if(req.headers['x-tracker-local']!==token)return json(403,{error:'LOCAL_ONLY'});
   if(url.pathname==='/v1/status'&&!p.size)return json(200,{status:feed.status(),...(feed.wide?{protocol:'tracker-dnse-wide/1'}:{})});
   if(url.pathname==='/v1/universe'&&!p.size&&feed.wide)return json(200,feed.directory());
   if(url.pathname==='/v1/book'&&!p.size&&feed.wide)return json(200,feed.snapshot());
   if(url.pathname==='/v1/quotes'&&p.size===1&&p.has('symbols')){
    const keys=p.get('symbols').split(',');
    if(keys.length<=50&&keys.every(k=>/^(HOSE|HNX|UPCOM|INDEX):[A-Z0-9]{3,7}$/.test(k)))return json(200,feed.readQuotes(new Set(keys)));
   }
   if(url.pathname==='/v1/bars'&&p.size===5){
    const s=p.get('symbol'),e=p.get('exchange'),r=p.get('resolution'),from=sec(p.get('from')),to=sec(p.get('to'));
    if(Core.id(e,s)&&Object.hasOwn(CHANNELS,r)&&from&&to&&from<=to&&to-from<=31*86400){
     return Promise.resolve(feed.readBars(s,e,r,from,to)).then(rows=>json(200,rows),()=>json(503,{error:'BARS_UNAVAILABLE'}));
    }
    if(Core.id(e,s)&&Core.RESOLUTIONS.has(r)&&from&&to)return json(200,{...BASE,symbol:s,exchange:e,resolution:r,bars:[]});
   }
   return json(400,{error:'UNSUPPORTED_QUERY'});
  }
  const rel=url.pathname==='/'?'index.html':url.pathname.slice(1);
  if(!/^(?:index\.html|(?:shared|vendor|ai)\/[\w./-]+)$/.test(rel)||rel.split('/').some(x=>x==='..'||x.startsWith('.')))return json(404,{error:'NOT_FOUND'});
  const ext=path.extname(rel), mime=types[ext];if(!mime)return json(404,{error:'NOT_FOUND'});
  fs.readFile(path.join(__dirname,rel),(err,buf)=>{if(err)return json(404,{error:'NOT_FOUND'});res.writeHead(200,{'Content-Type':mime});res.end(buf);});
 });
 server.on('listening',()=>{origin='http://127.0.0.1:'+server.address().port;});
 return server;
}
async function main(){
 if(!process.stdin.isTTY||!process.stdout.isTTY||!globalThis.WebSocket){console.error('Mo truc tiep trong PowerShell voi Node.js 22 tro len.');process.exitCode=1;return;}
 console.log('Tracker DNSE - HOSE, HNX, UPCOM. Doc gia/nen. Khong dat lenh, khong gui khoa len web.');
 const silent=new Writable({write(_b,_enc,cb){cb();}});
 const rl=createInterface({input:process.stdin,output:silent,terminal:true,historySize:0});
 rl.on('SIGINT',()=>process.exit(130));
 async function ask(name){process.stdout.write(name+' (an ky tu): ');const v=(await rl.question('')).trim();process.stdout.write('\n');return v;}
 const key=await ask('DNSE API Key'),secret=await ask('DNSE API Secret');rl.close();
 if(!key||!secret||key.length>512||secret.length>512){console.error('Thieu ma hoac ma khong hop le.');process.exitCode=1;return;}
 const feed=require('./market-wide.cjs').create({key,secret,buildFeed,Core,BASE,MARKET}),server=localApp(feed,randomBytes(32).toString('hex'));
 server.on('error',()=>{console.error('Khong mo duoc Tracker noi bo. Dong ban dang chay va thu lai.');process.exit(1);});
 server.listen(18751,'127.0.0.1',()=>{
  const url='http://127.0.0.1:18751/';
  console.log('Tracker DNSE: '+url+' | Giu cua so nay mo; Ctrl+C de dung.');
  if(process.platform==='win32'){const p=spawn('cmd.exe',['/d','/c','start','',url],{stdio:'ignore',windowsHide:true});p.on('error',()=>{});}
  feed.tick();setInterval(()=>feed.tick(),2000);
 });
 process.on('SIGINT',()=>{feed.stop();server.close();process.exit(0);});
}
if(require.main===module)main().catch(()=>{console.error('Da dung; khong ghi thong tin khoa.');process.exitCode=1;});
module.exports={buildFeed,localApp,TARGET,ALLOWED};
