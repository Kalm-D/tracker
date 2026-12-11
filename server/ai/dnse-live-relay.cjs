'use strict';
// The app does not hold DNSE trading credentials. An explicitly authorized,
// Owner-only relay exposes read-only market data in the Worker V1 data shape.
const L=require('../../public/shared/tracker-market-live.js');
const LIMITS={'1':7,'5':30,'15':90,'60':365,D:1100};
function create(env,fetcher=fetch,now=Date.now){
  if(env.TRACKER_DNSE_LIVE_RELAY_AUTHORIZED!=='true')return null;
  let origin;try{origin=L.proxyOrigin(env.TRACKER_DNSE_LIVE_RELAY_ORIGIN);}catch{return null;}
  const token=env.TRACKER_DNSE_LIVE_RELAY_TOKEN;
  if(!origin||typeof token!=='string'||!/^[-_A-Za-z0-9.~+/=]{24,512}$/.test(token))return null;
  const cache=new Map(),busy=new Map(),wait=new Map();
  const fail=(status,retryAfter)=>Object.assign(Error('DNSE Live relay rejected the request.'),{status,retryAfter});
  function validate(kind,p){
    if(kind==='bars'){
      const symbol=p.get('symbol'),exchange=p.get('exchange'),resolution=p.get('resolution'),from=Number(p.get('from')),to=Number(p.get('to'));
      if(p.size!==5||['symbol','exchange','resolution','from','to'].some(k=>p.getAll(k).length!==1)||!L.id(exchange,symbol)||
        !Object.hasOwn(LIMITS,resolution)||!/^\d{10}$/.test(p.get('from'))||!/^\d{10}$/.test(p.get('to'))||
        from>=to||to>Math.floor(now()/1000)+30||to-from>LIMITS[resolution]*86400)throw fail(400);
      return {symbol,exchange,resolution,from,to};
    }
    const keys=p.get('symbols')?.split(',')||[], allowed=new Set(keys);
    if(p.size!==1||!keys.length||keys.length>50||keys.length!==allowed.size||keys.some(k=>{
      const [exchange,symbol,...more]=k.split(':');return more.length||!L.id(exchange,symbol);
    }))throw fail(400);
    return {symbols:[...allowed].sort().join(',')};
  }
  async function read(kind,p){
    if(kind!=='quotes'&&kind!=='bars')throw fail(404);
    const fields=validate(kind,p), url=L.route(origin,kind,fields);
    const memo=cache.get(url);
    if(memo&&memo.until>now())return memo.rows;
    if(busy.has(url))return busy.get(url);
    if((wait.get(kind)||0)>now())throw fail(429,Math.max(1,Math.ceil((wait.get(kind)-now())/1000)));
    wait.set(kind,now()+3000);
    const request=(async()=>{
      try{
        const d=await L.requestJSON((u,opts)=>fetcher(u,{...opts,headers:{...opts.headers,Authorization:'Bearer '+token}}),url,{timeout:6500,max:kind==='bars'?320000:100000});
        // Reconstruct, rather than proxy arbitrary JSON or upstream headers.
        const base={priceUnit:'VND',volumeUnit:'shares',source:'DNSE · Owner'};
        let rows;
        if(kind==='bars'){
          const b=L.parseBars(d,fields);
          rows={...base,symbol:fields.symbol,exchange:fields.exchange,resolution:fields.resolution,bars:b.bars};
        }else{
          const qs=L.parseQuotes(d,new Set(fields.symbols.split(',')),now()).map(({symbol,exchange,price,volume,time,reference})=>({symbol,exchange,price,volume,time,...(reference!=null?{reference}:{})}));
          rows={...base,quotes:qs};
        }
        while(cache.size>=64&&!cache.has(url))cache.delete(cache.keys().next().value);
        cache.set(url,{until:now()+12000,rows});return rows;
      }catch(e){
        if(e.status===429){
          const seconds=Math.max(60,Math.min(86400,Math.ceil((e.retryAt-Date.now())/1000)||60));
          wait.set(kind,now()+seconds*1000);throw fail(429,seconds);
        }
        throw fail(503);
      }finally{busy.delete(url);}
    })();
    busy.set(url,request);return request;
  }
  return {read};
}
module.exports={create};
