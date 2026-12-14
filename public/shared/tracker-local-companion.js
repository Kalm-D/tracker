(function(){
  'use strict';
  const official=location.origin==='https://kalm-d.github.io'&&/^\/tracker\/(?:index\.html)?$/.test(location.pathname);
  if(!official||location.hash!=='#dnse-local'||!window.opener)return;
  const local='http://127.0.0.1:18751';
  const pilotBase=Object.freeze({FPT:'HOSE',MSR:'UPCOM',MBS:'HNX'});
  // Mã HNX trong bộ thử chuyển sang HOSE từ phiên 28/12/2026.
  const vnDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'});
  function pilotNow(time=Date.now()){
    const moved=vnDay.format(time)>=(window.TrackerDataQuality?.HNX_TRANSFER?.resume||'2026-12-28');
    return Object.freeze(Object.fromEntries(Object.entries(pilotBase).map(([s,e])=>[s,moved&&e==='HNX'?'HOSE':e])));
  }
  let token='',connected=false,notice,cells=new Map(),wide=false,roster=new Map(),quoteBook=null,market=null,boardRows=null,boardSummary=null,query=null,venue=null,page=0,prev,next;
  const app=()=>window.TrackerMarketDataService;
  const fmt=new Intl.NumberFormat('vi-VN');
  const clock=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const elem=(tag,txt)=>{const el=document.createElement(tag);if(txt)el.textContent=txt;return el;};
  function read(kind,fields,opts={}){
    if(!token||!['status','quotes','bars','universe','book'].includes(kind))throw Error('Chưa ghép nối DNSE trên máy.');
    const url=new URL('/official/v1/'+kind,local);
    for(const [k,v] of Object.entries(fields))url.searchParams.set(k,v);
    return fetch(url,{...opts,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',mode:'cors',
      targetAddressSpace:'loopback',headers:{...opts.headers,'X-Tracker-Local':token}});
  }
  function refreshBoard(quotes,info){
    const marketTab=document.getElementById('t140-v2dashboard');if(!marketTab)return;
    if(!market){
      market=elem('section');market.className='v2-card tracker-wide-market';
      const heading=elem('h2','Bảng giá DNSE · HOSE / HNX / UPCoM');
      boardSummary=elem('p');boardSummary.setAttribute('role','status');
      const controls=elem('div');controls.className='tracker-local-companion-actions';
      query=elem('input');query.type='search';query.placeholder='Tìm mã…';query.setAttribute('aria-label','Tìm mã trên bảng giá');
      venue=elem('select');venue.setAttribute('aria-label','Sàn');
      for(const [v,label] of [['','Tất cả sàn'],['HOSE','HOSE'],['HNX','HNX'],['UPCOM','UPCoM']]){const o=elem('option',label);o.value=v;venue.append(o);}
      prev=elem('button','Trang trước');next=elem('button','Trang sau');
      for(const b of [prev,next]){b.type='button';b.className='btn small';}
      const navigate=()=>refreshBoard(lastPaint,lastInfo);
      prev.onclick=()=>{page--;navigate();};next.onclick=()=>{page++;navigate();};
      query.oninput=venue.onchange=()=>{page=0;navigate();};controls.append(query,venue,prev,next);
      const table=elem('table');table.className='tracker-wide-book';const head=table.createTHead().insertRow();
      for(const label of ['Mã','Sàn','Giá khớp','KL lô chẵn','Giờ khớp']){const th=elem('th',label);th.scope='col';head.append(th);}
      boardRows=table.createTBody();market.append(heading,boardSummary,controls,table);
    }
    if(!market.isConnected){const h=marketTab.querySelector('.compact-market-head');if(h)h.after(market);else market.prepend();}
    market.hidden=!connected||!wide;
    if(market.hidden||!market.getClientRects().length)return;
    const q=String(query.value).trim().toUpperCase(),e=venue.value;
    const group=[...roster.values()].filter(x=>(!e||e===x.exchange)&&(!q||x.symbol.includes(q)));
    const count=quotes.size-Number(quotes.has('INDEX:VNINDEX')),n=40,pages=Math.max(1,Math.ceil(group.length/n));
    page=Math.min(Math.max(0,page),pages-1);prev.disabled=page===0;next.disabled=page+1===pages;
    const label=count+'/'+roster.size+' mã có giá khớp trong phiên · Trang '+(page+1)+'/'+pages;
    if(boardSummary.textContent!==label)boardSummary.textContent=label;
    boardRows.replaceChildren(...group.slice(page*n,page*n+n).map(({symbol,exchange})=>{
      const quote=quotes.get(exchange+':'+symbol),r=elem('tr');
      const first=elem('td'),btn=elem('button',symbol);btn.type='button';btn.className='btn small';
      btn.onclick=()=>app()?.open({symbol,exchange,opener:btn});first.append(btn);
      r.append(first,elem('td',exchange),elem('td',quote?fmt.format(quote.price)+' đ':'—'),elem('td',quote?fmt.format(quote.volume):'—'),
        elem('td',quote?clock.format(quote.time*1000):'Chưa có giá khớp'));
      return r;
    }));
  }
  let lastPaint=new Map(),lastInfo=null;
  const hook=Object.freeze({ready:()=>connected,wide:()=>wide,get pilot(){return pilotNow();},pilotNow,read,exchange:s=>roster.get(s)?.exchange,
  async all(signal){
    const core=window.TrackerMarketLiveCore,today=core.day(Date.now());
    const request=(kind,max)=>core.requestJSON((_u,o)=>read(kind,{},o),'local',{signal,max});
    if(!quoteBook||quoteBook.day!==today){
      const d=await request('universe',320000);
      if(d.schema!=='tracker-dnse-directory/1'||!Array.isArray(d.symbols)||d.symbols.length>4000)throw Error('Danh mục DNSE không hợp lệ.');
      const m=new Map();
      for(const row of d.symbols){
        if(!core.id(row.exchange,row.symbol)||row.exchange==='INDEX'||m.has(row.symbol))throw Error('Danh mục DNSE không hợp lệ.');
        m.set(row.symbol,{symbol:row.symbol,exchange:row.exchange});
      }
      if(!m.size||d.day!==today)throw Error('Đang chờ danh mục DNSE của phiên hôm nay.');
      roster=m;quoteBook=d;
    }
    const b=await request('book',900000);
    if(b.schema!=='tracker-dnse-book/1'||b.day!==today||b.expected!==roster.size||!Number.isSafeInteger(b.requested)||b.requested<0||b.requested>b.expected||!Number.isSafeInteger(b.active)||!Number.isSafeInteger(b.streams)||b.active<0||b.active>b.streams||b.streams>10)throw Error('Số liệu độ phủ DNSE chưa khớp danh mục.');
    const ids=new Set(['INDEX:VNINDEX',...[...roster.values()].map(({exchange,symbol})=>core.id(exchange,symbol))]);
    lastInfo=b;
    return core.parseQuotes(b,ids);
  },paint:(quotes,detail)=>{
    if(!notice||!connected)return;
    if(wide){
      lastPaint=quotes;
      const x=lastInfo;
      const n=quotes.size-Number(quotes.has('INDEX:VNINDEX'));
      notice.textContent=x?('Giá trong phiên '+n+'/'+x.expected+' mã · '+x.active+'/'+x.streams+' luồng'+
        (x.requested<x.expected?' · '+(x.expected-x.requested)+' mã vượt giới hạn':'')+
        (detail&&detail!=='Giá khớp lô chẵn G1 · cập nhật trong phiên'?' · '+detail:'')):detail||'Đang chờ danh mục cổ phiếu DNSE.';
      refreshBoard(quotes,x);return;
    }
    notice.textContent=detail||'Đã kết nối DNSE trên máy này';
    for(const [symbol,exchange] of Object.entries(pilotNow())){
      const q=quotes.get(exchange+':'+symbol);
      cells.get(symbol).textContent=q?fmt.format(q.price)+' đ · KL '+fmt.format(q.volume)+' · '+clock.format(q.time*1000)+(Date.now()-q.time*1000>120000?' · giá cũ':''):'Chưa có giá khớp';
    }
  }});
  window.TrackerLocalCompanion=hook;
  function mount(){
    const host=document.getElementById('trackerLiveStatus');
    if(!host)return;
    const panel=elem('section');panel.className='tracker-local-companion';
    const bar=elem('div');bar.className='tracker-local-companion-actions';
    const title=elem('strong','DNSE trên máy này'),connect=elem('button','Kết nối DNSE'),off=elem('button','Ngắt kết nối');
    connect.type=off.type='button';connect.className=off.className='btn small';off.hidden=true;connect.disabled=!token;
    notice=elem('span','Đang ghép nối với bộ DNSE trên Windows…');notice.setAttribute('role','status');
    bar.append(title,connect,off,notice);panel.append(bar);
    const row=elem('div');row.className='tracker-local-companion-grid';row.hidden=true;
    for(const [symbol,exchange] of Object.entries(pilotNow())){
      const card=elem('div'),b=elem('button',symbol+' · Biểu đồ'),q=elem('span','Chưa có giá khớp');
      b.type='button';b.className='btn small';
      b.onclick=()=>app()?.open({symbol,exchange:pilotNow()[symbol]||exchange,opener:b});cells.set(symbol,q);card.append(b,q);row.append(card);
    }
    panel.append(row);host.after(panel);
    function controls(){connect.disabled=!token||connected;off.hidden=!connected;row.hidden=!connected||wide;if(market)market.hidden=!connected||!wide;}
    function notify(){window.dispatchEvent(new Event('tracker-local-companion'));controls();}
    const fromLocal=e=>{
      if(e.origin!==local||e.source!==window.opener||e.data?.type!=='tracker-dnse-pair-v1'||typeof e.data.token!=='string'||!/^[a-f0-9]{64}$/.test(e.data.token)||token)return;
      token=e.data.token;notice.textContent='Bấm Kết nối DNSE, rồi chọn Cho phép nếu Chrome hỏi.';controls();
    };
    window.addEventListener('message',fromLocal);
    try{window.opener.postMessage({type:'tracker-dnse-ready-v1'},local);}catch{}
    let aborted=false;
    off.onclick=()=>{aborted=true;token='';connected=false;roster.clear();quoteBook=null;lastPaint=new Map();lastInfo=null;notice.textContent='Đã ngắt. Mở lại web từ cửa sổ DNSE để ghép nối.';notify();};
    connect.onclick=async()=>{
      connect.disabled=true;notice.textContent='Đang kiểm tra kết nối trên máy này…';
      const stop=new AbortController();
      // Let the browser permission prompt stay open long enough to answer.
      const timeout=setTimeout(()=>stop.abort(),60000);
      try{
        const response=await read('status',{}, {signal:stop.signal,cache:'no-store'});
        if(!response.ok||!/^application\/json/i.test(response.headers.get('Content-Type')||''))throw Error();
        const body=await response.json();if(typeof body.status!=='string'||aborted)throw Error();
        wide=body.protocol==='tracker-dnse-wide/1';connected=true;notice.textContent='Đã kết nối với bộ DNSE. Đang chờ giá trong phiên.';notify();
      }catch{
        notice.textContent='Chưa kết nối được. Giữ bộ DNSE mở, kiểm tra quyền truy cập cục bộ của trang rồi thử lại.';
      }finally{clearTimeout(timeout);controls();}
    };
    setTimeout(()=>{if(!token&&!aborted)notice.textContent='Chưa nhận ghép nối. Mở lại web từ bộ DNSE trên Windows.';},5000);
  }
  // MarketDataService creates the status element in its own DOMContentLoaded handler.
  document.addEventListener('DOMContentLoaded',()=>queueMicrotask(mount),{once:true});
})();

