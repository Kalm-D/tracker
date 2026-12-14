/* Một lần đăng nhập và đồng bộ Watchlist cho bản web DNSE riêng.
   - Trên Pages: mở Backtest ở máy chủ kèm mã chuyển phiên dùng một lần (60 giây), không cần đăng nhập lại.
   - Trên trang của máy chủ: đổi mã đó lấy phiên, rồi mở Backtest.
   - Watchlist: gửi thao tác thêm/bỏ mã lên máy chủ khi máy chủ bật đồng bộ; không lưu token, không gửi dữ liệu DNSE. */
(function(){
  'use strict';
  if(!window.TRACKER_PRIVATE_MARKET_WEB)return;
  const TICKER=/^[A-Z0-9]{3}$/,base=window.TRACKER_PRIVATE_API_BASE||'';
  const waitFor=(test,cb,tries=300)=>{let value;try{value=test();}catch(_){value=null;}if(value)return cb(value);if(tries>0)setTimeout(()=>waitFor(test,cb,tries-1),100);};

  // ---- Mở Backtest bằng một lần đăng nhập ----
  function readHash(){
    const m=/^#backtest(?:-handoff=([a-f0-9]{64}))?(?:&ticker=([A-Z0-9]{3}))?$/.exec(location.hash);
    if(!m||location.hash==='#backtest')return null;
    try{history.replaceState(null,'',location.pathname+location.search);}catch(_){location.hash='';}
    return {code:base?null:m[1]||null,ticker:m[2]||null};
  }
  function note(text){waitFor(()=>document.getElementById('privateMarketLogin'),panel=>{const s=panel.querySelector('[role=status]');if(s)s.textContent=text;});}
  async function redeem(code){
    try{
      const r=await fetch('/api/ai/handoff/redeem',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});
      const s=await r.json().catch(()=>({}));
      if(!r.ok||!s.identity?.id){note((s.error||'Không chuyển được phiên đăng nhập.')+' Đăng nhập Owner ở đầu trang.');return false;}
      waitFor(()=>document.getElementById('privateMarketLogin'),()=>document.dispatchEvent(new CustomEvent('tracker-session',{detail:{id:s.identity.id,username:s.identity.username}})));
      return true;
    }catch(_){note('Không chuyển được phiên đăng nhập. Đăng nhập Owner ở đầu trang.');return false;}
  }
  const pending=base?null:readHash();
  if(pending)(async()=>{
    if(pending.code)await redeem(pending.code);
    waitFor(()=>window.TrackerBacktestAccess,access=>access.open(pending.ticker?{ticker:pending.ticker}:{}));
  })();

  function openRemoteBacktest(ticker){
    const cfg=window.TRACKER_AI_CONFIG;let url;try{url=new URL(cfg.launchUrl,location.href);}catch(_){return false;}
    if(url.protocol!=='https:')return false;
    const tail=TICKER.test(ticker||'')?'&ticker='+ticker:'';
    // Mở tab ngay trong cú bấm để trình duyệt không chặn, rồi mới điền địa chỉ.
    const w=window.open('about:blank','_blank');if(w)try{w.opener=null;}catch(_){}
    const go=hash=>{url.hash=hash;if(w&&!w.closed)w.location.replace(url.href);else window.open(url.href,'_blank','noopener,noreferrer');};
    if(!window.TrackerPrivateApi){go('backtest'+tail);return true;}
    window.TrackerPrivateApi('handoff',{method:'POST'}).then(b=>{if(!/^[a-f0-9]{64}$/.test(b?.code||''))throw Error('mã');go('backtest-handoff='+b.code+tail);}).catch(()=>go('backtest'+tail));
    return true;
  }
  window.TrackerSessionHandoff=Object.freeze({openBacktest:openRemoteBacktest});

  // ---- Đồng bộ Watchlist ----
  let account=null,busy=null,again=false,timer=null,lastPull=0;
  const lastKey=id=>'trackerWatchlistServer.account.'+id;
  function readLast(){try{const v=JSON.parse(localStorage.getItem(lastKey(account))||'null');return Array.isArray(v)?v.filter(t=>TICKER.test(t)):null;}catch(_){return null;}}
  function writeLast(list){try{localStorage.setItem(lastKey(account),JSON.stringify(list));}catch(_){}}
  function showSync(text){waitFor(()=>document.getElementById('privateMarketLogin'),panel=>{let p=panel.querySelector('#trackerWatchlistSync');if(!p){p=document.createElement('p');p.id='trackerWatchlistSync';p.className='v2-sub';p.style.margin='6px 0 0';panel.append(p);}p.textContent=text;});}
  function diff(){const store=window.TrackerWatchlistStore,local=store?store.read():[],last=readLast()||[];return {add:local.filter(t=>!last.includes(t)),remove:last.filter(t=>!local.includes(t))};}
  function sync(){
    if(!account||!window.TrackerWatchlistStore||!window.TrackerPrivateApi)return Promise.resolve();
    if(busy){again=true;return busy;}
    busy=(async()=>{
      try{
        const ops=diff(),changed=ops.add.length||ops.remove.length;
        const r=changed?await window.TrackerPrivateApi('watchlist',{method:'POST',body:JSON.stringify(ops)}):await window.TrackerPrivateApi('watchlist');
        if(!Array.isArray(r?.tickers))throw Error('Máy chủ trả Watchlist sai định dạng.');
        const list=r.tickers.filter(t=>TICKER.test(t));writeLast(list);lastPull=Date.now();
        // Mã đổi trong lúc chờ máy chủ sẽ được gửi ở lượt sau.
        if(!again)window.TrackerWatchlistStore.replace(list);
        showSync('Watchlist đã đồng bộ giữa các thiết bị ('+list.length+' mã).');
      }catch(e){showSync('Chưa đồng bộ được Watchlist: '+(e?.message||'lỗi kết nối')+'. Danh sách trên máy này vẫn giữ nguyên.');}
      finally{busy=null;if(again){again=false;schedule(0);}}
    })();
    return busy;
  }
  function schedule(delay=800){clearTimeout(timer);timer=setTimeout(sync,delay);}
  document.addEventListener('tracker-private-session',e=>{
    const d=e.detail||{};if(!d.watchlistSync||!/^(owner|[a-f0-9-]{36})$/.test(d.id||'')){account=null;return;}
    account=d.id;schedule(0);
  });
  document.addEventListener('tracker-watchlist-change',()=>{if(!account)return;const ops=diff();if(ops.add.length||ops.remove.length)schedule();});
  // Lấy thay đổi từ thiết bị khác khi quay lại trang, tối đa mỗi 30 giây.
  document.addEventListener('visibilitychange',()=>{if(account&&document.visibilityState==='visible'&&Date.now()-lastPull>30000)schedule(0);});
  window.TrackerWatchlistSync=Object.freeze({sync,active:()=>!!account});
})();
