(function(){
'use strict';
const A=window.TrackerAlerts;let database;try{database=window.indexedDB;}catch{}const storage=A.store(database),uid=()=>crypto.randomUUID();
let panel,list,form,message,account,bookAccount=null,readError=false,book={rules:[],events:[]},edit=null,busy=false,dirty=true,lastKey='';
const state=()=>window.TrackerDataBridge?.getState(),who=()=>window.TRACKER_PRIVATE_MARKET_WEB?window.TrackerAlertAccountId:window.TrackerAccountId;
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
function tell(text){if(message)message.textContent=text;}
function button(text,action){const b=node('button',text,'t140-btn');b.type='button';b.onclick=action;return b;}
function sample(ticker){return state()?.series?.get(ticker)?.at(-1)||state()?.fullSeries?.get(ticker)?.at(-1);}
async function mutate(fn){const id=who();try{const next=await storage.change(id,b=>{if(who()!==id)throw Error('Tài khoản đã đổi; thao tác bị hủy.');return fn(b);});if(who()!==id)return;book=next;bookAccount=id;readError=false;tell('Đã lưu trên trình duyệt này.');draw();dirty=true;return true;}catch(e){tell('Chưa lưu: '+e.message);return false;}}
const thresholdLabel=r=>({close_gte:'Đóng ≥ ',close_lte:'Đóng ≤ ',range:'Biên độ chứa '})[r.type]+r.threshold.toLocaleString('vi-VN',{maximumSignificantDigits:16});
function ruleStatus(r,tickerGate){
 return r.paused?{text:'Tạm dừng',tone:'paused'}:tickerGate?{text:'Không kiểm tra',tone:'blocked',reason:tickerGate}:r.matched?{text:'Đã đạt',tone:'met'}:{text:'Đang theo dõi',tone:'watch'};
}
function refreshRows(){
 const id=who(), enabled=A.identity(id), own=id===bookAccount, groups=new Map();
 if(enabled&&own)for(const r of book.rules){if(!groups.has(r.ticker))groups.set(r.ticker,[]);groups.get(r.ticker).push(r);}
 for(const row of document.querySelectorAll('#t140-watchlist [data-watch-row]')){
  const ticker=row.dataset.watchRow, rules=groups.get(ticker)||[], active=rules.filter(r=>!r.paused);
  const gate=active.length?A.gate(state()?.dataMeta,sample(ticker)):null;
  const selected=active.find(r=>r.matched)||active[0]||rules[0], more=rules.length-1;
  const summary=selected?ruleStatus(selected,gate):{text:!enabled?'Đăng nhập để dùng cảnh báo':!own?(readError&&id===account?'Không đọc được cảnh báo':'Đang đọc cảnh báo…'):'Chưa có cảnh báo',tone:'none'};
  const target=row.querySelector('[data-wa-summary]'), expanded=row.querySelector('[data-wa-rules]');
  const fingerprint=JSON.stringify([summary,rules.map(r=>[r.type,r.threshold,r.paused,r.matched]),gate]);
  if(target.dataset.content===fingerprint)continue;
  target.dataset.content=fingerprint;
  const badge=node('span',summary.text,'wa-status wa-'+summary.tone);
  if(summary.reason)badge.title=summary.reason;
  target.replaceChildren(badge);
  if(selected)target.append(node('small',thresholdLabel(selected)+(more?' · +'+more:'')));
  if(!rules.length){expanded.replaceChildren();continue;}
  const detail=node('ul',null,'wa-inline-rules');
  for(const r of rules){const status=ruleStatus(r,gate), item=node('li',thresholdLabel(r)+' · '+status.text);if(status.reason)item.append(node('small',status.reason));detail.append(item);}
  expanded.replaceChildren(node('h3','Điều kiện cảnh báo cuối ngày'),detail);
 }
}
function creationSession(ticker){const s=state(),bar=sample(ticker);return A.gate(s?.dataMeta,bar)?null:bar.date;}
window.TrackerWatchlistAlerts=Object.freeze({refreshRows,async saveFromPlan({ticker,type,threshold,session}){
 mount();
 const id=who(),c=A.config({ticker,type,threshold,paused:false}),meta=state()?.dataMeta,bar=sample(ticker);
 if(!A.identity(id))throw Error('Đăng nhập để lưu cảnh báo riêng theo tài khoản.');
 if(!state()?.watchlist?.has(ticker))throw Error('Hãy thêm mã vào Watchlist trước khi lưu cảnh báo.');
 if(bar?.date!==session||A.gate(meta,bar))throw Error('Phiên đã đổi hoặc chưa có dữ liệu EOD xác thực.');
 const next=await storage.change(id,b=>{
  if(who()!==id||!state()?.watchlist?.has(ticker)||sample(ticker)?.date!==session||A.gate(state()?.dataMeta,sample(ticker)))throw Error('Tài khoản hoặc dữ liệu đã đổi, hãy thử lại.');
  if(b.rules.some(r=>A.signature(r)===A.signature(c)))throw Error('Điều kiện này đã có trong Watchlist.');
  A.merge(b,[c],uid);b.rules.at(-1).createdSession=session;return b;
 });
 if(who()!==id)throw Error('Tài khoản đã đổi.');
 book=next;bookAccount=id;readError=false;dirty=true;draw();tick();
}});
function reset(){edit=null;form.reset();form.querySelector('[type=submit]').textContent='Lưu điều kiện';}
function draw(){
 refreshRows();if(!list)return;list.replaceChildren();
 if(!A.identity(who())){list.append(node('p','Đăng nhập để dùng cảnh báo riêng theo tài khoản. Watchlist cũ không được nhập tự động.'));return;}
 for(const r of book.rules){const card=node('article',null,'wa-rule'),reason=r.paused?'Tạm dừng':!state()?.watchlist?.has(r.ticker)?'Không kiểm tra: mã không còn trong Watchlist.':A.gate(state()?.dataMeta,sample(r.ticker));card.append(node('h3',r.ticker+' · '+A.TYPES[r.type]+' '+r.threshold));card.append(node('strong',reason||(r.matched?'Đã đạt':'Đang theo dõi')));if(r.session)card.append(node('p','Phiên kiểm tra gần nhất: '+r.session));
 card.append(button('Sửa',()=>{edit=r.id;form.elements.ticker.value=r.ticker;form.elements.type.value=r.type;form.elements.threshold.value=r.threshold;form.querySelector('[type=submit]').textContent='Lưu thay đổi';form.scrollIntoView({block:'nearest'});form.elements.threshold.focus({preventScroll:true});}),button(r.paused?'Tiếp tục':'Tạm dừng',()=>mutate(b=>{const x=b.rules.find(x=>x.id===r.id);if(x){x.paused=!x.paused;if(!x.paused){x.revision++;x.matched=null;x.session=null;x.createdSession=null;}}return b;})),button('Xóa',()=>mutate(b=>{b.rules=b.rules.filter(x=>x.id!==r.id);return b;})));list.append(card);}
 if(!book.rules.length)list.append(node('p','Chưa có điều kiện cảnh báo.'));
 const history=node('details'),summary=node('summary','Lịch sử ghi nhận ('+book.events.length+')');history.append(summary);
 for(const e of [...book.events].reverse()){history.append(node('p',e.ticker+' · '+e.session+' · '+A.TYPES[e.type]+' '+e.threshold+' · '+(e.kind==='initial'?'Đã thỏa ngay khi tạo / sửa':e.kind==='first_check'?'Đã thỏa ở lần kiểm tra đầu tiên của lượt theo dõi (không khẳng định vừa đạt)':'Vừa đạt sau khi theo dõi')+' · Đóng cửa '+e.close+'; thấp '+e.low+'; cao '+e.high));}list.append(history);
}
function mount(){
 const host=document.getElementById('t140-watchlist');if(!host||panel?.isConnected)return;
 panel=node('details',null,'t140-card wa-panel');panel.id='watchlistEodAlerts';panel.append(node('summary','Quản lý cảnh báo cuối ngày','wa-panel-heading'));
 panel.append(node('p','Chỉ kiểm tra khi Tracker đang mở và có dịp kiểm tra dữ liệu. Không phải giá thời gian thực; không báo khi đóng web. Biên độ chứa mức giá không khẳng định đã có giao dịch ở mức đó.'));
 panel.append(node('p','Báo một lần khi từ chưa đạt sang đạt. Kích hoạt lại sau một phiên hợp lệ chưa đạt. Sửa hoặc tiếp tục tạo lượt theo dõi mới; phiên đầu đã đạt được ghi riêng. Lưu theo tài khoản trên trình duyệt này, chưa đồng bộ thiết bị.'));
 message=node('p',null);message.setAttribute('role','status');panel.append(message);
 form=node('form',null,'wa-form');
 for(const [name,label,options]of [['ticker','Mã trong Watchlist',[]],['type','Điều kiện',Object.entries(A.TYPES)],['threshold','Ngưỡng (cùng đơn vị giá đang hiển thị)',null]]){const l=node('label',label),input=node(options?'select':'input');input.name=name;input.required=true;if(options){for(const [value,text]of options){const o=node('option',text);o.value=value;input.append(o);}}else{input.type='number';input.min='0.00000001';input.step='any';}l.append(input);form.append(l);}
 const save=node('button','Lưu điều kiện','t140-btn');save.type='submit';form.append(save,button('Hủy sửa',reset));form.onsubmit=e=>{e.preventDefault();const target=edit;let c;try{c=A.config({ticker:form.elements.ticker.value,type:form.elements.type.value,threshold:Number(form.elements.threshold.value),paused:false});}catch(err){tell(err.message);return;}mutate(b=>{if(!state()?.watchlist?.has(c.ticker))throw Error('Mã không nằm trong Watchlist của tài khoản hiện tại.');if(b.rules.some(r=>r.id!==target&&A.signature(r)===A.signature(c)))throw Error('Điều kiện này đã có.');if(target){const r=b.rules.find(r=>r.id===target);if(!r)throw Error('Điều kiện đã bị xóa ở tab khác.');Object.assign(r,c,{revision:r.revision+1,matched:null,session:null,createdSession:creationSession(c.ticker)});}else {A.merge(b,[c],uid);b.rules.at(-1).createdSession=creationSession(c.ticker);}return b;}).then(ok=>{if(ok)reset();});};panel.append(form);
 const actions=node('div',null,'wa-actions');actions.append(button('Kiểm tra dữ liệu hiện có',()=>{dirty=true;tick();}),button('Xuất cấu hình cảnh báo',async()=>{const id=who();try{const current=await storage.change(id);if(id!==who())return;const url=URL.createObjectURL(new Blob([JSON.stringify(A.backup(current),null,2)],{type:'application/json'})),a=node('a');a.href=url;a.download='Tracker_alerts_v1.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){tell('Không xuất được: '+e.message);}}));
 const label=node('label','Nhập cấu hình cảnh báo'),file=node('input');file.type='file';file.accept='application/json';file.onchange=async()=>{const id=who(),f=file.files[0];try{if(!f)return;if(f.size>1024*1024)throw Error('Tệp vượt 1 MB.');const configs=A.parseBackup(JSON.parse(await f.text()));if(id!==who())throw Error('Tài khoản đã đổi; nhập bị hủy.');await mutate(b=>A.merge(b,configs,uid));}catch(e){tell('Không nhập được: '+e.message);}file.value='';};label.append(file);actions.append(label);panel.append(actions,node('p','Sao lưu cảnh báo riêng bằng nút trên, cùng lúc với Backup JSON trong Settings. Tệp chỉ chứa cấu hình; không chứa tài khoản, khóa, giá DNSE hay lịch sử đạt. Nhập vào tài khoản hiện tại, bỏ qua điều kiện đã có, không thay Watchlist. Điều kiện nhập mới bắt đầu lượt theo dõi mới.'));
 list=node('div');panel.append(list);host.append(panel);lastKey='';dirty=true;draw();
}
async function tick(){
 mount();if(!panel)return;
 const id=who();if(id!==account){account=id;bookAccount=null;readError=false;book={rules:[],events:[]};edit=null;lastKey='';tell('');draw();dirty=true;}
 const s=state(),tickers=[...(s?.watchlist||[])],key=JSON.stringify([id,tickers,s?.dataMeta]);
 if(key!==lastKey){lastKey=key;const selected=form.elements.ticker.value;form.elements.ticker.replaceChildren(...tickers.map(t=>{const o=node('option',t);o.value=t;return o;}));if(tickers.includes(selected))form.elements.ticker.value=selected;dirty=true;}
 if(busy||!A.identity(id)||!dirty)return;busy=true;dirty=false;
 try{const next=await storage.change(id,b=>{if(who()!==id)return b;for(let i=0;i<b.rules.length;i++){const r=b.rules[i];if(!s?.watchlist?.has(r.ticker))continue;const result=A.evaluate(r,s.dataMeta,sample(r.ticker));b.rules[i]=result.rule;if(result.event&&!b.events.some(e=>e.id===result.event.id))b.events.push(result.event);}return b;});if(id===who()){book=next;bookAccount=id;readError=false;draw();}}
 catch(e){if(id===who()){readError=true;refreshRows();tell('Không thể lưu / kiểm tra cảnh báo: '+e.message);}}finally{busy=false;}
}
window.addEventListener('tracker-data-status',()=>{refreshRows();dirty=true;tick();});window.addEventListener('shared-market-data-ready',()=>{dirty=true;tick();});document.addEventListener('tracker-session',()=>{dirty=true;setTimeout(tick,0);});document.addEventListener('visibilitychange',()=>{dirty=true;tick();});
setInterval(()=>{dirty=true;tick();},60000);setInterval(tick,1500);tick();
})();
