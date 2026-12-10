'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const P=require('../public/shared/trading-plan.js'),Q=require('../public/shared/data-quality.js');
function fixture(tail=[]){
  const dates=[];let d='2026-06-01';while(dates.length<70+tail.length){if(Q.trading(d))dates.push(d);d=new Date(Date.parse(d+'T12:00:00Z')+86400000).toISOString().slice(0,10);}
  return dates.map((date,i)=>({ticker:'AAA',date,open:99,high:100,low:96,close:99,volume:1000,...(tail[i-70]||{})}));
}
const breakout={open:99,high:103,low:98,close:102,volume:2000};
const retest={open:102,high:103,low:99,close:101,volume:1000};
function input(rows){const date=rows.at(-1).date;return {ticker:'AAA',rows,asOf:date,meta:{asOf:date,source:'GIẢ LẬP KIỂM THỬ',snapshotKind:'EOD',isDemo:false},now:date+'T09:00:00Z'};}
const plan=rows=>P.evaluate(input(rows));
test('Vượt nền đủ đóng cửa, volume; pivot lấy phiên trước và không sửa input',()=>{
  const rows=fixture([breakout]),before=JSON.stringify(rows),p=plan(rows),a=p.scenarios[0];
  assert.equal(a.status,'đã xác nhận');assert.equal(a.pivot,100);assert.equal(a.entry,102);assert.ok(Math.abs(a.stop-95.04)<1e-9);assert.equal(a.confirmationDate,rows.at(-1).date);assert.equal(JSON.stringify(rows),before);
  assert.equal(p.scenarios[1].status,'đang chờ');
});
test('Chạm high, đóng bằng pivot, thiếu volume hoặc chưa có nền đều chưa xác nhận',()=>{
  for(const bar of [{...breakout,close:99},{...breakout,close:100},{...breakout,volume:1000},{...breakout,volume:0}])assert.equal(plan(fixture([bar])).scenarios[0].status,'đang chờ');
  const rows=fixture([breakout]);rows[60].high=150;assert.equal(plan(rows).scenarios[0].status,'đang chờ');assert.equal(plan(rows).scenarios[0].pivot,null);
});
test('Kiểm định thành công chỉ sau vượt nền, giữ pivot/stop và dùng close',()=>{
  const p=plan(fixture([breakout,retest]));assert.equal(p.scenarios[0].status,'đang chờ');assert.equal(p.scenarios[1].status,'đã xác nhận');assert.equal(p.scenarios[1].pivot,100);assert.equal(p.scenarios[1].entry,101);assert.ok(Math.abs(p.scenarios[1].stop-95.04)<1e-9);
  assert.equal(plan(fixture([retest])).scenarios[1].status,'đang chờ');
});
test('Kiểm định thất bại đóng dưới pivot và không tự phục hồi khi giá bật lại',()=>{
  const failed={open:102,high:102,low:97,close:98,volume:1000};
  for(const tail of [[breakout,failed],[breakout,failed,retest]])assert.ok(plan(fixture(tail)).scenarios.every(s=>s.status==='mất hiệu lực'&&s.entry===null));
});
test('Đóng bằng pivot hoặc chưa chạm vùng vẫn chờ; không phát lại xác nhận phiên cũ',()=>{
  for(const bar of [{...retest,close:100},{open:103,high:105,low:102,close:104,volume:1000}])assert.equal(plan(fixture([breakout,bar])).scenarios[1].status,'đang chờ');
  const p=plan(fixture([breakout,retest,retest]));assert.ok(p.scenarios.every(s=>s.status==='đang chờ'&&s.confirmationDate===null));
});
test('Thiếu/cũ, EOD chưa hoàn tất, import, demo, lịch chưa xác minh đều chặn',()=>{
  const i=input(fixture([breakout]));
  const cases=[{rows:i.rows.slice(-20)},{rows:i.rows.slice(0,-1)},{meta:{...i.meta,asOf:Q.previous(i.asOf)}},{now:i.asOf+'T06:00:00Z'},{meta:{...i.meta,snapshotKind:'INTRADAY'}},{meta:{...i.meta,snapshotKind:'IMPORT'}},{meta:{...i.meta,isDemo:true}},{meta:{...i.meta,refreshError:true}},{meta:{...i.meta,validation:{invalidRows:1}}},{now:'2027-01-04T09:00:00Z'},{dataStatus:'INVALID'},{ticker:'VNINDEX'}];
  for(const change of cases){const p=P.evaluate({...i,...change});assert.ok(p.scenarios.every(s=>s.status==='chưa đủ dữ liệu'),JSON.stringify(change));assert.ok(p.reason);}
});
test('OHLCV sai, trùng hoặc thiếu phiên cửa sổ nền không được xác nhận',()=>{
  const rows=fixture([breakout]);for(const r of [[...rows,rows.at(-1)],rows.filter((_,i)=>i!==65),rows.map((r,i)=>i===65?{...r,low:999}:r)])assert.ok(plan(r).scenarios.every(s=>s.status==='chưa đủ dữ liệu'));
});
test('Cùng phiên nhất quán; thêm hoặc đổi dữ liệu tương lai không sửa tín hiệu quá khứ',()=>{
  const i=input(fixture([breakout,retest])),before=P.evaluate(i);
  assert.deepEqual(P.evaluate(i),before);
  assert.deepEqual(P.evaluate({...i,now:i.asOf+'T14:00:00Z'}),before);
  const future={ticker:'AAA',date:'2026-12-30',open:999,high:1000,low:1,close:2,volume:9999999};
  assert.deepEqual(P.evaluate({...i,rows:[...i.rows,future]}),before);
  assert.deepEqual(P.evaluate({...i,rows:[{...future,volume:NaN},...i.rows]}),before);
});
test('R:R hợp lệ/không hợp lệ và đơn vị giá',()=>{
  assert.equal(P.rewardRisk(100,90,120),2);
  for(const values of [[100,100,120],[100,101,120],[100,90,100],[100,90,80],[100,0,120],[null,90,120],[100,90,NaN],[100,90,Infinity],[100,90,120,'VND','nghìn VND']])assert.equal(P.rewardRisk(...values),null);
});
test('Hiển thị nguồn nhập, công thức, chi phí và escape nguồn dữ liệu',()=>{
  const i=input(fixture([breakout]));i.meta.source='<img src=x onerror=alert(1)>';
  const html=P.render(P.evaluate(i));assert.ok(!html.includes('<img'));assert.match(html,/Chưa tính phí/);assert.match(html,/Người dùng nhập/);assert.match(html,/Giá vào dùng tính R:R/);assert.match(html,/Không phát tín hiệu khi lần cập nhật lỗi/);
});
module.exports={fixture,input,breakout,retest};

