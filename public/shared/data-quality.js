(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const api=factory(node?require('./trading-calendar-vn.js'):root.TrackerVietnamCalendar);
  if(node)module.exports=api;else root.TrackerDataQuality=api;
})(globalThis,function(config){
  'use strict';
  // A missing/malformed asset must never turn a guessed session into verified EOD.
  const noCalendar=Object.freeze({version:'vn-cash-unverified',from:'9999-12-31',to:'0000-01-01',holidays:Object.freeze([]),sources:Object.freeze([]),unverifiedDates:Object.freeze([]),pendingYears:Object.freeze([])});
  function calendarFor(config){
    if(!/^\d{4}$/.test(String(config?.activeYear)))return noCalendar;
    function validYear(year,record){
      return record?.from===year+'-01-01'&&record?.to===year+'-12-31'&&
        typeof record.version==='string'&&record.version&&Array.isArray(record.holidays)&&Array.isArray(record.unverifiedDates)&&
        Array.isArray(record.sources)&&record.sources.length&&record.sources.every(x=>typeof x==='string'&&x.startsWith('https://'))&&
        [record.holidays,record.unverifiedDates].every(list=>list.every(x=>dateValid(x)&&x>=record.from&&x<=record.to));
    }
    const year=Number(config.activeYear),record=config.years?.[year];
    if(!validYear(year,record))return noCalendar;
    // Only join an uninterrupted chain of previously reviewed years. Never bridge
    // an unverified/missing year, and never infer future effective years from files.
    const records=[record];
    for(let y=year-1;y>=1900&&validYear(y,config.years?.[y]);y--)records.unshift(config.years[y]);
    const collect=key=>Object.freeze([...new Set(records.flatMap(r=>r[key]))]);
    return Object.freeze({...record,from:records[0].from,holidays:collect('holidays'),unverifiedDates:collect('unverifiedDates'),
      sources:collect('sources'),pendingYears:Object.freeze([...(Array.isArray(config.pendingYears)?config.pendingYears:[])])});
  }
  const CALENDAR=calendarFor(config);
  const VERSION='data-quality-1.0.0',STATES=Object.freeze(['FRESH','DELAYED','STALE','MISSING','INVALID']);
  function dateValid(date){if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;const n=Date.parse(date+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===date;}
  function validBar(r,dateIsValid=dateValid(r?.date)){return !!r&&dateIsValid&&[r.open,r.high,r.low,r.close,r.volume].every(Number.isFinite)&&r.low>0&&r.volume>=0&&r.low<=Math.min(r.open,r.close)&&r.high>=Math.max(r.open,r.close)&&r.high>=r.low;}
  const shift=(date,n)=>new Date(Date.parse(date+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
  function trading(date,calendar=CALENDAR){const day=new Date(date+'T12:00:00Z').getUTCDay();return day>0&&day<6&&!calendar.holidays.includes(date);}
  function previous(date,calendar=CALENDAR){let d=date;for(let i=0;i<32;i++){d=shift(d,-1);if(trading(d,calendar))return d;}return null;}
  const HNX_TRANSFER=Object.freeze({lastHnx:'2026-12-23',resume:'2026-12-28',pause:Object.freeze(['2026-12-24','2026-12-25']),source:'https://www.vnx.vn/vi/thong-tin-tu-sgdck/VNX_QLHD/10005381'});
  function transferMember(ticker,meta,bar){
    if(!/^[A-Z0-9]{3}$/.test(ticker||''))return false;
    return (Array.isArray(meta?.hnxTransfer2026)&&meta.hnxTransfer2026.includes(ticker)) ||
      (bar?.ticker===ticker&&bar.date<=HNX_TRANSFER.lastHnx&&bar.exchange==='HNX');
  }
  function transferPause(date,ticker,meta,bar){return HNX_TRANSFER.pause.includes(date)&&transferMember(ticker,meta,bar);}
  function priorSymbolSession(date,ticker,meta,bar){let prev=previous(date);while(transferPause(prev,ticker,meta,bar))prev=previous(prev);return prev;}
  function clock(now=new Date(),calendar=CALENDAR){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now),p=Object.fromEntries(parts.map(x=>[x.type,x.value]));const today=p.year+'-'+p.month+'-'+p.day,minutes=Number(p.hour)*60+Number(p.minute),open=trading(today,calendar);return {today,minutes,expectedSession:open&&minutes>=900?today:previous(today,calendar),intradayDue:open&&minutes>=640};}
  function assess(meta={},now=new Date(),options={}){
    const calendar=options.calendar||CALENDAR,c=clock(now,calendar),date=meta.asOf||meta.tradingDate,reasons=[];let status='FRESH';
    if(!date)status='MISSING',reasons.push('MISSING_TRADING_DATE');
    else if(!dateValid(date)||date>c.today||meta.isDemo===true)status='INVALID',reasons.push(meta.isDemo?'DEMO_DATA':'INVALID_TRADING_DATE');
    else if(c.today<calendar.from||c.today>calendar.to||c.expectedSession<calendar.from||(calendar.unverifiedDates||[]).some(d=>d>=c.expectedSession&&d<=c.today))status='DELAYED',reasons.push('CALENDAR_UNVERIFIED');
    else if(date<c.expectedSession){status=date<previous(c.expectedSession,calendar)?'STALE':'DELAYED';reasons.push('EXPECTED_SESSION_NOT_PUBLISHED');}
    else if(date>c.expectedSession)status='DELAYED',reasons.push('SESSION_NOT_CLOSED');
    else if(meta.snapshotKind==='INTRADAY')status='DELAYED',reasons.push('PROVISIONAL_INTRADAY');
    // Thiếu snapshot cũng không được suy ra phiên từ lịch chưa xác minh.
    if((c.today<calendar.from||c.today>calendar.to||c.expectedSession<calendar.from||(calendar.unverifiedDates||[]).some(d=>d>=c.expectedSession&&d<=c.today))&&!reasons.includes('CALENDAR_UNVERIFIED'))reasons.push('CALENDAR_UNVERIFIED');
    if(meta.validation?.invalidRows)reasons.push('INVALID_ROWS_QUARANTINED');
    if(meta.refreshError){if(status==='FRESH')status='DELAYED';reasons.push('REFRESH_FAILED_USING_LAST_GOOD');}
    if(meta.snapshotKind==null)reasons.push('LEGACY_SNAPSHOT_KIND_UNSPECIFIED');
    const messages={MISSING_TRADING_DATE:'Chưa có phiên dữ liệu.',DEMO_DATA:'Dữ liệu mẫu, không phải dữ liệu thị trường.',INVALID_TRADING_DATE:'Ngày dữ liệu không hợp lệ.',CALENDAR_UNVERIFIED:'Chưa có lịch giao dịch đã kiểm chứng cho thời điểm này.',EXPECTED_SESSION_NOT_PUBLISHED:'Chưa công bố đủ phiên hoàn tất dự kiến.',PROVISIONAL_INTRADAY:'Dữ liệu trong phiên, chưa phải EOD hoàn tất.',INVALID_ROWS_QUARANTINED:'Đã cách ly thanh giá sai OHLCV theo validator Backtest.',REFRESH_FAILED_USING_LAST_GOOD:'Lần tải mới lỗi; đang giữ bản thật hợp lệ gần nhất.',LEGACY_SNAPSHOT_KIND_UNSPECIFIED:'Bản cũ chưa khai báo rõ EOD/intraday.'};
    messages.SESSION_NOT_CLOSED='Phiên dữ liệu đang diễn ra, chưa phải EOD hoàn tất.';
    return {version:VERSION,status,dataDate:date||null,expectedSession:reasons.includes('CALENDAR_UNVERIFIED')?null:c.expectedSession,checkedAt:now.toISOString(),calendarVersion:calendar.version,reasonCodes:reasons,reasons:reasons.map(r=>messages[r]),intradayStatus:c.intradayDue&&date<c.today?'DELAYED':null,message:'Snapshot '+(date||'chưa có')+' · '+status+'; không phải giá trực tiếp.'};
  }
  function sanitize(rows){const seen=new Set(),dates=new Map(),clean=[],invalid=[];for(const r of rows){const key=r.ticker+'|'+r.date;if(seen.has(key))throw Error('Trùng mã/phiên '+key);seen.add(key);if(!dates.has(r.date))dates.set(r.date,dateValid(r.date));if(validBar(r,dates.get(r.date)))clean.push(r);else if(invalid.length<20)invalid.push({ticker:r.ticker,date:r.date});}return {rows:clean,validation:{inputRows:rows.length,validRows:clean.length,invalidRows:rows.length-clean.length,examples:invalid,policy:'backtest-1.0.0-OHLCV'}};}
  // Heuristic hints only, not an exchange floor/ceiling calculation or a price adjustment.
  // Ordinary bands are relative to reference, not necessarily previous close; rounded
  // quotes, reference resets, missing sessions and transfer sessions deserve context.
  const CORPORATE_ACTION_WARNING='SUSPECT_UNADJUSTED_SPLIT_OR_DIVIDEND';
  const ORDINARY_PRICE_BAND=Object.freeze({HOSE:0.07,HNX:0.10,UPCOM:0.15});
  function canonicalExchange(v){const x=String(v||'').trim().toUpperCase();return x==='HSX'?'HOSE':x;}
  function detectCorporateActionWarnings(rows,{calendar=CALENDAR,meta,exceptions=[],priceTolerancePct=0.01,minDate=''}={}){
    const tolerance=Number.isFinite(priceTolerancePct)&&priceTolerancePct>=0?priceTolerancePct:0.01;
    const dates=new Map(),byTicker=new Map();
    const except=new Set(Array.isArray(exceptions)?exceptions.filter(x=>x&&typeof x.ticker==='string'&&dateValid(x.date)).map(x=>x.ticker+'|'+x.date):[]);
    for(const r of rows){
      if(!/^[A-Z0-9]{3}$/.test(r?.ticker||'')||!Number.isFinite(r.close)||r.close<=0||!Number.isFinite(r.volume)||r.volume<=0)continue;
      let group=byTicker.get(r.ticker);
      if(!group)byTicker.set(r.ticker,group={rows:[],ordered:true});
      if(group.rows.at(-1)?.date>r.date)group.ordered=false;
      group.rows.push(r);
    }
    const warnings=[];
    for(const group of byTicker.values()){
      const series=group.ordered?group.rows:group.rows.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:0);
      for(let i=1;i<series.length;i++){
        const a=series[i-1],b=series[i];
        const exchange=canonicalExchange(b.exchange),band=ORDINARY_PRICE_BAND[exchange];
        if(!band||b.date<minDate||canonicalExchange(a.exchange)!==exchange||except.has(b.ticker+'|'+b.date))continue;
        if(!dates.has(b.date))dates.set(b.date,dateValid(b.date)&&trading(b.date,calendar)?previous(b.date,calendar):null);
        // A nonconsecutive pair may reflect suspension, price reset on re-entry,
        // or missing OHLCV. A transferred ticker has exceptional reference terms.
        if(dates.get(b.date)!==a.date||transferPause(a.date,b.ticker,meta,a)||transferPause(b.date,b.ticker,meta,a)||
          b.date===HNX_TRANSFER.resume&&transferMember(b.ticker,meta,a))continue;
        const changePct=b.close/a.close-1;
        let referenceBasis='previous-close',basis=a.close;
        // Without an explicitly supplied reference, UPCoM's usual prior-session
        // weighted average may be anywhere in the prior traded range. Use the
        // conservative edge of that range for the direction being checked.
        if(exchange==='UPCOM'){
          const edge=changePct<0?a.low:a.high;
          if(!Number.isFinite(edge)||edge<=0||a.low>a.close||a.high<a.close)continue;
          basis=edge;referenceBasis='previous-traded-range';
        }
        const threshold=band+tolerance;
        const basisChange=b.close/basis-1;
        if(Math.abs(basisChange)<=threshold+1e-10||Math.sign(basisChange)!==Math.sign(changePct))continue;
        warnings.push({ticker:b.ticker,date:b.date,previousDate:a.date,exchange,changePct,referenceBasis,thresholdPct:threshold,
          reason:CORPORATE_ACTION_WARNING});
      }
    }
    return warnings;
  }
  function cohortWarnings(rows,benchmark='VNINDEX'){const dates=new Map();for(const r of rows)if(!dates.has(r.ticker)||dates.get(r.ticker)<r.date)dates.set(r.ticker,r.date);const benchmarkDate=dates.get(benchmark)||null;return {benchmarkDate,mismatchedSymbols:[...dates].filter(([t,d])=>t!==benchmark&&d!==benchmarkDate).map(([ticker,symbolDate])=>({ticker,symbolDate,benchmarkDate,reason:'COHORT_DATE_MISMATCH'})),policy:'legacy-calculation-unchanged'};}
  return {VERSION,STATES,CALENDAR,HNX_TRANSFER,CORPORATE_ACTION_WARNING,detectCorporateActionWarnings,transferMember,transferPause,priorSymbolSession,dateValid,validBar,sanitize,assess,clock,trading,previous,cohortWarnings};
});
