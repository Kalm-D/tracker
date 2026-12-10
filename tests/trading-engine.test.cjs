'use strict';
const {test}=require('node:test'),A=require('node:assert/strict');
const S=require('../public/shared/tracker-trading-engine.js');
const Q=require('../public/shared/data-quality.js');
const F=require('./helpers/trading.cjs');
const scan=(list,patch={})=>S.scan({...F.runInput(list),...patch});
function updateLast(m,patch){Object.assign(m.rows.at(-1),patch);m.close=m.rows.at(-1).close;return m;}
function assertNo(m,patch){A.equal(scan([m],patch).plans.length,0);}

test('four independent EOD setups produce one bounded hypothetical plan per ticker',()=>{
 const m=[F.breakout(),F.pullback(),F.bollinger(),F.divergence()];
 const before=structuredClone(m);
 const result=scan([...m,m[0]]);
 A.equal(result.status,'ready');
 A.deepEqual(new Map(result.plans.map(p=>[p.ticker,p.setup])),new Map([['MBB','ma20Pullback'],['FPT','donchian20'],['HPG','bbReentry'],['GMD','rsiBullDiv']]));
 A.deepEqual(m,before,'scanner must not mutate metrics or OHLCV');
 for(const p of result.plans){
   A.equal(p.asOf,F.ending);A.equal(p.entrySessions,2);A.equal(p.holdSessions,5);
   A.ok(p.stop>0&&p.stop<p.entryLow&&p.entryLow<=p.entryHigh&&p.entryHigh<p.target);
   const buy=p.entryHigh*(1+S.FRICTION.entryRate),exit=price=>price*(1-S.FRICTION.exitRate);
   A.equal(p.rr,(exit(p.target)-buy)/(buy-exit(p.stop)));
   A.ok(p.rr>=S.MIN_NET_RR);
   A.match(p.reason, /kháng cự|TB20|swing|BB20/);
 }
});

test('complete candle and previous 20 highs/volume: no intraday high, weak vol, repeated break, or chase',()=>{
 const base=F.breakout(),t=base.rows.length-1;
 const pivot=Math.max(...base.rows.slice(-21,-1).map(x=>x.high)),price=base.rows.at(-1).close;
 A.ok(pivot<price&&price<base.rows.at(-1).high);
 assertNo(updateLast(F.breakout(),{open:pivot,close:pivot}));
 assertNo(updateLast(F.breakout(),{volume:220000}));
 assertNo(updateLast(F.breakout(),{open:pivot+550,close:pivot+550,high:pivot+600,low:pivot+500}));
 let retest=F.breakout();
 const prev=retest.rows[t-1];
 Object.assign(prev,{open:pivot+25,close:pivot+25,high:pivot+40,low:pivot-20,volume:420000});
 assertNo(retest);
});

test('MA20 pullback needs a rising trend, completed reclaim and prior structural resistance',()=>{
 const p=F.pullback();
 assertNo(p,{marketRegime:'SIDEWAY'});
 assertNo(updateLast(F.pullback(),{close:24565}));
 const poor=F.pullback(),n=poor.rows.length;
 const barrier=poor.rows[n-6];barrier.high=24740;barrier.open=barrier.close=24690;barrier.low=24620;
 poor.rows[n-7].high=24750;poor.rows[n-7].open=poor.rows[n-7].close=24660;poor.rows[n-7].low=24600;
 poor.rows[n-5].high=24725;
 assertNo(poor);
});

test('BB lower-band re-entry alone does not produce a plan until the next close confirms',()=>{
 const p=F.bollinger();
 A.equal(scan([p],{marketRegime:'SIDEWAY'}).plans[0].setup,'bbReentry');
 const prevHigh=p.rows.at(-2).high;
 assertNo(updateLast(F.bollinger(),{close:prevHigh}));
 const t=F.bollinger(),first=t.rows.at(-3);first.close=24400;first.open=24400;first.high=24425;first.low=24395;
 assertNo(t);
});

test('RSI requires confirmed lower swing price + higher RSI and close > intermediate high; no future use',()=>{
 const original=F.divergence();
 const weaker=F.divergence(),second=weaker.rows.at(-5);
 Object.assign(second,{close:24475,open:24475});
 assertNo(weaker);
 const failing=F.divergence();
 assertNo(updateLast(failing,{close:24875}));
 const unconfirmed=F.divergence();
 Object.assign(unconfirmed.rows.at(-1),{low:24310});
 assertNo(unconfirmed);
 const fake=F.divergence();fake.rows.push({...fake.rows.at(-1),date:'2026-12-10'});
 assertNo(fake);
 // Exact mirrored shape has higher price high, lower oscillator high and downside confirmation.
 const bear=F.divergence(),mirror=x=>50000-x;
 bear.rows=bear.rows.map(r=>({...r,open:mirror(r.open),close:mirror(r.close),high:mirror(r.low),low:mirror(r.high)}));
 bear.close=bear.rows.at(-1).close;
 A.equal(scan([bear]).plans.some(x=>x.setup==='rsiBullDiv'),false);
 A.equal(scan([original]).plans[0].setup,'rsiBullDiv');
});

