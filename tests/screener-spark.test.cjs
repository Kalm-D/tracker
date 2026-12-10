const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildSeries, freshness, update, clear } = require('../public/shared/tracker-screener-spark.js');

const day = i => new Date(Date.UTC(2026, 2, i)).toISOString().slice(0, 10);
test('spark only looks backward, obeys both end dates, orders rows and limits to 30 sessions', () => {
  const rows = Array.from({length:45}, (_,i) => ({ticker:'AAA', date:day(i+1), close:18000+i})).reverse();
  const x = {ticker:'AAA', date:day(41), rows};
  const points = buildSeries(x, day(32));
  assert.equal(points.length, 30);
  assert.deepEqual(points[0], {date:day(3),close:18002});
  assert.deepEqual(points.at(-1), {date:day(32),close:18031});
  assert.deepEqual(buildSeries(x, day(43)).at(-1), {date:day(41),close:18040});
  assert.deepEqual(buildSeries(x).at(-1), {date:day(41),close:18040});
});

test('missing prices, invalid dates and wrong tickers do not become spark points', () => {
  const x = { ticker:'AAA', date:'2026-05-10', rows: [
    { date:'2026-04-30', close:2 },
    { date:'2026-04-30', close:3 },
    { date:'2026-05-01', close:0 },
    { date:'2026-05-02', close:'10000' },
    { date:'2026-05-03', ticker:'BBB', close:990 },
    { date:'2026-05-04', close:Infinity },
    { date:'2026-05-05', ticker:'AAA', close:12000 },
    { date:'2026-02-31', close:15501 },
  ] };
  assert.deepEqual(buildSeries(x), [{date:'2026-05-05',close:12000}]);
  assert.deepEqual(buildSeries({...x,date:null}), []);
  assert.deepEqual(buildSeries(x,'2026-05-33'), []);
  assert.doesNotThrow(() => update([x],{isDemo:true}));
  assert.doesNotThrow(clear);
});

test('metadata distinguishes demo, delayed, stale and unconfirmed data without inventing freshness', () => {
  const metric = {dataQuality:'D0'};
  assert.equal(freshness(metric,{dataStatus:'FRESH'},{date:day(2)}),'');
  assert.equal(freshness(metric,{dataStatus:'FRESH',isDemo:true},{date:day(2)}),'DỮ LIỆU MẪU');
  assert.equal(freshness(metric,{dataStatus:'DELAYED'},{date:day(2)}),'Dữ liệu cũ');
  assert.equal(freshness(metric,{analysisDate:day(3)},{date:day(2)}),'Dữ liệu cũ');
  assert.equal(freshness({dataQuality:'D1'},{dataStatus:'FRESH'},{date:day(2)}),'Dữ liệu cũ');
  assert.equal(freshness(metric,{dataStatus:'INVALID'},{date:day(2)}),'Chưa xác nhận dữ liệu mới');
});
