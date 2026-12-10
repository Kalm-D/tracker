/* Compact, vendor-free EOD history for the rows displayed in Screener. */
(function (root, factory) {
  'use strict';
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TrackerScreenerSpark = api;
})(globalThis, function (root) {
  'use strict';
  const f = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  const isDay = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const time = Date.parse(value + 'T00:00:00Z');
    return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  };
  const codeOf = metric => String(metric?.ticker || '').trim().toUpperCase();
  const scopeStatus = value => String(value?.status ?? value ?? '').trim().toUpperCase();

  function buildSeries(metric, analysisDate) {
    if (!isDay(metric?.date) || analysisDate && !isDay(analysisDate) || !Array.isArray(metric.rows)) return [];
    const capped = analysisDate && analysisDate < metric.date ? analysisDate : metric.date;
    const byDate = new Map(), conflicts = new Set();
    for (const row of metric.rows) {
      if (!isDay(row?.date) || row.date > capped || !Number.isFinite(row.close) || row.close <= 0) continue;
      if (row.ticker && codeOf(row) !== codeOf(metric)) continue;
      if (byDate.has(row.date) && byDate.get(row.date).close !== row.close) conflicts.add(row.date);
      byDate.set(row.date, { date: row.date, close: row.close });
    }
    return [...byDate.values()].filter(row => !conflicts.has(row.date))
      .sort((a,b) => a.date.localeCompare(b.date)).slice(-30);
  }

  function quoteFromRow(row){
    if(!row)return null;
    const {open,high,low,close,volume,avgMatchedPriceVnd}=row;
    if (![open,high,low,close].every(Number.isFinite)||low<=0||low>Math.min(open,close)||high<Math.max(open,close))return null;
    const avg=volume>0&&Number.isFinite(avgMatchedPriceVnd)&&avgMatchedPriceVnd>=low&&avgMatchedPriceVnd<=high?avgMatchedPriceVnd:null;
    return {open,high,low,close,avgMatchedPriceVnd:avg};
  }

  function sessionPrices(metric, day) {
    if (!isDay(day)||!isDay(metric?.date)||day>metric.date||!Array.isArray(metric?.rows)) return null;
    const matches=metric.rows.filter(row=>row?.date===day&&(!row.ticker||codeOf(row)===codeOf(metric)));
    return matches.length===1?quoteFromRow(matches[0]):null;
  }

  function closedBars(metric, analysisDate) {
    if(!isDay(metric?.date)||analysisDate&&!isDay(analysisDate)||!Array.isArray(metric.rows))return [];
    const end=analysisDate&&analysisDate<metric.date?analysisDate:metric.date;
    const found=new Map();
    for(const row of metric.rows){
      if(!isDay(row?.date)||row.date>end||row.ticker&&codeOf(row)!==codeOf(metric))continue;
      if(found.has(row.date)){found.set(row.date,null);continue;}
      const quote=quoteFromRow(row);
      const volume=Number.isFinite(row.volume)&&row.volume>=0?row.volume:null;
      found.set(row.date,quote?{date:row.date,...quote,volume}:null);
    }
    return [...found.values()].filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date)).slice(-500);
  }

  const labelDate=day=>isDay(day)?day.split('-').reverse().join('/'):'';
  function paintSession(quote) {
    for(const key of ['open','high','low','close','avgMatchedPriceVnd']){
      const field=byId('screenerQuickChart')?.querySelector('[data-screener-quote="'+key+'"]');
      if(!field)continue;
      const value=quote?.[key];
      field.textContent=Number.isFinite(value)?f.format(value)+' đ':key==='avgMatchedPriceVnd'?'Chưa có dữ liệu':'—';
      if(key==='avgMatchedPriceVnd'&&!Number.isFinite(value))field.title='Nguồn chưa có giá khớp bình quân của phiên.';
      else field.removeAttribute('title');
    }
    const date=byId('screenerQuoteDate'),volume=byId('screenerQuoteVolume');
    if(date)date.textContent=labelDate(quote?.date);
    if(volume)volume.textContent=Number.isFinite(quote?.volume)?'Khối lượng: '+f.format(quote.volume)+' cp':'';
  }

  function freshness(metric, options, last) {
    if (options.isDemo === true) return 'DỮ LIỆU MẪU';
    const dataStatus = scopeStatus(options.dataStatus);
    const quality = scopeStatus(metric?.dataQuality);
    if (['STALE','DELAYED'].includes(dataStatus) || ['D1','D2','D3','DX','STALE','DELAYED'].includes(quality)
        || last && options.analysisDate && last.date < options.analysisDate) return 'Dữ liệu cũ';
    if (dataStatus && !['FRESH','READY'].includes(dataStatus)) return 'Chưa xác nhận dữ liệu mới';
    return '';
  }

  let entries = new Map(), options = {}, chosen = '', table = null;
  const doc = root.document;
  function byId(id) { return doc?.getElementById(id); }

  function drawSvg(plot, points, ticker, status) {
    const ns = 'http://www.w3.org/2000/svg';
    const make = (name, attrs) => {
      const el = doc.createElementNS(ns, name);
      for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, String(value));
      return el;
    };
    const low = Math.min(...points.map(p => p.close)), high = Math.max(...points.map(p => p.close));
    const width = 300, height = 108, baseline = 96, pad = 8;
    const coords = points.map((p,i) => [
      pad + i * (width - 2 * pad) / (points.length - 1),
      low === high ? height / 2 : pad + (high - p.close) * (baseline - pad) / (high - low),
    ]);
    const line = coords.map(pair => pair.map(n => n.toFixed(2)).join(',')).join(' ');
    const [x,y] = coords.at(-1);
    const svg = make('svg', {
      viewBox: '0 0 ' + width + ' ' + height, width: '100%',
      role: 'img', 'aria-label': [status, 'Đường giá đóng cửa ' + ticker, points.length + ' phiên'].filter(Boolean).join(' · '),
      class: 'screener-spark-svg',
    });
    svg.append(
      make('title', {}),
      make('line', { x1: pad, y1: baseline, x2: width - pad, y2: baseline, class: 'screener-spark-baseline', stroke: 'currentColor', opacity: .2 }),
      make('polyline', { points: line, class: 'screener-spark-line', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linejoin': 'round', 'stroke-linecap':'round', 'vector-effect': 'non-scaling-stroke' }),
      make('circle', { cx:x, cy:y, r:3.2, class: 'screener-spark-marker', fill: 'currentColor' }),
    );
    const last=points.at(-1);
    svg.firstChild.textContent = ticker + ' · Giá đóng cửa ' + f.format(last.close) + ' đ · ' + last.date;
    plot.replaceChildren(svg);
  }

  function paint() {
    const select = byId('screenerChartSelect'), meta = byId('screenerChartMeta'), plot = byId('screenerChartPlot');
    if (!select || !meta || !plot) return;
    select.value = chosen;
    const metric=entries.get(chosen), bars=closedBars(metric,options.analysisDate), last=bars.at(-1);
    const status=freshness(metric,options,last), formattedDay=labelDate(last?.date);
    const lookback=bars.slice(-30);
    const delta=lookback.length>1?(last.close/lookback[0].close-1)*100:null;
    const change=Number.isFinite(delta)?(delta>0?'+':'')+f.format(delta)+'% trong '+lookback.length+' phiên':'';
    const description=[status,last?'Đến '+formattedDay:'Giá đóng cửa cuối ngày',change].filter(Boolean).join(' · ');
    meta.textContent=description;
    const chartUp=root.TrackerScreenerCandles;
    if(!byId('screenerQuickChart')?.open||byId('screenerWorkspace')?.hidden||screen?.style.display==='none'){
      chartUp?.clear(plot);
      plot.replaceChildren();
      paintSession(last);
      return;
    }
    if(bars.length<2){
      chartUp?.clear(plot);
      plot.textContent=chosen?'Chưa đủ 2 nến ngày hợp lệ để vẽ.':'Trang này không có mã để xem nhanh.';
      paintSession(last);
      return;
    }
    const quoteMap=new Map(bars.map(x=>[x.date,x]));
    const onBar=day=>paintSession(quoteMap.get(day)||last);
    onBar();
    if(chartUp?.render(plot,{bars,ticker:chosen,isDemo:options.isDemo,onBar}))return;
    chartUp?.clear(plot);
    drawSvg(plot,lookback,chosen,status);
    meta.textContent=description+' · Đang xem dạng đường';
  }

  function selectTicker(ticker) {
    if (!entries.has(ticker) || ticker === chosen) return;
    chosen = ticker;
    paint();
  }
  function hoverOrFocus(event) {
    const trigger = event.target.closest?.('[data-detail].compact-ticker');
    if (!trigger || !table?.contains(trigger)) return;
    if (event.type === 'pointerover' && (event.pointerType === 'touch' || event.pointerType === 'pen' ||
        root.matchMedia?.('(hover: hover)')?.matches === false || (event.relatedTarget?.nodeType && trigger.contains(event.relatedTarget)))) return;
    selectTicker(String(trigger.dataset.detail || '').trim().toUpperCase());
  }
  const boundSelect = new WeakSet(),boundPanel=new WeakSet();
  let screen,screenObserver;
  function bind() {
    const panel=byId('screenerQuickChart');
    if(panel&&!boundPanel.has(panel)){panel.addEventListener('toggle',paint);boundPanel.add(panel);}
    const currentScreen=doc?.querySelector('.app>.grid');
    if(currentScreen!==screen){
      screenObserver?.disconnect();screen=currentScreen;
      if(screen&&root.MutationObserver){
        screenObserver=new root.MutationObserver(paint);
        screenObserver.observe(screen,{attributes:true,attributeFilter:['style']});
      }
    }
    const target = byId('resultBody');
    if (target !== table) {
      table?.removeEventListener('pointerover', hoverOrFocus);
      table?.removeEventListener('focusin', hoverOrFocus);
      table = target;
      table?.addEventListener('pointerover', hoverOrFocus);
      table?.addEventListener('focusin', hoverOrFocus);
    }
    const select = byId('screenerChartSelect');
    if (select && !boundSelect.has(select)) {
      select.addEventListener('change', () => selectTicker(select.value));
      boundSelect.add(select);
    }
    return select;
  }
  function update(metrics, opts = {}) {
    const select = bind();
    const page = new Map();
    for (const metric of Array.isArray(metrics) ? metrics : []) {
      const code = codeOf(metric);
      if (code && !page.has(code)) page.set(code, metric);
    }
    const reset = opts.selectionKey !== options.selectionKey || opts.isDemo !== options.isDemo
      || opts.analysisDate !== options.analysisDate || scopeStatus(opts.dataStatus) !== scopeStatus(options.dataStatus)
      || [...page.keys()].join('|') !== [...entries.keys()].join('|')
      || [...page].some(([key, row]) => entries.get(key)?.rows !== row.rows || entries.get(key)?.date !== row.date);
    entries = page;
    options = { ...opts, dataStatus: scopeStatus(opts.dataStatus) };
    if (reset || !entries.has(chosen)) chosen = entries.keys().next().value || '';
    if (select) {
      const items = [...entries.keys()].map(code => {
        const el = doc.createElement('option');
        el.value = code;
        el.textContent = code;
        return el;
      });
      select.replaceChildren(...items);
      select.disabled = !entries.size;
    }
    paint();
  }
  function clear() { update([]); }
  return { buildSeries, closedBars, sessionPrices, freshness, update, clear };
});
