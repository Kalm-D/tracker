'use strict';
const t = require('node:test');
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../proxy/cloudflare-worker.js'),'utf8');
const workerModule = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const origin = 'https://tracker.example.test';
const barRoute = '/v1/bars?symbol=MSR&exchange=UPCOM&resolution=5&from=1796966100&to=1796967000';
const bars = {priceUnit:'VND',volumeUnit:'shares', symbol:'MSR', exchange:'UPCOM', resolution:'5',
  bars:[{time:1796966400,open:10000,high:10500,low:9900,close:10300,volume:2010,doNotForward:'secret'}]};
const env = {TRACKER_ORIGIN:origin, TRACKER_PROVIDER:'Licensed test', TRACKER_LICENSE_REFERENCE:'test-only',
  TRACKER_ACCESS_MODE:'private-access', TRACKER_ACCESS_AUD:'application', TRACKER_OWNER_EMAIL:'owner@example.test',
  TRACKER_HISTORY_ENDPOINT:'https://market.example.test/v3/history',TRACKER_QUOTES_ENDPOINT:'https://market.example.test/v2/q',
  TRACKER_UPSTREAM_TOKEN:'only-server'};
const owner={access:{aud:'application', getIdentity:async()=>({email:'Owner@Example.Test'})}};
const req = (route=barRoute,headers={},method='GET')=>new Request('https://worker.example.test'+route,{headers:{Origin:origin,...headers},method});
const json = x=>new Response(JSON.stringify(x),{headers:{'Content-Type':'application/json'}});
async function run(request=req(), e=env, c=owner) {
  const {default:w}=await workerModule;
  const old=Date.now;
  Date.now=()=>1796967100*1000;
  try {return await w.fetch(request,e,c);}
  finally {Date.now=old;}
}
function mockFetch(t,fn) {const original=global.fetch;global.fetch=fn;t.after(()=>{global.fetch=original;});}