test('signals are blocked on unverified EOD, metadata error, old groups and weak/unknown markets',()=>{
 const m=[F.breakout()];
 for(const patch of [
   {asOf:'2026-02-31'}, {asOf:null}, {dataStatus:'STALE'}, {dataStatus:'DELAYED'}, {isDemo:null},
   {dataStatus:'MISSING'}, {activeQualityGroup:'d1'}, {marketRegime:'UNKNOWN'}, {marketRegime:'DISTRIBUTION'},
   {marketRegime:'DOWNTREND'}, {marketRegime:'CAPITULATION'}, {meta:null},
   {meta:{asOf:F.ending,snapshotKind:'EOD',isDemo:false,refreshError:true}},
   {meta:{asOf:F.ending,snapshotKind:'EOD',isDemo:false,validation:{invalidRows:1}}},
   {meta:{asOf:F.ending,snapshotKind:'IMPORT',isDemo:false}},
   {meta:{asOf:'2026-12-08',snapshotKind:'EOD',isDemo:false}},
   {meta:{asOf:F.ending,snapshotKind:'EOD',isDemo:false,publicationRun:{status:'FAILED'}}}
 ]){
  const x=scan(m,patch);A.equal(x.status,'blocked',JSON.stringify(patch));A.match(x.reason,/\S/);
 }
 const csv={asOf:F.ending,snapshotKind:'IMPORT',isDemo:false};
 A.equal(scan(m,{meta:csv,confirmedImport:true}).plans.length,1);
 A.equal(scan(m,{meta:csv,confirmedImport:true,dataStatus:'DELAYED'}).status,'blocked');
 A.equal(scan(m,{isDemo:true,dataStatus:'INVALID',meta:{isDemo:true,snapshotKind:'DEMO'}}).status,'demo');
 A.equal(scan(m,{isDemo:true,dataStatus:'INVALID',meta:{isDemo:true,snapshotKind:'DEMO'}}).plans[0].setup,'donchian20');
});

test('ticker-level D0, continuous dates, sàn, price units, OHLC and liquidity fail closed',()=>{
 for(const patch of [
  {exchange:'OTHER'}, {dataQuality:'D1'}, {date:'2026-12-08'}, {referenceOnly:true},
  {historyTier:'short'}, {liquidityPass:false}, {avoidPass:true}, {distributionPass:true},
  {quantSignalBlocked:true}, {quantDataWarning:{reason:'suspect'}}, {ticker:'VNINDEX'}, {rows:[]}
 ])assertNo({...F.breakout(),...patch});
 const missing=F.breakout();missing.rows.splice(-5,1);assertNo(missing);
 const bad=F.breakout();bad.rows.at(-5).volume=NaN;assertNo(bad);
 const oldGap=F.breakout();oldGap.rows.at(-10).close*=.7;oldGap.rows.at(-10).low*=.7;assertNo(oldGap);
 const fakeVenue=F.breakout();fakeVenue.rows.at(-6).exchange='HNX';assertNo(fakeVenue);
 const delisted=F.breakout();delisted.rows.at(-4).volume=0;assertNo(delisted);
 const duplicate=F.breakout();duplicate.rows.at(-4).date=duplicate.rows.at(-5).date;assertNo(duplicate);
 const cheap=F.breakout();cheap.rows=cheap.rows.map(r=>({...r,open:r.open/1000,close:r.close/1000,high:r.high/1000,low:r.low/1000}));cheap.close=cheap.rows.at(-1).close;assertNo(cheap);
 const tinyFlow=F.breakout();tinyFlow.rows= tinyFlow.rows.map(r=>({...r,volume:r.volume*.001}));assertNo(tinyFlow);
 const m=F.breakout();A.equal(Q.previous(m.rows.at(-1).date),m.rows.at(-2).date);
});

test('lịch sử dùng đúng bộ lọc nhưng không xác nhận tín hiệu hiện hành',()=>{
  const E=require('../public/shared/tracker-trading-engine.js');
  const F=require('./helpers/trading.cjs');
  const input=F.runInput([F.breakout()]);
  const stale={...input,dataStatus:'DELAYED'};
  const after=new Date('2026-12-10T08:06:00Z');
  A.equal(E.scan(stale).plans.length,0);
  const prior=E.scanHistorical(stale,after);
  A.equal(prior.status,'historical');
  A.deepEqual(prior.plans,E.scan(input).plans);
  A.equal(E.scanHistorical(stale,new Date('2026-12-10T05:00:00Z')).plans.length,0);
  A.equal(E.scanHistorical({...stale,meta:{...stale.meta,snapshotKind:'INTRADAY'}},after).plans.length,0);
  A.equal(E.scanHistorical({...stale,meta:{...stale.meta,validation:{invalidRows:1}}},after).plans.length,0);
  A.equal(E.scanHistorical({...stale,marketRegime:{key:'DOWNTREND'}},after).plans.length,0);
  const weak=F.breakout();weak.rows.at(-1).volume=220000;
  A.equal(E.scanHistorical({...stale,metrics:[weak]},after).plans.length,0);
});
