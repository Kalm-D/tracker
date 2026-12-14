(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const el=(tag,value,className)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(className)n.className=className;return n;};
  const prices=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
  const ratios=new Intl.NumberFormat('vi-VN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const price=v=>Number.isFinite(v)?prices.format(v)+' đ':'—';
  const dateLabel=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v.split('-').reverse().join('/'):'—';
  const PAGE_SIZE=25;
  let matchedBox,matchedFile,matchedReport,matchedConfirm,matchedRemove,matchedExchange,matchedScope=null,matchedRecords=null,matchedRev=0,matchedTicket=0,matchedCache;
  let controls,method,signalFilter,liquidity,search,pager,pageText,back,next,offset=0;
  let panel,note,list,dialog,example,chart,opener,deferred,rendered,cached,activePlan,fixtures,importToggle,importLabel,approvedImport=null,showExample=false;
  const builtInSources=[
    ['Kênh giá và vượt cản','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/support-and-resistance'],
    ['Đo biến động ATR','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/atr'],
    ['Quy tắc của John Bollinger','https://www.bollingerbands.com/bollinger-band-rules'],
    ['Phân kỳ RSI','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/RSI'],
    ['Thanh toán T+2 tại VSDC','https://vsdc.vn/vi/sd/XAz40d2Q-9j569TvBgLQaQ']
  ];
  function formatRange(p){return p.entryLow===p.entryHigh?price(p.entryLow):price(p.entryLow)+' – '+price(p.entryHigh);}
  const confirmed=p=>p.status==='TRIGGER';
  const signalLabel=p=>confirmed(p)?'Đã xác nhận':'Chờ xác nhận';
  function levelPrice(value,entry){
    if(!Number.isFinite(value)||!Number.isFinite(entry)||entry<=0)return price(value);
    const change=(value/entry-1)*100;
    return price(value)+' ('+(change>0?'+':'')+prices.format(change)+'%)';
  }
  function planFields(p){
    const live=confirmed(p),entry=p.entryHigh;
    return [['Vùng mua','entry',live?formatRange(p):'Theo dõi'],
      ['TP1 (Hồi)','tp1',live?levelPrice(p.target,entry):'—'],
      ['TP2 (Mạnh)','tp2',live?levelPrice(p.target2,entry):'—'],
      ['Cắt lỗ (SL)','stop',live?levelPrice(p.stop,entry):'—'],
      ['R:R','rr',live&&Number.isFinite(p.rr)?ratios.format(p.rr)+':1':'—'],
      ['GTGD (20p)','value20',Number.isFinite(p.avgValue20B)?prices.format(p.avgValue20B)+' tỷ'+(p.matchedTurnoverScope==='G1'?' · lô chẵn':p.matchedTurnoverScope==='CAFEF'?' · CafeF (làm tròn)':''):'—']];
  }
  function statusText(result,input,source){
    const prefix=source!=='live'?'Dữ liệu giả lập · Không dùng để giao dịch. ':'';
    const old=input.dataStatus==='STALE'||input.dataStatus==='DELAYED';
    const waiting=old&&input.expectedSession&&input.expectedSession!==input.viewDate?' · Đang chờ phiên '+dateLabel(input.expectedSession):'';
    const session=input.asOf?'Phiên '+dateLabel(input.asOf)+waiting+'. ':'';
    if(result.status==='blocked')return prefix+session+'Chưa quét: '+(result.reason||'Chưa có dữ liệu cuối phiên đủ điều kiện.');
    const trigger=result.plans.filter(confirmed).length;
    const summary=result.plans.length?trigger+' tín hiệu xác nhận · '+(result.plans.length-trigger)+' mẫu chờ xác nhận. ':'Đã quét · Không có mã đạt hoặc chờ xác nhận. ';
    const coverage=Number.isInteger(result.evaluated)?'Đã xét '+result.evaluated+' mã qua bộ lọc dữ liệu và thanh khoản. ':'';
    const exclusions=result.diagnostics?.missingTurnover&&result.evaluated?
      'Bỏ qua '+result.diagnostics.missingTurnover+' mã thiếu GTGD thực. ':'';
    return (prefix+session+summary+coverage+exclusions+(result.reason?result.reason+' ':'')+(result.status==='historical'?'Xem lại phiên cũ · Không dùng để vào lệnh.':'')).trim();
  }
  function clearMatched(){
    matchedTicket++;matchedRev++;matchedRecords=null;matchedCache=null;matchedScope=null;
    if(matchedFile)matchedFile.value='';
    if(matchedConfirm)matchedConfirm.checked=false;
    if(matchedRemove)matchedRemove.hidden=true;
    if(matchedReport)matchedReport.textContent='';
    if(dialog?.open)dialog.close();
  }
  function makeMatchedBox(){
    const details=el('details',null,'trading-sources trading-matched');details.hidden=true;
    details.append(el('summary','Bổ sung GTGD khớp lệnh'));
    const schema=window.TrackerMatchedTurnover;
    details.append(el('p','Nạp Excel Lịch sử giá của CafeF hoặc CSV lô chẵn (G1), đủ 20 phiên/mã. Tệp chỉ đọc trong tab này, không thay nến và không gửi lên máy chủ.'));
    const venue=el('label','Sàn của tệp Excel CafeF ');
    matchedExchange=el('select');matchedExchange.setAttribute('aria-label','Sàn của tệp Excel CafeF');
    for(const market of ['','HOSE','HNX','UPCOM']){
      const option=el('option',market||'Chọn sàn');option.value=market;matchedExchange.append(option);
    }
    venue.append(matchedExchange);details.append(venue);
    details.append(el('code',schema?.HEADER));
    const exportBox=el('div',null,'trading-matched-export');
    const ticker=el('input');ticker.type='text';ticker.maxLength=3;ticker.placeholder='Mã (VD: MSR)';
    ticker.setAttribute('aria-label','Mã cần tải 20 phiên');
    const download=el('button','Tải danh sách 20 phiên','btn small');download.type='button';
    download.onclick=()=>{
      const state=window.TrackerDataBridge?.getState(),asOf=state?.analysisContext?.asOf,code=ticker.value.trim().toUpperCase();
      const m=state?.dataMeta?.isDemo===false&&/^[A-Z0-9]{3}$/.test(code)&&state.metrics?.find(x=>x.ticker===code&&x.date===asOf&&x.dataQuality==='D0');
      const bars=m&&['HOSE','HNX','UPCOM'].includes(m.exchange)&&m.rows?.slice(-20);
      if(!bars||bars.length!==20||bars.at(-1)?.date!==asOf||bars.some(r=>!window.TrackerDataQuality.dateValid(r.date)||r.exchange!==m.exchange)){
        matchedReport.textContent='Không có đủ 20 nến đồng bộ cho mã này trong dữ liệu đang xem.';return;
      }
      const csv='ticker,exchange,date\n'+bars.map(r=>[code,m.exchange,r.date].join(',')).join('\n')+'\n';
      const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
      const link=el('a');link.href=url;link.download='sessions-'+code+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    exportBox.append(ticker,download);
    details.append(exportBox);
    const check=el('label',null,'trading-import');
    matchedConfirm=el('input');matchedConfirm.type='checkbox';
    check.append(matchedConfirm,document.createTextNode('Tôi xác nhận tệp được phép sử dụng: Excel Lịch sử giá CafeF hoặc CSV khớp lô chẵn. Không gồm thỏa thuận.'));
    matchedFile=el('input');matchedFile.type='file';matchedFile.accept='.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';matchedFile.disabled=true;
    matchedFile.setAttribute('aria-label','Tệp bổ sung GTGD');matchedConfirm.onchange=()=>{matchedFile.disabled=!matchedConfirm.checked;};
    matchedRemove=el('button','Bỏ tệp GTGD','btn small');matchedRemove.type='button';matchedRemove.hidden=true;
    matchedRemove.onclick=()=>{clearMatched();render();};
    matchedReport=el('p');matchedReport.setAttribute('role','status');matchedReport.className='trading-sub';
    matchedFile.onchange=async()=>{
      const file=matchedFile.files?.[0],ticket=++matchedTicket;
      if(!file||!matchedConfirm.checked||!schema)return;
      const state=window.TrackerDataBridge?.getState();
      if(!state?.rawRows?.length||state.dataMeta?.isDemo!==false)return;
      try{
        if(file.size>schema.MAX_BYTES)throw Error('Tệp GTGD vượt 8 MB.');
        const venue=matchedExchange.value,excel=/\.xlsx$/i.test(file.name);
        const bytes=await file.arrayBuffer();
        if(ticket!==matchedTicket||state!==window.TrackerDataBridge?.getState()||!matchedConfirm.checked)return;
        const parsed=excel?schema.parseCafeF(new Uint8Array(bytes),venue,window.fflate,DOMParser):
          schema.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
        matchedScope=excel?'CAFEF':'G1';matchedRecords=parsed;matchedRev++;matchedCache=null;matchedRemove.hidden=false;render();
      }catch(e){if(ticket===matchedTicket)matchedReport.textContent=(e.message||'Không đọc được tệp GTGD.')+(matchedRecords?' Giữ tệp hợp lệ đã nạp trước đó.':'');}
      finally{if(ticket===matchedTicket)matchedFile.value='';}
    };
    details.append(check,matchedFile,matchedRemove,matchedReport);
    return details;
  }
  function mount(){
    if(panel)return true;
    panel=$('tradingPanel');if(!panel)return false;
    const head=el('header',null,'trading-head'),titles=el('div');
    titles.append(el('h1','Trading'),el('p','Sàng lọc 5 mẫu hình hồi kỹ thuật. Mã chờ xác nhận chưa có vùng mua.','trading-sub'));
    // Trading là một bộ lọc mẫu của khu Bộ lọc; nút này đưa người dùng về lại bảng Sàng lọc.
    const toFilters=el('button','← Về Bộ lọc','btn small');toFilters.type='button';toFilters.dataset.tradingBack='';
    toFilters.onclick=()=>window.Tracker140?.switchView?.('screener');
    head.append(titles,toFilters);
    if(window.TRACKER_UI_PORTABLE){
      example=el('button','Xem ví dụ giả lập','btn small');example.type='button';example.dataset.tradingExample='';
      example.onclick=async()=>{
        if(showExample){showExample=false;render();return;}
        const state=window.TrackerDataBridge?.getState();
        if(state?.rawRows?.length&&!state?.dataMeta?.isDemo)return;
        example.disabled=true;
        try{
          if(!fixtures){
            const response=await fetch('./shared/tracker-trading-example.json',{credentials:'same-origin',cache:'no-store'});
            if(!response.ok)throw Error('Không mở được ví dụ');
            fixtures=await response.json();
          }
          const current=window.TrackerDataBridge?.getState();
          if(current?.rawRows?.length&&!current?.dataMeta?.isDemo)return;
          showExample=true;render();
        }catch(_){note.textContent='Không mở được dữ liệu ví dụ. Bạn có thể tải lại bản thử hoặc nạp CSV.';}
        finally{example.disabled=false;}
      };head.append(example);
    }
    note=el('p');note.id='tradingStatus';note.tabIndex=-1;note.setAttribute('role','status');
    importLabel=el('label',null,'trading-import');
    importToggle=el('input');importToggle.type='checkbox';
    importLabel.append(importToggle,document.createTextNode('Tôi xác nhận CSV này là dữ liệu cuối phiên đã đóng'));
    importLabel.hidden=true;
    importToggle.onchange=()=>{approvedImport=importToggle.checked?window.TrackerDataBridge?.getState()?.rawRows:null;render();};
    controls=el('div',null,'trading-controls');controls.hidden=true;
    method=el('select');method.setAttribute('aria-label','Lọc mẫu hình Trading');
    const all=el('option','Tất cả mẫu hình');all.value='';method.append(all);
    for(const [key,label] of Object.entries(window.TrackerBounceEngine?.SETUPS||{})){
      const option=el('option',label);option.value=key;method.append(option);
    }
    method.onchange=()=>{offset=0;draw();};
    signalFilter=el('select');signalFilter.setAttribute('aria-label','Lọc trạng thái Trading');
    for(const [key,label] of [['','Tất cả trạng thái'],['TRIGGER','Đã xác nhận'],['WATCHLIST','Chờ xác nhận']]){
      const option=el('option',label);option.value=key;signalFilter.append(option);
    }
    signalFilter.onchange=()=>{offset=0;draw();};
    const liquidityLabel=el('label','GTGD TB20 tối thiểu (tỷ) ');
    liquidity=el('input');liquidity.type='number';liquidity.min='0.1';liquidity.max='10000';liquidity.step='0.1';liquidity.value='10';
    liquidity.onchange=()=>{if(!liquidity.checkValidity()||!liquidity.value)liquidity.value='10';render();};
    liquidityLabel.append(liquidity);
    search=el('input');search.type='search';search.setAttribute('aria-label','Tìm mã Trading');search.placeholder='Tìm trong mã đạt';
    search.oninput=()=>{offset=0;draw();};controls.append(method,signalFilter,liquidityLabel,search);
    list=el('div',null,'trading-plans');list.id='tradingPlans';
    pager=el('nav',null,'trading-pager');pager.setAttribute('aria-label','Trang danh sách Trading');pager.hidden=true;
    back=el('button','Trang trước','btn small');back.type='button';back.onclick=()=>{offset-=PAGE_SIZE;draw();};
    next=el('button','Trang sau','btn small');next.type='button';next.onclick=()=>{offset+=PAGE_SIZE;draw();};
    pageText=el('span');pageText.setAttribute('role','status');pager.append(back,pageText,next);
    const more=el('details',null,'trading-sources');more.append(el('summary','Phương pháp và giới hạn'),
      el('p','Quét nến ngày đã đóng: hồi vào dải Bollinger, phân kỳ dương RSI, quá bán tại hỗ trợ, rũ bỏ Wyckoff và hồi sau bán tháo. Điểm mua chỉ hiện khi xác nhận. R:R và phần trăm tính từ mép trên vùng mua, trước chi phí.'));
    const links=el('ul');for(const [name,url] of builtInSources){const li=el('li'),a=el('a',name);a.href=url;a.target='_blank';a.rel='noopener noreferrer';li.append(a);links.append(li);}more.append(links);
    matchedBox=makeMatchedBox();
    panel.replaceChildren(head,note,importLabel,matchedBox,controls,list,pager,more);
    dialog=el('dialog');dialog.id='tradingPlanDetail';dialog.setAttribute('aria-labelledby','tradingPlanTitle');
    dialog.addEventListener('close',()=>{const target=opener;activePlan=null;opener=null;if(target?.isConnected&&target.getClientRects().length)target.focus({preventScroll:true});});
    dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close();});
    document.body.append(dialog);return true;
  }
  function openPlan(p,button,source,historical){
    opener=button;activePlan=p;
    const header=el('header'),title=el('h2',p.ticker+' · '+p.label);title.id='tradingPlanTitle';
    const close=el('button','Đóng','btn small');close.type='button';close.onclick=()=>dialog.close();header.append(title,close);
    const meta=el('p',(historical?'Xem lại · Không dùng để vào lệnh · ':source==='live'?'':'Giả lập · ')+p.exchange+' · Phiên '+dateLabel(p.asOf)+' · '+signalLabel(p),'trading-sub');
    const levels=el('dl',null,'trading-levels');
    for(const [label,,value] of planFields(p)){
      const block=el('div');block.append(el('dt',label),el('dd',value));levels.append(block);
    }
    const why=el('section'),whyTitle=el('h3',confirmed(p)?'Lý do xác nhận':'Lý do theo dõi');why.append(whyTitle,el('p',p.reason));
    const risk=el('p',confirmed(p)?'Phần trăm chốt lời, cắt lỗ và R:R tính tại mép trên vùng mua, chưa trừ chi phí.':'Chưa có điểm mua đã xác nhận; không dùng mã này để vào lệnh.');
    const timing=el('p',historical?'Đây là kết quả phiên '+dateLabel(p.asOf)+'. Không dùng các mức cũ để vào lệnh hiện tại.':'Kiểm tra lại giá và điều kiện trước khi xem xét; không mua đuổi ngoài vùng.');
    const constraint=el('p','Giá chưa làm tròn theo bước giá. Lô mới mua có thể chưa về để bán; mức cắt lỗ không bảo đảm khớp.','trading-sub');
    chart=el('button','Mở biểu đồ mã','btn small');chart.type='button';
    chart.onclick=()=>{dialog.close();window.openTrackerTicker?.(p.ticker);};
    const multi=el('button','Nến nhiều khung','btn small');multi.type='button';
    multi.onclick=()=>{
      const priceLevels=confirmed(p)?[['Mua dưới',p.entryLow,'#60a5fa'],['Mua trên',p.entryHigh,'#60a5fa'],['TP1',p.target,'#34d399'],['TP2',p.target2,'#34d399'],['Dừng lỗ',p.stop,'#f87171']]
        .filter(([,value])=>Number.isFinite(value)).map(([title,price,color])=>({title,price,color})):[];
      dialog.close();
      if(!window.TrackerMarketDataService?.open({symbol:p.ticker,exchange:p.exchange,levels:priceLevels,opener:button}))window.openTrackerTicker?.(p.ticker);
    };
    if(source!=='live'){chart.hidden=true;multi.hidden=true;}
    dialog.replaceChildren(header,meta,levels,why,risk,timing,constraint,chart,multi);
    if(!dialog.open)dialog.showModal();
    close.focus();
  }
  function toInput(s){
    const meta=s?.dataMeta||null;
    const current=s?.dataQuality?.status||'MISSING';
    const latest=meta&&window.TrackerDataQuality?.assess(meta);
    const dataStatus=current==='FRESH'&&latest?latest.status:current;
    return {metrics:s?.metrics||[],asOf:s?.analysisContext?.asOf||null,marketRegime:s?.marketRegime||null,
      dataStatus,viewDate:meta?.asOf||null,expectedSession:latest?.expectedSession||null,isDemo:meta?.isDemo===true,activeQualityGroup:s?.activeQualityGroup||null,meta,
      confirmedImport:!!s?.rawRows?.length&&approvedImport===s.rawRows};
  }
  function render(){
    if(!mount()||!panel.closest('.t140-view')?.classList.contains('active'))return;
    const state=window.TrackerDataBridge?.getState(),engine=window.TrackerBounceEngine;
    const real=!!state?.rawRows?.length&&!state?.dataMeta?.isDemo;
    if(real)showExample=false;
    matchedBox.hidden=!(real&&state?.dataMeta?.isDemo===false);
    matchedFile.disabled=!matchedConfirm.checked;
    if(approvedImport&&approvedImport!==state?.rawRows)approvedImport=null;
    importLabel.hidden=!(real&&state?.dataMeta?.snapshotKind==='IMPORT');
    importToggle.checked=!!approvedImport;
    if(example){example.hidden=real;example.textContent=showExample?'Thoát ví dụ':'Xem ví dụ giả lập';}
    const source=showExample&&fixtures?'example':state?.dataMeta?.isDemo?'demo':'live';
    const input={...(source==='example'?{...fixtures,viewDate:fixtures.asOf}:toInput(state)),minValue20B:Number(liquidity.value)||10};
    if(source==='live'&&matchedRecords){
      if(matchedCache?.base!==input.metrics||matchedCache?.asOf!==input.asOf||matchedCache?.revision!==matchedRev){
        matchedCache={...window.TrackerMatchedTurnover.enrich(input.metrics,input.asOf,matchedRecords),base:input.metrics,asOf:input.asOf,revision:matchedRev};
        const {complete,partial,rejected}=matchedCache;
        matchedReport.textContent=(matchedScope==='CAFEF'?'CafeF (GTGD khớp đã làm tròn, chưa rõ phạm vi lô): ':'GTGD lô chẵn: ')+complete+' mã đủ 20 phiên · '+partial+' mã chưa đủ/không khớp'+
          (rejected?' · '+rejected+' dòng lệch giá hoặc khối lượng.':'.');
      }
      input.metrics=matchedCache.metrics;
    }
    const metaKey=JSON.stringify([matchedRev,input.meta?.snapshotId,input.meta?.snapshotKind,input.meta?.asOf,input.meta?.isDemo,
      Boolean(input.meta?.refreshError),input.meta?.validation?.invalidRows,input.meta?.publicationRun?.status,input.confirmedImport,input.marketRegime?.key,input.expectedSession,input.minValue20B]);
    if(cached?.metaKey!==metaKey||cached?.metrics!==input.metrics||cached?.asOf!==input.asOf||cached?.marketRegime!==input.marketRegime||cached?.dataStatus!==input.dataStatus||cached?.isDemo!==input.isDemo||cached?.activeQualityGroup!==input.activeQualityGroup||cached?.engine!==engine){
      const result=engine?.scan(input)||{status:'blocked',plans:[],reason:'Bộ quét Trading chưa tải xong.'};
      cached={...input,engine,result,metaKey};
    }
    const result=cached.result;
    if(rendered?.result===result&&rendered?.source===source)return;
    const closedStale=dialog.open&&activePlan;
    if(closedStale)dialog.close();
    if(rendered?.source!==source||rendered?.input.viewDate!==input.viewDate){search.value='';method.value='';signalFilter.value='';}
    rendered={result,source,input};
    offset=0;
    note.dataset.kind=source!=='live'?'demo':input.dataStatus==='STALE'||input.dataStatus==='DELAYED'?'delayed':result.status;
    note.textContent=statusText(result,input,source);
    draw();
    if(closedStale)note.focus({preventScroll:true});
  }
  function draw(){
    if(!rendered)return;
    const {result,source,input}=rendered,historical=result.status==='historical';
    controls.hidden=!input.asOf;
    if(!result.plans.length){list.replaceChildren();pager.hidden=true;return;}
    const query=search.value.trim().toUpperCase();
    const rows=result.plans.filter(p=>(!query||p.ticker.includes(query))&&(!method.value||p.setup===method.value)&&(!signalFilter.value||p.status===signalFilter.value));
    offset=Math.max(0,Math.min(offset,Math.max(0,Math.ceil(rows.length/PAGE_SIZE)-1)*PAGE_SIZE));
    pager.hidden=rows.length<=PAGE_SIZE;
    pageText.textContent=rows.length?(offset+1)+'–'+Math.min(offset+PAGE_SIZE,rows.length)+' / '+rows.length:'';
    back.disabled=offset===0;next.disabled=offset+PAGE_SIZE>=rows.length;
    if(!rows.length){list.replaceChildren(el('p','Không có mã khớp bộ lọc đang chọn.','trading-watch-caption'));return;}
    const table=el('table',null,'trading-table');
    const caption=el('caption',historical?'Mã theo mẫu hình của phiên cũ':'Bảng tín hiệu theo mẫu hình','trading-visually-hidden');
    const fields=['Mã CP','Sàn','Chiến lược','Trạng thái','Vùng mua','TP1 (Hồi)','TP2 (Mạnh)','Cắt lỗ (SL)','R:R','GTGD (20p)'];
    const thead=el('thead'),headers=el('tr');
    for(const label of fields){const th=el('th',label);th.scope='col';headers.append(th);}
    thead.append(headers);const tbody=el('tbody');
    for(const p of rows.slice(offset,offset+PAGE_SIZE)){
      const row=el('tr');row.dataset.tradingStatus=p.status;
      const key=el('button',p.ticker,'btn small trading-ticker');key.type='button';key.dataset.tradingTicker=p.ticker;
      key.setAttribute('aria-haspopup','dialog');key.setAttribute('aria-label',p.ticker+' · '+p.label+(historical?' · Xem lại phiên cũ':''));
      key.onclick=()=>{render();if(key.isConnected)openPlan(p,key,source,historical);};
      const th=el('th');th.scope='row';th.append(key);row.append(th);
      if(source==='live'){const live=el('small',null,'tracker-live-quote');live.hidden=true;live.dataset.liveSymbol=p.ticker;live.dataset.liveExchange=p.exchange;th.append(live);}
      const ex=el('td',p.exchange);ex.dataset.tradingExchange='';
      const setup=el('td',p.label);setup.dataset.label='Chiến lược';
      const status=el('td');status.dataset.label='Trạng thái';
      status.append(el('span',signalLabel(p),'trading-signal trading-signal-'+p.status.toLowerCase()));
      if(historical)status.append(el('small','Xem lại phiên cũ','trading-archive-tag'));
      row.append(ex,setup,status);
      for(const [label,field,value] of planFields(p)){
        const cell=el('td',value,'trading-cell-number');cell.dataset.label=label;cell.dataset.tradingField=field;row.append(cell);
      }
      tbody.append(row);
    }
    table.append(caption,thead,tbody);list.replaceChildren(table);window.TrackerMarketDataService?.repaint();
  }
  function schedule(){if(!deferred)deferred=requestAnimationFrame(()=>{deferred=0;render();});}
  // Chọn sẵn một mẫu hồi kỹ thuật khi mở từ khu Bộ lọc. Chỉ đổi ô lọc mẫu hình, không đổi bộ quét.
  function setSetup(key){
    render();
    if(!method)return false;
    const value=String(key||'');
    if(value&&![...method.options].some(o=>o.value===value))return false;
    method.value=value;offset=0;draw();return true;
  }
  window.TrackerTradingUI=Object.freeze({render,setSetup});
  window.addEventListener('tracker-data-status',schedule);
  document.addEventListener('tracker-session',()=>{clearMatched();schedule();});
  window.addEventListener('focus',schedule);
  setInterval(()=>{if(!document.hidden)schedule();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  document.addEventListener('DOMContentLoaded',()=>{mount();schedule();},{once:true});
})();
