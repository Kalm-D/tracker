'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {createApp}=require('./server.cjs'),D=require('./data.cjs');
function configuration(env){
 if(env.TRACKER_AI_ENABLED!=='true'||env.STRICT_FREE_MODE!=='true'||env.ALLOW_PAID_API!=='false'||env.ALLOW_AUTOTRADING!=='false')throw Error('Cần bật AI và khai báo rõ strict free, paid=false, autotrading=false.');
 let origin;try{origin=new URL(env.TRACKER_AI_ALLOWED_ORIGIN);}catch{throw Error('Cần origin HTTPS hợp lệ.');}
 if(origin.protocol!=='https:'||origin.origin!==env.TRACKER_AI_ALLOWED_ORIGIN||origin.username||origin.password||/(^|\.)(example\.(com|org|net)|example|invalid|test)$/.test(origin.hostname))throw Error('Thay origin mẫu bằng origin HTTPS thật, không có path hoặc credentials.');
 if(env.TRACKER_AI_COOKIE_SECURE!=='true')throw Error('Backend HTTPS cần cookie Secure.');
 if(!/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(env.TRACKER_AI_PASSWORD_HASH||''))throw Error('Chưa cấu hình hash mật khẩu owner riêng.');
 if(!env.TRACKER_AI_JOBS_DIR||!path.isAbsolute(env.TRACKER_AI_JOBS_DIR))throw Error('Cần đường dẫn tuyệt đối tới bộ lưu AI bền.');
 if(!env.TRACKER_AI_DATA_FILE||!path.isAbsolute(env.TRACKER_AI_DATA_FILE)||!fs.statSync(env.TRACKER_AI_DATA_FILE).isFile())throw Error('Cần file snapshot thật ở đường dẫn tuyệt đối.');
 const port=Number(env.TRACKER_AI_PORT||env.PORT||8790);if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Cổng backend phải từ 1024 đến 65535.');
 const host=env.TRACKER_AI_HOST||'127.0.0.1';if(!['127.0.0.1','::1','0.0.0.0'].includes(host))throw Error('Host backend không hợp lệ.');
 return {env:{...env,TRACKER_AI_HOST:host},dir:path.resolve(env.TRACKER_AI_JOBS_DIR),port,host};
}
// Chờ tối đa bao lâu để bản đang chạy nhả quyền ghi Supabase (mặc định 10 phút, tối đa 30 phút).
function leaseWaitMs(env){const n=Number(env.TRACKER_AI_LEASE_WAIT_MS);return Number.isInteger(n)&&n>=0&&n<=1800000?n:600000;}
async function prepare(env=process.env,snapshot=D.snapshot,{leaseWait=0,beforeLease,onLeaseWait,stopped,fetcher}={}){
 let privateMarket=null;
 if(env.TRACKER_MARKET_PRIVATE_DNSE==='true'){
  const {PrivateMarket,PrivateStore}=require('./private-market.cjs');
  if(!env.TRACKER_DNSE_CACHE_DIR||!path.isAbsolute(env.TRACKER_DNSE_CACHE_DIR))throw Error('Cần thư mục cache DNSE riêng tuyệt đối.');
  privateMarket=new PrivateMarket({store:new PrivateStore(env),dir:env.TRACKER_DNSE_CACHE_DIR});
  const current=await privateMarket.refresh();env={...env,TRACKER_AI_DATA_FILE:current.file,TRACKER_AI_REFRESH_DATA:'false'};
 }
 let config=configuration(env),durability=null,instance;
 if(env.TRACKER_AI_STORAGE&&!['local','supabase'].includes(env.TRACKER_AI_STORAGE))throw Error('Loại bộ lưu không hợp lệ.');
 // Uses the existing Quant worker; demo or malformed sources are refused before binding,
 // and before this instance asks for the Supabase writer lease.
 const shared=snapshot===D.snapshot&&env.TRACKER_AI_REFRESH_DATA!=='false'?require('./shared-snapshot.cjs').sharedSnapshot(env.TRACKER_AI_DATA_FILE):null;
 await (shared?shared.read():snapshot(env.TRACKER_AI_DATA_FILE));
 if(env.TRACKER_AI_STORAGE==='supabase'){
  const {CloudState}=require('./cloud-state.cjs'),State=require('../../tools/ai-state.cjs');
  const base=State.safeDir(config.dir);fs.mkdirSync(base,{recursive:true,mode:0o700});config.dir=fs.mkdtempSync(path.join(base,'run-'));durability=new CloudState(env,fetcher?{fetcher}:{});
  await beforeLease?.(config);
  try{await durability.open(config.dir,{wait:leaseWait,onWait:onLeaseWait,stopped});}catch(e){await durability.release();throw e;}
 }
 try{
 instance=createApp({...config,durability,privateMarket,...(privateMarket?{tools:{snapshot:()=>privateMarket.quant()}}:shared?{tools:{snapshot:()=>shared.read()}}:{})});if(instance.gateway.status().usage.healthy===false||instance.monitoring.status().storageProblem||instance.accounts.problem){instance.dispose();throw Error('Bộ lưu chưa sẵn sàng; kiểm tra ledger/monitor và khôi phục trước khi chạy.');}
 await durability?.flush();return {...config,...instance,durability};
 }catch(e){instance?.dispose();await durability?.release();throw e;}
}
// Khi deploy, Render chỉ dừng bản cũ sau khi bản mới trả lời /healthz. Trong lúc chờ quyền ghi,
// bản mới chỉ mở cổng với /healthz = "starting"; mọi API trả 503, không đọc hay ghi Supabase.
function standbyServer(){
 const s=http.createServer((req,res)=>{
  const health=(req.url||'').split('?')[0]==='/healthz'&&['GET','HEAD'].includes(req.method);
  res.writeHead(health?200:503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Retry-After':'5'});
  res.end(req.method==='HEAD'?undefined:JSON.stringify(health?{status:'starting'}:{error:'Máy chủ đang khởi động; thử lại sau ít giây.'}));
 });
 s.requestTimeout=10000;s.headersTimeout=5000;s.keepAliveTimeout=1000;s.maxHeadersCount=64;return s;
}
async function main(){
 let standby=null,stopping=false;
 const closeStandby=()=>new Promise(resolve=>{const s=standby;standby=null;if(!s)return resolve();s.close(()=>resolve());s.closeAllConnections?.();});
 const early=()=>{if(stopping)return;stopping=true;void closeStandby().then(()=>process.exit(0));};
 process.on('SIGTERM',early);process.on('SIGINT',early);
 let instance;
 try{
  instance=await prepare(process.env,D.snapshot,{leaseWait:leaseWaitMs(process.env),stopped:()=>stopping,
   beforeLease:async config=>{const s=standbyServer();await new Promise((resolve,reject)=>{s.once('error',reject);s.listen(config.port,config.host,resolve);});standby=s;console.log('Tracker AI backend: đang nhận quyền ghi Supabase; /healthz tạm trả "starting".');},
   onLeaseWait:()=>console.log('Bản đang chạy vẫn giữ quyền ghi Supabase; chờ Render dừng bản đó rồi nhận quyền.')});
 }catch(e){await closeStandby();throw e;}
 if(stopping){instance.dispose();await instance.durability?.release();return;}
 process.off('SIGTERM',early);process.off('SIGINT',early);
 await closeStandby();
 const {app,research,port,host}=instance;
 app.once('error',()=>{instance.dispose();void instance.durability?.release();console.error('Không thể mở cổng backend; kiểm tra cổng và quyền dịch vụ.');process.exitCode=1;});
 app.listen(port,host,()=>console.log('Tracker AI backend listening; TLS is terminated by the configured reverse proxy.'));
 let done=false;const stop=()=>{if(done)return;done=true;research.shutdown();const forced=setTimeout(()=>process.exit(1),10000);forced.unref();app.close(async()=>{try{await instance.durability?.flush();await instance.durability?.release();clearTimeout(forced);process.exit(0);}catch{process.exit(1);}});app.closeIdleConnections?.();};
 process.on('SIGTERM',stop);process.on('SIGINT',stop);
}
// Lý do khởi động lỗi: chỉ in thông điệp đã làm sạch, không in stack, biến môi trường hay chuỗi giống khóa.
function startupReason(e){
 const text=String(e&&e.message||'không rõ').replace(/https?:\/\/\S+/gi,'[url]').replace(/[A-Za-z0-9._~+\/=-]{24,}/g,'[ẩn]').replace(/\s+/g,' ').trim();
 return text.slice(0,240)||'không rõ';
}
if(require.main===module)main().catch(e=>{console.error('Backend chưa khởi động: kiểm tra cấu hình HTTPS, owner, snapshot và bộ lưu; không ghi secrets vào log.');console.error('Lý do: '+startupReason(e));process.exitCode=1;});
module.exports={configuration,prepare,startupReason,standbyServer,leaseWaitMs};
