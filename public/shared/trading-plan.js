/* Kế hoạch độc lập: chỉ đọc OHLCV, không ghi vào điểm số hoặc Backtest. */
(function(root,factory){const node=typeof module==='object'&&module.exports;const api=factory(node?require('./tracker-engine.js'):root.TrackerEngine,node?require('./data-quality.js'):root.TrackerDataQuality);if(node)module.exports=api;else root.TrackerTradingPlan=api;})(globalThis,function(E,Q){
  'use strict';
  const VERSION='trading-plan-v1';
  function rewardRisk(entry,stop,target,unit='VND',targetUnit=unit){
    if(unit!=='VND'||targetUnit!==unit||![entry,stop,target].every(Number.isFinite)||!(0<stop&&stop<entry&&entry<target))return null;
    return (target-entry)/(entry-stop);
  }
  function evaluate({ticker,rows=[],asOf,meta={},now,settings={},dataStatus}={}){
    const cfg={...E.DEFAULTS,...settings},date=asOf||meta.asOf;
    const result={version:VERSION,date:date||null,source:meta.source||'Chưa xác minh',unit:'VND',reason:'',scenarios:['A','B'].map(id=>({id,status:'chưa đủ dữ liệu',pivot:null,stop:null,entry:null,eventDate:null,confirmationDate:null,evidence:''}))};
    const fail=reason=>{result.reason=reason;return result;};
    if(!E.isPlainStockTicker(ticker)||E.isBenchmarkOrIndexTicker(ticker,cfg.benchmarkTicker))return fail('Chỉ lập kế hoạch mua cổ phiếu cơ sở.');
    if(dataStatus&&dataStatus!=='FRESH')return fail('Data Quality đang '+dataStatus+'; chưa xác nhận tín hiệu mới.');
    if(!Q.dateValid(date)||!now||!Number.isFinite(new Date(now).getTime()))return fail('Thiếu phiên phân tích hoặc thời điểm kiểm tra.');
    const quality=Q.assess(meta,new Date(now));result.expectedSession=quality.expectedSession;
    // Cắt trước mọi phép tính: thêm dữ liệu tương lai không đổi kết quả tại date.
    const history=rows.filter(r=>r.date<=date).slice().sort((a,b)=>a.date.localeCompare(b.date));
    result.dataDate=history.at(-1)?.date||null;
    if(Q.transferPause(quality.expectedSession,ticker,meta,history.at(-1)))return fail('Tạm ngừng do chuyển sàn HNX → HOSE. Không tạo tín hiệu mới.');
    if(Q.transferMember(ticker,meta,history.at(-1))&&date>=Q.HNX_TRANSFER.resume&&history.at(-1)?.exchange!=='HOSE')return fail('Chờ dữ liệu HOSE xác thực sau chuyển sàn.');
    if(meta.publicationRun?.status==='FAILED'||quality.status!=='FRESH'||date!==quality.expectedSession||meta.asOf!==date||meta.snapshotKind!=='EOD'||meta.isDemo!==false||!meta.source||meta.validation?.invalidRows)return fail('Chưa xác minh EOD mới nhất: '+(quality.reasons.join(' ')||'Cần nguồn, loại EOD và phiên trùng phiên hoàn tất dự kiến.'));
    if(!Number.isInteger(cfg.baseDays)||cfg.baseDays<4||!Number.isFinite(cfg.breakVolMultiple)||cfg.breakVolMultiple<1)return fail('Cấu hình nền hoặc ngưỡng volume không hợp lệ.');
    const needed=Math.max(50,cfg.baseDays);
    if(history.length<needed+1||history.at(-1)?.date!==date)return fail('Thiếu lịch sử nền/volume hoặc mã chưa có phiên mới nhất.');
    if(history.some(r=>!Q.validBar(r))||new Set(history.map(r=>r.date)).size!==history.length)return fail('OHLCV sai hoặc trùng phiên; chưa lập kế hoạch.');
    let anchor=null,lastSetup=null;
    for(let i=needed;i<history.length;i++){
      const prior=history.slice(0,i),bar=history[i],previous=history[i-1];
      const window=history.slice(i-needed,i+1);
      const continuous=window.every((r,j)=>Q.trading(r.date)&&!Q.transferPause(r.date,ticker,meta,r)&&(!j||Q.priorSymbolSession(r.date,ticker,meta,r)===window[j-1].date));
      if(!continuous){anchor=null;lastSetup=null;continue;}
      const avg=E.avg(prior.slice(-50).map(r=>r.volume));
      const base=E.detectBase(prior,cfg,avg,E.ma(prior.map(r=>r.close),50));
      // Giữ nguyên TB50 (có phiên đang xét) của detectBreakout trong engine.
      const volumeAverage=E.avg(history.slice(i-49,i+1).map(r=>r.volume));
      const breakout=E.detectBreakout(history.slice(0,i+1),cfg,base.pivot,volumeAverage);
      lastSetup={base,volumeAverage,bar,previous};
      if(anchor&&!anchor.invalidDate){
        if(bar.close<anchor.pivot)anchor.invalidDate=bar.date;
        else if(!anchor.retestDate&&bar.date>anchor.date&&bar.low<=anchor.pivot&&bar.high>=anchor.pivot&&bar.close>anchor.pivot)anchor.retestDate=bar.date;
      }
      const crossed=previous.close<=base.pivot&&bar.close>base.pivot;
      if((!anchor||anchor.invalidDate&&anchor.invalidDate!==bar.date)&&base.pass&&crossed&&bar.volume>0&&bar.volume>=volumeAverage*cfg.breakVolMultiple&&breakout.pass){
        anchor={date:bar.date,pivot:base.pivot,stop:E.riskStop(prior,base.pivot,base.pivot),baseDate:previous.date,close:bar.close,volume:bar.volume,volumeAverage,invalidDate:null,retestDate:null};
      }
    }
    if(!lastSetup)return fail('Thiếu phiên liên tục trong cửa sổ nền/TB50; không suy diễn qua khoảng trống.');
    const {base,volumeAverage,bar}=lastSetup;
    const a=result.scenarios[0],b=result.scenarios[1];
    const pivot=anchor?.pivot||(base.pass?base.pivot:null);
    const stop=anchor?.stop||(base.pass?E.riskStop(history.slice(0,-1),pivot,pivot):null);
    for(const s of result.scenarios){s.pivot=pivot;s.stop=Number.isFinite(stop)&&stop>0&&stop<pivot?stop:null;s.eventDate=anchor?.date||null;s.baseDate=anchor?.baseDate||history.at(-2).date;s.entry=pivot;s.status='đang chờ';}
    a.evidence=`Nền phiên trước: ${base.status}. Đóng cửa ${bar.close}; volume ${bar.volume}; TB50 ${volumeAverage}; yêu cầu ≥ ${cfg.breakVolMultiple} × TB50 và chuyển từ đóng cửa ≤ pivot sang > pivot.`;
    b.evidence='Điều kiện: có phiên vượt nền đủ volume trước; sau đó thấp nhất ≤ pivot ≤ cao nhất và đóng cửa > pivot cố định. Chạm giá đơn thuần chưa xác nhận.';
    if(!anchor){b.pivot=null;b.stop=null;b.entry=null;if(!base.pass)a.evidence+=' Chưa có nền đạt điều kiện; chưa xác lập vùng vào/stop.';}
    else{
      const evidence=`Vượt nền ${anchor.date}, pivot từ nền ${anchor.baseDate}; đóng cửa ${anchor.close} > pivot ${anchor.pivot}; volume ${anchor.volume} ≥ ${cfg.breakVolMultiple} × TB50 ${anchor.volumeAverage}.`;
      a.evidence=evidence+(anchor.date===date?' Đóng cửa xác nhận trong phiên đang xem.':' Đây là sự kiện lịch sử, không phát tín hiệu mua mới.');
      b.evidence=evidence+' '+b.evidence+` Phiên ${date}: thấp nhất ${bar.low}, cao nhất ${bar.high}, đóng cửa ${bar.close}.`;
      if(anchor.invalidDate){for(const s of result.scenarios){s.status='mất hiệu lực';s.entry=null;s.evidence+=` Đóng cửa dưới pivot ngày ${anchor.invalidDate}; kịch bản đã hủy.`;}}
      else{
        if(anchor.date===date){a.status='đã xác nhận';a.confirmationDate=date;a.entry=bar.close;}
        if(anchor.retestDate===date){b.status='đã xác nhận';b.confirmationDate=date;b.entry=bar.close;}
        else if(anchor.retestDate)b.evidence+=` Kiểm định đã xác nhận ${anchor.retestDate}; không phát lại tín hiệu.`;
      }
    }
    return result;
  }
  const escape=value=>String(value??'—').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const price=value=>Number.isFinite(value)?value.toLocaleString('vi-VN',{maximumFractionDigits:2})+' VND':'—';
  function render(plan){
    return `<h3>Kế hoạch giao dịch</h3><p>Kế hoạch theo điều kiện, không phải lệnh hoặc dự báo chắc chắn. Giá theo VND/cổ phiếu.</p>${plan.reason?`<p role="status">${escape(plan.reason)}</p>`:''}<div class="trade-plan-grid">${plan.scenarios.map(s=>`<article class="trade-plan-scenario"><h4>${s.id==='A'?'A · Vượt nền':'B · Kiểm định lại sau vượt nền'}</h4><strong>${escape(s.status)}</strong><p>Phiên đánh giá: ${escape(plan.date)} · phiên mã: ${escape(plan.dataDate)} · nguồn: ${escape(plan.source)}</p><p>${escape(s.evidence||plan.reason)}</p><dl><dt>Vùng vào / mốc theo dõi</dt><dd>${price(s.pivot)}<small>${s.pivot?'Mốc pivot detectBase; chưa có quy tắc cho bề rộng vùng giá, không tự thêm biên.':'Chưa đủ căn cứ xác lập vùng.'}</small></dd><dt>Mức vô hiệu</dt><dd>${price(s.pivot)}<small>Quy tắc mới: sau vượt nền, đóng cửa dưới pivot cố định làm mất hiệu lực; bằng pivot vẫn chờ.</small></dd><dt>Cắt lỗ giả định</dt><dd>${price(s.stop)}<small>riskStop của engine tại nền trước phiên vượt (hoặc nền đang chờ): max(đáy 20 × 0,99; pivot × 0,93), dự phòng pivot × 0,92. Giữ cố định sau vượt.</small></dd><dt>Giá vào dùng tính R:R</dt><dd>${price(s.entry)}<small>${s.status==='đã xác nhận'?'Giả định bằng đóng cửa phiên xác nhận; không đảm bảo khớp ở giá này.':'Giả định tại pivot khi còn chờ; không phải giá khớp hoặc xác nhận mua.'}</small></dd><dt>Mục tiêu</dt><dd><label for="trade-target-${s.id}">Người dùng nhập (VND/cổ phiếu)</label><input id="trade-target-${s.id}" data-plan-target="${s.id}" type="number" min="0" step="any" inputmode="decimal" placeholder="Chưa có mục tiêu có căn cứ"><small>Không tự lấy target +15%/+25% của Risk Engine làm mục tiêu có căn cứ. Ô trống: chưa tính R:R. Chỉ giữ khi đang mở mã/phiên này.</small></dd><dt>R:R dự kiến</dt><dd data-plan-rr="${s.id}" aria-live="polite">— · Chưa nhập mục tiêu.</dd></dl></article>`).join('')}</div><p>(Mục tiêu − giá vào giả định) / (giá vào giả định − cắt lỗ). Chỉ tính khi 0 &lt; cắt lỗ &lt; giá vào &lt; mục tiêu, cùng VND. Chưa tính phí, thuế và trượt giá.</p><small>Dùng Data Quality hiện có và chỉ nhận EOD mới nhất. Không phát tín hiệu khi lần cập nhật lỗi; không suy ra đã phát hành từ job chạy xanh.</small>`;
  }
  function mount(element,input){
    const plan=evaluate(input),key=(input.ticker||'')+'|'+plan.date;
    const signature=JSON.stringify(plan);
    if(element.dataset.planKey===key&&element._planSignature===signature)return plan;
    const saved=element.dataset.planKey===key?Object.fromEntries([...element.querySelectorAll('[data-plan-target]')].map(el=>[el.dataset.planTarget,el.value])):{};
    element.dataset.planKey=key;element._planSignature=signature;element.innerHTML=render(plan);
    plan.scenarios.forEach((scenario,i)=>{
      if(!Number.isFinite(scenario.pivot)||!scenario.entry||scenario.status==='mất hiệu lực')return;
      const card=element.querySelectorAll('.trade-plan-scenario')[i],doc=element.ownerDocument;
      if(!card||!doc)return;
      const button=doc.createElement('button'),status=doc.createElement('small'),type=scenario.id==='A'?'close_gte':'range';
      button.type='button';button.className='btn';button.textContent=scenario.id==='A'?'Lưu cảnh báo đóng cửa ≥ pivot':'Lưu cảnh báo biên độ chứa pivot';
      status.setAttribute('role','status');status.textContent='Chỉ theo dõi mốc giá, không thay điều kiện xác nhận của kịch bản.';
      button.addEventListener('click',async()=>{button.disabled=true;try{const alerts=doc.defaultView?.TrackerWatchlistAlerts;if(!alerts)throw Error('Cảnh báo Watchlist chưa sẵn sàng.');await alerts.saveFromPlan({ticker:input.ticker,type,threshold:scenario.pivot,session:plan.date});status.textContent='Đã lưu vào Cảnh báo cuối ngày trong Watchlist.';}catch(error){status.textContent=error.message;}finally{button.disabled=false;}});
      card.append(button,status);
    });
    element.querySelectorAll('[data-plan-target]').forEach(el=>{
      el.value=saved[el.dataset.planTarget]||'';
      const update=()=>{const s=plan.scenarios.find(s=>s.id===el.dataset.planTarget),target=el.value.trim()===''?null:Number(el.value),rr=rewardRisk(s.entry,s.stop,target);
        element.querySelector(`[data-plan-rr="${s.id}"]`).textContent=rr===null?'— · '+(target===null?'Chưa nhập mục tiêu.':'Cần đủ mức giá và 0 < cắt lỗ < giá vào < mục tiêu.'):`${rr.toFixed(2)} : 1 · mục tiêu ${price(target)} do người dùng nhập; giá vào ${price(s.entry)}.`;
      };el.addEventListener('input',update);update();
    });
    return plan;
  }
  return {VERSION,evaluate,rewardRisk,render,mount};
});
