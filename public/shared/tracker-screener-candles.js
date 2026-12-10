/* Screener chart adapter for the bundled TradingView Lightweight Charts™ 5.x runtime. */
(function (root) {
  'use strict';
  const charts = new WeakMap();
  const UP = '#12886f', DOWN = '#d54a61';
  const compactVol = new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 });
  const price = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
  const day = time => typeof time === 'string' ? time : time && Number.isInteger(time.year)
    ? [time.year,String(time.month).padStart(2,'0'),String(time.day).padStart(2,'0')].join('-') : null;

  function lightTheme(doc) {
    const { documentElement:html, body } = doc;
    return html.dataset.theme === 'light' || body.dataset.theme === 'light' || body.classList.contains('t140-soft-theme');
  }
  function themeOptions(doc) {
    const light = lightTheme(doc);
    const grid = light ? '#e1e9f2' : '#263b53';
    return {
      layout: { background: { color: light ? '#fff' : '#102136' }, textColor: light ? '#26384e' : '#dce9f6',
        attributionLogo: false, panes: { separatorColor: grid, separatorHoverColor: grid } },
      grid: { vertLines: { color:grid }, horzLines: { color:grid } },
      rightPriceScale: { borderColor:grid, visible:true },
      leftPriceScale: { visible:false },
      timeScale: { borderColor:grid },
    };
  }

  function remove(host) {
    const state = charts.get(host);
    if (!state) return;
    charts.delete(host);
    state.themeObserver?.disconnect();
    state.lifecycleObserver?.disconnect();
    state.chart?.remove();
  }
  function clear(host) {
    if (!host) return;
    remove(host);
    host.replaceChildren();
  }
  function fallback(host, message) {
    clear(host);
    const el = host.ownerDocument.createElement('p');
    el.className = 'screener-candle-empty';
    el.textContent = message;
    host.append(el);
    return false;
  }
  function normalized(bars) {
    if (!Array.isArray(bars)) return [];
    const mark = /^\d{4}-\d{2}-\d{2}$/; // daily bars supplied by the Screener data adapter
    return bars.filter(bar => mark.test(bar?.date || '') && [bar.open,bar.high,bar.low,bar.close].every(n => Number.isFinite(n) && n > 0)
      && bar.high >= Math.max(bar.open,bar.close) && bar.low <= Math.min(bar.open,bar.close));
  }
  function render(host, {bars:raw,ticker,isDemo,onBar} = {}) {
    if (!host) return false;
    const bars = normalized(raw);
    const lib = root.LightweightCharts;
    const notify = typeof onBar === 'function' ? onBar : () => {};
    if (bars.length < 2 || bars.some((bar,i) => i && bar.date <= bars[i-1].date)) {
      notify(null);
      return fallback(host, 'Chưa đủ dữ liệu OHLC của các phiên đã kết thúc để vẽ nến.');
    }
    if (!lib?.createChart || !lib.CandlestickSeries || !lib.HistogramSeries || !lib.LineSeries) {
      notify(null);
      return fallback(host, 'Biểu đồ nến không tải được. Vẫn có thể xem giá phiên bên cạnh.');
    }
    const stamp = JSON.stringify(bars.map(({date,open,high,low,close,volume}) => [date,open,high,low,close,volume]));
    let state = charts.get(host);
    if (state?.ticker === ticker && state.stamp === stamp) {
      state.notify = notify;
      state.demo.hidden = !isDemo;
      state.notify(state.selected);
      return true;
    }

    const oldViewport = state?.ticker === ticker && state.chart && state.chart.timeScale().getVisibleLogicalRange();
    const oldSelected = state?.ticker === ticker && state.selected;
    const oldBars = state?.ticker === ticker ? state.bars : null;
    const oldVisibility = state?.visible || {};
    clear(host);
    const doc = host.ownerDocument;
    const win = doc.defaultView || root;
    const node = (tag, cls, label) => {
      const el = doc.createElement(tag);
      el.className = cls;
      if (label) el.textContent = label;
      return el;
    };
    try {
      const toolbar = node('div','screener-candle-toolbar');
      toolbar.setAttribute('role','group');
      toolbar.setAttribute('aria-label','Điều khiển biểu đồ nến');
      const stage = node('div','screener-candle-stage');
      stage.tabIndex = 0;
      stage.setAttribute('aria-label',`Nến và khối lượng ${ticker}. Dùng phím mũi tên trái phải để đọc từng phiên, Home và End để đến đầu hoặc cuối.`);
      const legend = node('div','screener-candle-footer');
      const caption = node('span','screener-candle-caption','Nến giá (đ/CP) · Khối lượng bên dưới (CP)');
      const demo = node('span','screener-candle-demo','DỮ LIỆU MẪU');
      demo.hidden = !isDemo;
      const credit = node('a','screener-candle-credit','TradingView');
      credit.href = 'https://www.tradingview.com/';
      credit.target = '_blank';
      credit.rel = 'noopener noreferrer';
      credit.setAttribute('aria-label','TradingView Lightweight Charts™');
      legend.append(caption,demo,credit);
      host.append(toolbar,stage,legend);
      state = {bars,ticker,stamp,demo,notify,selected:null,visible:oldVisibility};
      charts.set(host,state);
      const chart = state.chart = lib.createChart(stage, {
        ...themeOptions(doc),
        autoSize:true,
        crosshair:{mode:lib.CrosshairMode.Normal},
        rightPriceScale:{...themeOptions(doc).rightPriceScale, scaleMargins:{top:.12,bottom:.1}},
        handleScroll:{vertTouchDrag:false,mouseWheel:false,pressedMouseMove:true,horzTouchDrag:true},
        handleScale:{mouseWheel:false,pinch:true,axisPressedMouseMove:true},
        timeScale:{...themeOptions(doc).timeScale,rightOffset:3,timeVisible:false},
        localization:{locale:'vi-VN'},
      });
      const candles = chart.addSeries(lib.CandlestickSeries, {
        upColor:UP,downColor:DOWN,borderVisible:false,wickUpColor:UP,wickDownColor:DOWN,
        priceFormat:{type:'custom',minMove:1,formatter:n=>price.format(n)},
        priceLineVisible:false,
      },0);
      candles.setData(bars.map(({date,open,high,low,close})=>({time:date,open,high,low,close})));
      const volume = chart.addSeries(lib.HistogramSeries, {
        priceFormat:{type:'custom',minMove:1,formatter:n=>compactVol.format(n)},
        priceLineVisible:false,lastValueVisible:false,
      },1);
      volume.setData(bars.map(b=>Number.isFinite(b.volume)&&b.volume>=0
        ? {time:b.date,value:b.volume,color:b.close>=b.open?UP:DOWN} : {time:b.date}));
      chart.panes()[1]?.setStretchFactor(.29);

      const button = (label, fn, hint) => {
        const btn = node('button','screener-candle-control',label);
        btn.type = 'button';
        if(hint) btn.setAttribute('aria-label',hint);
        btn.addEventListener('click',fn);
        toolbar.append(btn);
        return btn;
      };
      // Indicators are deliberately isolated from Tracker ranking/scoring.
      const calc = root.TrackerScreenerIndicators?.compute;
      const values = typeof calc === 'function' ? calc(bars) : {};
      const colors = lightTheme(doc) ? ['#125eab','#a95d08','#8558b0'] : ['#64b9ff','#f5b66a','#c4a2ec'];
      const add = (data,color,visible,style=lib.LineStyle.Solid) => {
        const series = chart.addSeries(lib.LineSeries,{
          color,lineWidth:1,lineStyle:style,visible,crosshairMarkerVisible:false,
          lastValueVisible:false,priceLineVisible:false,
        });
        series.setData(data || []);
        return series;
      };
      const setIndicators = (name,key,group,info) => {
        const visible = state.visible[key] ?? (key === 'ma20');
        const series = group.map(([rawData,color,style]) => add(rawData,color,visible,style));
        const toggle = button(name, () => {
          state.visible[key] = toggle.getAttribute('aria-pressed') !== 'true';
          for(const s of series) s.applyOptions({visible:state.visible[key]});
          toggle.setAttribute('aria-pressed',String(state.visible[key]));
        });
        toggle.dataset.overlay=key;
        toggle.disabled = !group.some(([data])=>data?.some(p=>Number.isFinite(p.value)));
        toggle.setAttribute('aria-pressed',String(!toggle.disabled && visible));
        toggle.title = toggle.disabled ? 'Chưa đủ phiên để tính' : info;
        return series;
      };
      const [ma20,ma50] = [
        setIndicators('MA20','ma20',[[values.ma20,colors[0]]],'Trung bình động 20 phiên')[0],
        setIndicators('MA50','ma50',[[values.ma50,colors[1]]],'Trung bình động 50 phiên')[0],
      ];
      const bb = setIndicators('BB (20, 2)','bb',[
        [values.bbUpper,colors[2]], [values.bbMid,colors[2],lib.LineStyle.Dotted], [values.bbLower,colors[2]],
      ], 'Dải Bollinger 20 phiên, 2 độ lệch chuẩn');

      const days = new Map(bars.map((b,i)=>[b.date,i]));
      const timeScale = chart.timeScale();
      const last = bars.length - 1;
      let tapped = false, adjusting = false, suppressMove = false;
      const rangeForLatest = () => timeScale.setVisibleLogicalRange({from:Math.max(-1,last-59),to:last+3});
      const report = date => {
        const valid = days.has(date) ? date : null;
        if (valid === state.selected) return;
        state.selected = valid;
        state.notify(valid);
      };
      const seek = index => {
        index = Math.min(last,Math.max(0,index));
        const range = timeScale.getVisibleLogicalRange();
        if (range && (index<range.from || index>range.to)) {
          const span=range.to-range.from;
          timeScale.setVisibleLogicalRange(index<range.from
            ? {from:index-2,to:index-2+span} : {from:index+2-span,to:index+2});
        }
        const {date,close} = bars[index];
        adjusting=true;
        chart.setCrosshairPosition(close,date,candles);
        adjusting=false;
        report(date);
      };
      const zoom = factor => {
        const range = timeScale.getVisibleLogicalRange();
        if (!range) return;
        const width=Math.min(last+5,Math.max(7,(range.to-range.from)*factor));
        timeScale.setVisibleLogicalRange({from:range.to-width,to:range.to});
      };
      button('−',()=>zoom(1.3),'Thu nhỏ biểu đồ');
      button('+',()=>zoom(.75),'Phóng to biểu đồ');
      button('Phiên mới',()=>{
        tapped=false;rangeForLatest();
        chart.clearCrosshairPosition();report(null);
      },'Về 60 phiên mới nhất');
      stage.addEventListener('keydown',event => {
        if (!['ArrowLeft','ArrowRight','Home','End','Escape'].includes(event.key)) return;
        event.preventDefault();
        if (event.key === 'Escape') { tapped=false;chart.clearCrosshairPosition();report(null);return; }
        const index=days.get(state.selected) ?? last;
        seek(event.key==='Home'?0:event.key==='End'?last:index+(event.key==='ArrowLeft'?-1:1));
      });
      stage.addEventListener('pointerdown',event=>{tapped=event.pointerType==='touch'||event.pointerType==='pen';}, true);
      stage.addEventListener('pointerleave',()=>{if(!tapped)report(null);});
      stage.addEventListener('blur',()=>{if(!tapped){chart.clearCrosshairPosition();report(null);}});
      chart.subscribeCrosshairMove(param=>{if(!adjusting&&!suppressMove&&param.time!=null)report(day(param.time));});
      chart.subscribeClick(param => {
        if (param.time==null) { tapped=false;report(null);return; }
        const index=days.get(day(param.time));
        if (index!=null) seek(index);
      });
      const oldEpoch = oldBars?.[0]?.date;
      const changeInOrigin = days.get(oldEpoch);
      if (oldViewport && Number.isInteger(changeInOrigin)) {
        timeScale.setVisibleLogicalRange({from:oldViewport.from+changeInOrigin,to:oldViewport.to+changeInOrigin});
      } else rangeForLatest();
      if (oldSelected && days.has(oldSelected)) seek(days.get(oldSelected));
      else state.notify(null);

      if(win.MutationObserver) {
        let wasLight=lightTheme(doc);
        const themeObserver=state.themeObserver=new win.MutationObserver(()=>{
          const isLight=lightTheme(doc);
          if(wasLight===isLight)return;
          wasLight=isLight;
          suppressMove=true;
          chart.applyOptions(themeOptions(doc));
          ma20.applyOptions({color:isLight?'#125eab':'#64b9ff'});
          ma50.applyOptions({color:isLight?'#a95d08':'#f5b66a'});
          for(const s of bb)s.applyOptions({color:isLight?'#8558b0':'#c4a2ec'});
          suppressMove=false;
        });
        themeObserver.observe(doc.body,{attributes:true,attributeFilter:['class','data-theme']});
        themeObserver.observe(doc.documentElement,{attributes:true,attributeFilter:['data-theme']});
        state.lifecycleObserver=new win.MutationObserver(()=>{if(!host.isConnected)remove(host);});
        state.lifecycleObserver.observe(doc.body,{subtree:true,childList:true});
      }
      return true;
    } catch(error) {
      console.warn('Không dựng được biểu đồ nến Screener:',error);
      notify(null);
      return fallback(host,'Biểu đồ nến không tải được. Vẫn có thể xem giá phiên bên cạnh.');
    }
  }
  root.TrackerScreenerCandles = {render,clear};
})(globalThis);
