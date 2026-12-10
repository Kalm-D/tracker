(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.TrackerFilePipeline=api;
})(globalThis,function(){
  'use strict';
  const MAX_BYTES=64*1024*1024, MAX_ROWS=750000;
  const cleanNumber=v=>typeof v==='number'?v:(String(v??'').replace(/\s|,/g,'')||null);
  function number(v){const clean=cleanNumber(v);return clean===null?NaN:Number(clean);}
  function date(s){
    if(/^\d{4}-\d{2}-\d{2}$/.test(s))return s;
    const m=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    return m?m[3]+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0'):s.slice(0,10);
  }
  const key=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLowerCase().replace(/[\s_\-\uFEFF]/g,'');
  const exchanges={hose:'HOSE',hsx:'HOSE',hosestock:'HOSE',hochiminh:'HOSE',hostc:'HOSE',hnx:'HNX',hastc:'HNX',hanoi:'HNX',hnxstock:'HNX',upcom:'UPCOM',upcomstock:'UPCOM',upco:'UPCOM',upc:'UPCOM',index:'INDEX'};
  const aliases=['exchange','exchangecode','floor','floorcode','san','sangiaodich','market','marketcode','comgroupcode','board'];
  function rowReader(headers){
    const fields=headers.map(h=>h.trim().toLowerCase());
    const keys=fields.map(key);
    const exchangeColumns=aliases.flatMap(a=>keys.map((k,i)=>k===a?i:-1).filter(i=>i>=0));
    const symbols=new Map();
    fields.forEach((h,i)=>symbols.set(h,i));
    const getter=names=>names.map(n=>symbols.get(n)).filter(n=>n!==undefined);
    const tickers=getter(['ticker','symbol','code','ma']), dates=getter(['date','time','tradingdate','ngay']),
      opens=getter(['open','gia_mo_cua','o']),highs=getter(['high','gia_cao_nhat','h']),lows=getter(['low','gia_thap_nhat','l']),
      closes=getter(['close','gia_dong_cua','c','price']),volumes=getter(['volume','vol','khoi_luong']),sectors=getter(['sector','industry','nganh']),
      matchedAverages=getter(['avg_matched_price_vnd']),
      matchedValues=getter(['value_matched_vnd']), floorPrices=getter(['floor_price_vnd']),
      closeBuys=getter(['close_buy_volume']), closeSells=getter(['close_sell_volume']);
    const get=(cols,cells)=>{for(const i of cols){const v=(cells[i]||'').trim();if(v)return v;}return '';};
    return cells=>{
      const ticker=get(tickers,cells).toUpperCase(),d=get(dates,cells);
      if(!ticker||!d)return null;
      let open=number(get(opens,cells)),high=number(get(highs,cells)),low=number(get(lows,cells)),close=number(get(closes,cells));
      const volume=number(get(volumes,cells));
      if(![open,high,low,close,volume].every(Number.isFinite))return null;
      if(close>0&&close<1000){open*=1000;high*=1000;low*=1000;close*=1000;}
      let exchange='UNKNOWN';
      for(const i of exchangeColumns){const e=exchanges[key(cells[i])];if(typeof e==='string'){exchange=e;break;}}
      const avgText=get(matchedAverages,cells);
      const avgMatchedPriceVnd=/^\d+(?:\.\d+)?$/.test(avgText)?Number(avgText):NaN;
      const row={ticker,exchange,sector:get(sectors,cells)||'Chưa phân loại',date:date(d),open,high,low,close,volume};
      if(volume>0&&Number.isFinite(avgMatchedPriceVnd)&&avgMatchedPriceVnd>0&&avgMatchedPriceVnd>=low&&avgMatchedPriceVnd<=high)row.avgMatchedPriceVnd=avgMatchedPriceVnd;
      // These names deliberately do not alias estimated turnover or raw volume.
      // Values must be in VND and book sizes in shares for the exact symbol/session.
      for(const [field,cols,allowZero] of [['valueMatchedVnd',matchedValues,false],
        ['floorPriceVnd',floorPrices,false],['closeBuyVolume',closeBuys,true],['closeSellVolume',closeSells,true]]){
        const literal=get(cols,cells),n=/^\d+$/.test(literal)?Number(literal):NaN;
        if(Number.isSafeInteger(n)&&n>=(allowZero?0:1)&&(field!=='floorPriceVnd'||n<=low))row[field]=n;
      }
      return row;
    };
  }
  function parseCsv(text,onProgress=()=>{}){
    const rows=[],own=new Map();
    let row=[],cell='',quote=false,read=null,records=0;
    const finish=()=>{
      row.push(cell);cell='';
      if(row.some(v=>v.trim())){
        if(!read)read=rowReader(row);
        else{
          if(++records>MAX_ROWS)throw Error('CSV vượt giới hạn 750.000 dòng.');
          const r=read(row);
          if(r){
            rows.push(r);
            if(r.exchange!=='UNKNOWN'){
              const prior=own.get(r.ticker);
              own.set(r.ticker,!prior||prior===r.exchange?r.exchange:'UNKNOWN');
            }
          }
        }
      }
      row=[];
    };
    for(let i=0;i<text.length;i++){
      if((i&262143)===0)onProgress(Math.floor(90*i/text.length));
      const c=text[i],next=text[i+1];
      if(c==='"'){if(quote&&next==='"'){cell+='"';i++;}else quote=!quote;}
      else if(c===','&&!quote){row.push(cell);cell='';}
      else if((c==='\n'||c==='\r')&&!quote){if(c==='\r'&&next==='\n')i++;finish();}
      else cell+=c;
    }
    if(quote)throw Error('CSV có dấu ngoặc kép chưa đóng.');
    finish();
    for(const r of rows)if(r.exchange==='UNKNOWN')r.exchange=own.get(r.ticker)||'UNKNOWN';
    onProgress(100);return rows;
  }
  function parseCsvBytes(input,onProgress){
    const bytes=new Uint8Array(input);
    if(bytes.length>MAX_BYTES)throw Error('Tệp vượt giới hạn 64 MB.');
    return parseCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes),onProgress);
  }
  function merge(slots,onProgress=()=>{}){
    if(!Array.isArray(slots)||slots.length>3)throw Error('Cần tối đa 3 sàn dữ liệu.');
    const total=slots.reduce((s,rows)=>s+rows.length,0),seen=new Map();
    let sourceRows=0,duplicateAcross=0,latestDate='';
    for(const group of slots)for(const r of group){
      const id=r.ticker+'|'+r.date;
      if(seen.has(id))duplicateAcross++;
      seen.set(id,r);
      if(seen.size>MAX_ROWS)throw Error('Dữ liệu gộp vượt giới hạn 750.000 dòng.');
      if(r.date>latestDate)latestDate=r.date;
      if((++sourceRows&8191)===0)onProgress(Math.floor(80*sourceRows/total));
    }
    const rows=[...seen.values()].sort((a,b)=>a.ticker===b.ticker?a.date.localeCompare(b.date):a.ticker.localeCompare(b.ticker));
    const tickers=[...new Set(rows.map(x=>x.ticker))];
    onProgress(100);
    return {rows,sourceRows,duplicateAcross,latestDate:latestDate||'—',tickers};
  }
  function analyze({series,cfg,quality},engine,progress=()=>{}){
    progress(5);
    const metrics=engine.computeMetrics(series,cfg,quality);
    progress(80);
    const regime=engine.computeMarketRegime(metrics.length?series.get(cfg.benchmarkTicker):null,metrics,cfg);
    engine.applyCompositeScores(metrics,regime,cfg);
    progress(100);
    return {metrics,regime};
  }
  const textFields=['ticker','exchange','sector','date'],numberFields=['open','high','low','close','volume'];
  const extraFields=['avgMatchedPriceVnd','valueMatchedVnd','floorPriceVnd','closeBuyVolume','closeSellVolume'];
  const schemaFields=new Set([...textFields,...numberFields,...extraFields]);
  function canPackRows(rows){
    return rows.length>=16384&&rows.every(row=>textFields.every(k=>typeof row[k]==='string')&&numberFields.every(k=>Number.isFinite(row[k]))&&Object.keys(row).every(k=>schemaFields.has(k)));
  }
  function packCsvRows(rows){
    const extended=rows.some(r=>extraFields.slice(1).some(k=>Number.isFinite(r[k])));
    const stride=extended?10:rows.some(r=>Number.isFinite(r.avgMatchedPriceVnd))?6:5;
    const labels=[],lookup=new Map(),text=new Uint32Array(rows.length*4),numeric=new Float64Array(rows.length*stride);
    function encode(value){
      let index=lookup.get(value);
      if(index===undefined){index=labels.length;lookup.set(value,index);labels.push(value);}
      return index;
    }
    for(let i=0;i<rows.length;i++){
      const row=rows[i];
      for(let j=0;j<4;j++)text[i*4+j]=encode(row[textFields[j]]);
      for(let j=0;j<5;j++)numeric[i*stride+j]=row[numberFields[j]];
      for(let j=5;j<stride;j++)numeric[i*stride+j]=row[extraFields[j-5]]??NaN;
    }
    return {labels,text,numeric,count:rows.length,...(stride!==5?{stride}:{})};
  }
  async function unpackCsvRows({labels,text,numeric,count,stride=5},signal,progress=()=>{}){
    const rows=new Array(count);
    for(let i=0;i<count;i++){
      if((i&8191)===0){
        if(signal?.aborted)throw Object.assign(Error('Đã hủy tác vụ.'),{name:'AbortError'});
        progress(Math.floor(100*i/count));
        // Chỉ dựng các batch nhỏ ở UI; typed buffers đã chuyển từ worker không sao chép object lớn.
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      const ti=i*4,ni=i*stride;
      rows[i]={ticker:labels[text[ti]],exchange:labels[text[ti+1]],sector:labels[text[ti+2]],date:labels[text[ti+3]],
        open:numeric[ni],high:numeric[ni+1],low:numeric[ni+2],close:numeric[ni+3],volume:numeric[ni+4]};
      for(let j=5;j<stride&&j-5<extraFields.length;j++)if(Number.isFinite(numeric[ni+j]))rows[i][extraFields[j-5]]=numeric[ni+j];
    }
    if(signal?.aborted)throw Object.assign(Error('Đã hủy tác vụ.'),{name:'AbortError'});
    progress(100);
    return rows;
  }
  return {MAX_BYTES,MAX_ROWS,parseCsv,parseCsvBytes,merge,analyze,canPackRows,packCsvRows,unpackCsvRows};
});
