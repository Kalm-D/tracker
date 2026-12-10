/* Provider-agnostic, in-memory incremental adapter; callers must verify usage rights and format. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TrackerSourceIncremental=api;})(globalThis,function(){
  'use strict';
  const day=/^\d{4}-\d{2}-\d{2}$/;
  function next(date){return new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);}
  function failIfAborted(signal){if(signal?.aborted)throw signal.reason || new DOMException('Đã dừng','AbortError');}
  function wait(ms,signal){
    return new Promise((resolve,reject)=>{
      if(signal?.aborted)return reject(signal.reason);
      const id=setTimeout(()=>{signal?.removeEventListener('abort',stop);resolve();},ms);
      function stop(){clearTimeout(id);reject(signal.reason || new DOMException('Đã dừng','AbortError'));}
      signal?.addEventListener('abort',stop,{once:true});
    });
  }
  function retryAfter(value,now){
    if(value==null||String(value).trim()==='')return 0;
    const number=Number(value);if(Number.isFinite(number)&&number>=0)return number*1000;
    return Math.max(0,Date.parse(value)-now)||0;
  }
  function create({fetcher,rightsVerified=false,intervalMs=1500,pause=wait,clock=Date.now,maxAttempts=4}={}){
    // Call sites can pass only their own source-specific cache (never Owner/CSV data).
    if(rightsVerified!==true||typeof fetcher!=='function')throw Error('Chưa xác minh quyền sử dụng nguồn.');
    let reserved=0,notBefore=0;
    const cache=new Map();
    async function json(url,signal){
      for(let i=0;i<maxAttempts;i++){
        failIfAborted(signal);
        const now=clock(),slot=Math.max(now,reserved,notBefore);reserved=slot+intervalMs;
        if(slot>now)await pause(slot-now,signal);
        if(notBefore>clock())await pause(notBefore-clock(),signal);
        failIfAborted(signal);
        try{
          const response=await fetcher(url,{signal,cache:'no-store',credentials:'omit',redirect:'error',headers:{Accept:'application/json'}});
          if(response.ok)return await response.json();
          const error=Object.assign(new Error('HTTP '+response.status),{status:response.status});
          if(response.status===429 || response.status===503)notBefore=Math.max(notBefore,clock()+Math.max(1000*2**i,retryAfter(response.headers.get('Retry-After'),clock())));
          throw error;
        }catch(error){
          failIfAborted(signal);
          if(i===maxAttempts-1 || error.status && error.status!==429 && error.status<500 || error instanceof SyntaxError)throw error;
          const retry=Math.max(1000*2**i,notBefore-clock());
          if(retry>120000)throw Error('Nguồn yêu cầu chờ quá 2 phút; dừng và giữ dữ liệu trước.');
          await pause(retry,signal);
        }
      }
      throw Error('Nguồn chưa phản hồi.');
    }
    async function refresh(ticker,{earliest,through,fetchRows,signal,limit=320}){
      if(!day.test(earliest)||!day.test(through)||earliest>through||!Number.isSafeInteger(limit)||limit<1||typeof fetchRows!=='function')throw Error('Khoảng lịch sử không hợp lệ.');
      failIfAborted(signal);
      const before=cache.get(ticker)||[], last=before.at(-1)?.date;
      const from=last && last>=earliest ? next(last) : earliest;
      if(from>through)return {kind:'cached',rows:before.slice(),added:0,from};
      // Serialize per provider session at call site; rejected requests do not alter prior cache.
      const incoming=await fetchRows(from,signal);
      failIfAborted(signal);
      if(!Array.isArray(incoming))throw Error('Nguồn trả dữ liệu không hợp lệ.');
      const delta=incoming.filter(r=>r?.ticker===ticker&&day.test(r.date)&&r.date>=from&&r.date<=through);
      const byDate=new Map(before.filter(r=>r.date>=earliest&&r.date<=through).map(r=>[r.date,r]));
      for(const r of delta)byDate.set(r.date,r);
      const rows=[...byDate.values()].sort((a,b)=>a.date.localeCompare(b.date)).slice(-limit);
      if(delta.length)cache.set(ticker,rows);
      return {kind:delta.length?'updated':'no-new-data',rows,added:new Set(delta.map(r=>r.date)).size,from};
    }
    return {json,refresh};
  }
  return {create,retryAfter};
});