test('Chuyển HNX → HOSE: tạm nghỉ đúng 2 phiên, không giả dữ liệu và nối lại khi có nến HOSE',()=>{
 const dates=[];for(let n=Date.parse('2026-08-01');n<=Date.parse('2026-12-28');n+=86400000){const d=new Date(n).toISOString().slice(0,10);if(Q.trading(d))dates.push(d);}
 const rows=dates.filter(d=>!Q.HNX_TRANSFER.pause.includes(d)).map(date=>({ticker:'MBS',exchange:date>='2026-12-28'?'HOSE':'HNX',date,open:99,high:100,low:96,close:99,volume:1000}));
 function run(date,history=rows,meta={}){return P.evaluate({ticker:'MBS',rows:history,asOf:date,now:date+'T09:17:00Z',meta:{asOf:date,snapshotKind:'EOD',isDemo:false,source:'fixture',hnxTransfer2026:['MBS'],...meta}});}
 assert.equal(run('2026-12-23').reason,'');
 for(const day of Q.HNX_TRANSFER.pause){assert.equal(Q.clock(new Date(day+'T09:17:00Z')).expectedSession,day);assert.match(run(day).reason,/Tạm ngừng/);}
 assert.equal(run('2026-12-28').reason,'');
 assert.match(run('2026-12-28',rows.slice(0,-1)).reason,/Chờ dữ liệu HOSE/);
 assert.match(run('2026-12-28',rows.filter(r=>r.date!=='2026-12-22')).reason,/Thiếu phiên liên tục/);
 assert.match(run('2026-12-28',rows,{publicationRun:{status:'FAILED'}}).reason,/Chưa xác minh EOD/);
});
