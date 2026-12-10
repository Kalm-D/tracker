(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports){module.exports=api;return;}
  const url=new URL('./tracker-worker.js?v=quant-pipeline-1',document.currentScript?.src||new URL('./shared/tracker-worker-client.js',document.baseURI)).href;
  root.TrackerWorkerClient=api.create({unpackCsv:root.TrackerFilePipeline?.unpackCsvRows,workerFactory:typeof Worker==='function'&&location.protocol!=='file:'?()=>new Worker(url):null});
})(globalThis,function(){
  'use strict';
  const abortError=()=>Object.assign(Error('Đã hủy tác vụ.'),{name:'AbortError'});
  const unavailable=()=>Object.assign(Error('Không khởi động được Web Worker.'),{name:'TrackerWorkerUnavailable'});
  function create({workerFactory,unpackCsv,timeoutMs=120000,maxConcurrent=2}={}){
    const waiting=[];
    let active=0;
    function start(task,payload,{onProgress=()=>{},signal}={}){
      return new Promise((resolve,reject)=>{
        if(signal?.aborted){reject(abortError());return;}
        let worker,timer,finished=false;
        const cancel=()=>finish(abortError());
        const finish=(error,result)=>{
          if(finished)return;
          finished=true;
          clearTimeout(timer);
          signal?.removeEventListener('abort',cancel);
          worker?.terminate();
          if(error)reject(error);else resolve(result);
        };
        try{
          worker=workerFactory();
          signal?.addEventListener('abort',cancel,{once:true});
          worker.onmessage=({data})=>{
            if(data?.type==='progress'){
              onProgress({phase:data.phase,percent:data.percent});return;
            }
            if(data?.type==='result'){
              if(data.packedCsv){
                if(typeof unpackCsv!=='function'){finish(unavailable());return;}
                worker?.terminate();worker=null;
                unpackCsv(data.packedCsv,signal,percent=>onProgress({phase:'preparing',percent})).then(rows=>finish(null,data.partial?{...data.partial,rows}:rows),finish);
                return;
              }
              const result=data.result;
              if(task==='analyze')for(const m of result.metrics)m.rows=payload.series.get(m.ticker);
              finish(null,result);return;
            }
            if(data?.type==='error')finish(data.unavailable?unavailable():Error(data.message||'Worker không hoàn tất tác vụ.'));
          };
          worker.onerror=ev=>{ev?.preventDefault?.();finish(unavailable());};
          worker.onmessageerror=()=>finish(unavailable());
          timer=setTimeout(()=>finish(Error('Xử lý quá lâu; giữ nguyên bản trước.')),timeoutMs);
          worker.postMessage({task,payload:['csv','merge','market-snapshot','personal-file'].includes(task)?{...payload,compact:typeof unpackCsv==='function'}:payload});
        }catch(error){finish(unavailable());}
      });
    }
    function drain(){
      while(active<maxConcurrent&&waiting.length){
        const entry=waiting.shift();entry.signal?.removeEventListener('abort', entry.cancel);
        if(entry.signal?.aborted){entry.reject(abortError());continue;}
        active++;
        start(entry.task,entry.payload,entry.options).then(entry.resolve,entry.reject).finally(()=>{active--;drain();});
      }
    }
    async function run(task,payload,fallback,options={}){
      const {signal,onProgress}=options;
      if(signal?.aborted)throw abortError();
      if(workerFactory)try{
        return await new Promise((resolve,reject)=>{
          const entry={task,payload,options,signal,resolve,reject,cancel:()=>{
            const i=waiting.indexOf(entry);
            if(i!==-1)waiting.splice(i,1);
            reject(abortError());
          }};
          signal?.addEventListener('abort',entry.cancel,{once:true});
          waiting.push(entry);drain();
        });
      }catch(error){if(error.name!=='TrackerWorkerUnavailable')throw error;}
      if(typeof fallback!=='function')throw unavailable();
      onProgress?.({phase:'fallback',percent:null});
      // Cho trình duyệt một lượt vẽ trước nhánh tương thích.
      await new Promise(resolve=>setTimeout(resolve,0));
      if(signal?.aborted)throw abortError();
      const value=await fallback(payload,onProgress);
      if(signal?.aborted)throw abortError();
      return value;
    }
    return {run};
  }
  return {create};
});
