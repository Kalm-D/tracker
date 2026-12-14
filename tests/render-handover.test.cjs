'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {CloudState}=require('../server/ai/cloud-state.cjs');
const P=require('../server/ai/production.cjs');
const env={SUPABASE_URL:'https://fixture-project.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'fixture-service-key-not-real-123456'};
const temp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'tracker-handover-test-'));
function fakeDB(){
 const db={files:{},owner:null,fail:false,actions:[]};
 db.fetch=async(url,options)=>{const b=JSON.parse(options.body);db.actions.push(b.p_action);if(db.fail)return Response.json({error:'PRIVATE_INTERNAL_TEXT'},{status:503});
  // PostgREST trả lỗi raise exception dạng JSON có message.
  if(b.p_action==='acquire'){if(db.owner&&db.owner!==b.p_owner)return Response.json({code:'P0001',message:'writer_busy'},{status:400});db.owner=b.p_owner;return Response.json({ok:true,files:db.files});}
  if(db.owner!==b.p_owner)return Response.json({code:'P0001',message:'writer_expired'},{status:400});if(b.p_action==='write')Object.assign(db.files,structuredClone(b.p_changes));if(b.p_action==='release')db.owner=null;return Response.json({ok:true});};
 return db;
}
test('Bản mới chờ bản cũ nhả quyền ghi rồi mới nhận, không bao giờ hai bản cùng giữ',async()=>{
 const a=temp(),b=temp(),db=fakeDB();let old,fresh,waits=0,tries=0;
 try{
  old=await new CloudState(env,{fetcher:db.fetch}).open(a);
  let now=0;const next=new CloudState(env,{fetcher:db.fetch,clock:()=>now});
  const opening=next.open(b,{wait:60000,pause:5000,onWait:()=>waits++,delay:async ms=>{now+=ms;tries++;if(tries===3){assert.equal(next.acquired,false);await old.release();}}});
  fresh=await opening;
  assert.equal(fresh.acquired,true);assert.equal(waits,1);assert.equal(db.owner,fresh.owner);assert.equal(fresh.status().healthy,true);
  assert.equal(db.actions.filter(x=>x==='acquire').length,5);
 }finally{await old?.release();await fresh?.release();fs.rmSync(a,{recursive:true,force:true});fs.rmSync(b,{recursive:true,force:true});}
});
test('Không chờ thì vẫn từ chối ngay như trước; hết thời gian chờ thì báo rõ và không nhận quyền',async()=>{
 const a=temp(),db=fakeDB();db.owner='00000000-0000-4000-8000-000000000000';
 try{
  const s=new CloudState(env,{fetcher:db.fetch});await assert.rejects(s.open(a),/bộ lưu cloud/);assert.equal(db.actions.length,1);
  let now=0;const t=new CloudState(env,{fetcher:db.fetch,clock:()=>now});
  await assert.rejects(t.open(a,{wait:20000,pause:5000,delay:async ms=>{now+=ms;}}),e=>e.busy===true&&/vẫn giữ quyền ghi/.test(e.message));
  assert.equal(t.acquired,false);assert.equal(db.owner,'00000000-0000-4000-8000-000000000000');
 }finally{fs.rmSync(a,{recursive:true,force:true});}
});
test('Lỗi Supabase khác (mất kết nối, tạm dừng) không bị chờ thử lại và không lộ nội dung phản hồi',async()=>{
 const a=temp(),db=fakeDB();db.fail=true;
 try{const s=new CloudState(env,{fetcher:db.fetch});await assert.rejects(s.open(a,{wait:600000,delay:async()=>assert.fail('không được chờ')}),e=>!e.busy&&!/PRIVATE_INTERNAL_TEXT/.test(e.message));assert.equal(db.actions.length,1);}
 finally{fs.rmSync(a,{recursive:true,force:true});}
});
test('Đang chờ mà Render dừng bản mới thì thôi chờ ngay',async()=>{
 const a=temp(),db=fakeDB();db.owner='00000000-0000-4000-8000-000000000000';let stop=false;
 try{const s=new CloudState(env,{fetcher:db.fetch});await assert.rejects(s.open(a,{wait:600000,stopped:()=>stop,delay:async()=>{stop=true;}}));assert.equal(db.actions.length,2);assert.equal(s.acquired,false);}
 finally{fs.rmSync(a,{recursive:true,force:true});}
});
test('Trong lúc chờ, cổng chỉ trả /healthz = starting và 503 cho mọi API',async()=>{
 const s=P.standbyServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;
 try{
  const h=await fetch(base+'/healthz');assert.equal(h.status,200);assert.deepEqual(await h.json(),{status:'starting'});
  const api=await fetch(base+'/api/ai/session');assert.equal(api.status,503);assert.equal(api.headers.get('retry-after'),'5');
  assert.equal((await fetch(base+'/healthz',{method:'POST'})).status,503);
  assert.equal((await fetch(base+'/index.html')).status,503);
 }finally{await new Promise(r=>{s.close(r);s.closeAllConnections();});}
});
test('Thời gian chờ quyền ghi mặc định 10 phút và có giới hạn',()=>{
 assert.equal(P.leaseWaitMs({}),600000);assert.equal(P.leaseWaitMs({TRACKER_AI_LEASE_WAIT_MS:'0'}),0);assert.equal(P.leaseWaitMs({TRACKER_AI_LEASE_WAIT_MS:'120000'}),120000);
 assert.equal(P.leaseWaitMs({TRACKER_AI_LEASE_WAIT_MS:'99999999'}),600000);assert.equal(P.leaseWaitMs({TRACKER_AI_LEASE_WAIT_MS:'abc'}),600000);
});
test('prepare: kiểm snapshot và mở cổng chờ trước, nhận quyền ghi sau khi bản cũ nhả',async()=>{
 const db=fakeDB(),root=temp(),old=temp();let holder,instance,order=[];
 const e={TRACKER_AI_ENABLED:'true',STRICT_FREE_MODE:'true',ALLOW_PAID_API:'false',ALLOW_AUTOTRADING:'false',TRACKER_AI_ALLOWED_ORIGIN:'https://kalm-d.github.io',TRACKER_AI_COOKIE_SECURE:'true',TRACKER_AI_PASSWORD_HASH:'a'.repeat(32)+':'+'b'.repeat(64),TRACKER_AI_JOBS_DIR:path.join(root,'jobs'),TRACKER_AI_DATA_FILE:path.resolve(__dirname,'../public/data/market.json.gz'),TRACKER_AI_STORAGE:'supabase',...env};
 const snapshot=async()=>{order.push('snapshot');return {date:'2026-12-12',sha256:'a'.repeat(64),tickers:[],metrics:[],meta:{},audit:{invalid:0},lastBars:{}};};
 try{
  holder=await new CloudState(env,{fetcher:db.fetch}).open(old);
  setTimeout(()=>void holder.release(),150);
  instance=await P.prepare(e,snapshot,{fetcher:db.fetch,leaseWait:20000,beforeLease:async()=>{order.push('standby');assert.notEqual(db.owner,null);},onLeaseWait:()=>order.push('wait')});
  assert.deepEqual(order,['snapshot','standby','wait']);assert.equal(db.owner,instance.durability.owner);
 }finally{instance?.dispose();await instance?.durability?.release();await holder?.release();fs.rmSync(root,{recursive:true,force:true});fs.rmSync(old,{recursive:true,force:true});}
});
