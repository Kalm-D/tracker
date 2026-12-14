(async function(){
  'use strict';if(!window.TRACKER_PRIVATE_MARKET_WEB)return;
  document.getElementById('inforStatus').textContent='Đăng nhập Owner ở đầu trang để xem dữ liệu DNSE và phiên cuối ngày.';
  const panel=document.createElement('section');panel.id='privateMarketLogin';panel.className='panel';panel.style.cssText='margin:12px 0;padding:14px';
  panel.innerHTML='<strong>Tracker · Dữ liệu DNSE cá nhân</strong><p role="status" aria-live="polite">Đang kiểm tra phiên đăng nhập…</p><form hidden><label>Mật khẩu Tracker <input type="password" autocomplete="current-password" required maxlength="256" style="font-size:16px;max-width:100%"></label><button class="btn primary" style="min-height:44px">Đăng nhập Owner</button><details style="margin-top:8px"><summary>Quên mật khẩu?</summary><p style="margin:6px 0 0">Mật khẩu Owner chỉ đổi được ở máy chủ Tracker, không đổi qua trang này. Làm theo mục “Đổi mật khẩu Owner” trong hướng dẫn cài đặt máy chủ.</p></details></form><button type="button" class="btn" hidden style="min-height:44px">Đăng xuất</button>';
  (document.getElementById('trackerDataStatus')||document.querySelector('.app>.grid')).before(panel);
  const status=panel.querySelector('[role=status]'),form=panel.querySelector('form'),password=form.querySelector('input'),logout=panel.querySelector('button[type=button]');let csrf='',token='',loaded=false;window.TrackerAlertAccountId=null;window.TrackerDNSELiveFetch=null;
  const enhanced=window.TRACKER_UI_ENHANCEMENTS===true;
  function phase(name){if(enhanced){panel.dataset.previewAuth=name;window.dispatchEvent(new CustomEvent('tracker-preview-auth'));}}
  phase('checking');
  const base=window.TRACKER_PRIVATE_API_BASE||'',prefix=new URL(base+'/api/ai/',location.href).href;
  // Token phiên chỉ ở RAM; không dùng cookie bên thứ ba trên Safari, không lưu khóa DNSE.
  window.TrackerPrivateFetch=(url,options={})=>{const target=new URL(url,location.href);if(!target.href.startsWith(prefix))throw Error('Không gửi phiên sang máy chủ khác.');return fetch(target.href,{...options,credentials:base?'omit':'same-origin',redirect:'error',headers:{...options.headers,...(token?{Authorization:'Bearer '+token}:{})}}).then(r=>{if(loaded&&r.status===401){window.TrackerAlertAccountId=null;window.TrackerDNSELiveFetch=null;token='';csrf='';location.reload();}return r;});};
  async function api(route,options={}){
    const controller=enhanced?new AbortController():null;
    const timeout=controller&&setTimeout(()=>controller.abort(),route==='login'?65000:12000);
    try{
      const r=await window.TrackerPrivateFetch(prefix+route,{cache:'no-store',...options,...(controller?{signal:controller.signal}:{}),headers:{'Content-Type':'application/json',...(csrf?{'X-Tracker-CSRF':csrf}:{}),...options.headers}});
      if(enhanced&&r.status===401&&route==='session')throw Object.assign(Error('Chưa đăng nhập.'),{status:401});
      const b=await r.json();if(!r.ok)throw Object.assign(Error(b.error||'Chưa đăng nhập.'),{status:r.status});return b;
    }catch(error){
      if(controller?.signal.aborted)throw Error('Hết thời gian chờ kết nối đăng nhập. Bạn có thể thử lại hoặc chọn CSV.');
      throw error;
    }finally{if(controller)clearTimeout(timeout);}
  }
  // Chỉ mở hai đường cho phần đồng bộ tài khoản; không lộ token hay CSRF ra ngoài.
  window.TrackerPrivateApi=(route,options={})=>['handoff','watchlist'].includes(route)?api(route,options):Promise.reject(Error('Đường dẫn không được phép.'));
  function accept(s){csrf=s.csrf;if(s.token)token=s.token;const infor=document.getElementById('t140-infor'),returnFocus=enhanced&&form.contains(document.activeElement);
    if(!enhanced)infor.append(panel);
    document.getElementById('inforStatus').hidden=true;
    if(s.role!=='owner'){window.TrackerAlertAccountId=null;window.TrackerDNSELiveFetch=null;status.textContent='Dữ liệu DNSE này chỉ dành cho chủ tài khoản nguồn.';form.hidden=true;logout.hidden=false;if(returnFocus)logout.focus();phase('forbidden');return;}
    window.TrackerAlertAccountId=s.identity?.id||'owner';
    window.TrackerDNSELiveFetch=s.dnseLive===true?(kind,params,options)=>{
      if(!['bars','quotes'].includes(kind))throw Error('Đường dẫn DNSE không hợp lệ.');
      const u=new URL(prefix+'market/intraday/'+kind);
      u.search=new URLSearchParams(params).toString();
      return window.TrackerPrivateFetch(u,options);
    }:null;
    form.hidden=true;logout.hidden=false;if(returnFocus)logout.focus();phase('owner');status.textContent='Đã đăng nhập Owner. Xem trạng thái phiên bên dưới.';
    if(!loaded){loaded=true;TrackerAutomaticData.mount(window,document,infor);}
    // Chỉ đồng bộ danh tính trên backend first-party cho Backtest; giữ vùng Watchlist Pages.
    if(!base){const identity=s.identity||{id:'owner',role:'owner'};if(window.TrackerAccountId!==identity.id){window.TrackerAccountId=identity.id;document.dispatchEvent(new CustomEvent('tracker-session',{detail:identity}));}}
    try{document.dispatchEvent(new CustomEvent('tracker-private-session',{detail:{id:s.identity?.id||'owner',role:s.role,watchlistSync:s.watchlistSync===true,capabilities:Array.isArray(s.capabilities)?[...s.capabilities]:[]}}));}catch(_){}
  }
  form.addEventListener('submit',async e=>{e.preventDefault();const b=form.querySelector('button');b.disabled=true;status.textContent='Đang đăng nhập…';phase('signing-in');try{accept(await api('login',{method:'POST',body:JSON.stringify({username:'owner',password:password.value})}));}catch(error){phase(error.status===401||error.status===403?'signed-out':'error');status.textContent=error.message;}finally{password.value='';b.disabled=false;}});
  logout.addEventListener('click',async()=>{try{await api('logout',{method:'POST'});window.TrackerAlertAccountId=null;window.TrackerDNSELiveFetch=null;token='';csrf='';location.reload();}catch(error){status.textContent=error.message;}});
  document.addEventListener('tracker-session',e=>{if(loaded&&e.detail?.id!=='owner')location.reload();else if(!loaded&&e.detail?.id==='owner')api('session').then(accept).catch(()=>{});});
  try{accept(await api('session'));}catch(error){
    status.textContent=enhanced&&error.status!==401?'Không kiểm tra được phiên đăng nhập. Bạn có thể thử đăng nhập lại hoặc chọn CSV. Không nhập khóa DNSE vào web.':'Đăng nhập bằng mật khẩu Tracker của bạn để nhận dữ liệu DNSE. Không nhập khóa DNSE vào web.';
    form.hidden=false;phase(enhanced&&error.status!==401?'error':'signed-out');
  }
})();
