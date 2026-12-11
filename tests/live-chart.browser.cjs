'use strict';
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const path=require('node:path');
const origin=path.resolve(__dirname,'..','public');
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH,
    args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    const page=await browser.newPage({viewport:{width:1050,height:740}});
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    let embedCalls=0;
    // Do not send any symbol or prices to a third party during acceptance tests.
    await page.route('https://s3.tradingview.com/**',route=>{embedCalls++;return route.fulfill({contentType:'text/javascript',body:''});});
    await page.setContent('<body style="margin:0"><main id="host" style="width:100%"></main><div id="existing">Biểu đồ gốc</div></body>');
    await page.addScriptTag({path:path.join(origin,'vendor/lightweight-charts-5.0.9/lightweight-charts.standalone.production.js')});
    await page.addStyleTag({path:path.join(origin,'shared/tracker-live-chart.css')});
    await page.addScriptTag({path:path.join(origin,'shared/tracker-live-chart.js')});
    await page.evaluate(()=>{
      window.calls=[];window.changes=[];window.mode='good';
      const daily=[{date:'2026-12-09',open:56000,high:57200,low:55300,close:57100,volume:123000},
        {date:'2026-12-10',open:57100,high:57600,low:56500,close:56700,volume:456000}];
      window.api=TrackerLiveChart.mount(document.querySelector('#host'),{symbol:'MSR',exchange:'UPCOM',dailyBars:daily,
        dailySource:'DNSE',levels:[{price:56800,title:'Cắt lỗ'}],
        onResolutionChange:r=>changes.push(r),loadBars:async({resolution,signal,refresh})=>{
          calls.push({resolution,refresh});
          if(mode==='fail'){const e=new Error('https://private.example?token=hidden');e.status=429;throw e;}
          if(mode==='wait')return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted'))));
          return {source:'Live Proxy',bars:[{time:1796955300,open:56600,high:57000,low:56500,close:56700,volume:45600}]};
        }});
    });
    const note=page.locator('.tracker-live-chart-note'), stage=page.locator('.tracker-live-chart-stage');
    assert.match(await note.textContent(),/1D · DNSE/);
    assert.equal(await stage.isVisible(),true);
    assert.ok(await stage.locator('canvas').count()>=4,'renders actual separate canvas panes');
    assert.equal(embedCalls,0);
    assert.equal(await page.getByRole('button',{name:'1D',exact:true}).getAttribute('aria-pressed'),'true');
    await page.getByRole('button',{name:'5m',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.tracker-live-chart-note').textContent.includes('5m · Live Proxy'));
    assert.match(await page.locator('.tracker-live-chart-readout').textContent(),/KL 45\.600/);
    assert.deepEqual(await page.evaluate(()=>calls),[{resolution:'5',refresh:false}]);
    await page.evaluate(()=>api.refresh());
    assert.deepEqual(await page.evaluate(()=>calls.at(-1)),{resolution:'5',refresh:true});
    await page.evaluate(()=>{mode='fail';return api.refresh();});
    assert.match(await note.textContent(),/giới hạn.+giữ biểu đồ 5m/);
    assert.doesNotMatch(await note.textContent(),/token/);
    assert.equal(await stage.isVisible(),true);
    await page.getByRole('button',{name:'15m',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.tracker-live-chart-note').textContent.includes('giới hạn'));
    assert.match(await note.textContent(),/giữ biểu đồ 5m/);
    await page.getByRole('button',{name:'TradingView',exact:true}).click();
    const frame=page.locator('.tracker-live-chart-frame');
    assert.equal(await stage.isVisible(),false);
    assert.match(await frame.getAttribute('srcdoc'),/UPCOM:MSR.*Asia\/Ho_Chi_Minh/);
    assert.doesNotMatch(await frame.getAttribute('sandbox'),/allow-same-origin/);
    assert.match(await note.textContent(),/Không dùng để tính tín hiệu Tracker/);
    await page.getByRole('button',{name:'1D',exact:true}).click();
    assert.equal(await frame.count(),0);
    assert.equal(await stage.isVisible(),true);
    assert.equal(await page.getByText('Biểu đồ gốc').count(),1);
    await page.evaluate(()=>{mode='wait';});
    await page.getByRole('button',{name:'1H',exact:true}).click();
    await page.getByRole('button',{name:'1D',exact:true}).click();
    await page.waitForTimeout(40);
    assert.match(await note.textContent(),/1D · DNSE/);
    assert.deepEqual(await page.evaluate(()=>changes),['5','15',null,'D','60','D']);
    await page.setViewportSize({width:390,height:740});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
    assert.deepEqual(await page.evaluate(()=>{
      const rows=TrackerLiveChart.normalizeBars([
        {date:'2026-02-30',open:10,high:12,low:10,close:12,volume:10},
        {date:'2026-12-10',open:10,high:8,low:10,close:12,volume:10},
        {date:'2026-12-10',open:10,high:12,low:10,close:12,volume:null}
      ],'D');
      return [rows.length,rows[0]?.volume,TrackerLiveChart.tvSymbol('VN-INDEX','INDEX'),TrackerLiveChart.tvSymbol('FPT','HOSE')];
    }),[1,null,'HOSE:VNINDEX','HOSE:FPT']);
    await page.evaluate(()=>api.dispose());
    assert.equal(await page.locator('.tracker-live-chart').count(),0);
    assert.equal(await page.getByText('Biểu đồ gốc').count(),1);
    assert.deepEqual(errors,[]);
    console.log('Live chart verified: actual canvas panes, frame switching, retry/retain, isolated embed, disposal, mobile.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
