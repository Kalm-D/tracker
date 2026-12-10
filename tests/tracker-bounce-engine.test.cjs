'use strict';
const {test}=require('node:test'),A=require('node:assert/strict');
const E=require('../public/shared/tracker-bounce-engine.js'),F=require('./helpers/bounce.cjs');
const sameDay=new Date('2026-12-09T08:30:00Z'),nextDay=new Date('2026-12-10T08:30:00Z');
const scan=(m,extra={},now=sameDay)=>E.scan({...F.input(Array.isArray(m)?m:[m],false),...extra},now);
const cases={bbBounce:F.bb,rsiDivergence:F.divergence,oversoldSupport:F.oversold,wyckoffSpring:F.spring,sellingClimax:F.climax};
for(const [key,f] of Object.entries(cases)){
 test(key+' validates original method and emits bounded real-data fixture plan',()=>{
   const result=scan(f());A.equal(result.status,'ready');
   const plan=result.plans.find(p=>p.setup===key);
   A.ok(plan,JSON.stringify(result));A.equal(plan.status,'TRIGGER');
   A.ok(plan.stop<plan.entryLow&&plan.entryLow<=plan.entryHigh&&plan.entryHigh<plan.target);
   A.ok(plan.rr>=1.5);A.ok(plan.targetPct>=.06);A.ok(plan.avgValue20B>=10);
   A.ok(plan.reason.length>25);
   A.ok(plan.target2===null||plan.target2>plan.target);
 });
}
test('price×volume alias does not authorize liquidity; config and suspicious prints checked',()=>{
 const missing=F.spring();
 for(const b of missing.rows){b.value=b.valueMatchedVnd;delete b.valueMatchedVnd;}
 let x=scan(missing);A.equal(x.status,'blocked');A.equal(x.diagnostics.missingTurnover,1);A.equal(x.plans.length,0);
 x=scan(F.spring(),{minValue20B:100});A.equal(x.diagnostics.lowTurnover,1);A.equal(x.plans.length,0);
 const odd=F.spring(),b=odd.rows.at(-3);Object.assign(b,{open:b.close,high:b.close,low:b.close,valueMatchedVnd:1e12});
 x=scan(odd);A.equal(x.diagnostics.suspiciousTurnover,1);A.equal(x.plans.length,0);
});
test('missing book downgrades to WATCHLIST without price levels; verified floor queue rejected',()=>{
 const x=scan(F.spring('Z02',false)),row=x.plans.find(p=>p.setup==='wyckoffSpring');
 A.equal(row.status,'WATCHLIST');for(const k of ['entryLow','entryHigh','target','target2','stop','rr'])A.equal(row[k],null);
 A.equal(x.diagnostics.missingBook,1);
 const locked=F.spring();Object.assign(locked.rows.at(-1),{closeBuyVolume:0,floorPriceVnd:locked.close});
 const y=scan(locked);A.equal(y.diagnostics.lockedFloor,1);A.equal(y.plans.length,0);
});
test('6% and 1.5:1 checked at maximum entry, not a more optimistic low entry',()=>{
 const p={entryLow:97,entryHigh:100,stop:96,target:106,target2:110};
 A.ok(E.planLevels(p));A.equal(E.planLevels({...p,target:105.99}),null);
 A.equal(E.planLevels({...p,stop:95.99}),null);A.equal(E.planLevels({...p,entryHigh:108}),null);
});
test('closed historical 09/12 remains calculable, but simulated/pending/intraday cannot be promoted',()=>{
 const m=F.spring();
 const x=scan(m,{dataStatus:'DELAYED'},nextDay);A.equal(x.status,'historical');A.ok(x.plans.some(p=>p.status==='TRIGGER'));
 const input=F.input([m],false);
 A.equal(scan(m,{meta:{...input.meta,snapshotKind:'INTRADAY'}},nextDay).status,'blocked');
 A.equal(scan(m,{meta:{...input.meta,snapshotKind:'IMPORT'}},nextDay).status,'blocked');
 A.equal(scan(m,{dataStatus:'INVALID'},nextDay).status,'blocked');
 A.equal(scan(m,{meta:{...input.meta,validation:{invalidRows:1}}}).status,'blocked');
 A.equal(scan(m,{activeQualityGroup:'stale'}).status,'blocked');
 A.equal(E.scan(F.input([m])).status,'demo');
});
test('no look-ahead or gaps; removing a required book and future candles cannot retroactively manufacture a trigger',()=>{
 const m=F.spring(),before=scan(m);
 const patched={...m,rows:[...m.rows,{...m.rows.at(-1),date:'2026-12-10',close:10000000}]};
 A.deepEqual(scan(patched).plans,before.plans);
 const gap={...m,rows:m.rows.filter((_,i)=>i!==230)};
 A.equal(scan(gap).diagnostics.invalidBars,1);A.equal(scan(gap).plans.length,0);
 const r=F.divergence().rows;
 const filtered=E.pickCandidates(r.slice(0,-3));
 A.ok(!filtered.some(p=>p.setup==='rsiDivergence'&&p.trigger),'RSI later swing takes right-wing confirmation');
});
