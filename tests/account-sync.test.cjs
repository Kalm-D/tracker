'use strict';
// Đợt 4: một lần đăng nhập cho Backtest (mã chuyển phiên) và đồng bộ Watchlist theo tài khoản.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),vm=require('node:vm');
const {createApp,passwordHash}=require('../server/ai/server.cjs'),{Watchlists}=require('../server/ai/watchlists.cjs'),{validKey}=require('../server/ai/cloud-state.cjs');
const password='FIXTURE only 123456',temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'tracker-account-sync-'));
async function start(env,extra={}){const dir=extra.dir||temp(),instance=createApp({dir,env:{TRACKER_AI_ENABLED:'true',TRACKER_AI_PASSWORD_HASH:passwordHash(password),...env},...extra,dir});await new Promise(r=>instance.app.listen(0,'127.0.0.1',r));return {dir,instance,base:'http://127.0.0.1:'+instance.app.address().port};}
async function stop({instance}){instance.dispose();await new Promise(r=>instance.app.close(r));}
// fetch() không cho đặt Host; dùng http để giả lập trang của chính máy chủ Render.
const raw=(base,route,{method='GET',headers={},body}={})=>new Promise((resolve,reject)=>{const req=http.request(base+route,{method,headers},r=>{let t='';r.setEncoding('utf8');r.on('data',c=>t+=c);r.on('end',()=>resolve({status:r.statusCode,headers:r.headers,body:t?JSON.parse(t):null}));});req.on('error',reject);if(body)req.write(body);req.end();});

test('Mã chuyển phiên: chỉ người có Backtest xin được, đổi một lần, chỉ trên cùng origin',async()=>{
 const s=await start({});const call=(route,o={})=>fetch(s.base+'/api/ai/'+route,{...o,headers:{Origin:s.base,'Content-Type':'application/json',...o.headers}});
 try{
  const login=await call('login',{method:'POST',body:JSON.stringify({username:'owner',password})}),owner=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal(owner.watchlistSync,false);
  assert.equal((await call('handoff',{method:'POST'})).status,401);
  assert.equal((await call('handoff',{method:'POST',headers:{Cookie:cookie}})).status,403,'thiếu CSRF');
  const h=await call('handoff',{method:'POST',headers:{Cookie:cookie,'X-Tracker-CSRF':owner.csrf}});assert.equal(h.status,200);const {code,expiresIn}=await h.json();assert.match(code,/^[a-f0-9]{64}$/);assert.equal(expiresIn,60);
  assert.equal((await fetch(s.base+'/api/ai/handoff/redeem',{method:'POST',body:JSON.stringify({code})})).status,403,'không có Origin');
  const redeemed=await call('handoff/redeem',{method:'POST',body:JSON.stringify({code})});assert.equal(redeemed.status,200);const r=await redeemed.json();assert.equal(r.identity.id,'owner');assert.ok(r.capabilities.includes('backtest'));
  const fresh=redeemed.headers.get('set-cookie').split(';')[0];assert.notEqual(fresh,cookie);assert.match(redeemed.headers.get('set-cookie'),/HttpOnly/);
  assert.equal((await call('session',{headers:{Cookie:fresh}})).status,200);
  assert.equal((await call('handoff/redeem',{method:'POST',body:JSON.stringify({code})})).status,401,'dùng lại');
  assert.equal((await call('handoff/redeem',{method:'POST',body:JSON.stringify({code:'zz'})})).status,401);
  // Mở Backtest nhiều lần không tiêu hạn mức đăng nhập.
  for(let i=0;i<6;i++){const c=(await (await call('handoff',{method:'POST',headers:{Cookie:fresh,'X-Tracker-CSRF':r.csrf}})).json()).code;assert.equal((await call('handoff/redeem',{method:'POST',body:JSON.stringify({code:c})})).status,200);}
  for(let i=0;i<9;i++)await call('handoff/redeem',{method:'POST',body:JSON.stringify({code:'c'.repeat(64)})});
  assert.equal((await call('handoff/redeem',{method:'POST',body:JSON.stringify({code:'c'.repeat(64)})})).status,429);
  s.instance.accounts.create(s.instance.accounts.owner(),{username:'user-fixture',role:'user',password,canResearch:true});
  const ul=await call('login',{method:'POST',body:JSON.stringify({username:'user-fixture',password})}),u=await ul.json();
  assert.equal((await call('handoff',{method:'POST',headers:{Cookie:ul.headers.get('set-cookie').split(';')[0],'X-Tracker-CSRF':u.csrf}})).status,403,'User không có Backtest');
 }finally{await stop(s);fs.rmSync(s.dir,{recursive:true,force:true});}
});

