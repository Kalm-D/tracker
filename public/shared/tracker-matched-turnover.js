/* Locally merge explicitly sourced G1 (standard-lot) matched turnover. No upload. */
(function(root,factory){
  const common=typeof module==='object'&&module.exports;
  const api=factory(common?require('./data-quality.js'):root.TrackerDataQuality);
  if(common)module.exports=api;else root.TrackerMatchedTurnover=api;
})(globalThis,function(Q){
  'use strict';
  const HEADER='ticker,exchange,date,value_matched_vnd,matched_volume',MAX_BYTES=8*1024*1024,MAX_LINES=100000;
  const exchanges=new Set(['HOSE','HNX','UPCOM']);
  const key=(t,x,d)=>t+'|'+x+'|'+d;
  const integer=s=>/^\d+$/.test(s)&&Number.isSafeInteger(Number(s))&&Number(s)>0?Number(s):null;
  function parse(text){
    if(typeof text!=='string'||text.length>MAX_BYTES)throw Error('Tệp GTGD vượt giới hạn.');
    const lines=text.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
    if(lines.shift()?.trim().toLowerCase()!==HEADER||!lines.length||lines.length>MAX_LINES)throw Error('Tệp không đúng mẫu CSV GTGD lô chẵn hoặc vượt 100.000 dòng.');
    const records=new Map();
    for(let i=0;i<lines.length;i++){
      const cols=lines[i].split(',').map(s=>s.trim());
      const [ticker,exchange,date,val,vol]=cols;
      const value=integer(val),volume=integer(vol);
      if(cols.length!==5||!/^[A-Z0-9]{3}$/.test(ticker)||!exchanges.has(exchange)||!Q.dateValid(date)||!value||!volume)
        throw Error('GTGD không hợp lệ ở dòng '+(i+2)+'; cần VND nguyên và khối lượng cổ phiếu.');
      const id=key(ticker,exchange,date);
      if(records.has(id))throw Error('Trùng mã, sàn và phiên ở dòng '+(i+2)+'.');
      records.set(id,{value,volume});
    }
    return records;
  }
  function enrich(metrics,asOf,records){
    if(!Array.isArray(metrics)||!Q.dateValid(asOf)||!records?.size)return {metrics,complete:0,partial:0,rejected:0};
    let complete=0,partial=0,rejected=0;
    const out=metrics.map(m=>{
      if(!m||m.date!==asOf||m.dataQuality!=='D0'||!Array.isArray(m.rows)||m.rows.at(-1)?.date!==asOf||m.rows.length<20)return m;
      const bars=m.rows.slice(-20);
      // Never mix full/unknown-market turnover and a G1-only supplement in one average.
      if(bars.every(b=>Number.isSafeInteger(b.valueMatchedVnd)&&b.valueMatchedVnd>0))return m;
      const values=[];
      let hasEntries=false,valid=true;
      for(const b of bars){
        const r=records.get(key(m.ticker,m.exchange,b.date));
        if(r)hasEntries=true;
        if(!r){valid=false;continue;}
        // Weighted price must agree with the existing candles; reject scale,
        // partial date/exchange mismatches or an unverifiable adjusted basis.
        const weighted=r.value/r.volume;
        if(!Q.validBar(b)||b.ticker!==m.ticker||b.exchange!==m.exchange||!Q.trading(b.date)||r.volume>b.volume||
            weighted<b.low-1e-7||weighted>b.high+1e-7){valid=false;rejected++;continue;}
        values.push(r.value);
      }
      if(!valid||values.length!==20){if(hasEntries)partial++;return m;}
      complete++;
      return {...m,matchedTurnoverScope:'G1',rows:[...m.rows.slice(0,-20),...bars.map((b,i)=>({...b,valueMatchedVnd:values[i]}))]};
    });
    return {metrics:complete?out:metrics,complete,partial,rejected};
  }
  return {HEADER,MAX_BYTES,parse,enrich};
});
