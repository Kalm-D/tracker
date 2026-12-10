'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compute}=require('../public/shared/tracker-screener-indicators.js');
const bars=(n, get=i=>i+1)=>Array.from({length:n},(_,i)=>({
  date:new Date(Date.UTC(2025,0,i+1)).toISOString().slice(0,10),close:get(i)
}));
const approx=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-11,`${actual} expected near ${expected}`);

test('insufficient closed bars do not produce overlays or zero padding',()=>{
  for (const sample of [undefined,null,{},[],bars(19)]) for (const line of Object.values(compute(sample))) assert.deepEqual(line,[]);
  const out=compute(bars(20));
  assert.deepEqual(out.ma50,[]);
  assert.deepEqual(out.ma20,[{time:'2025-01-20',value:10.5}]);
});

test('SMA20/50 and Bollinger use population variance over trailing periods',()=>{
  const s=compute(bars(51));
  assert.deepEqual(s.ma50,[{time:'2025-02-19',value:25.5},{time:'2025-02-20',value:26.5}]);
  assert.deepEqual(s.ma20,s.bbMid);
  assert.equal(s.ma20.at(-1).value,41.5);
  // 1..20: population variance=(20**2-1)/12, not the n-1 estimate.
  const delta=2*Math.sqrt(399/12);
  approx(s.bbUpper[0].value,10.5+delta);
  approx(s.bbLower[0].value,10.5-delta);
  const flat=compute(bars(20,()=>10000));
  assert.equal(flat.bbUpper[0].value,10000);assert.equal(flat.bbLower[0].value,10000);
});

test('adding future prices never changes existing overlay values',()=>{
  const data=bars(100,i=>1000+i+(i>64?900*i:0)), first=compute(data.slice(0,65)), longer=compute(Object.freeze(data));
  for (const key of Object.keys(first)) assert.deepEqual(first[key],longer[key].slice(0,first[key].length));
});

test('invalid closes, invalid ISO dates, or out-of-order dates do not bridge warm-ups',()=>{
  const base=bars(75);
  for (const row of [
    {date:base[23].date,close:NaN}, {date:base[23].date,close:-1},
    {date:base[23].date,close:0}, {date:base[23].date,close:'100'},
    {date:'2025-02-30',close:100}, {date:base[22].date,close:100}, null
  ]) {
    const copy=[...base];copy[23]=row;
    const out=compute(copy);
    assert.equal(out.ma20[3].time,base[22].date);
    assert.equal(out.ma20[4].time,base[43].date);
    assert.equal(out.ma50[0].time,base[73].date);
    for (const series of Object.values(out)) assert.ok(series.every((r,i)=>Number.isFinite(r.value) && (!i||r.time>series[i-1].time)));
  }
});

test('variance survives a high price with small but nonzero spread',()=>{
  const s=compute(bars(20,i=>1e12+i)).bbUpper[0].value;
  assert.equal(s,1e12+10.5-1+2*Math.sqrt(399/12));
});