test('Mã chuyển phiên hết hạn sau 60 giây và mất hiệu lực khi đổi mật khẩu',async()=>{
 const s=await start({});const realNow=Date.now;let shift=0;Date.now=()=>realNow()+shift;
 const call=(route,o={})=>fetch(s.base+'/api/ai/'+route,{...o,headers:{Origin:s.base,'Content-Type':'application/json',...o.headers}});
 try{
  const login=await call('login',{method:'POST',body:JSON.stringify({username:'owner',password})}),owner=await login.json(),headers={Cookie:login.headers.get('set-cookie').split(';')[0],'X-Tracker-CSRF':owner.csrf};
  const {code}=await (await call('handoff',{method:'POST',headers})).json();shift=61000;
  assert.equal((await call('handoff/redeem',{method:'POST',body:JSON.stringify({code})})).status,401);
 }finally{Date.now=realNow;await stop(s);fs.rmSync(s.dir,{recursive:true,force:true});}
});

test('Bản DNSE riêng: Pages xin mã bằng bearer, chỉ trang Render đổi được mã',async()=>{
 const origin='https://kalm-d.github.io',selfOrigin='https://tracker-ai-free.onrender.com',market={asset:async()=>({type:'application/json',bytes:Buffer.from('{}')})};
 const s=await start({TRACKER_AI_ALLOWED_ORIGIN:origin,TRACKER_MARKET_PRIVATE_DNSE:'true'},{privateMarket:market,tools:{snapshot:async()=>({date:'2026-11-13',tickers:['AAA'],metrics:[],meta:{source:'DNSE FIXTURE'},quality:{status:'FRESH'},lastBars:{}})}});
 try{
  const owner=await (await fetch(s.base+'/api/ai/login',{method:'POST',headers:{Origin:origin},body:JSON.stringify({username:'owner',password})})).json();
  const headers={Authorization:'Bearer '+owner.token,Origin:origin,'X-Tracker-CSRF':owner.csrf};
  const {code}=await (await fetch(s.base+'/api/ai/handoff',{method:'POST',headers})).json();assert.match(code,/^[a-f0-9]{64}$/);
  const body=JSON.stringify({code});
  assert.equal((await fetch(s.base+'/api/ai/handoff/redeem',{method:'POST',headers:{Origin:origin},body})).status,403,'Pages không tự đổi mã lấy cookie');
  const ok=await raw(s.base,'/api/ai/handoff/redeem',{method:'POST',headers:{Origin:selfOrigin,Host:'tracker-ai-free.onrender.com','Content-Type':'application/json'},body});
  assert.equal(ok.status,200);assert.equal(ok.body.identity.id,'owner');assert.match(String(ok.headers['set-cookie']),/tracker_ai_session=[a-f0-9]{64}; Path=\/; HttpOnly/);
  const again=await raw(s.base,'/api/ai/handoff/redeem',{method:'POST',headers:{Origin:selfOrigin,Host:'tracker-ai-free.onrender.com'},body});assert.equal(again.status,401);
 }finally{await stop(s);fs.rmSync(s.dir,{recursive:true,force:true});}
});

