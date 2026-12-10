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
  const CAFE_ROUNDING_VND=10000000; // one displayed unit (0.01 tỷ) reserved conservatively
  const XLSX_NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  function parseCafeF(bytes,exchange,codec,XmlParser){
    if(!exchanges.has(exchange))throw Error('Chọn sàn của tệp Excel CafeF trước khi nạp.');
    if(!codec?.unzipSync||!XmlParser||!bytes?.length||bytes.length>MAX_BYTES)throw Error('Excel vượt 8 MB hoặc không đọc được.');
    const keep=new Set(['xl/worksheets/sheet1.xml','xl/sharedStrings.xml']);
    let size=0;
    const files=codec.unzipSync(bytes,{filter:f=>{
      if(!keep.has(f.name))return false;
      size+=f.originalSize;
      if(!Number.isSafeInteger(size)||size>4*1024*1024)throw Error('Nội dung Excel vượt giới hạn.');
      return true;
    }});
    const xml=name=>{
      if(!files[name])return null;
      const content=new TextDecoder('utf-8',{fatal:true}).decode(files[name]);
      if(/<!DOCTYPE|<!ENTITY/i.test(content))throw Error('Excel chứa khai báo XML không được hỗ trợ.');
      const doc=new XmlParser().parseFromString(content,'application/xml');
      if(doc.getElementsByTagName('parsererror').length||doc.documentElement.namespaceURI!==XLSX_NS)
        throw Error('Excel có XML không hợp lệ.');
      return doc;
    };
    const tags=(n,t)=>n?Array.from(n.getElementsByTagNameNS(XLSX_NS,t)):[];
    const joined=n=>tags(n,'t').map(t=>t.textContent).join('');
    const strings=tags(xml('xl/sharedStrings.xml'),'si').map(joined);
    const sheet=xml('xl/worksheets/sheet1.xml'),rows=tags(sheet,'row');
    if(!rows.length||rows.length>MAX_LINES||tags(sheet,'f').length)throw Error('Cần Excel CafeF gốc, không có công thức.');
    const read=row=>{
      const cells=tags(row,'c'),addressed=cells.some(c=>c.hasAttribute('r')),result=new Map();
      for(let i=0;i<cells.length;i++){
        const c=cells[i],col=addressed?(c.getAttribute('r')||'').match(/^[A-Z]+[1-9]\d*$/)?.[0]?.replace(/\d+$/,''):String(i);
        if(col===undefined||result.has(col))throw Error('Excel có cột trùng hoặc ô không đúng vị trí.');
        const type=c.getAttribute('t'),v=tags(c,'v')[0]?.textContent;
        result.set(col,(type==='s'?strings[Number(v)]:type==='inlineStr'?joined(c):v??'')?.trim()??'');
      }
      return {result,addressed};
    };
    const header=read(rows[0]);
    const cols=new Map([...header.result].map(([col,label])=>[label.normalize('NFC').toLowerCase(),col]));
    const needed=['mã','ngày','khối lượng khớp lệnh','giá trị khớp lệnh','khối lượng thỏa thuận','giá trị thỏa thuận'];
    if(!needed.every(x=>cols.has(x)))throw Error('Không nhận đúng mẫu Lịch sử giá → Xuất Excel của CafeF.');
    const [ct,cd,cv,cm]=needed.map(n=>cols.get(n));
    const records=new Map();
    for(let i=1;i<rows.length;i++){
      const data=read(rows[i]);
      if(data.result.size&&data.addressed!==header.addressed)throw Error('Excel trộn định dạng vị trí cột.');
      const row=data.result,ticker=row.get(ct)||'',day=row.get(cd)||'',vol=row.get(cv)||'',amount=row.get(cm)||'';
      if(![ticker,day,vol,amount].some(Boolean))continue;
      const d=day.match(/^(\d{2})\/(\d{2})\/(\d{4})$/),date=d?d[3]+'-'+d[2]+'-'+d[1]:'';
      const value=/^\d+(?:\.\d{1,2})?$/.test(amount)?Math.round(Number(amount)*1e9):NaN;
      if(!/^[A-Z0-9]{3}$/.test(ticker)||!Q.dateValid(date)||!/^-?\d+$/.test(vol)||!Number.isSafeInteger(Number(vol))||
          Number(vol)<0||!Number.isSafeInteger(value)||value<0)throw Error('Dòng '+(i+1)+' sai mã, ngày, khối lượng hoặc GTGD tỷ đồng.');
      const id=key(ticker,exchange,date);
      if(records.has(id))throw Error('Excel trùng mã và phiên ở dòng '+(i+1)+'.');
      records.set(id,{value,volume:Number(vol),scope:'CAFEF'});
    }
    if(!records.size)throw Error('Excel không có phiên cổ phiếu.');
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
      const values=[],scopes=new Set();
      let hasEntries=false,valid=true;
      for(const b of bars){
        const r=records.get(key(m.ticker,m.exchange,b.date));
        if(r)hasEntries=true;
        if(!r){valid=false;continue;}
        // Weighted price must agree with the existing candles; reject scale,
        // partial date/exchange mismatches or an unverifiable adjusted basis.
        const scope=r.scope||'G1',delta=scope==='CAFEF'?CAFE_ROUNDING_VND:0;
        scopes.add(scope);
        const weighted=r.value/r.volume;
        if(!Q.validBar(b)||b.ticker!==m.ticker||b.exchange!==m.exchange||!Q.trading(b.date)||r.volume>b.volume||
            r.value<=0||r.volume<=0||weighted<b.low-delta/r.volume-1e-7||weighted>b.high+delta/r.volume+1e-7){valid=false;rejected++;continue;}
        values.push(r.value);
      }
      if(!valid||scopes.size!==1||values.length!==20){if(hasEntries)partial++;return m;}
      complete++;
      return {...m,matchedTurnoverScope:scopes.values().next().value,rows:[...m.rows.slice(0,-20),...bars.map((b,i)=>({...b,valueMatchedVnd:values[i]}))]};
    });
    return {metrics:complete?out:metrics,complete,partial,rejected};
  }
  return {HEADER,MAX_BYTES,CAFE_ROUNDING_VND,parse,parseCafeF,enrich};
});
