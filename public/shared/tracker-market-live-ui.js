(function(){
  'use strict';
  const core=window.TrackerMarketLiveCore;
  if(!core)return;
  const storeKey='tracker_market_live_preferences_v1', quoteCache=new Map(), barCache=new Map();
  const num=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
  const $=id=>document.getElementById(id);
  const state=()=>window.TrackerDataBridge?.getState();
  function getPrefs(){
    try{const p=JSON.parse(localStorage.getItem(storeKey));return {origin:core.proxyOrigin(p?.origin),enabled:p?.enabled===true,vps:p?.vps===true};}
    catch{return {origin:'',enabled:false,vps:false};}
  }
  function node(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text)n.textContent=text;return n;}
  let prefs=getPrefs(),quoteRequest=null,snapshotRequest=null,quoteError='',snapshotError='';
  const cooldown=new Map();
  let chart,dialog,chartPair,chartOpener,latestSource,latestTransport,latestTime,loadedCount=0,paintFrame=0,contextVersion=0,cycle=null,lastPoll=0,lastSnapshot=0,lastChartPoll=0;
  const currentlyVisible=()=>document.visibilityState==='visible';
  const isDemo=()=>state()?.dataMeta?.isDemo===true;
  const local=()=>window.TrackerLocalCompanion?.ready()===true;
  const wide=()=>local()&&window.TrackerLocalCompanion.wide?.()===true;
  let localAuto;
  const autoEnabled=()=>local()&&localAuto!==undefined?localAuto:prefs.enabled;
  const vps=()=>prefs.vps===true&&!isDemo();
  const providerReady=()=>Boolean(local()||prefs.origin||window.TrackerDNSELiveFetch||prefs.vps)&&!isDemo();
  // VPS public board, same idea as VietStride: plain GET from the browser, no key, no cookie.
  async function readVPS(keys,{signal}={}){
    const urls=core.vpsRoutes(keys), get=async url=>{
      if(!url)return [];
      const r=await fetch(url,{method:'GET',cache:'no-store',credentials:'omit',redirect:'error',signal});
      if(!r.ok)throw Object.assign(Error('VPS trả lỗi HTTP '+r.status+'.'),{status:r.status});
      const d=await r.json();return Array.isArray(d)?d:[];
    };
    const [stocks,indexes]=await Promise.all([get(urls.stocks),get(urls.index)]);
    return new Response(JSON.stringify(core.vpsPayload({stocks,indexes},keys)),{status:200,headers:{'Content-Type':'application/json'}});
  }
  const proxyReady=()=>Boolean(prefs.origin)&&!isDemo();
  async function readMarket(kind,fields,signal,parser){
    const routes=[];
    if(local()&&!isDemo())routes.push({name:'DNSE trên máy',url:'local',opts:{},read:(_url,settings)=>window.TrackerLocalCompanion.read(kind,fields,settings)});
    if(proxyReady())routes.push({name:'Live Proxy',url:core.route(prefs.origin,kind,fields),opts:{credentials:'include'},read:fetch.bind(window)});
    if(window.TrackerAlertAccountId&&typeof window.TrackerDNSELiveFetch==='function'&&!isDemo()){
      const dnse=window.TrackerDNSELiveFetch;
      routes.push({name:'DNSE',url:'dnse',opts:{},read:(_url,settings)=>dnse(kind,fields,settings)});
    }
    if(vps()&&kind==='quotes')routes.push({name:'VPS công khai',url:'vps',opts:{timeout:8000},read:(_url,settings)=>readVPS(String(fields.symbols||'').split(',').filter(Boolean),settings)});
    let error;
    for(const via of routes){
      if(signal?.aborted)throw Object.assign(Error('Đã hủy lượt tải.'),{name:'AbortError'});
      const key=via.name+':'+kind, recent=cooldown.get(key);
      if(recent?.until>Date.now()){error=recent.error;continue;}
      try{
        const data=await core.requestJSON(via.read,via.url,{signal,max:kind==='bars'?512000:100000,...via.opts});
        const value=parser(data);
        if(!(Array.isArray(value)?value.length:value.bars.length))throw Error('Nguồn chưa trả dữ liệu trong phiên.');
        cooldown.delete(key);return {value,transport:via.name};
      }catch(e){
        if(signal?.aborted||e.name==='AbortError')throw e;
        const count=(recent?.count||0)+1;
        const last={error:e,count,until:e.retryAt||Date.now()+Math.min(300000,30000*2**Math.min(4,count-1))};
        cooldown.set(key,last);error=e;
      }
    }
    throw error||Error('Chưa có nguồn giá trong phiên được cấp quyền.');
  }
  const allowSnapshot=()=>window.TRACKER_ALLOW_LICENSED_SNAPSHOT===true&&window.TRACKER_PRIVATE_MARKET_WEB!==true;
  const active=(exchange)=>core.eligible({visible:currentlyVisible(),enabled:autoEnabled(),connected:providerReady(),now:new Date(),exchange});
  function pair(ex,code){const exchange=core.exchangeFor(code,ex);return core.id(exchange,code)?{symbol:code,exchange}:null;}
  function refFor(code){const s=state();return (wide()?window.TrackerLocalCompanion.exchange(code):null)||s?.metrics?.find?.(x=>x.ticker===code)?.exchange||s?.fullSeries?.get(code)?.at(-1)?.exchange;}
  function visibleTargets(){
    const targets=new Map();
    const add=(ex,symbol)=>{const p=pair(ex,symbol);if(p)targets.set(core.id(p.exchange,p.symbol),p);};
    if(chartPair)add(chartPair.exchange,chartPair.symbol);
    if(local())for(const [s,e] of Object.entries(window.TrackerLocalCompanion.pilot))add(e,s);
    add('INDEX','VNINDEX');
    for(const t of document.querySelectorAll('[data-live-symbol][data-live-exchange]')){
      if(t.parentElement?.getClientRects().length&&!t.closest('[inert]'))add(t.dataset.liveExchange,t.dataset.liveSymbol);
    }
    return targets;
  }
  function statusText(){
    const s=state(), m=s?.dataMeta;
    let baseline='Thiếu dữ liệu';
    if(m?.isDemo)baseline='Demo';
    else if(m?.marketLiveSnapshot)baseline='GitHub Snapshot';
    else if(/^DNSE(?:\b|\s)/i.test(s?.lastDataSource||'')||m?.sourceProviders?.includes?.('DNSE'))baseline='DNSE';
    else if(s?.rawRows?.length)baseline='CSV / Data Center';
    let stamp=m?.generatedAt||m?.publishedAt;
    if(!Number.isFinite(Date.parse(stamp)))stamp=null;
    const ses=core.session();
    const now=Date.now();
    const fresh=providerReady()&&latestTime&&latestTime<=now+30000&&core.day(latestTime)===ses.day;
    const parts=[fresh?latestTransport+' · '+latestSource:baseline,ses.reason];
    if(fresh){parts.push(core.hour(latestTime)+' VN');if(now-latestTime>120000)parts.push('giá đã trễ');}
    else if(stamp)parts.push(core.hour(Date.parse(stamp))+' VN');
    if(m?.asOf)parts.push('Phiên nền '+m.asOf);
    if(fresh&&loadedCount)parts.push(loadedCount+' mã trả giá');
    if(fresh&&baseline!=='Thiếu dữ liệu')parts.push('Nền: '+baseline);
    if(providerReady()&&!autoEnabled())parts.push('Tự cập nhật tắt');
    if(quoteError)parts.push(quoteError);
    if(snapshotError&&baseline==='Thiếu dữ liệu')parts.push(snapshotError);
    return parts.join(' · ');
  }
  function ensureTop(){
    if($('trackerLiveStatus'))return;
    const near=$('uiPreviewSummary'), n=node('p','tracker-live-status');
    n.id='trackerLiveStatus';n.setAttribute('aria-label','Nguồn giá và giờ giao dịch');
    if(near)near.after(n);else document.querySelector('.app>.grid')?.before(n);
  }
  function paint(){
    ensureTop();
    const n=$('trackerLiveStatus'), st=statusText();
    if(n&&n.textContent!==st)n.textContent=st;
    for(const t of document.querySelectorAll('[data-live-symbol][data-live-exchange]')){
      const key=core.id((wide()?window.TrackerLocalCompanion.exchange(t.dataset.liveSymbol):null)||t.dataset.liveExchange||refFor(t.dataset.liveSymbol),t.dataset.liveSymbol), q=providerReady()&&quoteCache.get(key), now=Date.now();
      const good=q&&core.day(q.time*1000)===core.day(now);
      const label=good?(q.exchange==='INDEX'?num.format(q.price)+' điểm':num.format(q.price)+' đ')+
        (q.changePct!=null?' · '+(q.changePct>0?'+':'')+num.format(q.changePct)+'%':'')+' · KL '+num.format(q.volume)+
        ' · '+core.hour(q.time*1000)+(now-q.time*1000>120000?' · trễ':' · trong phiên'):'';
      const priceCell=wide()&&t.parentElement?.matches('[data-label="Giá"],.wa-stock-price');
      const maybeBase=t.parentElement?.querySelector(':scope > .tracker-eod-display');
      if(priceCell&&good&&q.transport==='DNSE trên máy'&&!maybeBase&&t.previousSibling?.nodeType===Node.TEXT_NODE){
        const base=node('span','tracker-eod-display',t.previousSibling.textContent);
        t.previousSibling.replaceWith(base);
      }
      if(t.parentElement?.querySelector(':scope > .tracker-eod-display'))t.parentElement.querySelector(':scope > .tracker-eod-display').hidden=Boolean(priceCell&&good&&q.transport==='DNSE trên máy');
      if(t.textContent!==label)t.textContent=label;
      t.hidden=!label;
      if(good)t.title=q.transport+' · '+q.source+' (giờ Việt Nam, tách khỏi tín hiệu cuối phiên)'+(q.reference!=null?' · Tham chiếu '+num.format(q.reference):' · Chưa xác minh tham chiếu');
      else t.removeAttribute('title');
    }
    if(local()){
      const own=new Map([...quoteCache].filter(([,q])=>q.transport==='DNSE trên máy'&&core.day(q.time*1000)===core.day(Date.now())));
      window.TrackerLocalCompanion.paint(own,isDemo()?'Đang dùng demo; tạm ngừng DNSE.':!autoEnabled()?'Tự cập nhật đã tắt.':quoteError||(!core.session().open?'Ngoài giờ giao dịch.':own.size?'Giá khớp lô chẵn G1 · cập nhật trong phiên':'Đã kết nối · chờ giá khớp mới.'));
    }
    for(const t of document.querySelectorAll('[data-live-settings-status]')){
      const message=quoteError||snapshotError||(proxyReady()?'Đã lưu Proxy. Giá chỉ đổi khi nguồn trả dữ liệu hợp lệ.':vps()?'Đang dùng giá công khai VPS, cập nhật mỗi 10 giây trong phiên (nguồn không chính thức).':providerReady()?'DNSE trong phiên đã được cấp quyền cho Owner.':'Chưa cấu hình Proxy; DNSE hiện chỉ cung cấp dữ liệu cuối ngày nếu đã đăng nhập.');
      if(t.textContent!==message)t.textContent=message;
    }
  }
  function repaint(){if(!paintFrame)paintFrame=requestAnimationFrame(()=>{paintFrame=0;paint();});}
  async function refreshQuotes({manual=false}={}){
    if(!providerReady()||!currentlyVisible())return false;
    if(quoteRequest)return quoteRequest.promise;
    const all=visibleTargets();
    const keys=[...all].filter(([,x])=>{
      const last=state()?.fullSeries?.get(x.symbol)?.at(-1);
      const today=core.day(Date.now()),paused=window.TrackerDataQuality?.transferPause?.(today,x.symbol,state()?.dataMeta,last);
      return !paused&&(manual||active(x.exchange));
    }).slice(0,vps()&&!proxyReady()&&!local()?200:50).map(([k])=>k);
    if(!keys.length&&!wide())return false;
    const ac=new AbortController(), current=contextVersion;
    const task={ac};quoteRequest=task;
    task.promise=(async()=>{
      try{
        const {value:rows,transport}=wide()
          ?{value:await window.TrackerLocalCompanion.all(ac.signal),transport:'DNSE trên máy'}
          :await readMarket('quotes',{symbols:keys.join(',')},ac.signal,data=>core.parseQuotes(data,new Set(keys)));
        rows.forEach(q=>q.transport=transport);
        if(current!==contextVersion||ac.signal.aborted)return false;
        if(!rows.length){quoteError='Nguồn chưa trả giá trong phiên; giữ dữ liệu trước.';return false;}
        for(const r of rows){
          const last=quoteCache.get(r.key);
          if(!last||r.time>=last.time)quoteCache.set(r.key,r);
        }
        let latest=rows[0];for(const r of rows)if(r.time>latest.time)latest=r;
        if(!latestTime||latest.time*1000>=latestTime){latestSource=latest.source;latestTransport=transport;latestTime=latest.time*1000;}
        for(const [k,q] of quoteCache)if(core.day(q.time*1000)!==core.day(Date.now()))quoteCache.delete(k);
        while(quoteCache.size>(wide()?4001:500))quoteCache.delete(quoteCache.keys().next().value);
        loadedCount=rows.length;quoteError='';return true;
      }catch(e){
        if(current!==contextVersion||e.name==='AbortError')return false;
        quoteError=e.message+' Đang dùng dữ liệu hợp lệ gần nhất.';return false;
      }finally{if(quoteRequest===task)quoteRequest=null;repaint();}
    })();
    return task.promise;
  }
  function refreshSnapshot(){
    if(!allowSnapshot()||!currentlyVisible()||location.protocol==='file:'||isDemo())return Promise.resolve(false);
    if(snapshotRequest)return snapshotRequest.promise;
    lastSnapshot=Date.now();
    const s=state();
    if(s?.rawRows?.length&&!s.dataMeta?.marketLiveSnapshot)return Promise.resolve(false);
    const ac=new AbortController(), current=contextVersion, raw=s?.rawRows;
    const task={ac};snapshotRequest=task;
    task.promise=(async()=>{
      try{
        const u=new URL('./data/market_snapshot.json',document.baseURI);
        if(u.origin!==location.origin)return false;
        u.searchParams.set('t',String(Math.floor(Date.now()/300000)));
        const d=await core.requestJSON(fetch.bind(window),u,{signal:ac.signal,credentials:'same-origin',max:64*1024*1024,timeout:22000});
        const m=core.parseSnapshot(d);
        if(current!==contextVersion||ac.signal.aborted||state()?.rawRows!==raw||isDemo())return false;
        if(state()?.dataMeta?.asOf>m.meta.asOf)throw Error('Snapshot lùi phiên.');
        if(!window.TrackerDataBridge.loadRows(m.rows,'GitHub Snapshot',m.meta))throw Error('Không nạp được snapshot.');
        snapshotError='';return true;
      }catch(e){if(current===contextVersion&&e.name!=='AbortError')snapshotError=e.message;return false;}
      finally{if(snapshotRequest===task)snapshotRequest=null;repaint();}
    })();
    return task.promise;
  }
  async function loadBars({symbol,exchange,resolution,signal,refresh=false}){
    if(!providerReady()||!currentlyVisible())throw Error('Bật tab và cấu hình Proxy được cấp quyền để xem nến trong phiên.');
    if(!core.id(exchange,symbol)||!core.RESOLUTIONS.has(resolution) )throw Error('Mã hoặc khung nến không hợp lệ.');
    if(refresh&&!active(exchange))throw Error('Đang tạm dừng cập nhật nến ngoài giờ.');
    const last=state()?.fullSeries?.get(symbol)?.at(-1);
    if(window.TrackerDataQuality?.transferPause?.(core.day(Date.now()),symbol,state()?.dataMeta,last))throw Error('Mã đang tạm ngừng do chuyển sàn.');
    const now=Date.now(),current=contextVersion;
    const cacheKey=exchange+':'+symbol+':'+resolution;
    const prev=barCache.get(cacheKey);
    const short=resolution!=='D'&&refresh&&prev?.session===core.day(now);
    const range=core.barRange(resolution,now,short);
    try{
      const fields={symbol,exchange,resolution,...range};
      const {value:result,transport}=await readMarket('bars',fields,signal,payload=>core.parseBars(payload,fields));
      if(current!==contextVersion||signal?.aborted)throw Object.assign(Error('Đã đổi nguồn dữ liệu.'),{name:'AbortError'});
      result.source=transport+' · '+result.source;
      if(!result.bars.length)throw Error('Nguồn chưa trả nến cho khung này.');
      if(short&&result.source===prev.source){
        const merged=new Map(prev.bars.map(b=>[b.time,b]));
        for(const b of result.bars)merged.set(b.time,b);
        result.bars=[...merged.values()].sort((a,b)=>a.time-b.time).slice(-1500);
      }
      while(barCache.size>=12&&!barCache.has(cacheKey))barCache.delete(barCache.keys().next().value);
      barCache.set(cacheKey,{...result,session:core.day(now)});return result;
    }catch(e){
      if(e.status===429&&current===contextVersion){quoteError=e.message;repaint();}
      throw e;
    }
  }
  function disposeChart(){
    chart?.dispose();chart=null;chartPair=null;
    if(chartOpener?.isConnected)chartOpener.focus({preventScroll:true});
    chartOpener=null;
  }
  function open({symbol,exchange,dailyBars,levels,opener}){
    const p=pair((wide()?window.TrackerLocalCompanion.exchange(symbol):null)||exchange||refFor(symbol),symbol);
    if(!p||!window.TrackerLiveChart||isDemo())return false;
    if(!dialog){
      dialog=node('dialog','tracker-live-dialog');dialog.id='trackerLiveChartDialog';dialog.setAttribute('aria-labelledby','trackerLiveChartTitle');
      dialog.addEventListener('close',disposeChart);document.body.append(dialog);
    }
    chart?.dispose();chart=null;chartPair=p;chartOpener=opener||document.activeElement;
    const header=node('header'),title=node('h2',null,symbol+' · Biểu đồ và khối lượng'),close=node('button','btn small','Đóng');
    title.id='trackerLiveChartTitle';close.type='button';close.onclick=()=>dialog.close();
    header.append(title,close);const host=node('div');
    dialog.replaceChildren(header,host);if(!dialog.open)dialog.showModal();
    const s=state(), rows=dailyBars||s?.fullSeries?.get(symbol)||s?.series?.get(symbol)||[];
    chart=window.TrackerLiveChart.mount(host,{...p,dailyBars:rows,dailySource:s?.lastDataSource,levels,localOnly:local(),initialResolution:local()?'1':'D',loadBars:providerReady()?loadBars:undefined});
    close.focus();return true;
  }
  function reset(){
    contextVersion++;quoteRequest?.ac.abort();snapshotRequest?.ac.abort();
    quoteRequest=null;snapshotRequest=null;quoteCache.clear();barCache.clear();cooldown.clear();lastPoll=0;lastSnapshot=0;lastChartPoll=0;
    quoteError='';snapshotError='';latestTime=null;latestSource=null;latestTransport=null;loadedCount=0;
    if(dialog?.open)dialog.close();repaint();
  }
  async function tick(){
    if(cycle||!currentlyVisible()||!autoEnabled()||!providerReady()||!core.session().open||Date.now()-lastPoll<(wide()?4500:vps()?10000:24000))return;
    lastPoll=Date.now();
    const refreshChart=chartPair&&active(chartPair.exchange)&&chart?.getResolution?.()!=='D'&&Date.now()-lastChartPoll>=24000;
    if(refreshChart)lastChartPoll=Date.now();
    cycle=Promise.allSettled([refreshQuotes(),refreshChart?chart?.refresh?.():null]);
    try{await cycle;}finally{cycle=null;repaint();}
  }
  async function manual(){
    const got=await refreshQuotes({manual:true});
    if(chartPair&&providerReady()&&currentlyVisible())void chart?.refresh?.({incremental:false});
    if(!got&&providerReady()&&!quoteError)quoteError='Chưa có giá trong phiên từ Proxy; giữ dữ liệu trước.';
    if(!got&&allowSnapshot())await refreshSnapshot();
    if(!got&&window.TrackerAlertAccountId&&window.TrackerPrivateFetch&&window.refreshTrackerSharedMarketData)await window.refreshTrackerSharedMarketData();
    if(!got&&!prefs.origin&&!allowSnapshot()&&!window.TrackerAlertAccountId)quoteError='Chưa có nguồn tự động; giữ CSV/demo nếu đang dùng.';
    repaint();
  }
  function settings(host){
    if(!host||host.querySelector('[data-live-settings]'))return;
    const card=node('section','t140-card t140-col-12 tracker-live-settings');card.dataset.liveSettings='';
    const url=node('input','t140-input');url.type='url';url.placeholder='https://tracker-data.ten-ban.workers.dev';url.id='trackerLiveProxyUrl';url.maxLength=240;url.value=prefs.origin;
    const label=node('label',null,'Proxy URL (Cloudflare Worker)');label.htmlFor=url.id;
    const toggle=node('input');toggle.type='checkbox';toggle.id='trackerLiveAuto';toggle.checked=autoEnabled();
    const switchLabel=node('label','tracker-live-toggle');switchLabel.append(toggle,document.createTextNode('Tự động cập nhật trong phiên'));
    const vpsBox=node('input');vpsBox.type='checkbox';vpsBox.id='trackerLiveVps';vpsBox.checked=prefs.vps;
    const vpsLabel=node('label','tracker-live-toggle');vpsLabel.append(vpsBox,document.createTextNode('Lấy giá công khai VPS mỗi 10 giây (như VietStride, nguồn không chính thức)'));
    const form=node('form'),actions=node('div','tracker-live-actions');
    const save=node('button','btn','Lưu cấu hình'),refresh=node('button','btn','Làm mới ngay');save.type='submit';refresh.type='button';
    const hint=node('p','t140-sub','Chỉ nhập địa chỉ Worker bạn tin cậy, không nhập khóa. Proxy nhận mã cần xem, không nhận phiên DNSE/CSV. Trading, phân hạng và cảnh báo vẫn dùng nến đã đóng.');
    const status=node('p','t140-sub');status.dataset.liveSettingsStatus='';status.setAttribute('role','status');
    function savePrefs(){
      const p={origin:core.proxyOrigin(url.value),enabled:toggle.checked,vps:vpsBox.checked};
      if(p.enabled&&!local()&&!p.origin&&!p.vps&&!window.TrackerDNSELiveFetch)throw Error('Thêm Proxy URL, bật giá VPS hoặc kết nối DNSE trong phiên trước khi bật tự động.');
      localStorage.setItem(storeKey,JSON.stringify(p));
      const changed=p.origin!==prefs.origin||p.vps!==prefs.vps;
      prefs=p;if(local())localAuto=p.enabled;url.value=p.origin;if(changed)reset();
      if(!p.enabled){quoteRequest?.ac.abort();chart?.cancelPending?.();}
      repaint();
    }
    form.onsubmit=e=>{e.preventDefault();try{savePrefs();void tick();}catch(err){status.textContent=err.message;}};
    toggle.onchange=()=>{try{savePrefs();void tick();}catch(err){toggle.checked=autoEnabled();status.textContent=err.message;}};
    vpsBox.onchange=()=>{try{if(vpsBox.checked&&!toggle.checked)toggle.checked=true;savePrefs();void tick();}catch(err){vpsBox.checked=prefs.vps;toggle.checked=autoEnabled();status.textContent=err.message;}};
    refresh.onclick=async()=>{refresh.disabled=true;try{await manual();}finally{refresh.disabled=false;}};
    actions.append(save,refresh);form.append(label,url,switchLabel,vpsLabel,actions);
    card.append(node('h2',null,'Dữ liệu giá trong phiên'),hint,form,status);
    host.prepend(card);repaint();
  }
  function setup(){
    ensureTop();settings($('t140-settings'));repaint();
    if(allowSnapshot())void refreshSnapshot();
    setInterval(()=>{repaint();void tick();if(prefs.enabled&&allowSnapshot()&&Date.now()-lastSnapshot>=300000)void refreshSnapshot();},5000);
    window.addEventListener('tracker-data-status',()=>{
      if(isDemo()&&(quoteCache.size||quoteRequest||dialog?.open))reset();repaint();
    });
    window.addEventListener('tracker-local-companion',()=>{
      localAuto=local()?true:undefined;reset();
      const toggle=$('trackerLiveAuto');if(toggle)toggle.checked=autoEnabled();
      if(local())void tick();
    });
    window.addEventListener('tracker-preview-auth',()=>{repaint();void tick();});
    window.addEventListener('tracker-live-targets',repaint);
    document.addEventListener('tracker-session',reset);
    document.addEventListener('visibilitychange',()=>{
      if(!currentlyVisible()){quoteRequest?.ac.abort();snapshotRequest?.ac.abort();chart?.cancelPending?.();}
      else{if(allowSnapshot()&&Date.now()-lastSnapshot>=300000)void refreshSnapshot();void tick();}
      repaint();
    });
    document.addEventListener('click',e=>{
      const button=e.target.closest?.('[data-live-chart]');
      if(button){
        const symbol=button.dataset.liveChart==='screener'?$('screenerChartSelect')?.value:button.dataset.liveChart;
        if(symbol&&!open({symbol,exchange:button.dataset.liveChartExchange,opener:button})){
          const st=$('trackerLiveStatus');if(st)st.textContent='Biểu đồ nhiều khung cần mã hợp lệ và dữ liệu thật. Biểu đồ ngày hiện tại vẫn dùng được.';
        }
      }
      if(e.target.closest?.('[data-v], [data-live-chart], [data-trading-ticker], #compactNext, #compactPrevious'))repaint();
    });
  }
  window.TrackerMarketDataService={open,settings,repaint,loadBars};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',setup,{once:true});else setup();
})();