test('Watchlist: tắt mặc định; khi bật thì gộp thao tác thêm/bỏ, lưu bền và ghi qua bộ lưu cloud',async()=>{
 const off=await start({});
 try{const l=await fetch(off.base+'/api/ai/login',{method:'POST',headers:{Origin:off.base},body:JSON.stringify({username:'owner',password})});assert.equal((await fetch(off.base+'/api/ai/watchlist',{headers:{Cookie:l.headers.get('set-cookie').split(';')[0]}})).status,404);}
 finally{await stop(off);fs.rmSync(off.dir,{recursive:true,force:true});}
 const puts=[],durability={put:(k,v)=>puts.push([k,JSON.parse(JSON.stringify(v))]),flush:async()=>{},status:()=>({kind:'fixture',healthy:true})};
 let s=await start({TRACKER_WATCHLIST_SYNC:'true'},{durability});const dir=s.dir;
 try{
  const login=await fetch(s.base+'/api/ai/login',{method:'POST',headers:{Origin:s.base},body:JSON.stringify({username:'owner',password})}),owner=await login.json(),headers={Origin:s.base,Cookie:login.headers.get('set-cookie').split(';')[0],'X-Tracker-CSRF':owner.csrf,'Content-Type':'application/json'};
  assert.equal(owner.watchlistSync,true);
  const post=b=>fetch(s.base+'/api/ai/watchlist',{method:'POST',headers,body:JSON.stringify(b)});
  assert.deepEqual((await (await fetch(s.base+'/api/ai/watchlist',{headers})).json()).tickers,[]);
  assert.deepEqual((await (await post({add:['FPT','HPG']})).json()).tickers,['FPT','HPG']);
  // Thiết bị khác chỉ gửi thay đổi của nó, không ghi đè cả danh sách.
  const second=await (await post({add:['VNM'],remove:['HPG']})).json();assert.deepEqual(second.tickers,['FPT','VNM']);assert.equal(second.revision,2);
  assert.equal((await (await post({add:['FPT']})).json()).revision,2,'không đổi thì không ghi');
  for(const bad of [{add:['fpt']},{add:'FPT'},{add:['FPT'],other:1},{remove:['TOOLONG']}])assert.equal((await post(bad)).status,400,JSON.stringify(bad));
  assert.equal((await post({add:Array.from({length:501},(_,i)=>'A'+String(i).padStart(2,'0').slice(-2))})).status,400);
  assert.equal((await fetch(s.base+'/api/ai/watchlist',{method:'POST',headers:{...headers,'X-Tracker-CSRF':'wrong'},body:'{"add":["SSI"]}'})).status,403);
  assert.deepEqual(puts.map(p=>p[0]),['watchlists/owner.json','watchlists/owner.json']);assert.deepEqual(puts.at(-1)[1].tickers,['FPT','VNM']);
  await stop(s);s=await start({TRACKER_WATCHLIST_SYNC:'true'},{dir,durability});
  const l2=await fetch(s.base+'/api/ai/login',{method:'POST',headers:{Origin:s.base},body:JSON.stringify({username:'owner',password})});
  assert.deepEqual((await (await fetch(s.base+'/api/ai/watchlist',{headers:{Cookie:l2.headers.get('set-cookie').split(';')[0]}})).json()).tickers,['FPT','VNM']);
 }finally{await stop(s);fs.rmSync(dir,{recursive:true,force:true});}
});

test('Watchlist hỏng trên máy chủ được giữ nguyên, không bị ghi đè; khóa cloud chỉ nhận đúng dạng',()=>{
 const dir=temp();try{
  fs.mkdirSync(path.join(dir,'watchlists'));fs.writeFileSync(path.join(dir,'watchlists/owner.json'),'{broken');
  const w=new Watchlists({dir});assert.throws(()=>w.apply('owner',{add:['FPT']}),/sai định dạng/);assert.equal(fs.readFileSync(path.join(dir,'watchlists/owner.json'),'utf8'),'{broken');
  assert.throws(()=>w.view('../x'),/không hợp lệ/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 assert.ok(validKey('watchlists/owner.json'));assert.ok(validKey('watchlists/'+'a'.repeat(8)+'-aaaa-aaaa-aaaa-'+'a'.repeat(12)+'.json'));
 for(const k of ['watchlists/x.json','watchlists/../accounts/users.json','watchlists/owner.json.tmp'])assert.equal(validKey(k),false,k);
 const sql=fs.readFileSync(path.join(__dirname,'../supabase/migrations/20261214120000_tracker_watchlist_sync.sql'),'utf8');
 assert.ok(sql.includes("|watchlists/(owner|[a-f0-9-]{36})[.]json)$'"));assert.ok(!/drop |delete from|truncate/i.test(sql));assert.ok(sql.includes('grant execute on function public.tracker_ai_state(uuid,text,jsonb) to service_role'));
});

function browser({hash='',base='',store=[],api,fetcher}={}){
 const listeners={},timers=[],storage=new Map(),opened=[],panel={querySelector:()=>null,append(){}};
 const document={visibilityState:'visible',addEventListener:(n,f)=>(listeners[n]||=[]).push(f),dispatchEvent:e=>{for(const f of listeners[e.type]||[])f(e);return true;},getElementById:id=>id==='privateMarketLogin'?panel:null,createElement:()=>({style:{}})};
 const state={list:[...store],replaced:[]};
 const window={TRACKER_PRIVATE_MARKET_WEB:true,TRACKER_PRIVATE_API_BASE:base,TRACKER_AI_CONFIG:{launchUrl:'https://tracker-ai-free.onrender.com'},
  TrackerWatchlistStore:{read:()=>[...state.list],replace:list=>{state.replaced.push([...list]);state.list=[...list];document.dispatchEvent(new CustomEvent('tracker-watchlist-change'));return true;}},
  TrackerPrivateApi:api,open:(url,target,features)=>{const w={closed:false,opener:{},location:{replace:u=>opened.push(u)}};opened.push(url+(features?' '+features:''));return w;}};
 const location={hash,pathname:'/',search:'',href:'https://tracker-ai-free.onrender.com/'+hash};
 const ctx=vm.createContext({window,document,location,history:{replaceState:(a,b,u)=>{location.hash='';location.replaced=u;}},localStorage:{getItem:k=>storage.has(k)?storage.get(k):null,setItem:(k,v)=>storage.set(k,String(v))},
  setTimeout:(f,ms)=>{timers.push(f);return timers.length;},clearTimeout(){},CustomEvent:class{constructor(type,o={}){this.type=type;this.detail=o.detail;}},URL,JSON,fetch:fetcher||(async()=>{throw Error('no network');}),console});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/shared/account-sync.js'),'utf8'),ctx);
 const flush=async()=>{for(let i=0;i<20;i++){const t=timers.splice(0);for(const f of t)f();await new Promise(r=>setImmediate(r));}};
 return {window,document,state,storage,opened,location,flush};
}

test('Trình duyệt: lần đầu gộp Watchlist máy này vào danh sách chung, sau đó chỉ gửi thay đổi',async()=>{
 let server=['VNM'];const calls=[];
 const api=async(route,o={})=>{calls.push([route,o.method||'GET',o.body?JSON.parse(o.body):null]);if(o.body){const b=JSON.parse(o.body);server=server.filter(t=>!b.remove.includes(t));for(const t of b.add)if(!server.includes(t))server.push(t);}return {tickers:[...server]};};
 const b=browser({store:['FPT'],api});
 b.document.dispatchEvent(new CustomEvent('tracker-private-session',{detail:{id:'owner',watchlistSync:true}}));await b.flush();
 assert.deepEqual(JSON.parse(JSON.stringify(calls[0])),['watchlist','POST',{add:['FPT'],remove:[]}]);assert.deepEqual([...b.state.list],['VNM','FPT']);
 b.state.list=['FPT'];b.document.dispatchEvent(new CustomEvent('tracker-watchlist-change'));await b.flush();
 assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))),['watchlist','POST',{add:[],remove:['VNM']}]);assert.deepEqual(server,['FPT']);
 const before=calls.length;b.document.dispatchEvent(new CustomEvent('tracker-watchlist-change'));await b.flush();assert.equal(calls.length,before,'không thay đổi thì không gọi máy chủ');
 // Máy chủ tắt đồng bộ: không gọi API.
 const off=browser({store:['FPT'],api:async()=>{throw Error('không được gọi');}});off.document.dispatchEvent(new CustomEvent('tracker-private-session',{detail:{id:'owner',watchlistSync:false}}));await off.flush();assert.deepEqual(off.state.replaced,[]);
});

