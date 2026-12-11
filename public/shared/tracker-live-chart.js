/* On-demand intraday chart. Uses the bundled TradingView Lightweight Charts™ 5.x. */
(function(root){
  'use strict';
  const intervals = Object.freeze({'1':'1m','5':'5m','15':'15m','60':'1H',D:'1D'});
  const intervalKeys=['1','5','15','60','D'];
  const monthDate = /^\d{4}-\d{2}-\d{2}$/;
  const days = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'});
  const dateTime = new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const timeOnly = new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const number = new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
  const compact = new Intl.NumberFormat('vi-VN',{notation:'compact',maximumFractionDigits:1});
  const up='#12886f', down='#d54a61';
  const charts = new WeakMap();
  function dayFor(seconds) {
    const p=Object.fromEntries(days.formatToParts(new Date(seconds*1000)).map(x=>[x.type,x.value]));
    return [p.year,p.month,p.day].join('-');
  }
  function chartDate(time) {
    if(typeof time==='string'&&monthDate.test(time)) return time;
    if(time&&Number.isInteger(time.year))return [time.year,String(time.month).padStart(2,'0'),String(time.day).padStart(2,'0')].join('-');
    return null;
  }
  function validDay(s) {
    return typeof s==='string'&&monthDate.test(s)&&Number.isFinite(Date.parse(s))&&new Date(Date.parse(s)).toISOString().slice(0,10)===s;
  }
  function tvSymbol(symbol,exchange) {
    const s=String(symbol||'').trim().toUpperCase(), e=String(exchange||'').trim().toUpperCase();
    if(s==='VNINDEX'||s==='VN-INDEX')return 'HOSE:VNINDEX';
    if(s==='HNXINDEX'||s==='HNX-INDEX')return 'HNX:HNXINDEX';
    if(s==='UPCOMINDEX'||s==='UPCOM-INDEX')return 'UPCOM:UPCOMINDEX';
    if(!['HOSE','HNX','UPCOM'].includes(e)|| !/^[A-Z0-9]{2,12}$/.test(s))return null;
    return e+':'+s;
  }
  function normalizeBars(raw,resolution) {
    if(!Array.isArray(raw)|| !Object.hasOwn(intervals,resolution))return [];
    const daily=resolution==='D', seen=new Map();
    for(const x of raw.slice(-10000)) {
      if(!x) continue;
      let stamp=x.time??x.date;
      if(Number.isInteger(stamp) && (stamp < 632000000 || stamp > 4102444800))continue;
      if(daily&&Number.isInteger(stamp))stamp=dayFor(stamp);
      if(daily?!validDay(stamp):(!Number.isInteger(stamp)||stamp%60!==0)) continue;
      const {open,high,low,close,volume}=x;
      if(![open,high,low,close].every(v=>typeof v==='number'&&Number.isFinite(v)&&v>0)
        ||low>Math.min(open,close)||high<Math.max(open,close)||high<low
        ||(volume!=null&&(!Number.isSafeInteger(volume)||volume<0))||(!daily&&volume==null)) continue;
      seen.set(stamp,{time:stamp,open,high,low,close,volume:volume??null});
    }
    return Array.from(seen.values()).sort((a,b)=>a.time>b.time?1:a.time<b.time?-1:0);
  }
  function light(doc) {
    return doc.documentElement.dataset.theme==='light'||doc.body.dataset.theme==='light'||doc.body.classList.contains('t140-soft-theme');
  }
  function themeOptions(doc) {
    const isLight=light(doc), grid=isLight?'#e1e9f2':'#263b53';
    return {layout:{background:{color:isLight?'#ffffff':'#102136'},textColor:isLight?'#26384e':'#dce9f6',
      attributionLogo:true,panes:{separatorColor:grid,separatorHoverColor:grid}},
      grid:{vertLines:{color:grid},horzLines:{color:grid}},rightPriceScale:{visible:true,borderColor:grid},leftPriceScale:{visible:false},
      timeScale:{borderColor:grid}};
  }
  function formatTime(time) {
    const day=chartDate(time); return day?day.split('-').reverse().join('/'):dateTime.format(new Date(time*1000));
  }
  function widgetMarkup(symbol,resolution,isLight) {
    const config={symbol,interval:resolution,timezone:'Asia/Ho_Chi_Minh',locale:'vi',theme:isLight?'light':'dark',style:'1',
      allow_symbol_change:false,hide_volume:false,hide_side_toolbar:true,autosize:true};
    const configJSON=JSON.stringify(config).replace(/</g,'\\u003c');
    return `<!doctype html><html lang="vi"><meta charset="utf-8"><style>html,body{margin:0;height:100%;width:100%}.tradingview-widget-container{height:100%;width:100%}.tradingview-widget-container__widget{height:100%;width:100%}</style><div class="tradingview-widget-container"><div class="tradingview-widget-container__widget"></div><script src="https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js" async>${configJSON}</script></div></html>`;
  }
  function mount(host,o={}) {
    if(!host?.ownerDocument)return null;
    charts.get(host)?.dispose();
    const doc=host.ownerDocument, win=doc.defaultView||root, lib=root.LightweightCharts;
    const symbol=String(o.symbol||'').trim().toUpperCase(), exchange=String(o.exchange||'').trim().toUpperCase();
    const tv=tvSymbol(symbol,exchange);
    const node=(tag,cls,label)=>{
      const n=doc.createElement(tag);if(cls)n.className=cls;if(label!=null)n.textContent=label;return n;
    };
    const wrapper=node('section','tracker-live-chart');
    const toolbar=node('div','tracker-live-chart-controls');
    toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','Khung thời gian biểu đồ');
    const stage=node('div','tracker-live-chart-stage');
    stage.setAttribute('aria-label','Biểu đồ nến giá và khối lượng '+symbol);
    const external=node('div','tracker-live-chart-external');
    external.hidden=true;
    const readout=node('div','tracker-live-chart-readout');
    const note=node('p','tracker-live-chart-note');
    note.setAttribute('role','status');note.setAttribute('aria-live','polite');
    const credit=node('a','tracker-live-chart-credit','TradingView Lightweight Charts™');
    credit.href='https://www.tradingview.com/';credit.target='_blank';credit.rel='noopener noreferrer';
    wrapper.append(toolbar,readout,stage,external,note,credit);
    host.append(wrapper);
    let selected=Object.hasOwn(intervals,o.initialResolution)?o.initialResolution:'D', displayed=null, widget=false, chart, candle, volume, controller, sequence=0, dead=false, currentPromise, drawing=[], selectedBar=null;
    let didFit=false, dailySource=typeof o.dailySource==='string'?o.dailySource:'Dữ liệu cuối phiên của Tracker';
    const sets=new Map(), buttons=new Map(), levels=[];
    const startingDaily=normalizeBars(o.dailyBars,'D');
    if(startingDaily.length)sets.set('D',{bars:startingDaily,source:dailySource});
    const onResolution=()=>{if(typeof o.onResolutionChange==='function')o.onResolutionChange(widget?null:selected);};
    function message(s) { if(note.textContent!==s)note.textContent=s; }
    function read(b) {
      if(!b){readout.textContent=exchange==='INDEX'?'Nến chỉ số (điểm) · Khối lượng nguồn':'Nến giá (đ/cp) · Khối lượng (cp)';return;}
      readout.textContent=`${formatTime(b.time)} · M ${number.format(b.open)} · C ${number.format(b.high)} · T ${number.format(b.low)} · Đ ${number.format(b.close)} · KL ${b.volume==null?'—':number.format(b.volume)}`;
    }
    function applyLevels(f) {
      if(!candle)return;
      for(const l of levels.splice(0)) candle.removePriceLine(l);
      // Do not place an EOD plan from a potentially different adjusted price scale on live bars.
      if(f!=='D'&&o.intradayLevels!==true)return;
      for(const l of (Array.isArray(o.levels)?o.levels:[]).slice(0,10)) {
        if(!Number.isFinite(l?.price)||l.price<=0)continue;
        const color=typeof l.color==='string'&&/^#[0-9a-f]{6}$/i.test(l.color)?l.color:'#df9a27';
        levels.push(candle.createPriceLine({price:l.price,title:String(l.title||'').slice(0,36),color,lineWidth:1,lineStyle:lib.LineStyle.Dashed}));
      }
    }
    function draw(f) {
      const data=sets.get(f);
      if(!chart||!data?.bars?.length)return false;
      const next=data.bars, old=drawing, same=displayed===f;
      if(same&&old.length===next.length&&next.every((x,i)=>Object.keys(x).every(k=>x[k]===old[i][k]))){stage.hidden=false;return true;}
      const oldRange=same&&chart.timeScale().getVisibleRange(), panningAway=oldRange&&old.length&&
        (typeof oldRange.to==='number'&&oldRange.to<old[old.length-1].time||chartDate(oldRange.to)&&chartDate(oldRange.to)<old[old.length-1].time);
      drawing=next; displayed=f; stage.hidden=false;
      chart.applyOptions({timeScale:{timeVisible:f!=='D',secondsVisible:false,
        tickMarkFormatter:(t,type)=>chartDate(t)?null:type===3||type===4?timeOnly.format(new Date(t*1000)):null}});
      candle.setData(next.map(({time,open,high,low,close})=>({time,open,high,low,close})));
      volume.setData(next.map(b=>b.volume==null?{time:b.time}:{time:b.time,value:b.volume,color:b.close>=b.open?up:down}));
      if(!same)applyLevels(f);
      read(selectedBar=next.find(b=>same&&b.time===selectedBar?.time)||next[next.length-1]);
      if(panningAway)chart.timeScale().setVisibleRange(oldRange);
      else if(!same||!didFit) {
        const max=next.length-1;
        chart.timeScale().setVisibleLogicalRange({from:Math.max(-1,max-70),to:max+3});didFit=true;
      }
      return true;
    }
    function pass(f) {
      const entry=sets.get(f), source=typeof entry?.source==='string'?entry.source:'Dữ liệu trong phiên';
      message(`${intervals[f]} · ${source.slice(0,80)}${f==='D'?'':' · Nến cuối có thể chưa hoàn tất.'}`);
    }
    function keepMessage(s) {
      const data=sets.get(displayed);
      message(s+(drawing.length?` Đang giữ biểu đồ ${intervals[displayed]} · ${(data?.source||'dữ liệu đã tải').slice(0,80)}.`:''));
    }
    function failMessage(error) {
      // Only relay whitelisted categories, not raw upstream errors, URLs, or credentials.
      return error?.status===429||error?.code==='RATE_LIMIT'?'Nguồn trong phiên đang giới hạn lượt truy vấn.'
        :error?.status===401||error?.status===403?'Nguồn trong phiên chưa cấp quyền.'
        :error?.name==='TimeoutError'||error?.code==='TIMEOUT'?'Nguồn trong phiên phản hồi quá hạn.'
        :'Không tải được nến trong phiên.';
    }
    function refresh({quiet=false,incremental=true}={}) {
      if(dead||widget||!chart)return Promise.resolve(false);
      const f=selected;
      if(f==='D'&&sets.has('D')){const shown=draw('D');if(shown)pass('D');return Promise.resolve(shown);}
      if(typeof o.loadBars!=='function'){keepMessage('Chưa cấu hình nguồn nến trong phiên.');return Promise.resolve(false);}
      if(currentPromise)return currentPromise;
      const id=++sequence;
      const request=new AbortController();controller=request;
      if(!quiet)keepMessage('Đang tải nến '+intervals[f]+'…');
      currentPromise=(async()=>{
        try {
          const result=await Promise.resolve().then(()=>o.loadBars({symbol,exchange,resolution:f,signal:request.signal,refresh:incremental&&sets.has(f)}));
          if(dead||sequence!==id||widget)return false;
          const bars=normalizeBars(Array.isArray(result)?result:result?.bars,f);
          if(!bars.length){keepMessage('Không có nến hợp lệ cho khung '+intervals[f]+'.');return false;}
          sets.set(f,{bars,source:f==='D'?(result?.source||'Proxy')+' · nến cuối có thể chưa đóng':result?.source});
          if(draw(f)){pass(f);return true;}
          return false;
        }catch(error){
          if(!dead&&sequence===id&&!request.signal.aborted)keepMessage(failMessage(error));
          return false;
        }finally{
          if(id===sequence){controller=null;currentPromise=null;}
        }
      })();
      return currentPromise;
    }
    function stop() {sequence++;controller?.abort();controller=null;currentPromise=null;}
    function updateButtons() {
      for(const [f,b] of buttons)b.setAttribute('aria-pressed',String(!widget&&f===selected));
      if(tvButton)tvButton.setAttribute('aria-pressed',String(widget));
    }
    function select(f) {
      if(dead)return;
      stop();widget=false;external.replaceChildren();external.hidden=true;
      readout.hidden=false;credit.hidden=false;selected=f;
      updateButtons();onResolution();
      if(!chart)return;
      if(draw(f))pass(f);
      else if(f==='D')keepMessage('Chưa có nến ngày.');
      if(f!=='D'||!sets.has('D'))refresh({incremental:true});
    }
    for(const f of intervalKeys){
      const b=node('button','tracker-live-chart-button',intervals[f]);
      b.type='button';b.addEventListener('click',()=>select(f));
      toolbar.append(b);buttons.set(f,b);
    }
    let tvButton;
    if(tv&&!o.localOnly) {
      tvButton=node('button','tracker-live-chart-button tracker-live-chart-tv','TradingView');
      tvButton.type='button';
      tvButton.title='Tải biểu đồ bên ngoài theo dữ liệu và độ trễ của TradingView';
      tvButton.addEventListener('click',()=>{
        if(widget){select(selected);return;}
        stop();widget=true;stage.hidden=true;readout.hidden=true;credit.hidden=true;updateButtons();onResolution();
        const frame=node('iframe','tracker-live-chart-frame');
        frame.title='Biểu đồ TradingView · '+tv;
        // The external widget may use nested frames. Its script cannot inspect Tracker or private data.
        frame.setAttribute('sandbox','allow-scripts allow-popups allow-popups-to-escape-sandbox');
        frame.referrerPolicy='no-referrer';
        frame.srcdoc=widgetMarkup(tv,selected,light(doc));
        const link=node('a','tracker-live-chart-credit','Mở '+tv+' trên TradingView');
        link.href='https://www.tradingview.com/symbols/'+tv.replace(':','-')+'/';link.target='_blank';link.rel='noopener noreferrer';
        external.replaceChildren(frame,link);external.hidden=false;
        message('Dữ liệu của TradingView; có thể trễ hoặc không hỗ trợ mã/khung này. Không dùng để tính tín hiệu Tracker.');
      });
      toolbar.append(tvButton);
    }
    updateButtons();
    try {
      if(!lib?.CandlestickSeries||!lib?.HistogramSeries||!lib?.createChart)throw Error('missing chart');
      chart=lib.createChart(stage,{...themeOptions(doc),autoSize:true,
        localization:{locale:'vi-VN',timeFormatter:formatTime},
        handleScroll:{vertTouchDrag:false,mouseWheel:false,pressedMouseMove:true,horzTouchDrag:true},
        handleScale:{mouseWheel:false,pinch:true,axisPressedMouseMove:true}});
      const priceOptions={upColor:up,downColor:down,borderVisible:false,wickUpColor:up,wickDownColor:down,
        priceFormat:{type:'custom',minMove:1,formatter:v=>number.format(v)}};
      candle=chart.addSeries(lib.CandlestickSeries,priceOptions,0);
      volume=chart.addSeries(lib.HistogramSeries,{priceFormat:{type:'custom',minMove:1,formatter:v=>compact.format(v)},
        priceLineVisible:false,lastValueVisible:false},1);
      chart.panes()[1]?.setStretchFactor(.27);
      chart.subscribeCrosshairMove(p=>{
        const time=chartDate(p.time)||p.time;
        read(selectedBar=drawing.find(b=>b.time===time)||drawing[drawing.length-1]||null);
      });
      if(!draw('D')){stage.hidden=true;read();message('Chưa có nến ngày. Chọn khung trong phiên nếu có nguồn hoặc mở TradingView.');}
      else pass('D');
    }catch(e) {
      chart?.remove();chart=null;stage.hidden=true;
      for(const b of buttons.values())b.disabled=true;
      read();message('Không dựng được biểu đồ mới. Biểu đồ gốc vẫn có thể dùng.');
    }
    const themeObserver=win.MutationObserver?new win.MutationObserver(()=>chart?.applyOptions(themeOptions(doc))):null;
    themeObserver?.observe(doc.body,{attributes:true,attributeFilter:['class','data-theme']});
    themeObserver?.observe(doc.documentElement,{attributes:true,attributeFilter:['data-theme']});
    // A tab redraw may detach the mount without a caller teardown.
    const lifeObserver=win.MutationObserver?new win.MutationObserver(()=>{if(!wrapper.isConnected)dispose();}):null;
    if(host.isConnected)lifeObserver?.observe(doc.body,{subtree:true,childList:true});
    function dispose() {
      if(dead)return;
      dead=true;stop();themeObserver?.disconnect();lifeObserver?.disconnect();chart?.remove();
      wrapper.remove();charts.delete(host);
    }
    function setDailyBars(raw,source) {
      if(dead)return false;
      const bars=normalizeBars(raw,'D');
      if(!bars.length)return false;
      if(typeof source==='string')dailySource=source;
      sets.set('D',{bars,source:dailySource});
      if(selected==='D'&&!widget){if(draw('D'))pass('D');}
      return true;
    }
    const api={dispose,refresh,cancelPending:stop,setDailyBars,getResolution:()=>widget?null:selected};
    charts.set(host,api);
    if(chart&&(selected!=='D'||!sets.has('D'))&&o.loadBars)void refresh({incremental:false});
    return api;
  }
  root.TrackerLiveChart=Object.freeze({mount,normalizeBars,tvSymbol});
})(globalThis);
