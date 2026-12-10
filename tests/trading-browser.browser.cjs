'use strict';
// Run against the exact packaged local preview:
// CHROME_PATH=/path/to/chromium PLAYWRIGHT_TEST_MODULE=playwright-core node tests/trading-browser.browser.cjs work/trading-preview
const fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_TEST_MODULE || 'playwright');
const sample=require('./helpers/bounce-ui.cjs');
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
    const panel=page.locator('#tradingPanel'),status=panel.locator('#tradingStatus'),plans=panel.locator('#tradingPlans');
    const method=panel.getByRole('combobox',{name:'Lọc mẫu hình Trading'});
    const states=panel.getByRole('combobox',{name:'Lọc trạng thái Trading'});
    const threshold=panel.getByRole('spinbutton',{name:/GTGD TB20/});
    const example=panel.locator('[data-trading-example]');
    const detail=page.locator('#tradingPlanDetail');
    const trigger=plans.locator('[data-trading-status="TRIGGER"]');
    const watch=plans.locator('[data-trading-status="WATCHLIST"]');
    await trading.click();
    await panel.waitFor();
    assert.match(await status.innerText(),/Chưa quét/);
    await example.click();
    await trigger.first().waitFor({state:'visible'});
    assert.match(await status.innerText(),/Dữ liệu giả lập/);
    assert.equal(await plans.locator('thead th').count(),10);
    assert.equal(await trigger.count(),5);
    assert.ok(await watch.count()>0);
    for(const f of ['entry','tp1','tp2','stop','rr','value20'])assert.ok(await trigger.first().locator('[data-trading-field="'+f+'"]').innerText()!=='—');
    assert.equal(await watch.first().locator('[data-trading-field="entry"]').innerText(),'Theo dõi');
    for(const f of ['tp1','tp2','stop','rr'])assert.equal(await watch.first().locator('[data-trading-field="'+f+'"]').innerText(),'—');
    assert.equal(await plans.locator('[data-trading-ticker="Z09"]').count(),0);
    await assertFits(page,width,'#tradingPanel');
    if(report)await page.screenshot({path:path.join(report,'bounce-table-'+width+'.png')});
    await method.selectOption('wyckoffSpring');
    await states.selectOption('TRIGGER');
    assert.equal(await trigger.count(),1);
    assert.equal(await watch.count(),0);
    const button=trigger.getByRole('button');
    await button.press('Enter');
    await detail.waitFor();
    assert.match(await detail.innerText(),/Lý do xác nhận.*Thủng hỗ trợ/s);
    assert.match(await detail.innerText(),/mép trên vùng mua/);
    await assertFits(page,width,'#tradingPlanDetail');
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
    await states.selectOption('WATCHLIST');
    assert.ok(await watch.count()>0);
    assert.equal(await trigger.count(),0);
    await watch.first().getByRole('button').click();
    await detail.waitFor();
    assert.match(await detail.innerText(),/Chưa có điểm mua đã xác nhận/);
    await detail.getByRole('button',{name:'Đóng',exact:true}).click();
    await detail.waitFor({state:'hidden'});
    await states.selectOption('');
    await threshold.fill('20');await threshold.press('Tab');
    await page.waitForFunction(()=>document.getElementById('tradingStatus')?.textContent.includes('Không có mã'));
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0);
    await threshold.fill('10');await threshold.press('Tab');
    await trigger.first().waitFor();
    // Use the exact historical replay path and published-data gates without loading private data.
    await page.clock.setFixedTime(new Date('2026-12-10T08:06:00Z'));
    await page.evaluate(({metrics,session})=>{
      const state=window.TrackerDataBridge.getState();
      state.metrics=metrics;
      state.rawRows=metrics.flatMap(m=>m.rows);
      const benchmark=metrics[0].rows.map((r,i)=>({...r,ticker:'VNINDEX',exchange:'INDEX',low:1000+i,open:1001+i,close:1001+i,high:1002+i}));
      state.analysisContext=TrackerAnalysisContext.build(new Map([['VNINDEX',benchmark],...metrics.map(m=>[m.ticker,m.rows])]),{asOf:session}).context;
      state.dataMeta={asOf:session,snapshotKind:'EOD',isDemo:false};
      state.dataQuality={status:'STALE'};
      state.activeQualityGroup='recent';
      window.dispatchEvent(new CustomEvent('tracker-data-status'));
    },{metrics:sample.metrics(),session:sample.asOf});
    await page.waitForFunction(()=>document.getElementById('tradingStatus').textContent.includes('Xem lại phiên cũ'));
    assert.equal(await example.isVisible(),false);
    await trigger.first().getByRole('button').click();
    assert.match(await detail.innerText(),/Không dùng các mức cũ để vào lệnh/);
    await detail.getByRole('button',{name:'Đóng',exact:true}).click();
    await detail.waitFor({state:'hidden'});
    await page.evaluate(()=>{
      const state=window.TrackerDataBridge.getState();
      state.metrics=state.metrics.map(m=>({...m,rows:m.rows.map(({valueMatchedVnd,...b})=>({...b,value:20000000000}))}));
      window.dispatchEvent(new CustomEvent('tracker-data-status'));
    });
    await page.waitForFunction(()=>document.getElementById('tradingStatus').textContent.includes('Thiếu giá trị giao dịch'));
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0);
    assert.deepEqual(outside,[],'preview must not attempt external requests');
    assert.deepEqual(errors,[],'unexpected browser errors');
    console.log('Trading bounce '+width+': table, both states, thresholds, reasons, historical, no estimated turnover');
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
