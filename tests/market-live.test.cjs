'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const core=require('../public/shared/tracker-market-live.js');
const when=s=>new Date(s+'+07:00');
const dataTime=when('2026-12-11T14:51:00');
test('cash-market calendar, lunch, auction end and unverified years',()=>{
  assert.equal(core.session(when('2026-12-11T08:59:00'),'HOSE').open,false);
  assert.equal(core.session(when('2026-12-11T09:00:00'),'HOSE').open,true);
  assert.equal(core.session(when('2026-12-11T11:30:00'),'HOSE').open,false);
  assert.equal(core.session(when('2026-12-11T13:00:00'),'HOSE').open,true);
  assert.equal(core.session(dataTime,'HOSE').open,false);
  assert.equal(core.session(dataTime,'INDEX').open,false);
  assert.equal(core.session(dataTime,'HNX').open,true);
  assert.equal(core.session(dataTime,'UPCOM').open,true);
  assert.equal(core.session(when('2026-12-12T10:00:00')).open,false);
  assert.equal(core.session(when('2026-11-24T10:00:00')).open,false);
  assert.equal(core.session(when('2027-01-04T10:00:00')).reason,'Lịch phiên chưa xác minh');
  for(const v of ['visible','enabled','connected']){
    const opts={visible:true,enabled:true,connected:true,now:dataTime,exchange:'UPCOM',[v]:false};
    assert.equal(core.eligible(opts),false);
  }
});
test('proxy origin keeps only an explicit trusted HTTPS origin',()=>{
  assert.equal(core.proxyOrigin(' https://foo.workers.dev/ '),'https://foo.workers.dev');
  for(const u of ['http://foo.com','https://foo.com/a','https://u:p@foo.com','https://foo.com?key=x','https://127.0.0.1','https://foo.local','https://foo.com:8443','https://foo.com/#x'])assert.throws(()=>core.proxyOrigin(u));
});
const quote={symbol:'MSR',exchange:'UPCOM',time:dataTime.getTime()/1000,price:56400,reference:55000,volume:24000};
const quoteData={source:'Fixture',priceUnit:'VND',volumeUnit:'shares',quotes:[quote]},allowed=new Set(['UPCOM:MSR']);
test('intraday quote requires correct symbol, timestamp and real reference for change',()=>{
  assert.ok(core.parseQuotes(quoteData,allowed,dataTime)[0].changePct>2);
  assert.equal(core.parseQuotes({...quoteData,quotes:[{...quote,reference:undefined}]},allowed,dataTime)[0].changePct,null);
  assert.throws(()=>core.parseQuotes({...quoteData,priceUnit:'thousand'},allowed,dataTime));
  assert.throws(()=>core.parseQuotes({...quoteData,quotes:[{...quote,time:quote.time-86400}]},allowed,dataTime));
  assert.throws(()=>core.parseQuotes({...quoteData,quotes:[{...quote,exchange:'HNX'}]},allowed,dataTime));
  assert.throws(()=>core.parseQuotes({...quoteData,quotes:[quote,quote]},new Set(['UPCOM:MSR','HOSE:FPT']),dataTime));
});
const ohlcv={open:50000,high:55000,low:48000,close:53900,volume:123000};
test('intraday candle validates canonical units, bounds, ordering and lookback',()=>{
  const params={symbol:'MSR',exchange:'UPCOM',resolution:'5',...core.barRange('5',Number(dataTime),true)};
  const bar={time:params.to-100,...ohlcv}, d={...params,priceUnit:'VND',volumeUnit:'shares',source:'Fixture',bars:[bar]};
  assert.deepEqual(core.parseBars(d,params).bars,[bar]);
  assert.throws(()=>core.parseBars({...d,bars:[bar,bar]},params));
  assert.throws(()=>core.parseBars({...d,bars:[{...bar,close:999999}]},params));
  assert.throws(()=>core.parseBars({...d,bars:[{...bar,time:params.from-1}]},params));
});
test('only verified closed EOD snapshots with matching market coverage can enter engine',()=>{
  const d={schema:'tracker-market-snapshot/1',kind:'EOD',asOf:'2026-12-11',updatedAt:'2026-12-11T08:17:00Z',
    source:'Fixture',adjustmentMode:'provider-adjusted',priceUnit:'VND',volumeUnit:'shares',coverage:{expected:1,complete:1},rows:[
      {ticker:'MSR',exchange:'UPCOM',date:'2026-12-11',...ohlcv},
      {ticker:'VNINDEX',exchange:'INDEX',date:'2026-12-11',...ohlcv}
    ]};
  const after=when('2026-12-11T16:05:00');
  assert.equal(core.parseSnapshot(d,after).meta.snapshotKind,'EOD');
  d.rows[0].reference=52000;assert.equal(core.parseSnapshot(d,after).rows[0].changePct,undefined);
  assert.ok(core.parseSnapshot({...d,adjustmentMode:'raw'},after).rows[0].changePct>0);
  assert.throws(()=>core.parseSnapshot(d,dataTime));
  assert.throws(()=>core.parseSnapshot({...d,kind:'INTRADAY'},after));
  assert.throws(()=>core.parseSnapshot({...d,coverage:{expected:2,complete:2}},after));
  assert.throws(()=>core.parseSnapshot({...d,rows:[...d.rows,{...d.rows[0],exchange:'HOSE'}]},after));
});
test('request forbids redirects, bounds streaming JSON and honors rate limits',async()=>{
  const url='https://example.workers.dev/v1/quotes';
  const ok=await core.requestJSON(async(_url,opts)=>{
    assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'include');
    return Response.json({hello:true});
  },url,{credentials:'include'});
  assert.deepEqual(ok,{hello:true});
  await assert.rejects(core.requestJSON(async()=>Response.json({hello:'x'.repeat(100)}),url,{max:20}),/vượt giới hạn/);
  await assert.rejects(core.requestJSON(async()=>new Response(null,{status:429,headers:{'Retry-After':'99'}}),url),e=>e.status===429&&e.retryAt-Date.now()>90000);
  const ac=new AbortController();ac.abort();
  await assert.rejects(core.requestJSON(async(_u,{signal})=>{throw signal.reason;},url,{signal:ac.signal}),{name:'AbortError'});
});
test('VPS public board converts thousand VND and lots into canonical quotes',()=>{
  const keys=['UPCOM:MSR','HOSE:FPT','INDEX:VNINDEX'];
  const urls=core.vpsRoutes(keys);
  assert.equal(urls.stocks,'https://bgapidatafeed.vps.com.vn/getliststockdata/MSR,FPT');
  assert.equal(urls.index,'https://bgapidatafeed.vps.com.vn/getlistindexdetail/10');
  assert.equal(core.vpsRoutes(['HOSE:FPT']).index,null);
  const raw={stocks:[{sym:'MSR',lastPrice:56.4,r:55,lot:2400},{sym:'FPT',lastPrice:0,r:120,lot:0},{sym:'AAA',lastPrice:10,r:10,lot:1}],
    indexes:[{mc:'10',cIndex:1265.5,oIndex:1260.1,vol:512345678},{mc:'11',cIndex:1300,oIndex:1290,vol:1}]};
  const payload=core.vpsPayload(raw,keys,Number(dataTime));
  assert.equal(payload.priceUnit,'VND');assert.equal(payload.volumeUnit,'shares');
  const rows=core.parseQuotes(payload,new Set(keys),dataTime);
  assert.deepEqual(rows.map(r=>r.key),['UPCOM:MSR','INDEX:VNINDEX']);
  assert.equal(rows[0].price,56400);assert.equal(rows[0].reference,55000);assert.equal(rows[0].volume,24000);
  assert.ok(rows[0].changePct>2);
  assert.equal(rows[1].price,1265.5);assert.equal(rows[1].reference,1260.1);
  assert.equal(core.vpsPayload({stocks:'bad',indexes:null},keys,Number(dataTime)).quotes.length,0);
});
