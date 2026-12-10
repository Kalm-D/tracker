'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),A=require('../public/shared/watchlist-alerts.js');
const now=new Date('2026-12-08T09:00:00Z'),meta={asOf:'2026-12-08',snapshotKind:'EOD',isDemo:false,snapshotId:'sha256:'+'a'.repeat(64),validation:{invalidRows:0}};
const bar={ticker:'FPT',date:meta.asOf,open:100,low:90,high:110,close:100,volume:100};
const rule=(type='close_gte',threshold=100)=>({id:'r1',revision:1,ticker:'FPT',type,threshold,paused:false,createdSession:meta.asOf,matched:false,session:null});
test('Ngưỡng bằng giá; đóng cửa khác biên độ; nhảy qua ngưỡng',()=>{for(const type of Object.keys(A.TYPES))assert.ok(A.evaluate(rule(type),meta,bar,now).event);assert.equal(A.evaluate(rule('close_gte',105),meta,bar,now).event,null);assert.ok(A.evaluate(rule('range',105),meta,bar,now).event);assert.ok(A.evaluate(rule('close_gte',95),meta,{...bar,low:100,high:120,open:110,close:110},now).event);assert.equal(A.evaluate(rule('range',95),meta,{...bar,low:100,high:120,open:110,close:110},now).event,null);});
test('Đạt, vẫn đạt, cùng phiên, rời rồi đạt lại',()=>{let r=rule();let result=A.evaluate(r,meta,bar,now);assert.equal(result.event.kind,'transition');r=result.rule;assert.equal(A.evaluate(r,meta,bar,now).event,undefined);for(const [date,close,expected]of [['2026-12-09',105,false],['2026-12-10',95,false],['2026-12-11',100,true]]){result=A.evaluate(r,{...meta,asOf:date},{...bar,date,close},new Date(date+'T09:00:00Z'));assert.equal(!!result.event,expected);r=result.rule;}});
test('Đã thỏa khi tạo khác chuyển trạng thái, tạm dừng không đánh giá',()=>{assert.equal(A.evaluate({...rule(),matched:null},meta,bar,now).event.kind,'initial');const r={...rule(),paused:true};assert.equal(A.evaluate(r,meta,bar,now).rule,r);});
test('Chặn dữ liệu cũ, lỗi, demo, thiếu, chưa đóng, chưa xác minh, sai mã/phiên',()=>{for(const m of [{},{...meta,isDemo:true},{...meta,refreshError:true},{...meta,publicationRun:{status:'FAILED'}},{...meta,asOf:'2026-12-07'},{...meta,snapshotKind:'INTRADAY'},{...meta,snapshotId:null},{...meta,validation:{invalidRows:1}},{...meta,snapshotKind:null}])assert.ok(A.evaluate(rule(),m,bar,now).reason);for(const b of [undefined,{...bar,date:'2026-12-07'},{...bar,ticker:'MBB'},{...bar,close:111}])assert.ok(A.evaluate(rule(),meta,b,now).reason);assert.ok(A.evaluate(rule(),meta,bar,new Date('2026-12-08T02:00:00Z')).reason);});
test('Backup chỉ cấu hình, kiểm phiên bản, trùng và sai dữ liệu',()=>{const c=A.config(rule()),payload=A.backup({rules:[{...rule(),secret:'secret',close:100}]});assert.deepEqual(Object.keys(payload.rules[0]).sort(),['paused','threshold','ticker','type']);assert.equal(A.parseBackup({...payload,rules:[c,c]}).length,1);for(const p of [{...payload,version:2},{...payload,rules:[{...c,threshold:'100'}]},{...payload,rules:[{...c,threshold:0}]},{...payload,rules:[c,{...c,paused:true}]}])assert.throws(()=>A.parseBackup(p));const b={rules:[],events:[]};A.merge(b,[c],()=> 'r');A.merge(b,[c],()=> 'r2');assert.equal(b.rules.length,1);});
test('Từ chối tài khoản thiếu và trình duyệt từ chối lưu',async()=>{await assert.rejects(A.store(null).change(null));await assert.rejects(A.store(null).change('owner'));assert.equal(A.identity('legacy'),false);});

test('Thiếu dữ liệu lúc tạo không khẳng định đã đạt ngay khi tạo',()=>{assert.equal(A.evaluate({...rule(),createdSession:null,matched:null},meta,bar,now).event.kind,'first_check');});

test('Watchlist giữ quy tắc khi HNX tạm dừng, còn UPCoM tiếp tục và mã chuyển tiếp tục đúng mã trên HOSE',()=>{
 const rule={id:'1',revision:1,ticker:'MBS',type:'close_gte',threshold:100,paused:false,matched:false,session:'2026-12-23'};
 const base={isDemo:false,snapshotKind:'EOD',snapshotId:'sha256:'+'a'.repeat(64),validation:{invalidRows:0},hnxTransfer2026:['MBS']};
 const bar=(ticker,date,exchange)=>({ticker,date,exchange,open:100,high:105,low:95,close:102,volume:10});
 for(const asOf of ['2026-12-24','2026-12-25']){
  const now=new Date(asOf+'T09:17:00Z'),m={...base,asOf};
  const result=A.evaluate(rule,m,bar('MBS','2026-12-23','HNX'),now);
  assert.match(result.reason,/Tạm ngừng/);assert.strictEqual(result.rule,rule);assert.equal(result.event,undefined);
  assert.ok(A.evaluate({...rule,ticker:'ABB'},m,bar('ABB',asOf,'UPCOM'),now).event);
 }
 const asOf='2026-12-28',now=new Date(asOf+'T09:17:00Z'),m={...base,asOf};
 assert.match(A.gate(m,bar('MBS',asOf,'HNX'),now),/Chờ dữ liệu HOSE/);
 assert.equal(A.evaluate(rule,m,bar('MBS',asOf,'HOSE'),now).event.kind,'transition');
});
