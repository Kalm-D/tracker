(function(){
  'use strict';
  const official=location.origin==='https://kalm-d.github.io'&&/^\/tracker\/(?:index\.html)?$/.test(location.pathname);
  if(!official||location.hash!=='#dnse-local'||!window.opener)return;
  const local='http://127.0.0.1:18751';
  const pilot=Object.freeze({FPT:'HOSE',MSR:'UPCOM',MBS:'HNX'});
  let token='',connected=false,notice,cells=new Map();
  const app=()=>window.TrackerMarketDataService;
  const fmt=new Intl.NumberFormat('vi-VN');
  const clock=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const elem=(tag,txt)=>{const el=document.createElement(tag);if(txt)el.textContent=txt;return el;};
  function read(kind,fields,opts={}){
    if(!token||!['status','quotes','bars'].includes(kind))throw Error('Chưa ghép nối DNSE trên máy.');
    const url=new URL('/official/v1/'+kind,local);
    for(const [k,v] of Object.entries(fields))url.searchParams.set(k,v);
    return fetch(url,{...opts,credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',mode:'cors',
      targetAddressSpace:'loopback',headers:{...opts.headers,'X-Tracker-Local':token}});
  }
  const hook=Object.freeze({ready:()=>connected,pilot,read,paint:(quotes,detail)=>{
    if(!notice||!connected)return;
    notice.textContent=detail||'Đã kết nối DNSE trên máy này';
    for(const [symbol,exchange] of Object.entries(pilot)){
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
    for(const [symbol,exchange] of Object.entries(pilot)){
      const card=elem('div'),b=elem('button',symbol+' · Biểu đồ'),q=elem('span','Chưa có giá khớp');
      b.type='button';b.className='btn small';
      b.onclick=()=>app()?.open({symbol,exchange,opener:b});cells.set(symbol,q);card.append(b,q);row.append(card);
    }
    panel.append(row);host.after(panel);
    function controls(){connect.disabled=!token||connected;off.hidden=!connected;row.hidden=!connected;}
    function notify(){window.dispatchEvent(new Event('tracker-local-companion'));controls();}
    const fromLocal=e=>{
      if(e.origin!==local||e.source!==window.opener||e.data?.type!=='tracker-dnse-pair-v1'||typeof e.data.token!=='string'||!/^[a-f0-9]{64}$/.test(e.data.token)||token)return;
      token=e.data.token;notice.textContent='Bấm Kết nối DNSE, rồi chọn Cho phép nếu Chrome hỏi.';controls();
    };
    window.addEventListener('message',fromLocal);
    try{window.opener.postMessage({type:'tracker-dnse-ready-v1'},local);}catch{}
    let aborted=false;
    off.onclick=()=>{aborted=true;token='';connected=false;notice.textContent='Đã ngắt. Mở lại web từ cửa sổ DNSE để ghép nối.';notify();};
    connect.onclick=async()=>{
      connect.disabled=true;notice.textContent='Đang kiểm tra kết nối trên máy này…';
      const stop=new AbortController();
      // Let the browser permission prompt stay open long enough to answer.
      const timeout=setTimeout(()=>stop.abort(),60000);
      try{
        const response=await read('status',{}, {signal:stop.signal,cache:'no-store'});
        if(!response.ok||!/^application\/json/i.test(response.headers.get('Content-Type')||''))throw Error();
        const body=await response.json();if(typeof body.status!=='string'||aborted)throw Error();
        connected=true;notice.textContent='Đã kết nối với bộ DNSE. Đang chờ giá trong phiên.';notify();
      }catch{
        notice.textContent='Chưa kết nối được. Giữ bộ DNSE mở, kiểm tra quyền truy cập cục bộ của trang rồi thử lại.';
      }finally{clearTimeout(timeout);controls();}
    };
    setTimeout(()=>{if(!token&&!aborted)notice.textContent='Chưa nhận ghép nối. Mở lại web từ bộ DNSE trên Windows.';},5000);
  }
  // MarketDataService creates the status element in its own DOMContentLoaded handler.
  document.addEventListener('DOMContentLoaded',()=>queueMicrotask(mount),{once:true});
})();

