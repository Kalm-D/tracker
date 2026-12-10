(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const el=(tag,value,className)=>{const n=document.createElement(tag);if(value!=null)n.textContent=value;if(className)n.className=className;return n;};
  const prices=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
  const ratios=new Intl.NumberFormat('vi-VN',{minimumFractionDigits:2,maximumFractionDigits:2});
  const price=v=>Number.isFinite(v)?prices.format(v)+' đ':'—';
  const dateLabel=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)?v.split('-').reverse().join('/'):'—';
  const PAGE_SIZE=25;
  let controls,method,search,pager,pageText,back,next,offset=0;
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
    if(source==='example'||source==='demo')return 'Dữ liệu giả lập · Không dùng để giao dịch.';
    if(!input.viewDate)return 'Chưa có dữ liệu. Cần dữ liệu cuối phiên đã xác nhận để quét Trading.';
    if(input.meta?.snapshotKind==='IMPORT'&&!input.confirmedImport)return 'Xác nhận CSV là dữ liệu cuối phiên trước khi quét.';
    if(['STALE','DELAYED'].includes(input.dataStatus)){
      const expected=input.expectedSession&&input.expectedSession!==input.viewDate?' · Đang chờ phiên '+dateLabel(input.expectedSession):'';
      const base='Dữ liệu trễ · Phiên đang xem '+dateLabel(input.viewDate)+expected+'. ';
      return base+(result.status==='historical'?result.plans.length+' mã đạt điều kiện ở phiên này, chỉ xem lại, không dùng để vào lệnh.':'Chưa có tín hiệu mới đã xác nhận.');
    }
    if(result.status==='blocked')return 'Chưa có tín hiệu · '+(result.reason||'Dữ liệu chưa được xác minh.');
    const count=result.plans.length,checked=Number.isInteger(result.evaluated)?' / '+result.evaluated+' mã đủ điều kiện dữ liệu để quét':'';
    return (count?count+' mã đạt tiêu chí'+checked:'Không có mã đạt đủ điều kiện'+(result.evaluated===0?' · Không có mã qua bộ lọc dữ liệu và thanh khoản':''))
      +' · Phiên '+dateLabel(input.asOf);
  }
  function mount(){
    if(panel)return true;
    panel=$('tradingPanel');if(!panel)return false;
    const head=el('header',null,'trading-head'),titles=el('div');
    titles.append(el('h1','Trading'),el('p','Chỉ liệt kê mã đạt mẫu hình và có đủ vùng mua, chốt lời, cắt lỗ.','trading-sub'));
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
    method=el('select');method.setAttribute('aria-label','Lọc mẫu hình Trading');
    const all=el('option','Tất cả mẫu hình');all.value='';method.append(all);
    for(const [key,label] of Object.entries(window.TrackerTradingEngine?.SETUPS||{})){
      const option=el('option',label);option.value=key;method.append(option);
    }
    method.onchange=()=>{offset=0;draw();};
    search=el('input');search.type='search';search.setAttribute('aria-label','Tìm mã Trading');search.placeholder='Tìm trong mã đạt';
    search.oninput=()=>{offset=0;draw();};controls.append(method,search);
    list=el('div',null,'trading-plans');list.id='tradingPlans';
    pager=el('nav',null,'trading-pager');pager.setAttribute('aria-label','Trang danh sách Trading');pager.hidden=true;
    back=el('button','Trang trước','btn small');back.type='button';back.onclick=()=>{offset-=PAGE_SIZE;draw();};
    next=el('button','Trang sau','btn small');next.type='button';next.onclick=()=>{offset+=PAGE_SIZE;draw();};
    pageText=el('span');pageText.setAttribute('role','status');pager.append(back,pageText,next);
    const more=el('details',null,'trading-sources');more.append(el('summary','Phương pháp và giới hạn'),
      el('p','Quét nến ngày đã đóng: vượt đỉnh 20 phiên có khối lượng, nhịp chỉnh lấy lại MA20, hồi vào dải Bollinger và phân kỳ dương RSI. Chỉ hiện mã qua xác nhận mẫu hình, thanh khoản và lợi nhuận/rủi ro sau chi phí giả định. Không có mã đạt thì không chèn mã thay thế.'));
    const links=el('ul');for(const [name,url] of builtInSources){const li=el('li'),a=el('a',name);a.href=url;a.target='_blank';a.rel='noopener noreferrer';li.append(a);links.append(li);}more.append(links);
    panel.replaceChildren(head,note,importLabel,controls,list,pager,more);
    dialog=el('dialog');dialog.id='tradingPlanDetail';dialog.setAttribute('aria-labelledby','tradingPlanTitle');
    dialog.addEventListener('close',()=>{const target=opener;activePlan=null;opener=null;if(target?.isConnected&&target.getClientRects().length)target.focus({preventScroll:true});});
    dialog.addEventListener('click',e=>{if(e.target!==dialog)return;const b=dialog.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)dialog.close();});
    document.body.append(dialog);return true;
  }
  function openPlan(p,button,source,historical){
    opener=button;activePlan=p;
    const header=el('header'),title=el('h2',p.ticker+' · '+p.label);title.id='tradingPlanTitle';
    const close=el('button','Đóng','btn small');close.type='button';close.onclick=()=>dialog.close();header.append(title,close);
    const meta=el('p',(historical?'Xem lại · Không dùng để vào lệnh · ':source==='live'?'':'Giả lập · ')+p.exchange+' · Tín hiệu cuối phiên '+dateLabel(p.asOf),'trading-sub');
    const levels=el('dl',null,'trading-levels');
    for(const [label,value] of [['Vùng mua',formatRange(p)],['Chốt lời',price(p.target)],['Cắt lỗ',price(p.stop)]]){
      const block=el('div');block.append(el('dt',label),el('dd',value));levels.append(block);
    }
    const why=el('section'),whyTitle=el('h3','Lý do mua');why.append(whyTitle,el('p',p.reason));
    const rate=window.TrackerTradingEngine?.FRICTION;
    const cost=rate&&Number.isFinite(rate.entryRate)&&Number.isFinite(rate.exitRate)?' (giả định '+prices.format(rate.entryRate*100)+'% lúc mua và '+prices.format(rate.exitRate*100)+'% lúc bán)':' (chi phí giả định)';
    const risk=el('p','Lợi nhuận/rủi ro tại mép trên vùng mua: '+ratios.format(p.rr)+':1 sau chi phí'+cost+'.');
    const timing=el('p',historical?'Các giá bên trên là mức tính tại phiên '+dateLabel(p.asOf)+'. Chờ phiên mới để xác nhận lại; không áp dụng vùng giá này cho lệnh hiện tại.':'Chỉ xem xét từ phiên kế tiếp, tối đa '+p.entrySessions+' phiên nếu còn đủ điều kiện. Không mua đuổi ngoài vùng; rà soát thoát sau '+p.holdSessions+' phiên nếu đã khớp. Tracker quét lại mỗi cuối phiên.');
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
      Boolean(input.meta?.refreshError),input.meta?.validation?.invalidRows,input.meta?.publicationRun?.status,input.confirmedImport,input.marketRegime?.key,input.expectedSession]);
    if(cached?.metaKey!==metaKey||cached?.metrics!==input.metrics||cached?.asOf!==input.asOf||cached?.marketRegime!==input.marketRegime||cached?.dataStatus!==input.dataStatus||cached?.isDemo!==input.isDemo||cached?.activeQualityGroup!==input.activeQualityGroup||cached?.engine!==engine){
      let result=engine?.scan(input)||{status:'blocked',plans:[]};
      if(source==='live'&&result.status==='blocked'){
        const prior=engine?.scanHistorical(input);
        if(prior?.status==='historical')result=prior;
      }
      cached={...input,engine,result,metaKey};
    }
    const result=cached.result;
    if(rendered?.result===result&&rendered?.source===source)return;
    const closedStale=dialog.open&&activePlan;
    if(closedStale)dialog.close();
    if(rendered?.source!==source||rendered?.input.viewDate!==input.viewDate){search.value='';method.value='';}
    rendered={result,source,input};
    offset=0;
    note.dataset.kind=source!=='live'?'demo':input.dataStatus==='STALE'||input.dataStatus==='DELAYED'?'delayed':result.status;
    note.textContent=statusText(result,input,source);
    if(result.status==='historical'&&!result.plans.length)note.textContent+=' Không có mã đạt tiêu chí; không thêm mã chỉ vì đủ thanh khoản.';
    draw();
    if(closedStale)note.focus({preventScroll:true});
  }
  function draw(){
    if(!rendered)return;
    const {result,source}=rendered,historical=result.status==='historical';
    controls.hidden=!result.plans.length;
    list.setAttribute('aria-label',historical?'Kế hoạch của phiên cũ':'Danh sách mã đạt tiêu chí Trading');
    if(!result.plans.length){list.replaceChildren();pager.hidden=true;return;}
    const query=search.value.trim().toUpperCase();
    const rows=result.plans.filter(p=>(!query||p.ticker.includes(query))&&(!method.value||p.setup===method.value));
    offset=Math.max(0,Math.min(offset,Math.max(0,Math.ceil(rows.length/PAGE_SIZE)-1)*PAGE_SIZE));
    pager.hidden=rows.length<=PAGE_SIZE;
    pageText.textContent=rows.length?(offset+1)+'–'+Math.min(offset+PAGE_SIZE,rows.length)+' / '+rows.length:'';
    back.disabled=offset===0;next.disabled=offset+PAGE_SIZE>=rows.length;
    const nodes=[];
    if(rows.length){
      const headers=el('div',null,'trading-columns');headers.setAttribute('aria-hidden','true');
      for(const label of ['Mã','Mẫu hình','Vùng mua','Chốt lời','Cắt lỗ','Lãi/rủi ro'])headers.append(el('span',label));
      nodes.push(headers);
    }else nodes.push(el('p','Không có mã khớp bộ lọc đang chọn.','trading-watch-caption'));
    for(const p of rows.slice(offset,offset+PAGE_SIZE)){
      const row=el('button',null,'trading-row');row.type='button';row.dataset.tradingTicker=p.ticker;
      row.setAttribute('aria-haspopup','dialog');
      row.setAttribute('aria-label',p.ticker+' · '+p.label+(historical?' · Xem lại phiên cũ':''));
      const key=el('span'),ex=el('small',p.exchange);ex.dataset.tradingExchange='';key.append(el('b',p.ticker),ex);
      const setup=el('span',p.label,'trading-setup');
      if(historical)setup.append(el('small','Xem lại · Không vào lệnh','trading-archive-tag'));
      row.append(key,setup);
      for(const [label,value,cls] of [['Vùng mua',formatRange(p),'buy'],['Chốt lời',price(p.target),'take'],['Cắt lỗ',price(p.stop),'stop'],['Lãi/rủi ro',ratios.format(p.rr)+':1','rr']]){
        const level=el('span',null,'trading-quote trading-'+cls);
        level.append(el('small',label),el('span',value));row.append(level);
      }
      row.onclick=()=>{render();if(row.isConnected)openPlan(p,row,source,historical);};
      nodes.push(row);
    }
    list.replaceChildren(...nodes);
  }
  function schedule(){if(!deferred)deferred=requestAnimationFrame(()=>{deferred=0;render();});}
  window.TrackerTradingUI=Object.freeze({render});
  window.addEventListener('tracker-data-status',schedule);
  document.addEventListener('tracker-session',()=>{if(dialog?.open)dialog.close();schedule();});
  window.addEventListener('focus',schedule);
  setInterval(()=>{if(!document.hidden)schedule();},60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  document.addEventListener('DOMContentLoaded',()=>{mount();schedule();},{once:true});
})();
