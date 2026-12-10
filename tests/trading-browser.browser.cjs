'use strict';
// Run against the exact packaged local preview:
// CHROME_PATH=/path/to/chromium PLAYWRIGHT_TEST_MODULE=playwright-core node tests/trading-browser.browser.cjs work/trading-preview
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_TEST_MODULE || 'playwright');
const { breakout, ending:session } = require('./helpers/trading.cjs');
const site = path.resolve(process.argv[2] || 'work/trading-preview');
const report = process.env.TRACKER_TRADING_SCREENSHOTS && path.resolve(process.env.TRACKER_TRADING_SCREENSHOTS);
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.txt':'text/plain; charset=utf-8'};
const type = file => mime[path.extname(file)] || 'application/octet-stream';
const server = http.createServer((req,res) => {
  const pathname = new URL(req.url,'http://localhost').pathname;
  const file = path.resolve(site,'.'+(pathname === '/' ? '/index.html' : pathname));
  if(!file.startsWith(site+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){
    res.writeHead(404).end(); return;
  }
  res.writeHead(200,{'Content-Type':type(file),'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"});
  fs.createReadStream(file).pipe(res);
});
const room = awaitable => new Promise(ok => awaitable(ok));
const visible = selector => selector+':visible';
const detailLabels = [/điểm mua|vùng mua|giá vào/i,/chốt lời|mục tiêu|take profit/i,/cắt lỗ|dừng lỗ|stop loss/i,/lý do|căn cứ|điều kiện xác nhận/i];
function fixtureMetrics(){
  const confirmed=breakout();
  const unconfirmed={...confirmed,ticker:'MBB',rows:confirmed.rows.map(row=>({...row,ticker:'MBB',volume:220000}))};
  const rest=Array.from({length:26},(_,i)=>{
    const ticker='Y'+String(i).padStart(2,'0');
    return {...unconfirmed,ticker,rows:unconfirmed.rows.map(r=>({...r,ticker}))};
  });
  return [confirmed,unconfirmed,...rest];
}
const datePattern = /\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})\b/;

async function assertFits(page,width,region) {
  const dimensions=await page.evaluate(selector=>{
    const node=document.querySelector(selector);
    return {page: document.documentElement.scrollWidth,region: node?.scrollWidth,client: node?.clientWidth};
  },region);
  assert.ok(dimensions.page<=width+1,`Document overflow at ${width}: ${JSON.stringify(dimensions)}`);
  assert.ok(dimensions.region<=dimensions.client+2,`Section overflow at ${width}: ${JSON.stringify(dimensions)}`);
}

async function uiCase(browser,root,width,height){
  const mobile=width<=768;
  const browserContext=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'vi-VN',timezoneId:'Asia/Ho_Chi_Minh'});
  const page=await browserContext.newPage(),outside=[],errors=[];
  try {
    await page.clock.setFixedTime(new Date('2026-12-10T05:00:00Z'));
    page.on('pageerror',error=>errors.push(error.stack||error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
    await page.route('**/*',route=>{
      const address=route.request().url();
      if(address.startsWith(root))return route.continue();
      outside.push(address);
      return route.abort();
    });
    await page.goto(root,{waitUntil:'domcontentloaded'});
    const trading=page.locator(visible(mobile?'button[data-mx-view="trading"]':'#tracker140Nav button[data-v="trading"]'));
    const screener=page.locator(visible(mobile?'button[data-mx-view="screener"]':'#tracker140Nav button[data-v="screener"]'));
    const watchlist=page.locator(visible(mobile?'button[data-mx-view="watchlist"]':'#tracker140Nav button[data-v="watchlist"]'));
    const panel=page.locator('#tradingPanel');
    const status=panel.locator('#tradingStatus');
    const plans=panel.locator('#tradingPlans');
    const example=panel.locator('[data-trading-example]');
    const detail=page.locator('#tradingPlanDetail');
    const method=panel.getByRole('combobox',{name:'Lọc mẫu hình Trading'});
    const search=panel.getByRole('searchbox',{name:'Tìm mã Trading'});
    // Navigation must surface one main landmark and must not populate demo implicitly.
    await trading.waitFor();
    assert.equal(await trading.count(),1,'single visible Trading navigation item');
    if(mobile)await trading.click();else await trading.press('Enter');
    await panel.waitFor({state:'visible'});
    assert.equal(await page.getByRole('main').count(),1);
    await status.waitFor();
    assert.match(await status.innerText(),/chưa có|thiếu dữ liệu|nạp dữ liệu/i);
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0,'no signal without data');
    assert.equal(await detail.isVisible(),false);
    await assertFits(page,width,'#tradingPanel');

    // Only an explicit click starts the synthetic example. It should execute the real
    // scanner from the packaged application and be marked as illustrative.
    await example.click();
    await plans.locator('[data-trading-ticker]').first().waitFor({state:'visible'});
    assert.match(await panel.innerText(),/giả lập|dữ liệu mẫu/i);
    const open=plans.locator('[data-trading-ticker]').first();
    const ticker=await open.getAttribute('data-trading-ticker');
    assert.match(ticker,/^[A-Z0-9]{3}$/);
    await open.focus();
    await open.press('Enter');
    await detail.waitFor({state:'visible'});
    assert.equal(await page.getByRole('dialog').count(),1);
    const body=await detail.innerText();
    assert.match(body,new RegExp('\\b'+ticker+'\\b'));
    assert.match(body,datePattern);
    for(const label of detailLabels)assert.match(body,label);
    assert.equal(await detail.evaluate(n=>n.contains(document.activeElement)),true,'dialog receives keyboard focus');
    await assertFits(page,width,'#tradingPlanDetail');
    if(report)await page.screenshot({path:path.join(report,'trading-detail-'+width+'.png')});
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
    assert.equal(await open.evaluate(n=>n===document.activeElement),true,'return focus to originating ticker');

    // Trading's workspace must not hijack ordinary navigation.
    await screener.click();
    await page.locator('.app>.grid').waitFor({state:'visible'});
    assert.equal(await panel.isVisible(),false);
    await watchlist.click();
    await page.locator('#t140-watchlist').waitFor({state:'visible'});
    assert.equal(await panel.isVisible(),false);
    await trading.click();
    await panel.waitFor({state:'visible'});

    // This deterministic locally generated fixture is injected at the pipeline's
    // public state boundary, not the scanner output. FPT's breakout confirms on
    // volume; MBB shares the candles but has only average volume.
    await page.evaluate(({metrics,session})=>{
      const state=window.TrackerDataBridge.getState();
      state.metrics=metrics;
      state.rawRows=metrics.flatMap(m=>m.rows);
      const benchmark=metrics[0].rows.map((r,i)=>({...r,ticker:'VNINDEX',exchange:'INDEX',low:1000+i,open:1001+i,close:1001+i,high:1002+i}));
      const items=new Map([['VNINDEX',benchmark],...metrics.map(m=>[m.ticker,m.rows])]);
      state.analysisContext=window.TrackerAnalysisContext.build(items,{asOf:session}).context;
      state.dataMeta={asOf:session,snapshotKind:'EOD',isDemo:false};
      state.dataQuality={status:'FRESH'};
      state.marketRegime={key:'UPTREND'};
      state.activeQualityGroup='recent';
      window.dispatchEvent(new CustomEvent('tracker-data-status'));
    },{metrics:fixtureMetrics(),session});
    const current=plans.locator('[data-trading-ticker="FPT"]');
    await current.waitFor({state:'visible'});
    assert.equal(await plans.locator('[data-trading-ticker]').count(),1,'unconfirmed near breakout excluded');
    assert.equal(await example.isVisible(),false,'real state hides the portable example');
    assert.match(await status.innerText(),/09\/12\/2026/);
    assert.equal(await plans.locator('[data-trading-watch]').count(),0);
    assert.equal(await current.locator('.trading-quote').count(),4);
    for(const cls of ['buy','take','stop'])assert.match(await current.locator('.trading-'+cls).innerText(),/đ/);
    await search.fill('MBB');
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0);
    await search.clear();
    await method.selectOption('bbReentry');
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0);
    await method.selectOption('donchian20');
    await current.waitFor();
    await current.click();
    await detail.waitFor({state:'visible'});
    // At the close of the next session, the same old snapshot is only a review.
    await page.clock.setFixedTime(new Date('2026-12-10T08:06:00Z'));
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('tracker-data-status')));
    await detail.waitFor({state:'hidden'});
    await page.waitForFunction(()=>document.getElementById('tradingStatus').textContent.includes('Đang chờ phiên 10/12/2026'));
    assert.match(await status.innerText(),/1 mã đạt điều kiện.*chỉ xem lại, không dùng để vào lệnh/);
    assert.equal(await plans.locator('[data-trading-ticker]').count(),1);
    assert.match(await current.innerText(),/Xem lại · Không vào lệnh/);
    await current.click();
    await detail.waitFor();
    assert.match(await detail.innerText(),/Không dùng để vào lệnh.*09\/12\/2026/);
    assert.equal(await detail.locator('.trading-levels dd').count(),3);
    await detail.getByRole('button',{name:'Đóng'}).click();
    await detail.waitFor({state:'hidden'});
    if(report)await page.screenshot({path:path.join(report,'trading-delayed-'+width+'.png')});
    await page.clock.setFixedTime(new Date('2026-12-10T05:00:00Z'));

    // FRESH alone is insufficient when the payload is not verified as EOD, and
    // a nested metadata update must invalidate the UI's cached scanner result.
    await page.evaluate(()=>{
      const state=window.TrackerDataBridge.getState();
      state.dataQuality.status='FRESH';
      state.dataMeta.snapshotKind='IMPORT';
      window.dispatchEvent(new CustomEvent('tracker-data-status'));
    });
    await page.waitForFunction(()=>/xác nhận CSV|chưa xác minh/i.test(document.getElementById('tradingStatus')?.textContent||''));
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0);
    await panel.getByRole('checkbox',{name:/xác nhận CSV/i}).check();
    await current.waitFor({state:'visible'});
    await page.evaluate(()=>{
      const state=window.TrackerDataBridge.getState();
      state.rawRows=state.rawRows.slice();
      window.dispatchEvent(new CustomEvent('tracker-data-status'));
    });
    await current.waitFor({state:'detached'});
    assert.equal(await panel.getByRole('checkbox',{name:/xác nhận CSV/i}).isChecked(),false);
    await page.evaluate(()=>{
      const state=window.TrackerDataBridge.getState();
      state.dataMeta.snapshotKind='EOD';
      window.dispatchEvent(new CustomEvent('tracker-data-status'));
    });
    await current.waitFor({state:'visible'});
    await page.evaluate(()=>{
      const state=window.TrackerDataBridge.getState();
      state.dataMeta.refreshError=true;
      window.dispatchEvent(new CustomEvent('tracker-data-status'));
    });
    await current.waitFor({state:'detached'});
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0);
    assert.deepEqual(outside,[],'preview must not attempt external requests');
    assert.deepEqual(errors,[],'unexpected browser errors');
    console.log(`Trading: ${width}×${height}, empty, explicit example (${ticker}), details/Escape, EOD gating, stale, missing volume and legacy navigation passed`);
  } finally {await browserContext.close();}
}

(async()=>{
  assert.ok(fs.existsSync(path.join(site,'index.html')),'Missing built preview directory '+site);
  if(report)fs.mkdirSync(report,{recursive:true});
  await room(ok=>server.listen(0,'127.0.0.1',ok));
  const root='http://127.0.0.1:'+server.address().port+'/';
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--disable-gpu']});
  try {
    for(const [w,h] of [[1887,745],[1280,800],[390,844]])await uiCase(browser,root,w,h);
  } finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
