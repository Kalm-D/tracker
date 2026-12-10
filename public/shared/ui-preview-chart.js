/* Research Lab preview, presentation only; numerical logic lives in TrackerEngine. */
(function (global, factory) {
  const api = factory(global);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else global.TrackerPreviewLabChart = api;
})(globalThis, function (global) {
  'use strict';

  const MAs = { 20: '#aa60d2', 50: '#3693e0', 150: '#d08718', 200: '#da597f' };
  const UP = '#1a9f85', DOWN = '#df5967';
  const nf = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  const validPrice = n => Number.isFinite(n) && n > 0;
  const format = n => Number.isFinite(n) ? nf.format(n) : '—';
  const compact = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 });

  function buildData(metric, engine, opts = {}) {
    const rows = metric?.rows || [];
    const bars = [], volume = [], average = [], byDay = new Map();
    const moving = Object.fromEntries(Object.keys(MAs).map(n => [n, []]));
    const start = Math.max(0, rows.length - 500);
    let prev = '';
    for (let i = start; i < rows.length; i++) {
      const { date: time, open, high, low, close, volume: vol } = rows[i] || {};
      if (typeof time !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(time) || time <= prev ||
          ![open, high, low, close].every(validPrice) || low > Math.min(open, close) || high < Math.max(open, close)) {
        // Keep the existing chart if input cannot be faithfully represented.
        return null;
      }
      const bar = { time, open, high, low, close };
      bars.push(bar);
      const validVolume = Number.isFinite(vol) && vol >= 0;
      volume.push(validVolume ? { time, value: vol, color: close >= open ? UP : DOWN } : { time });
      byDay.set(time, bars.length - 1);
      prev = time;
    }
    if (bars.length < 2 || !engine?.ma || !engine?.avg) return null;
    const closes = rows.map(r => r?.close);
    const vols = rows.map(r => r?.volume);
    bars.forEach(({ time }, k) => {
      const i = start + k;
      for (const n of Object.keys(MAs)) {
        const value = engine.ma(closes, Number(n), rows.length - i - 1);
        moving[n].push(Number.isFinite(value) ? { time, value } : { time });
      }
      // Show actual 50-session line only after 50 sessions exist.
      const value = i >= 49 ? engine.avg(vols.slice(i - 49, i + 1)) : NaN;
      average.push(Number.isFinite(value) && value >= 0 ? { time, value } : { time });
    });
    const levels = [];
    if (['D0', 'D1'].includes(metric.dataQuality) && prev === metric.date && !opts.demo) {
      if (validPrice(metric.pivot)) {
        levels.push({ title: 'Pivot', price: metric.pivot, color: '#d08718' });
        if (Number.isFinite(opts.nearPivotPct) && opts.nearPivotPct > 0 && opts.nearPivotPct < 1) {
          levels.push({ title: 'Sát pivot', price: metric.pivot * (1 - opts.nearPivotPct), color: '#d08718' });
        }
      }
      if (validPrice(metric.stop) && metric.stop < bars.at(-1).close)
        levels.push({ title: 'Stop', price: metric.stop, color: DOWN });
      // The engine falls back to close-based targets if no pivot exists. Do not draw those.
      if (validPrice(metric.pivot)) {
        if (validPrice(metric.target1)) levels.push({ title: 'T1', price: metric.target1, color: UP });
        if (validPrice(metric.target2)) levels.push({ title: 'T2', price: metric.target2, color: UP });
      }
    }
    return { bars, volume, average, moving, levels, byDay };
  }

  function themeOptions(isLight) {
    const background = isLight ? '#ffffff' : '#102136';
    const textColor = isLight ? '#26384e' : '#dbe7f5';
    const grid = isLight ? '#e1e8f1' : '#243a52';
    return {
      layout: { background: { color: background }, textColor, attributionLogo: false,
        panes: { separatorColor: grid, separatorHoverColor: grid } },
      grid: { vertLines: { color: grid }, horzLines: { color: grid } },
      rightPriceScale: { borderColor: grid },
      timeScale: { borderColor: grid },
    };
  }

  const mounted = new WeakMap();
  function mount(canvas, metric, opts) {
    if (!canvas) return false;
    if (mounted.get(canvas)?.(metric, opts)) return true;
    const lib = global.LightweightCharts;
    const doc = canvas.ownerDocument;
    let root, chart, observer, themeObserver;
    const dispose = () => {
      observer?.disconnect();
      themeObserver?.disconnect();
      chart?.remove();
      root?.remove();
      canvas.hidden = false;
      mounted.delete(canvas);
    };
    try {
      const data = buildData(metric, global.TrackerEngine, opts);
      if (!lib?.createChart || !data) return false;
      const node = (tag, css, text) => {
        const n = doc.createElement(tag);
        if (css) n.className = css;
        if (text) n.textContent = text;
        return n;
      };
      root = node('section', 'ui-preview-lab-chart');
      root.setAttribute('aria-label', 'Biểu đồ nến phiên của ' + metric.ticker);
      const controls = node('div', 'ui-preview-chart-controls');
      const button = (label, callback) => {
        const el = node('button', '', label);
        el.type = 'button';
        el.addEventListener('click', callback);
        controls.append(el);
        return el;
      };
      const readout = node('output', 'ui-preview-chart-readout');
      readout.setAttribute('aria-live', 'off');
      const chartEl = node('div', 'ui-preview-chart-canvas');
      chartEl.tabIndex = 0;
      chartEl.setAttribute('aria-label', 'Biểu đồ giá và khối lượng. Dùng mũi tên trái phải để xem từng phiên; Home hoặc End để đến đầu hoặc cuối.');
      const attribution = node('a', 'ui-preview-chart-credit', 'TradingView Lightweight Charts™');
      attribution.href = 'https://www.tradingview.com/';
      attribution.target = '_blank';
      attribution.rel = 'noopener noreferrer';
      const legend = node('div', 'ui-preview-chart-legend',
        data.levels.length ? 'Cột: khối lượng (CP) • Đường xanh: trung bình 50 phiên • Các mức giá là của phiên mới nhất'
          : 'Cột: khối lượng (CP) • Đường xanh: trung bình 50 phiên');
      root.append(controls, readout, chartEl, legend, attribution);
      canvas.before(root);
      const isLight = () => doc.body.classList.contains('t140-soft-theme');
      chart = lib.createChart(chartEl, {
        ...themeOptions(isLight()),
        autoSize: true,
        crosshair: { mode: lib.CrosshairMode.Normal },
        handleScroll: { vertTouchDrag: false, mouseWheel: false },
        handleScale: { mouseWheel: false, pinch: true },
        timeScale: { ...themeOptions(isLight()).timeScale, rightOffset: 4, timeVisible: false },
        localization: { locale: 'vi-VN', priceFormatter: format },
      });
      const candles = chart.addSeries(lib.CandlestickSeries, {
        upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN,
      });
      candles.setData(data.bars);
      const vs = chart.addSeries(lib.HistogramSeries, {
        priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false,
      }, 1);
      vs.setData(data.volume);
      chart.panes()[1]?.setStretchFactor(0.30);
      const addLine = (values, color, pane = 0) => {
        const s = chart.addSeries(lib.LineSeries, {
          color, lineWidth: 2, priceLineVisible: false, lastValueVisible: false,
          crosshairMarkerVisible: false, ...(pane ? { priceFormat: { type: 'volume' } } : {}),
        }, pane);
        s.setData(values);
        return s;
      };
      for (const [n, color] of Object.entries(MAs)) {
        const series = addLine(data.moving[n], color);
        const b = button('MA' + n, () => {
          const visible = b.getAttribute('aria-pressed') !== 'true';
          b.setAttribute('aria-pressed', String(visible));
          series.applyOptions({ visible });
        });
        b.style.setProperty('--line-color', color);
        b.setAttribute('aria-pressed', 'true');
        if (!data.moving[n].some(p => 'value' in p)) {
          b.disabled = true;
          b.title = 'Chưa đủ số phiên';
          b.setAttribute('aria-pressed', 'false');
        }
      }
      addLine(data.average, MAs[50], 1);
      for (const line of data.levels) {
        candles.createPriceLine({
          ...line, lineStyle: lib.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true,
        });
      }
      const timeScale = chart.timeScale();
      const last = data.bars.length - 1;
      let active = last;
      const textAt = (i, announce = false) => {
        active = i;
        const { time, open, high, low, close } = data.bars[i];
        readout.setAttribute('aria-live', announce ? 'polite' : 'off');
        const date = time.split('-').reverse().join('/');
        const info = `${metric.ticker} • ${date} | Mở ${format(open)} • Cao ${format(high)} • Thấp ${format(low)} • Đóng ${format(close)} đ`;
        const vol = data.volume[i].value, avg = data.average[i].value;
        readout.textContent = `${info} | KL ${Number.isFinite(vol) ? compact.format(vol) : '—'} • TB50 ${Number.isFinite(avg) ? compact.format(avg) : '—'}`;
        readout.title = `Khối lượng: ${format(vol)} CP · Trung bình 50 phiên: ${format(avg)} CP`;
      };
      const initial = () => timeScale.setVisibleLogicalRange({ from: Math.max(last - 89, -1), to: last + 4 });
      const seek = i => {
        i = Math.min(last, Math.max(0, i));
        const range = timeScale.getVisibleLogicalRange();
        if (range && (i < range.from || i > range.to)) {
          const span = range.to - range.from;
          timeScale.setVisibleLogicalRange(i < range.from ? { from: i - 2, to: i - 2 + span }
            : { from: i + 2 - span, to: i + 2 });
        }
        const { close, time } = data.bars[i];
        chart.setCrosshairPosition(close, time, candles);
        textAt(i, true);
      };
      const zoom = factor => {
        const range = timeScale.getVisibleLogicalRange();
        if (!range) return;
        const right = Math.min(range.to, last + 4);
        const count = Math.max(10, Math.min(data.bars.length + 6, (range.to - range.from) * factor));
        timeScale.setVisibleLogicalRange({ from: right - count, to: right });
      };
      button('Phóng to', () => zoom(0.75));
      button('Thu nhỏ', () => zoom(1.33));
      button('Về phiên mới', () => { initial(); seek(last); });
      const prev = button('‹', () => seek(active - 1));
      prev.setAttribute('aria-label', 'Phiên trước');
      const next = button('›', () => seek(active + 1));
      next.setAttribute('aria-label', 'Phiên sau');
      chartEl.addEventListener('keydown', e => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        seek(e.key === 'Home' ? 0 : e.key === 'End' ? last : active + (e.key === 'ArrowLeft' ? -1 : 1));
      });
      const readPointer = param => {
        const day = param.time;
        if (data.byDay.has(day)) textAt(data.byDay.get(day));
      };
      chart.subscribeCrosshairMove(readPointer);
      chart.subscribeClick(readPointer);
      initial();
      textAt(last);
      canvas.hidden = true;
      mounted.set(canvas, (x, nextOpts) => {
        if (x === metric && opts?.nearPivotPct === nextOpts?.nearPivotPct && opts?.demo === nextOpts?.demo)
          return true;
        dispose();
        return false;
      });
      observer = new global.MutationObserver(() => {
        if (!root.isConnected) dispose();
      });
      observer.observe(doc.body, { childList: true, subtree: true });
      themeObserver = new global.MutationObserver(() => chart.applyOptions(themeOptions(isLight())));
      themeObserver.observe(doc.body, { attributes: true, attributeFilter: ['class'] });
      return true;
    } catch (err) {
      dispose();
      console.warn('Research Lab preview chart unavailable; using existing chart.', err);
      return false;
    }
  }

  return { buildData, mount };
});