t('disabled, wrong CORS origin, invalid Access assertion and wrong owner cannot fetch upstream', async t=>{
  mockFetch(t,()=>a.fail('upstream called'));
  a.equal((await run(req(),{TRACKER_ORIGIN:origin})).status,503);
  const foreign=await run(req(barRoute,{Origin:'https://untrusted.example.test'}));
  a.equal(foreign.status,403);
  a.equal(foreign.headers.get('Access-Control-Allow-Origin'),null);
  a.equal((await run(req(barRoute,{'Cf-Access-Jwt-Assertion':'spoof'}),env,{})).status,401);
  a.equal((await run(req(),env,{access:{...owner.access,aud:'other'}})).status,401);
  a.equal((await run(req(),env,{access:{aud:'application',getIdentity:async()=>({email:'user@example.test'})}})).status,403);
});
t('preflight uses exact origin and no arbitrary methods/headers', async t=>{
  mockFetch(t,()=>a.fail('upstream called'));
  const preflight=await run(req('/v1/bars',{'Access-Control-Request-Method':'GET'},'OPTIONS'), env, {});
  a.equal(preflight.status,204);
  a.equal(preflight.headers.get('Access-Control-Allow-Origin'),origin);
  a.equal(preflight.headers.get('Access-Control-Allow-Credentials'),'true');
  a.equal((await run(req('/v1/bars',{'Access-Control-Request-Method':'POST'},'OPTIONS'))).status,403);
  a.equal((await run(req('/v1/bars',{'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'Authorization'},'OPTIONS'))).status,403);
});
t('query bounds and host/route config validation precede upstream', async t=>{
  mockFetch(t,()=>a.fail('upstream called'));
  for (const route of [barRoute+'&symbol=ABC',barRoute+'&url=http://127.0.0.1/',
    barRoute.replace('resolution=5','resolution=__proto__'),barRoute.replace('1796966100','1606966100'),
    barRoute.replace('1796967000','1896967000'),barRoute.replace('MSR','VNINDEX'),'/v1/quotes?symbols=UPCOM:MSR,UPCOM:MSR']) {
    a.equal((await run(req(route))).status,400,route);
  }
  a.equal((await run(req('/proxy'))).status,404);
  a.equal((await run(req(barRoute,{},'POST'))).status,405);
  a.equal((await run(req(),{...env,TRACKER_HISTORY_ENDPOINT:'https://127.0.0.1/private'})).status,503);
});
t('bar projection, pinned route, no credential forwarding and no redirects', async t=>{
  mockFetch(t,async (url,opts)=>{
    a.equal(url.origin,'https://market.example.test');
    a.equal(url.pathname,'/v3/history');
    a.equal(url.searchParams.get('symbol'),'MSR');
    a.deepEqual(Object.keys(opts.headers).sort(),['Accept','Authorization']);
    a.equal(opts.headers.Authorization,'Bearer only-server');
    a.equal(opts.redirect,'manual');
    return json(bars);
  });
  const response=await run(req(barRoute,{Cookie:'secret',Authorization:'Bearer browser'}));
  a.equal(response.status,200);
  a.equal(response.headers.get('Cache-Control'),'no-store');
  const payload=await response.json();
  a.equal(payload.source,'Licensed test');
  a.equal(payload.bars[0].close,10300);
  a.equal(payload.bars[0].doNotForward,undefined);
});
t('daily and index keys match the wire contract', async t=>{
  const input={...bars,symbol:'VNINDEX',exchange:'INDEX',resolution:'D'};
  mockFetch(t,async url=>{
    a.equal(url.searchParams.get('resolution'),'D');
    a.equal(url.searchParams.get('exchange'),'INDEX');
    return json(input);
  });
  const route=barRoute.replace('MSR','VNINDEX').replace('UPCOM','INDEX').replace('resolution=5','resolution=D');
  const res=await run(req(route));
  a.equal(res.status,200);
  a.equal((await res.json()).symbol,'VNINDEX');
});
t('quotes only include explicitly mapped keys, and no invented reference', async t=>{
  const input={priceUnit:'VND',volumeUnit:'shares',
    quotes:[{symbol:'VNINDEX',exchange:'INDEX',time:1796966400,price:1000,volume:100,upstreamSecret:'omit'}]};
  mockFetch(t,async url=>{
    a.equal(url.pathname,'/v2/q');a.equal(url.searchParams.get('symbols'),'UPCOM:MSR,INDEX:VNINDEX');
    return json(input);
  });
  const r=await run(req('/v1/quotes?symbols=UPCOM:MSR,INDEX:VNINDEX'));
  a.equal(r.status,200);const p=await r.json();
  a.equal(p.quotes.length,1);
  a.deepEqual(p.quotes[0],{symbol:'VNINDEX',exchange:'INDEX',time:1796966400,price:1000,volume:100});
  input.quotes[0].symbol='FPT';
  a.equal((await run(req('/v1/quotes?symbols=UPCOM:MSR,INDEX:VNINDEX'))).status,502);
});
t('upstream rate limit, invalid/oversized replies and redirect are handled safely', async t=>{
  const outcomes=[new Response(null,{status:429,headers:{'Retry-After':'45'}}),
    json({...bars,bars:[bars.bars[0],bars.bars[0]]}),json({...bars,priceUnit:'1000 VND'}),
    new Response(' '.repeat(321000),{headers:{'Content-Type':'application/json'}}),
    new Response(null,{status:302,headers:{Location:'https://outside.example.test'}})];
  mockFetch(t,async()=>outcomes.shift());
  const first=await run();
  a.equal(first.status,429);
  a.equal(first.headers.get('Retry-After'),'45');
  a.equal(first.headers.get('Access-Control-Expose-Headers'),'Retry-After');
  for(let i=0;i<4;i++) a.equal((await run()).status,502);
});
t('licensed-public is explicit and rate limiter is mandatory', async t=>{
  mockFetch(t,()=>a.fail('upstream called'));
  const pub={...env,TRACKER_ACCESS_MODE:'licensed-public'};
  const r=req(barRoute,{'CF-Connecting-IP':'203.0.113.10'});
  a.equal((await run(r,pub,{})).status,503);
  a.equal((await run(r,{...pub,TRACKER_RATE:{limit:async()=>({success:false})}},{})).status,429);
});
