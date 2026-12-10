const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildData, mount } = require('../public/shared/ui-preview-chart.js');
const engine = require('../public/shared/tracker-engine.js');

function rows(n) {
  return Array.from({ length: n }, (_, i) => {
    const date = new Date(Date.UTC(2024, 0, i + 1)).toISOString().slice(0, 10);
    const close = 17000 + i;
    return { date, open: close - 1, high: close + 1, low: close - 2, close, volume: i * 100 };
  });
}
test('chart copies OHLCV and delegates historical averages to Tracker Engine without lookahead', () => {
  const input = rows(620);
  const out = buildData({ rows: input }, engine);
  assert.equal(out.bars.length, 500);
  assert.equal(out.bars[0].open, input[120].open);
  for (const n of [20, 50, 150, 200]) {
    assert.equal(out.moving[n].at(-1).value, engine.ma(input.map(r => r.close), n));
    const firstExpected = engine.ma(input.map(r => r.close), n, 499);
    assert.equal(out.moving[n][0].value, Number.isFinite(firstExpected) ? firstExpected : undefined);
  }
  assert.equal(out.average[0].value, engine.avg(input.slice(71, 121).map(r => r.volume)));
  assert.equal(out.average.at(-1).value, engine.avg(input.slice(-50).map(r => r.volume)));
  assert.equal(out.volume.at(-1).value, input.at(-1).volume);
});

test('chart displays only actual levels for the latest valid data session', () => {
  const input = rows(200);
  const metric = { rows: input, date: input.at(-1).date, dataQuality: 'D0', pivot: 18000,
    stop: 16500, target1: 20700, target2: 22500 };
  const out = buildData(metric, engine, { nearPivotPct: 0.05 });
  assert.deepEqual(out.levels.map(l => [l.title, l.price]), [
    ['Pivot', 18000], ['Sát pivot', 17100], ['Stop', 16500], ['T1', 20700], ['T2', 22500],
  ]);
  assert.equal(buildData(metric, engine).levels.length, 4);
  assert.equal(buildData(metric, engine, { demo: true }).levels.length, 0);
  assert.equal(buildData({ ...metric, dataQuality: 'D2' }, engine).levels.length, 0);
  assert.equal(buildData({ ...metric, date: input.at(-2).date }, engine).levels.length, 0);
  assert.deepEqual(buildData({ ...metric, pivot: undefined, stop: -1 }, engine).levels, []);
});

test('chart reports insufficient history, rejects malformed candles and permits the existing fallback', () => {
  const input = rows(49);
  assert.equal(buildData({ rows: input }, engine).moving[50].at(-1).value, undefined);
  assert.equal(buildData({ rows: input }, engine).average.at(-1).value, undefined);
  assert.equal(buildData({ rows: [{ ...input[0], high: 1 }, input[1]] }, engine), null);
  assert.equal(buildData({ rows: [input[0], input[0]] }, engine), null);
  assert.equal(buildData({}, engine), null);
  assert.equal(mount(null, { rows: input }), false);
});
