'use strict';
// Job chỉ đọc DNSE và ghi bucket private; không commit giá hoặc deploy Pages.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const M=require('../server/ai/private-market.cjs'),P=require('./publish-snapshot.cjs'),Q=require('../public/shared/data-quality.js'),Audit=require('./audit-data.cjs');
const root=path.resolve(__dirname,'..');
function plan(env,now=new Date()){
 if(env.TRACKER_DNSE_EOD_ENABLED!=='true')return {run:false,status:'SKIPPED',reason:'DNSE_PRIVATE_DISABLED'};
 const c=Q.clock(now),q=Q.assess({asOf:c.expectedSession,isDemo:false,snapshotKind:'EOD'},now);
 if(q.reasonCodes.includes('CALENDAR_UNVERIFIED'))return {run:false,status:'SKIPPED',reason:'CALENDAR_UNVERIFIED'};
 // GitHub thường chạy lịch trễ nhiều giờ, có khi sang ngày hôm sau. Vì vậy luôn nhắm phiên đã đóng gần nhất,
 // không đòi phiên đó phải là "hôm nay"; --publish bỏ qua mà không gọi DNSE nếu kho private đã có phiên này.
 if(!c.expectedSession)return {run:false,status:'SKIPPED',reason:'NO_CLOSED_SESSION'};
 return {run:true,status:'READY',reason:c.expectedSession===c.today?'SESSION_READY':'LAST_CLOSED_SESSION',session:c.expectedSession};
}
function alreadyPublished(previous,session){return !!(previous?.meta?.asOf&&session&&previous.meta.asOf>=session);}
async function restore(store,dir,now){
 await store.assertPrivate();const manifest=M.manifest(await store.get('active.json')),archives=[];
 for(const e of [manifest.active,...manifest.history]){const bytes=await store.get(e.file),p=M.decode(bytes,e,null,now);archives.push({e,bytes,p});}
 fs.mkdirSync(path.join(dir,'snapshots'),{recursive:true});
 for(const {e,bytes}of archives)fs.writeFileSync(path.join(dir,e.file),bytes);
 fs.writeFileSync(path.join(dir,'market.json'),JSON.stringify(archives[0].p));fs.writeFileSync(path.join(dir,'market.json.gz'),archives[0].bytes);fs.writeFileSync(path.join(dir,'active.json'),JSON.stringify(manifest));return manifest;
}
async function upload(store,dir,{now=new Date(),previous=null}={}){
 await store.assertPrivate();const audit=Audit.auditDirectory(dir);if(!audit.ok)throw Error('Snapshot DNSE không đạt audit.');
 const m=M.manifest(fs.readFileSync(path.join(dir,'active.json'))),archives=[];
 for(const e of [m.active,...m.history]){const b=fs.readFileSync(path.join(dir,e.file));const p=M.decode(b,e,e===m.active?previous:null,now);if(e===m.active&&Q.assess(p.meta,now).status!=='FRESH')throw Error('DNSE chưa đủ phiên hoàn tất hoặc lịch chưa kiểm chứng.');archives.push({e,b});}
 const remoteBefore=previous?M.manifest(await store.get('active.json')):null;
 if(previous&&remoteBefore.active.id!==M.hash(previous))throw Error('Baseline private đã đổi; không ghi đè.');
 const candidate=P.parse(path.join(dir,'market.json.gz'));
 if(previous&&JSON.stringify(candidate.symbols)===JSON.stringify(previous.symbols)&&candidate.meta.asOf===previous.meta.asOf&&JSON.stringify(candidate.meta.hnxTransfer2026||[])===JSON.stringify(previous.meta.hnxTransfer2026||[]))return {status:'UNCHANGED',reason:'NO_NEW_DATA',asOf:remoteBefore.active.tradingDate,snapshotId:remoteBefore.active.id};
 // Chỉ ghi archive mới; manifest active được thay cuối cùng sau khi đọc kiểm chứng lại.
 const prior=previous?M.hash(previous):null;
 for(const {e,b}of archives){
  if(e===m.active&&e.id!==prior)await store.put(e.file,b);
  const remote=await store.get(e.file);M.decode(remote,e,null,now);
 }
 m.active.publishedAt=now.toISOString();m.active.publicationVerified=true;
 await store.put('active.json',Buffer.from(JSON.stringify(m)));
 const confirmed=M.manifest(await store.get('active.json'));
 if(JSON.stringify(confirmed)!==JSON.stringify(m))throw Error('Chưa xác nhận manifest đã ghi.');
 return {status:'PUBLISHED',reason:'PUBLICATION_CONFIRMED',asOf:m.active.tradingDate,snapshotId:m.active.id,publishedAt:m.active.publishedAt};
}
function record(result,env,now=new Date()){
 const value={version:1,...result,checkedAt:now.toISOString(),calendarVersion:Q.CALENDAR.version};
 if(env.TRACKER_DNSE_RESULT)fs.writeFileSync(env.TRACKER_DNSE_RESULT,JSON.stringify(value));
 if(env.GITHUB_STEP_SUMMARY)fs.appendFileSync(env.GITHUB_STEP_SUMMARY,'\nDNSE: '+value.status+' · '+value.reason+'\n');
 return value;
}
async function report(env,now=new Date(),store=new M.PrivateStore(env)){
 let result={status:'FAILED',reason:'UPDATE_FAILED'};
 if(env.TRACKER_DNSE_RESULT&&fs.existsSync(env.TRACKER_DNSE_RESULT))result=JSON.parse(fs.readFileSync(env.TRACKER_DNSE_RESULT));
 if(result.status==='READY'||env.TRACKER_DNSE_JOB_STATUS==='failure'||env.TRACKER_DNSE_JOB_STATUS==='cancelled')result={status:'FAILED',reason:'UPDATE_FAILED'};
 const value=record(result,env,now);
 await store.assertPrivate();await store.put('status.json',Buffer.from(JSON.stringify(value)));
 return value;
}
async function run(args,env=process.env){
 const now=new Date();if(args.length===1&&args[0]==='--report')return report(env,now);
 if(args.length===1&&args[0]==='--plan'){const p=plan(env,now);record(p,env,now);console.log(JSON.stringify(p));if(env.GITHUB_OUTPUT)fs.appendFileSync(env.GITHUB_OUTPUT,'run='+p.run+'\n');return;}
 if(args.length!==1||args[0]!=='--publish')throw Error('Dùng --plan hoặc --publish; bootstrap thực hiện sau kiểm định candidate riêng.');
 if(!plan(env,now).run)throw Error('EOD DNSE chưa bật hoặc chưa đến phiên đã đóng.');
 if(!env.DNSE_API_KEY||!env.DNSE_API_SECRET)throw Error('Thiếu khóa DNSE trong Secrets; không gọi nguồn.');
 const store=new M.PrivateStore(env);await store.assertPrivate();fs.mkdirSync(path.join(root,'work'),{recursive:true});const temp=fs.mkdtempSync(path.join(root,'work/dnse-eod-')),dir=path.join(temp,'data');
 // Không tự bootstrap khi kho chưa có baseline DNSE đã kiểm định.
 await restore(store,dir,now);const previous=P.parse(path.join(dir,'market.json.gz')),target=plan(env,now).session;
 // Lượt chạy thêm hoặc chạy trễ: phiên đã có trong kho thì dừng trước khi gọi DNSE, không tốn hạn mức.
 if(alreadyPublished(previous,target)){record({status:'UNCHANGED',reason:'SESSION_ALREADY_PUBLISHED',asOf:previous.meta.asOf},env,now);return;}
 const python=env.TRACKER_PYTHON||'python',csv=path.join(temp,'market.csv'),quality=path.join(temp,'quality.csv'),candidate=path.join(temp,'candidate.json');
 cp.execFileSync(python,[path.join(root,'tracker-tools/tracker_data_exporter.py'),'--source','DNSE','--sessions','320','--exchange','ALL','--sleep','3.6','--retries','3','--save-every','0','--output',csv,'--quality-output',quality,'--errors-output',path.join(temp,'errors.csv')],{cwd:root,stdio:'inherit',env:{...env,TRACKER_NODE_BINARY:process.execPath}});
 cp.execFileSync(python,[path.join(root,'tracker-tools/pack_market_data.py'),'--input',csv,'--output',candidate,'--source','DNSE Lightspeed cá nhân','--export-quality',quality],{cwd:root,stdio:'inherit',env});
 P.publish(candidate,dir,{sourceProvider:'DNSE'});record(await upload(store,dir,{previous}),env);
}
if(require.main===module)run(process.argv.slice(2)).catch(()=>{console.error('Job DNSE dừng an toàn: kiểm tra khóa, hạn mức, kho private và báo cáo chất lượng trong tiến trình. Không công bố dữ liệu.');process.exitCode=1;});
module.exports={plan,alreadyPublished,restore,upload,run,record,report};
