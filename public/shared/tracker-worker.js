'use strict';
const revision=new URL(self.location.href).searchParams.get('v')||'quant-pipeline-1';
const modules=new Set();
function use(...files){
  for(const name of files)if(!modules.has(name)){
    try{importScripts('./'+name+'?v='+encodeURIComponent(revision));}
    catch(error){throw Object.assign(Error('Không nạp được mô-đun Worker.'),{name:'TrackerWorkerUnavailable'});}
    modules.add(name);
  }
}
function quality(){use('trading-calendar-vn.js','data-quality.js');return self.TrackerDataQuality;}
const getBytes=async p=>{
  if(p.blob?.size>64*1024*1024)throw Error('Tệp vượt giới hạn 64 MB.');
  return p.blob?await p.blob.arrayBuffer():p.bytes;
};
self.onmessage=async ({data})=>{
  const {task,payload}=data||{};
  const progress=(phase,percent)=>self.postMessage({type:'progress',phase,percent});
  try{
    use('tracker-file-pipeline.js');
    const utils=self.TrackerFilePipeline;
    let result;
    if(task==='csv'){
      progress('parsing',0);
      result=utils.parseCsvBytes(await getBytes(payload),n=>progress('parsing',n));
      if(result.length>=16384&&payload.compact!==false){
        const packed=utils.packCsvRows(result);
        self.postMessage({type:'result',packedCsv:packed},[packed.text.buffer,packed.numeric.buffer]);
        return;
      }
    }else if(task==='merge'){
      result=utils.merge(payload.slots,n=>progress('merging',n));
    }else if(task==='analyze'){
      use('tracker-engine.js');
      result=utils.analyze(payload,self.TrackerEngine,n=>progress('computing',n));
      // Dùng chính bars bất biến phía UI theo ticker, không clone lần thứ hai.
      result.metrics=result.metrics.map(({rows,...metric})=>metric);
    }else if(task==='quality-warnings'){
      progress('checking',0);
      result=quality().detectCorporateActionWarnings(payload.rows,payload.options);
      progress('checking',100);
    }else if(task==='market-snapshot'||task==='personal-file'){
      const Q=quality();
      use('fflate.min.js','personal-data.js','market-data.js');
      const personal=self.TrackerPersonalData,market=self.SharedMarketData;
      progress('unpacking',0);
      const decoded=personal.decode(await getBytes(payload),payload.name,self.fflate);
      progress('checking',20);
      if(task==='market-snapshot'){
        if(decoded.kind==='csv')throw Error('Nguồn snapshot không trả JSON.');
        result=await market.inspect(decoded.payload);
      }else{
        result=await personal.prepareDecoded(decoded,{parseCsv:utils.parseCsv,inflate:market.inflate,quality:Q,crypto:self.crypto},n=>progress('parsing',n));
      }
      progress('checking',100);
    }else throw Error('Tác vụ dữ liệu không được hỗ trợ.');
    if(payload.compact!==false&&result?.rows&&utils.canPackRows(result.rows)){
      const {rows,...partial}=result,packed=utils.packCsvRows(rows);
      self.postMessage({type:'result',packedCsv:packed,partial},[packed.text.buffer,packed.numeric.buffer]);
      return;
    }
    self.postMessage({type:'result',result});
  }catch(error){
    self.postMessage({type:'error',unavailable:error.name==='TrackerWorkerUnavailable',message:error.message||'Không đọc được dữ liệu.'});
  }
};
