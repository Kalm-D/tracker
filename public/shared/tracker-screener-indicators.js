/* Closed-bar overlays for Screener, separate from scoring and backtest logic. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TrackerScreenerIndicators = api;
})(globalThis, function() {
  'use strict';

  function validDate(date) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const timestamp = Date.parse(date + 'T00:00:00.000Z');
    return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10) === date;
  }

  function statistics(values, n, withVariance) {
    // Use the first close as origin to avoid cancellation in high, narrow price ranges.
    const start = values.length - n;
    const origin = values[start];
    let sum = 0;
    for (let i = start; i < values.length; i++) sum += values[i] - origin;
    let offset = sum / n;
    if (!Number.isFinite(offset)) {
      offset = 0;
      for (let i = start; i < values.length; i++) offset += (values[i] - origin) / n;
    }
    const mean = origin + offset;
    if (!withVariance) return {mean};
    let deviation = 0;
    const scale = Math.sqrt(n);
    for (let i = start; i < values.length; i++) {
      deviation = Math.hypot(deviation, ((values[i] - origin) - offset) / scale);
    }
    return {mean, deviation};
  }

  function compute(bars) {
    const result = {ma20:[], ma50:[], bbUpper:[], bbMid:[], bbLower:[]};
    if (!Array.isArray(bars)) return result;
    const buffer = [];
    let lastDate = '';
    const add = (key,time,value) => { if (Number.isFinite(value)) result[key].push({time,value}); };
    for (const bar of bars) {
      const time = bar?.date, close = bar?.close;
      if (!validDate(time) || time <= lastDate) {
        buffer.length = 0;
        continue;
      }
      lastDate = time;
      if (!Number.isFinite(close) || close <= 0) {
        buffer.length = 0;
        continue;
      }
      buffer.push(close);
      if (buffer.length > 50) buffer.shift();
      if (buffer.length >= 20) {
        const {mean, deviation} = statistics(buffer,20,true);
        add('ma20',time,mean);
        add('bbMid',time,mean);
        add('bbUpper',time,mean + 2*deviation);
        add('bbLower',time,mean - 2*deviation);
      }
      if (buffer.length >= 50) add('ma50',time,statistics(buffer,50,false).mean);
    }
    return result;
  }

  return Object.freeze({compute});
});
