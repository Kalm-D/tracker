(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else {root.TrackerAutomaticData=api;if(root.TRACKER_PERSONAL_WEB===false&&!root.TRACKER_PRIVATE_MARKET_WEB)api.mount(root,document);}
})(globalThis,function(){
  'use strict';
  const reasons={DNSE_PRIVATE_DISABLED:'Tác vụ DNSE đang tắt tại lần kiểm tra gần nhất.',NON_TRADING_DAY:'Ngày nghỉ giao dịch.',SESSION_NOT_CLOSED:'Chưa đến phiên hoàn tất.',CALENDAR_UNVERIFIED:'Lịch giao dịch chưa xác minh; chặn phát hành.',NO_NEW_DATA:'Lần chạy không có dữ liệu giá mới.',UPDATE_FAILED:'Cập nhật lỗi; giữ bản hợp lệ gần nhất.',PUBLICATION_CONFIRMED:'Đã xác nhận ghi phiên vào kho private.'};
  function describe(meta={},quality,now=new Date()){
    const q=quality.assess(meta,now),r=meta.publicationRun;
    const verified=meta.publicationVerified===true&&Number.isFinite(Date.parse(meta.publishedAt));
    let outcome='Chưa xác minh kết quả chạy';
    if(r?.status==='SKIPPED')outcome='Bỏ qua';
    if(r?.status==='UNCHANGED')outcome='Không có dữ liệu mới';
    if(r?.status==='FAILED'||meta.refreshError)outcome='Cập nhật lỗi';
    if(r?.status==='PUBLISHED'&&verified&&r.snapshotId===meta.snapshotId?.replace('sha256:','')&&!meta.refreshError)outcome='Đã phát hành';
    const stale=meta.refreshError||r?.status==='FAILED'||q.status!=='FRESH';
    return 'Nguồn: '+(meta.source||'DNSE · Chưa xác minh')+' · Phiên đang xem: '+(meta.asOf||'Chưa xác minh')+' · Phiên hoàn tất dự kiến: '+(q.reasonCodes.includes('CALENDAR_UNVERIFIED')?'Chưa xác minh':q.expectedSession||'Chưa xác minh')+' · Phát hành thành công gần nhất: '+(verified?new Date(meta.publishedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})+' (giờ Việt Nam)':'Chưa xác minh')+' · '+outcome+(stale?' · Dữ liệu cũ / chưa xác minh độ mới':'')+' · '+[reasons[r?.reason]||'',...q.reasons].filter(Boolean).join(' ')+(r?.checkedAt?' · Kết quả chạy ghi nhận: '+r.checkedAt:'');
  }
  // Chỉ tải snapshot bất biến cùng origin; không gọi nguồn giá từ từng iPhone.
  function controller({fetch,load,bridge,quality,base,provider='KBS',dataBase='./data/',now=()=>new Date()}){
    let pending,publicationRun=null;
    async function read(){
      const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
      try{
        // Trạng thái job độc lập với snapshot; thiếu trạng thái không suy ra cờ đang bật/tắt.
        if(provider==='DNSE'){
          publicationRun=null;
          try{const r=await fetch(new URL(dataBase+'status.json',base).href,{cache:'no-store',signal:abort.signal});if(r.ok){const text=await r.text();if(text.length<=65536){const s=JSON.parse(text);if(s.version===1&&['SKIPPED','UNCHANGED','FAILED','PUBLISHED'].includes(s.status)&&Number.isFinite(Date.parse(s.checkedAt)))publicationRun=s;}}}catch{}
        }
        const response=await fetch(new URL(dataBase+'active.json',base).href,{cache:'no-store',signal:abort.signal});
        if(!response.ok)throw Error('Chưa tải được phiên công bố (HTTP '+response.status+').');
        const text=await response.text();if(text.length>65536)throw Error('Manifest vượt giới hạn.');
        const manifest=JSON.parse(text),entry=manifest.active;
        if(manifest.version!==1||!entry||!/^[a-f0-9]{64}$/.test(entry.id)||entry.file!=='snapshots/'+entry.id+'.json.gz'||entry.kind!=='EOD'||!quality.dateValid(entry.tradingDate))throw Error('Manifest snapshot không hợp lệ.');
        const result=await load(new URL(dataBase+entry.file,base).href);
        const m=result.meta;
        if(!['KBS','DNSE'].includes(provider)||m.snapshotId!=='sha256:'+entry.id||m.asOf!==entry.tradingDate||m.snapshotKind!=='EOD'||m.isDemo!==false||m.validation?.invalidRows||m.sourceProviders?.length!==1||m.sourceProviders[0]!==provider)throw Error('Snapshot không khớp manifest hoặc nguồn công bố.');
        const current=bridge.getState().dataMeta;
        // Ngày giả lập không được chặn phiên thực gần nhất khi Owner đăng nhập.
        if(current?.isDemo!==true&&current?.asOf&&m.asOf<current.asOf)throw Error('Snapshot lùi phiên; giữ bản đang dùng.');
        const refreshError=!!m.refreshError||publicationRun?.status==='FAILED';
        const q=quality.assess({...m,refreshError},now());
        if(q.status==='INVALID'||q.status==='MISSING'||q.reasonCodes.includes('SESSION_NOT_CLOSED'))throw Error('Phiên snapshot không hợp lệ hoặc chưa đóng.');
        // Dữ liệu trễ vẫn có thể tra cứu, luôn mang cảnh báo đúng tuổi dữ liệu.
        const meta={...m,refreshError,publicationRun,publishedAt:entry.publishedAt||null,publicationVerified:entry.publicationVerified===true,quality:q,automaticEod:true,personalUseOnly:provider==='DNSE'};
        if(!bridge.loadRows(result.rows,provider+' · EOD '+m.asOf,meta))throw Error('Không nạp được snapshot.');
        return meta;
      }catch(error){
        const state=bridge.getState();
        if(state.dataMeta){state.dataMeta={...state.dataMeta,publicationRun,refreshError:true};state.dataQuality=quality.assess(state.dataMeta,now());state.dataMeta.quality=state.dataQuality;}
        throw error;
      }finally{clearTimeout(timer);}
    }
    return {getRun:()=>publicationRun,refresh(){if(pending)return pending;pending=read().finally(()=>{pending=null;});return pending;}};
  }
  function mount(root,document,container){
    const panel=document.createElement('section');panel.className='panel';panel.id='automaticDataPanel';
    panel.style.cssText='margin:12px 0;padding:14px;overflow-wrap:anywhere';
    panel.innerHTML='<strong>Dữ liệu cuối ngày tự động</strong><p role="status" aria-live="polite">Đang tải snapshot đã công bố…</p><button type="button" class="btn" style="min-height:44px">Kiểm tra phiên mới</button>';
    if(container)container.append(panel);
    else (document.getElementById('trackerDataStatus')||document.querySelector('.app>.grid')).before(panel);
    const status=panel.querySelector('[role=status]'),button=panel.querySelector('button');
    const readout=document.createElement('p');readout.id='marketPublicationStatus';readout.setAttribute('role','status');readout.setAttribute('aria-live','polite');readout.style.cssText='color:var(--text,#e5edf5);background:var(--surface,#101a24);font-size:13px;padding:12px;margin:8px 0;line-height:1.65;overflow-wrap:anywhere;border:1px solid var(--line);border-radius:12px';
    readout.style.setProperty('color','var(--text,#e5edf5)','important');
    (document.getElementById('trackerDataStatus')||panel).before(readout);
    const coverage=document.createElement('p');coverage.style.cssText='margin:8px 0;overflow-wrap:anywhere';coverage.hidden=true;panel.append(coverage);
    const fetcher=root.TrackerPrivateFetch||root.fetch.bind(root);
    const app=controller({fetch:fetcher,load:url=>root.SharedMarketData.load(url,{fetcher}),bridge:root.TrackerDataBridge,quality:root.TrackerDataQuality,base:document.baseURI,...root.TRACKER_AUTOMATIC_OPTIONS});
    async function refresh(){button.disabled=true;try{const m=await app.refresh();status.textContent='Phiên '+m.asOf+' · '+m.quality.status+' · nguồn '+m.source+' · cập nhật '+(m.generatedAt||'chưa có thời điểm nguồn')+'. '+m.quality.reasons.join(' ');const c=m.coverage,records=c?.records||[];coverage.hidden=!records.length;if(records.length){const empty=records.filter(r=>r.sourceStatus==='empty').length,short=records.filter(r=>r.sourceStatus==='too_few_rows').length,different=records.filter(r=>r.lastDate&&r.lastDate!==m.asOf).length;coverage.textContent='Đã kiểm tra '+c.completed+'/'+c.attempted+' mã/chỉ số. Nguồn trả rỗng: '+empty+'; thiếu lịch sử: '+short+'; khác phiên: '+different+'. Bộ lọc chỉ tính mã đủ dữ liệu cùng kỳ; lịch sử giữ lại chỉ để tra cứu.';}}catch(error){status.textContent=error.message+' '+(root.TrackerDataBridge.getState().rawRows?.length?'Giữ dữ liệu trước; xem cảnh báo tuổi dữ liệu.':'Chưa có dữ liệu để phân tích.');}finally{button.disabled=false;root.dispatchEvent(new CustomEvent('tracker-data-status'));}}
    function renderStatus(){const m=root.TrackerDataBridge.getState().dataMeta||{publicationRun:app.getRun()};readout.textContent=describe(m,root.TrackerDataQuality);}
    root.addEventListener('tracker-data-status',renderStatus);renderStatus();
    button.addEventListener('click',refresh);root.refreshTrackerSharedMarketData=refresh;
    // Khi mở lại tab trên iPhone, kiểm tra một manifest nhỏ thay vì polling toàn bộ giá.
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    setInterval(()=>{const s=root.TrackerDataBridge.getState();if(!s.dataMeta?.automaticEod)return;s.dataQuality=root.TrackerDataQuality.assess(s.dataMeta);s.dataMeta.quality=s.dataQuality;status.textContent=status.textContent.replace(/· (FRESH|DELAYED|STALE|MISSING|INVALID)/,'· '+s.dataQuality.status);root.dispatchEvent(new CustomEvent('tracker-data-status'));},60000);
    // Tab mở xuyên phiên vẫn kiểm tra bản mới; chỉ tải manifest khi đang thiếu phiên.
    setInterval(()=>{const m=root.TrackerDataBridge.getState().dataMeta;if(!document.hidden&&(!m||m.asOf<root.TrackerDataQuality.clock().expectedSession))refresh();},15*60000);
    refresh();
  }
  return {controller,mount,describe};
});
