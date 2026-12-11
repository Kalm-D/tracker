(function(){
 'use strict';
 if(window.TRACKER_DNSE_LOCAL!==true||location.hostname!=='127.0.0.1')return;
 const Core=window.TrackerMarketLiveCore, pairs={};
 const nf=new Intl.NumberFormat('vi-VN'), snapshots=new Map();
 const host=document.createElement('section');
 host.className='tracker-dnse-local';host.setAttribute('aria-label','Giá DNSE trong phiên');
 const top=document.createElement('div');top.className='dnse-local-top';
 const title=document.createElement('strong');title.textContent='DNSE · Giá trong phiên';
 const status=document.createElement('span');status.textContent='Đang chờ dữ liệu từ DNSE…';
 const officialOrigin='https://kalm-d.github.io';
 const official=document.createElement('button');official.type='button';official.className='btn small';official.textContent='Mở Tracker chính thức';
 let officialTab;
 official.onclick=()=>{officialTab=window.open(officialOrigin+'/tracker/#dnse-local','_blank');if(!officialTab)status.textContent='Cho phép mở cửa sổ mới để tiếp tục.';};
 window.addEventListener('message',e=>{
  if(!officialTab||e.source!==officialTab||e.origin!==officialOrigin||e.data?.type!=='tracker-dnse-ready-v1')return;
  officialTab.postMessage({type:'tracker-dnse-pair-v1',token:window.TRACKER_DNSE_LOCAL_TOKEN},officialOrigin);
 });
 top.append(title,official,status);host.append(top);
 const grid=document.createElement('div');grid.className='dnse-local-grid';host.append(grid);
 const cells=new Map();
 for(const [symbol,exchange] of Object.entries(pairs)){
  const card=document.createElement('div'),button=document.createElement('button'),q=document.createElement('span');
  button.type='button';button.className='btn small';button.textContent=symbol+' · Biểu đồ';
  button.dataset.localDnse=symbol;
  button.onclick=()=>{if(!window.TrackerMarketDataService.open({symbol,exchange,opener:button}))status.textContent='Tắt chế độ demo để xem biểu đồ DNSE.';};
  q.textContent='Chưa có giá khớp';card.append(button,q);cells.set(symbol,q);grid.append(card);
 }
 const footer=document.createElement('small');footer.textContent='Giữ cửa sổ lệnh mở, rồi bấm Mở Tracker chính thức để xem Bảng giá toàn thị trường. Khóa chỉ nằm trên máy này.';host.append(footer);
 document.body.prepend(host);
 const keys=new Set(Object.entries(pairs).map(([s,e])=>e+':'+s));
 const read=(u,o)=>fetch(u,{...o,headers:{...o.headers,'X-Tracker-Local':window.TRACKER_DNSE_LOCAL_TOKEN}});
 let busy=false, ctl;
 async function update(){
  if(busy||document.hidden)return;
  let prefs;try{prefs=JSON.parse(localStorage.getItem('tracker_market_live_preferences_v1'));}catch{}
  if(prefs?.enabled===false){status.textContent='Tự động cập nhật đã tắt';return;}
  if(window.TrackerDataBridge?.getState()?.dataMeta?.isDemo){status.textContent='Đang dùng demo; dữ liệu bên dưới không tự cập nhật.';snapshots.clear();for(const n of cells.values())n.textContent='Tạm dừng';return;}
  busy=true;ctl=new AbortController();
  const opts={signal:ctl.signal,timeout:3000},since=new Date(),today=Core.day(since),inSession=[...keys].some(k=>Core.session(since,k.split(':')[0]).open);
  try{
   if(inSession){
    const payload=await Core.requestJSON(read,Core.route(location.origin,'book',{}),opts);
    if(payload.schema==='tracker-dnse-book/1')status.textContent='DNSE: '+payload.quotes.filter(q=>q.exchange!=='INDEX').length+'/'+payload.expected+' mã có giá trong phiên · '+payload.active+'/'+payload.streams+' luồng';
   }
   const out=await Core.requestJSON(read,Core.route(location.origin,'status',{}),opts);
   if(!inSession||!status.textContent.startsWith('DNSE:')||!out.protocol)status.textContent=out.status+(inSession?' · tự cập nhật':'');
  }catch{if(!ctl.signal.aborted)status.textContent='Mất kết nối cục bộ; đang giữ giá hợp lệ gần nhất.';}
  finally{busy=false;}
  for(const [symbol,node] of cells){
   const q=snapshots.get(symbol);
   if(!q||Core.day(q.time*1000)!==today){node.textContent='Chưa có giá khớp';continue;}
   const delayed=Date.now()-q.time*1000>120000;
   node.textContent=nf.format(q.price)+' đ · KL '+nf.format(q.volume)+' · '+Core.hour(q.time*1000)+(delayed?' · giá cũ':'');
  }
 }
 document.addEventListener('visibilitychange',()=>document.hidden?ctl?.abort():void update());
 void update();setInterval(update,25000);
})();