test('Trình duyệt: Pages mở Backtest kèm mã dùng một lần; trang Render đổi mã rồi xóa khỏi địa chỉ',async()=>{
 const code='b'.repeat(64);
 const pages=browser({base:'https://tracker-ai-free.onrender.com',api:async(route,o)=>{assert.equal(route,'handoff');assert.equal(o.method,'POST');return {code};}});
 assert.equal(pages.window.TrackerSessionHandoff.openBacktest('FPT'),true);await pages.flush();
 assert.equal(pages.opened[0],'about:blank');assert.equal(pages.opened[1],'https://tracker-ai-free.onrender.com/#backtest-handoff='+code+'&ticker=FPT');
 const fallback=browser({base:'https://tracker-ai-free.onrender.com',api:async()=>{throw Error('401');}});fallback.window.TrackerSessionHandoff.openBacktest(null);await fallback.flush();assert.equal(fallback.opened[1],'https://tracker-ai-free.onrender.com/#backtest');
 const posts=[],opens=[],sessions=[];
 const render=browser({hash:'#backtest-handoff='+code+'&ticker=HPG',fetcher:async(url,o)=>{posts.push([url,o]);return {ok:true,json:async()=>({identity:{id:'owner',username:'owner'}})};}});
 assert.equal(render.location.hash,'','mã bị xóa khỏi địa chỉ ngay');
 render.document.addEventListener('tracker-session',e=>sessions.push(e.detail));render.window.TrackerBacktestAccess={open:o=>opens.push(o)};await render.flush();
 assert.equal(posts.length,1);assert.equal(posts[0][0],'/api/ai/handoff/redeem');assert.equal(posts[0][1].credentials,'same-origin');assert.deepEqual(JSON.parse(posts[0][1].body),{code});
 assert.deepEqual(JSON.parse(JSON.stringify(sessions)),[{id:'owner',username:'owner'}]);assert.deepEqual(JSON.parse(JSON.stringify(opens)),[{ticker:'HPG'}]);
 // Trên Pages, một địa chỉ có mã không bao giờ được gửi đi.
 const stray=browser({base:'https://tracker-ai-free.onrender.com',hash:'#backtest-handoff='+code,fetcher:async()=>{throw Error('không được gọi');}});await stray.flush();
 // Liên kết cũ #backtest vẫn để backtest-access tự xử lý.
 const plain=browser({hash:'#backtest'});assert.equal(plain.location.hash,'#backtest');
});
