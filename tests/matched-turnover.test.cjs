'use strict';
const {test}=require('node:test'),A=require('node:assert/strict');
const T=require('../public/shared/tracker-matched-turnover.js'),F=require('./helpers/bounce-ui.cjs'),E=require('../public/shared/tracker-bounce-engine.js');
function csv(m,offset=0,suffix=''){
 return T.HEADER+'\n'+m.rows.slice(-20).map((b,i)=>[b.ticker,b.exchange,b.date,Math.round(b.close*b.volume)+(i===0?offset:0),b.volume].join(',')).join('\n')+suffix;
}
const without=()=>F.spring('Z04',{turnover:false});
test('match ticker, venue, date and all 20 candles without altering base OHLC',()=>{
 const m=without(),records=T.parse(csv(m));const r=T.enrich([m],F.asOf,records);
 A.equal(r.complete,1);A.equal(r.rejected,0);
 A.equal(r.metrics[0].matchedTurnoverScope,'G1');
 A.equal(r.metrics[0].rows.at(-1).valueMatchedVnd,m.close*m.rows.at(-1).volume);
 A.equal(m.rows.at(-1).valueMatchedVnd,undefined);
 const scanned=E.scan(F.input(r.metrics),new Date('2026-12-10T04:00:00Z'));
 A.ok(scanned.plans.some(p=>p.matchedTurnoverScope==='G1'));
});
test('no mixing partial average, wrong market, price units, duplicates or missing data',()=>{
 const m=without(),data=csv(m);
 const partial=data.split('\n').slice(0,-1).join('\n');
 A.equal(T.enrich([m],F.asOf,T.parse(partial)).complete,0);
 A.equal(T.enrich([m],F.asOf,T.parse(data.replaceAll('HOSE','HNX'))).complete,0);
 A.equal(T.enrich([m],F.asOf,T.parse(csv(m,100000000000))).rejected,1);
 A.throws(()=>T.parse(data+'\n'+data.split('\n').at(-1)),/Trùng/);
 A.throws(()=>T.parse(data.replace('value_matched_vnd','value')),/đúng mẫu/);
 const native=F.spring();
 A.equal(T.enrich([native],F.asOf,T.parse(csv(native))).metrics[0],native);
});

test('CafeF values keep separate scope, do not mix sources or promote on rounding',()=>{
 const m=without(),round=T.CAFE_ROUNDING_VND,cash=T.parse(csv(m));
 for(const row of cash.values())row.scope='CAFEF';
 const r=T.enrich([m],F.asOf,cash);
 A.equal(r.metrics[0].matchedTurnoverScope,'CAFEF');
 const average=[...cash.values()].reduce((s,v)=>s+v.value,0)/20/1e9;
 const day=new Date('2026-12-10T04:00:00Z');
 A.equal(E.scan({...F.input(r.metrics),minValue20B:average-.005},day).plans.length,0);
 A.ok(E.scan({...F.input(r.metrics),minValue20B:average-.01},day).plans.length);
 cash.values().next().value.scope='G1';
 A.equal(T.enrich([m],F.asOf,cash).complete,0);
 A.equal(round,1e7);
});
