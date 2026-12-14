(function(root,factory){
  'use strict';
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('./data-quality.js'):root.TrackerDataQuality);
  if(node)module.exports=api;else root.TrackerMarketLiveCore=api;
})(globalThis,function(quality){
  'use strict';
  const RESOLUTIONS=new Set(['1','5','15','60','D']);
  const EXCHANGES=new Set(['HOSE','HNX','UPCOM']);
  const VN='Asia/Ho_Chi_Minh', SECONDS_PER_DAY=86400;
  const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:VN,year:'numeric',month:'2-digit',day:'2-digit'});
  const localTime=new Intl.DateTimeFormat('vi-VN',{timeZone:VN,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const day=(time)=>localDate.format(time);
  const hour=(time)=>localTime.format(time);
  const id=(exchange,symbol)=>validKey(exchange,symbol)?exchange+':'+symbol:null;
  // Cổ phiếu niêm yết HNX chuyển sang HOSE từ phiên 28/12/2026 (data-quality.js: HNX_TRANSFER).
  const listedExchange=(exchange,time=Date.now())=>exchange==='HNX'&&day(time)>=(quality?.HNX_TRANSFER?.resume||'2026-12-28')?'HOSE':exchange;
  function validKey(exchange,symbol){
    return exchange==='INDEX'?symbol==='VNINDEX':EXCHANGES.has(exchange)&&typeof symbol==='string'&&/^[A-Z0-9]{3}$/.test(symbol);
  }
  function exchangeFor(ticker,exchange){const e=String(exchange||'').trim().toUpperCase();return ticker==='VNINDEX'?'INDEX':e==='HSX'?'HOSE':e;}
  function session(now=new Date(),exchange,calendar=quality.CALENDAR){
    const {today,minutes}=quality.clock(now,calendar);
    if(today<calendar.from||today>calendar.to||(calendar.unverifiedDates||[]).includes(today))return {open:false,day:today,reason:'Lịch phiên chưa xác minh'};
    if(!quality.trading(today,calendar))return {open:false,day:today,reason:'Ngày nghỉ giao dịch'};
    const closing=exchange==='HOSE'||exchange==='INDEX'?885:900;
    const open=(minutes>=540&&minutes<690)||(minutes>=780&&minutes<closing);
    return {open,day:today,reason:open?'Đang giao dịch':'Ngoài giờ'};
  }
  function eligible({visible,enabled,connected,now,exchange,calendar}){
    return visible&&enabled&&connected&&session(now,exchange,calendar).open;
  }
  function proxyOrigin(input){
    const raw=String(input||'').trim();
    if(!raw)return '';
    let u;try{u=new URL(raw);}catch{throw Error('Nhập URL HTTPS của Worker, không kèm đường dẫn.');}
    if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.port||!u.hostname.includes('.')||
      u.hostname.endsWith('.local')||/^[0-9.]+$/.test(u.hostname))throw Error('Chỉ chấp nhận địa chỉ HTTPS của Worker; không kèm khóa, cổng hay đường dẫn.');
    return u.origin;
  }
  function validPrice(x){return Number.isFinite(x)&&x>0;}
  function validVolume(x){return Number.isSafeInteger(x)&&x>=0;}
  function provenance(x){return typeof x==='string'&&x.trim()&&x.length<=100&&!/[\r\n\u0000-\u001f]/.test(x);}
  function parseQuotes(payload,allowed,now=Date.now()){
    if(payload?.priceUnit!=='VND'||payload.volumeUnit!=='shares'||!provenance(payload.source)||!Array.isArray(payload.quotes)||payload.quotes.length>allowed.size)throw Error('Nguồn bảng giá trả dữ liệu hoặc đơn vị không hợp lệ.');
    const keys=new Set(), result=[];
    for(const q of payload.quotes){
      const key=id(q?.exchange,q?.symbol);
      if(!key||!allowed.has(key)||keys.has(key)||!Number.isSafeInteger(q.time)||q.time>Math.floor(now/1000)+30||
        q.time<Math.floor(now/1000)-SECONDS_PER_DAY||day(q.time*1000)!==day(now)||!validPrice(q.price)||!validVolume(q.volume)||
        (q.reference!=null&&!validPrice(q.reference)))throw Error('Nguồn bảng giá trả mã, phiên hoặc giá/khối lượng không hợp lệ.');
      keys.add(key);result.push({...q,key,source:payload.source,changePct:q.reference!=null?(q.price/q.reference-1)*100:null});
    }
    return result;
  }
  function parseBars(payload,{symbol,exchange,resolution,from,to}){
    if(payload?.priceUnit!=='VND'||payload.volumeUnit!=='shares'||!provenance(payload.source)||payload.symbol!==symbol||payload.exchange!==exchange||
      payload.resolution!==resolution||!Array.isArray(payload.bars)||payload.bars.length>2500)throw Error('Nguồn nến trả mã, đơn vị hoặc khung thời gian không hợp lệ.');
    let prev=0;
    const bars=payload.bars.map(r=>{
      if(!Number.isSafeInteger(r?.time)||r.time<=prev||r.time<from||r.time>to||!validVolume(r.volume)||
        !quality.validBar(r,true))throw Error('Nguồn nến trả dữ liệu OHLCV không hợp lệ.');
      prev=r.time;return {time:r.time,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume};
    });
    return {bars,source:payload.source};
  }
  function parseSnapshot(d,now=new Date()){
    if(d?.schema!=='tracker-market-snapshot/1'||d.kind!=='EOD'||d.priceUnit!=='VND'||d.volumeUnit!=='shares'||!['raw','provider-adjusted'].includes(d.adjustmentMode)||
      !quality.dateValid(d.asOf)||!provenance(d.source)||!Number.isFinite(Date.parse(d.updatedAt))||
      Date.parse(d.updatedAt)<Date.parse(d.asOf+'T08:00:00Z')||Date.parse(d.updatedAt)>Number(now)+30000||
      !Array.isArray(d.rows)||d.rows.length<2||d.rows.length>1200000)throw Error('Snapshot EOD có định dạng hoặc thời điểm không hợp lệ.');
    const clock=quality.clock(now),q=quality.assess({asOf:d.asOf,snapshotKind:'EOD'},now);
    if(d.asOf>clock.today||!quality.trading(d.asOf)||q.reasonCodes.includes('SESSION_NOT_CLOSED')||q.reasonCodes.includes('CALENDAR_UNVERIFIED'))throw Error('Snapshot chưa phải phiên đã xác minh kết thúc.');
    let index=0;
    const onDate=new Set(),dates=new Map(), seen=new Set(), rows=[];
    for(const r of d.rows){
      const key=id(r?.exchange,r?.ticker), k=r?.ticker+'|'+r?.date;
      if(!dates.has(r?.date)) dates.set(r?.date,quality.dateValid(r?.date));
      if(!key||seen.has(k)||!quality.validBar(r,dates.get(r.date))||!validVolume(r.volume)||r.date>d.asOf||
        (r.reference!=null&&!validPrice(r.reference)))throw Error('Snapshot có nến trùng, sai ngày hoặc sai OHLCV.');
      if(r.ticker==='VNINDEX'&&r.date===d.asOf)index++;
      if(r.exchange!=='INDEX'&&r.date===d.asOf)onDate.add(key);
      seen.add(k);
      rows.push({ticker:r.ticker,exchange:r.exchange,date:r.date,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume,
        sector:typeof r.sector==='string'?r.sector.slice(0,120):'',...(r.reference!=null&&d.adjustmentMode==='raw'?{reference:r.reference,changePct:(r.close/r.reference-1)*100}:{})});
    }
    if(index!==1||!onDate.size||!Number.isSafeInteger(d.coverage?.expected)||d.coverage.complete!==onDate.size||d.coverage.expected<onDate.size)throw Error('Snapshot thiếu VN-Index hoặc không khớp độ phủ phiên.');
    return {rows,meta:{asOf:d.asOf,source:d.source,generatedAt:d.updatedAt,isDemo:false,snapshotKind:'EOD',quality:q,
      snapshotId:'github-snapshot:'+d.asOf+':'+d.updatedAt,marketLiveSnapshot:true,marketLiveCoverage:d.coverage,adjustmentMode:d.adjustmentMode}};
  }
  function route(origin,name,params){
    const u=new URL('/v1/'+name,origin);
    for(const [k,v] of Object.entries(params))u.searchParams.set(k,v);
    return u.href;
  }
  function failure(message,status,retryAt=0){return Object.assign(Error(message),{status,retryAt});}
  async function requestJSON(fetcher,url,{signal,credentials='omit',max=512000,timeout=8000}={}){
    const ctl=new AbortController(),abort=()=>ctl.abort(),t=setTimeout(abort,timeout);
    if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
    try{
      const r=await fetcher(url,{method:'GET',cache:'no-store',redirect:'error',credentials,signal:ctl.signal,headers:{Accept:'application/json'}});
      if(r.status===429){
        const v=r.headers.get('Retry-After'),sec=v&&/^\d+$/.test(v)?Number(v):v?Math.max(0,(Date.parse(v)-Date.now())/1000):60;
        throw failure('Nguồn giới hạn lượt tải; giữ dữ liệu trước.',429,Date.now()+1000*Math.min(86400,Math.max(60,sec||60)));
      }
      if(!r.ok)throw failure(r.status===401||r.status===403?'Worker chưa cấp quyền cho trình duyệt này.':r.status===404?'Chưa có dữ liệu tại nguồn đã cấu hình.':'Nguồn trả lỗi HTTP '+r.status+'.',r.status);
      if(!r.headers.get('Content-Type')?.match(/^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/i))throw Error('Máy chủ không trả JSON. Kiểm tra URL hoặc đăng nhập Worker.');
      if(Number(r.headers.get('Content-Length')||0)>max)throw Error('Phản hồi vượt giới hạn.');
      if(!r.body?.getReader){
        const s=await r.text();if(s.length>max)throw Error('Phản hồi vượt giới hạn.');
        return JSON.parse(s);
      }
      const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),parts=[];
      let length=0;
      while(true){
        const part=await reader.read();if(part.done)break;
        length+=part.value.byteLength;
        if(length>max){void reader.cancel();throw Error('Phản hồi vượt giới hạn.');}
        parts.push(decoder.decode(part.value,{stream:true}));
      }
      try{return JSON.parse(parts.join('')+decoder.decode());}catch{throw Error('Phản hồi JSON không đọc được.');}
    }catch(error){
      if(signal?.aborted)throw Object.assign(Error('Đã hủy lượt tải.'),{name:'AbortError'});
      if(ctl.signal.aborted)throw Error('Quá thời gian chờ nguồn dữ liệu.');
      if(error instanceof TypeError)throw Error('Không kết nối được nguồn; kiểm tra mạng, CORS hoặc quyền truy cập.');
      throw error;
    }finally{clearTimeout(t);signal?.removeEventListener('abort',abort);}
  }
  // VPS public board (bgapidatafeed.vps.com.vn): unofficial, opt-in only. Prices come in thousand VND and
  // volumes in lots of 10, so they are converted to the canonical VND/shares schema and still go through parseQuotes.
  const VPS_ORIGIN='https://bgapidatafeed.vps.com.vn/', VPS_SOURCE='VPS · bảng giá công khai (không chính thức)';
  function vpsRoutes(keys){
    const stocks=[...new Set(keys.map(k=>k.split(':')).filter(([e,s])=>e!=='INDEX'&&id(e,s)).map(([,s])=>s))].slice(0,200);
    return {stocks:stocks.length?VPS_ORIGIN+'getliststockdata/'+stocks.join(','):null,index:keys.includes('INDEX:VNINDEX')?VPS_ORIGIN+'getlistindexdetail/10':null};
  }
  function vpsPayload({stocks=[],indexes=[]}={},keys,now=Date.now()){
    const wanted=new Map(), time=Math.floor(now/1000), quotes=[], seen=new Set();
    for(const k of keys){const [e,s]=String(k).split(':');if(id(e,s))wanted.set(s,e);}
    const thousand=v=>{const n=Number(v);return Number.isFinite(n)&&n>0?Math.round(n*1000):null;};
    const shares=v=>{const n=Number(v);return Number.isFinite(n)&&n>=0?Math.round(n*10):null;};
    for(const r of Array.isArray(stocks)?stocks:[]){
      const symbol=typeof r?.sym==='string'?r.sym.trim().toUpperCase():'', exchange=wanted.get(symbol);
      const price=thousand(r?.lastPrice), volume=shares(r?.lot);
      if(!exchange||exchange==='INDEX'||seen.has(symbol)||price==null||volume==null||!Number.isSafeInteger(volume))continue;
      const reference=thousand(r?.r);seen.add(symbol);
      quotes.push({symbol,exchange,time,price,volume,...(reference!=null?{reference}:{})});
    }
    if(wanted.get('VNINDEX')==='INDEX')for(const r of Array.isArray(indexes)?indexes:[]){
      const price=Number(r?.cIndex), ref=Number(r?.oIndex), volume=Math.round(Number(r?.vol));
      if(String(r?.mc)!=='10'||!(Number.isFinite(price)&&price>0)||!Number.isSafeInteger(volume)||volume<0||seen.has('VNINDEX'))continue;
      seen.add('VNINDEX');quotes.push({symbol:'VNINDEX',exchange:'INDEX',time,price,volume,...(Number.isFinite(ref)&&ref>0?{reference:ref}:{})});
    }
    return {source:VPS_SOURCE,priceUnit:'VND',volumeUnit:'shares',quotes};
  }
  function barRange(resolution,now=Date.now(),incremental=false){
    const today=day(now),start=Date.parse(today+'T00:00:00+07:00')/1000;
    const days=incremental?0:resolution==='1'?3:resolution==='5'?7:resolution==='15'?14:resolution==='60'?28:180;
    return {from:start-days*SECONDS_PER_DAY,to:Math.floor(now/1000)};
  }
  return {id,exchangeFor,listedExchange,day,hour,session,eligible,proxyOrigin,parseQuotes,parseBars,parseSnapshot,route,requestJSON,barRange,vpsRoutes,vpsPayload,RESOLUTIONS};
});
