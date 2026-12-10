(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const el=(tag,value,className)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(className)n.className=className;return n;};
  const prices=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
  const ratios=new Intl.NumberFormat('vi-VN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const price=v=>Number.isFinite(v)?prices.format(v)+' đ':'—';
  const dateLabel=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v.split('-').reverse().join('/'):'—';
  const PAGE_SIZE=25;
  const exchanges=new Set(["HOSE","HNX","UPCOM"]);
  let controls,confirmedTab,watchTab,search,pager,pageText,back,next,view=null,manualView=false,offset=0;
  let panel,note,list,dialog,example,chart,opener,deferred,rendered,cached,activePlan,fixtures,importToggle,importLabel,approvedImport=null,showExample=false;
  const builtInSources=[
    ['Kênh giá và vượt cản','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/support-and-resistance'],
    ['Đo biến động ATR','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/atr'],
    ['Quy tắc của John Bollinger','https://www.bollingerbands.com/bollinger-band-rules'],
    ['Phân kỳ RSI','https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/RSI'],
    ['Thanh toán T+2 tại VSDC','https://vsdc.vn/vi/sd/XAz40d2Q-9j569TvBgLQaQ']
  ];
  function formatRange(p){return p.entryLow===p.entryHigh?price(p.entryLow):price(p.entryLow)+' – '+price(p.entryHigh);}
  function statusText(result,input,source){
    const count=result.plans.length;
    if(source==='example'||source==='demo')return 'Dữ liệu giả lập · Không dùng để giao dịch.';
    if(!input.viewDate)return 'Chưa có dữ liệu. Mở Chi tiết dữ liệu hoặc nạp CSV cuối phiên để xem danh sách mã.';
    if(input.meta?.snapshotKind==='IMPORT'&&!input.confirmedImport)return 'Xác nhận CSV là dữ liệu cuối phiên trước khi quét.';
    if(['STALE','DELAYED'].includes(input.dataStatus)){
      const expected=input.expectedSession&&input.expectedSession!==input.viewDate?' · Phiên cần cập nhật '+dateLabel(input.expectedSession):'';
      return 'Dữ liệu trễ · Đang xem phiên '+dateLabel(input.viewDate)+expected+'. Chỉ tra cứu mã, không có tín hiệu mới.';
    }
    if(result.status==='blocked')return 'Chưa có tín hiệu · '+(result.reason||'Dữ liệu chưa được xác minh.');
    return (count?count+' mã đạt đủ điều kiện':'Không có mã đạt đủ điều kiện')+' · Phiên '+dateLabel(input.asOf);
  }
  // This is a searchable quote list, not an alternate signal scanner.
  function watchRows(input,result){
    const {meta,isDemo,viewDate}=input;
    if(!viewDate||!window.TrackerDataQuality?.dateValid(viewDate)||(!isDemo&&
        (!['FRESH','DELAYED','STALE'].includes(input.dataStatus)||
         !(meta?.snapshotKind==='EOD'||(meta?.snapshotKind==='IMPORT'&&input.confirmedImport)))))return [];
    const live=new Set(result.plans.map(p=>p.ticker)),seen=new Set(),out=[];
    for(const m of input.metrics){
      if(!m||!(/^[A-Z0-9]{3}$/).test(m.ticker)||live.has(m.ticker)||seen.has(m.ticker)||!exchanges.has(m.exchange)||
         m.referenceOnly||m.quantSignalBlocked||m.quantDataWarning||m.liquidityPass!==true||
         m.date!==viewDate||m.dataQuality!=='D0')continue;
      const last=m.rows?.at(-1);
      if(last?.date!==viewDate||last.ticker!==m.ticker||last.close!==m.close||last.volume<=0||
         !window.TrackerDataQuality.validBar(last,true))continue;
      seen.add(m.ticker);
      out.push({ticker:m.ticker,exchange:m.exchange,asOf:viewDate,close:last.close,liquidity:Number.isFinite(m.avgValue20B)?m.avgValue20B:0,
        label:m.distributionPass?'Cảnh báo phân phối':m.avoidPass?'Không ưu tiên':m.setupSummary||'Chưa có mẫu hình rõ'});
    }
    return out.sort((a,b)=>b.liquidity-a.liquidity||a.ticker.localeCompare(b.ticker));
  }
  function mount(){
    if(panel)return true;
    panel=$('tradingPanel');if(!panel)return false;
    const head=el('header',null,'trading-head'),titles=el('div');
    titles.append(el('h1','Trading'),el('p','Chọn mã để xem kế hoạch đã xác nhận hoặc tra cứu phiên gần nhất.','trading-sub'));
    head.append(titles);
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
    const tabs=el('div',null,'trading-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Loại danh sách Trading');
    const choose=mode=>{view=mode;manualView=true;offset=0;draw();};
    confirmedTab=el('button','Đã xác nhận','btn small');confirmedTab.type='button';confirmedTab.dataset.tradingView='confirmed';confirmedTab.onclick=()=>choose('confirmed');
    watchTab=el('button','Theo dõi','btn small');watchTab.type='button';watchTab.dataset.tradingView='watch';watchTab.onclick=()=>choose('watch');
    tabs.append(confirmedTab,watchTab);
    search=el('input');search.type='search';search.setAttribute('aria-label','Tìm mã Trading');search.placeholder='Tìm mã (VD: FPT)';
    search.oninput=()=>{offset=0;draw();};controls.append(tabs,search);
    list=el('div',null,'trading-plans');list.id='tradingPlans';
    pager=el('nav',null,'trading-pager');pager.setAttribute('aria-label','Trang danh sách Trading');pager.hidden=true;
    back=el('button','Trang trước','btn small');back.type='button';back.onclick=()=>{offset-=PAGE_SIZE;draw();};
    next=el('button','Trang sau','btn small');next.type='button';next.onclick=()=>{offset+=PAGE_SIZE;draw();};
    pageText=el('span');pageText.setAttribute('role','status');pager.append(back,pageText,next);
    const more=el('details',null,'trading-sources');more.append(el('summary','Phương pháp và giới hạn'),
      el('p','Quét nến ngày đã đóng: vượt đỉnh 20 phiên có khối lượng, nhịp chỉnh lấy lại MA20, hồi vào dải Bollinger và phân kỳ dương RSI. Chỉ mục Đã xác nhận có vùng mua, chốt lời và cắt lỗ. Mục Theo dõi liệt kê mã đủ thanh khoản để tra cứu, không phải tín hiệu mua.'));
    const links=el('ul');for(const [name,url] of builtInSources){const li=el('li'),a=el('a',name);a.href=url;a.target='_blank';a.rel='noopener noreferrer';li.append(a);links.append(li);}more.append(links);
    panel.replaceChildren(head,note,importLabel,controls,list,pager,more);
    dialog=el('dialog');dialog.id='tradingPlanDetail';dialog.setAttribute('aria-labelledby','tradingPlanTitle');
    dialog.addEventListener('close',()=>{const target=opener;activePlan=null;opener=null;if(target?.isConnected&&target.getClientRects().length)target.focus({preventScroll:true});});
    dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close();});
    document.body.append(dialog);return true;
  }
  function openPlan(p,button,source){
    opener=button;activePlan=p;
    const header=el('header'),title=el('h2',p.ticker+' · '+p.label);title.id='tradingPlanTitle';
    const close=el('button','Đóng','btn small');close.type='button';close.onclick=()=>dialog.close();header.append(title,close);
    const meta=el('p',(source==='live'?'':'Giả lập · ')+p.exchange+' · Tín hiệu cuối phiên '+dateLabel(p.asOf),'trading-sub');
    const levels=el('dl',null,'trading-levels');
    for(const [label,value] of [['Vùng mua',formatRange(p)],['Chốt lời',price(p.target)],['Cắt lỗ',price(p.stop)]]){
      const block=el('div');block.append(el('dt',label),el('dd',value));levels.append(block);
    }
    const why=el('section'),whyTitle=el('h3','Lý do mua');why.append(whyTitle,el('p',p.reason));
    const rate=window.TrackerTradingEngine?.FRICTION;
    const cost=rate&&Number.isFinite(rate.entryRate)&&Number.isFinite(rate.exitRate)?' (giả định '+prices.format(rate.entryRate*100)+'% lúc mua và '+prices.format(rate.exitRate*100)+'% lúc bán)':' (chi phí giả định)';
    const risk=el('p','Lợi nhuận/rủi ro tại mép trên vùng mua: '+ratios.format(p.rr)+':1 sau chi phí'+cost+'.');
    const timing=el('p','Chỉ xem xét từ phiên kế tiếp, tối đa '+p.entrySessions+' phiên nếu còn đủ điều kiện. Không mua đuổi ngoài vùng; rà soát thoát sau '+p.holdSessions+' phiên nếu đã khớp. Tracker quét lại mỗi cuối phiên.');
    const constraint=el('p','Mức giá tính theo dữ liệu nguồn, không làm tròn theo bước giá và không tự đặt lệnh. Với lô mới mua, tính đến T+2; giá có thể xuyên mức cắt lỗ hoặc không khớp khi nằm sàn. Kiểm tra giá giao dịch thực tế và sự kiện doanh nghiệp.','trading-sub');
    chart=el('button','Mở biểu đồ mã','btn small');chart.type='button';
    chart.onclick=()=>{dialog.close();window.openTrackerTicker?.(p.ticker);};
    if(source==='example')chart.hidden=true;
    dialog.replaceChildren(header,meta,levels,why,risk,timing,constraint,chart);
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
    const state=window.TrackerDataBridge?.getState(),engine=window.TrackerTradingEngine;
    const real=!!state?.rawRows?.length&&!state?.dataMeta?.isDemo;
    if(real)showExample=false;
    if(approvedImport&&approvedImport!==state?.rawRows)approvedImport=null;
    importLabel.hidden=!(real&&state?.dataMeta?.snapshotKind==='IMPORT');
    importToggle.checked=!!approvedImport;
    if(example){example.hidden=real;example.textContent=showExample?'Thoát ví dụ':'Xem ví dụ giả lập';}
    const source=showExample&&fixtures?'example':state?.dataMeta?.isDemo?'demo':'live';
    const input=source==='example'?{...fixtures,viewDate:fixtures.asOf}:toInput(state);
    const metaKey=JSON.stringify([input.meta?.snapshotId,input.meta?.snapshotKind,input.meta?.asOf,input.meta?.isDemo,
      Boolean(input.meta?.refreshError),input.meta?.publicationRun?.status,input.confirmedImport,input.marketRegime?.key,input.expectedSession]);
    if(cached?.metaKey!==metaKey||cached?.metrics!==input.metrics||cached?.asOf!==input.asOf||cached?.marketRegime!==input.marketRegime||cached?.dataStatus!==input.dataStatus||cached?.isDemo!==input.isDemo||cached?.activeQualityGroup!==input.activeQualityGroup||cached?.engine!==engine){
      const result=engine?.scan(input)||{status:'blocked',plans:[]};
      cached={...input,engine,result,metaKey};
    }
    const result=cached.result;
    if(rendered?.result===result&&rendered?.source===source)return;
    const closedStale=dialog.open&&activePlan;
    if(closedStale)dialog.close();
    const hadPlans=rendered?.result?.plans?.length>0;
    if(rendered?.source!==source||rendered?.input.viewDate!==input.viewDate){search.value='';view=null;manualView=false;}
    const watch=watchRows(input,result);
    rendered={result,source,input,watch};
    if(!result.plans.length&&hadPlans&&watch.length)manualView=false;
    if(view===null||!manualView)view=result.plans.length?'confirmed':'watch';
    offset=0;
    note.dataset.kind=source!=='live'?'demo':input.dataStatus==='STALE'||input.dataStatus==='DELAYED'?'delayed':result.status;
    note.textContent=statusText(result,input,source);
    draw();
    if(closedStale)note.focus({preventScroll:true});
  }
  function openWatch(p,button){
    opener=button;activePlan=p;
    const {input,source}=rendered;
    const header=el('header'),title=el('h2',p.ticker+' · Theo dõi');title.id='tradingPlanTitle';
    const close=el('button','Đóng','btn small');close.type='button';close.onclick=()=>dialog.close();header.append(title,close);
    const meta=el('p',(source==='live'?'':'Giả lập · ')+p.exchange+' · Phiên '+dateLabel(p.asOf),'trading-sub');
    const label=el('p','Giá đóng cửa: '+price(p.close)+' · '+p.label);
    const why=el('p',['STALE','DELAYED'].includes(input.dataStatus)&&source==='live'?
      'Dữ liệu đang trễ. Chờ phiên mới được xác nhận để xem vùng mua, chốt lời và cắt lỗ.':
      'Mã chưa có kế hoạch Trading được xác nhận. Không hiển thị vùng mua, chốt lời hoặc cắt lỗ.');
    const chart=el('button','Mở biểu đồ mã','btn small');chart.type='button';chart.hidden=source==='example';
    chart.onclick=()=>{dialog.close();window.openTrackerTicker?.(p.ticker);};
    dialog.replaceChildren(header,meta,label,why,chart);
    if(!dialog.open)dialog.showModal();
    close.focus();
  }
  function draw(){
    if(!rendered)return;
    const {result,source,watch}=rendered;
    const confirmed=view==='confirmed';
    confirmedTab.textContent='Đã xác nhận ('+result.plans.length+')';
    watchTab.textContent='Theo dõi ('+watch.length+')';
    confirmedTab.setAttribute('aria-pressed',String(confirmed));
    watchTab.setAttribute('aria-pressed',String(!confirmed));
    controls.hidden=!result.plans.length&&!watch.length&&!rendered.input.viewDate;
    list.setAttribute('aria-label',confirmed?'Danh sách mã đã xác nhận':'Danh sách mã theo dõi');
    const query=search.value.trim().toUpperCase();
    const rows=(confirmed?result.plans:watch).filter(p=>!query||p.ticker.includes(query));
    offset=Math.max(0,Math.min(offset,Math.max(0,Math.ceil(rows.length/PAGE_SIZE)-1)*PAGE_SIZE));
    pager.hidden=rows.length<=PAGE_SIZE;
    pageText.textContent=rows.length?(offset+1)+'–'+Math.min(offset+PAGE_SIZE,rows.length)+' / '+rows.length:'';
    back.disabled=offset===0;next.disabled=offset+PAGE_SIZE>=rows.length;
    const nodes=[];
    if(rows.length){
      if(!confirmed)nodes.push(el('p','Tra cứu mã đủ thanh khoản. Danh sách này không phải tín hiệu mua.','trading-watch-caption'));
      const headers=el('div',null,'trading-columns');
      for(const label of ['Mã',confirmed?'Mẫu hình xác nhận':'Tín hiệu trong Sàng lọc','Giá cuối phiên',confirmed?'Lãi/rủi ro':'Trạng thái'])headers.append(el('span',label));
      nodes.push(headers);
    }else if(!controls.hidden){
      nodes.push(el('p',query?'Không có mã khớp. Thử đổi nhóm hoặc từ khóa.':confirmed?
        'Chưa có mã xác nhận. Chuyển sang Theo dõi để tra cứu.':'Không có mã đủ dữ liệu và thanh khoản trong phiên đang xem.','trading-watch-caption'));
    }
    for(const p of rows.slice(offset,offset+PAGE_SIZE)){
      const row=el('button',null,'trading-row');row.type='button';
      row.dataset[confirmed?'tradingTicker':'tradingWatch']=p.ticker;
      row.setAttribute('aria-haspopup','dialog');
      const key=el('span'),ex=el('small',p.exchange);ex.dataset.tradingExchange='';key.append(el('b',p.ticker),ex);
      row.append(key,el('span',p.label),el('span',price(p.close),'trading-close'),el('span',confirmed?ratios.format(p.rr)+':1':'Chưa xác nhận',confirmed?'trading-ratio':'trading-watch-badge'));
      row.onclick=()=>{render();if(row.isConnected){if(confirmed)openPlan(p,row,source);else openWatch(p,row);}};
      nodes.push(row);
    }
    list.replaceChildren(...nodes);
  }
  function schedule(){if(!deferred)deferred=requestAnimationFrame(()=>{deferred=0;render();});}
  window.TrackerTradingUI=Object.freeze({render});
  window.addEventListener('tracker-data-status',schedule);
  document.addEventListener('tracker-session',()=>{if(dialog?.open)dialog.close();schedule();});
  window.addEventListener('focus',schedule);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  document.addEventListener('DOMContentLoaded',()=>{mount();schedule();},{once:true});
})();
