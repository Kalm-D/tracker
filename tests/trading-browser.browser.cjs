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
    // Trading không còn ở thanh menu: nó là mẫu "Hồi kỹ thuật" trong khu Bộ lọc, chỉ hiện khi đã có dữ liệu.
    const trading={click:()=>page.evaluate(()=>window.Tracker140.switchView('trading'))};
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
    await threshold.fill('1000');await threshold.press('Tab');
    await plans.locator('[data-trading-ticker]').first().waitFor({state:'detached'});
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
    const supplement=panel.locator('.trading-matched');
    await supplement.locator('summary').click();
    await supplement.getByRole('textbox',{name:'Mã cần tải 20 phiên'}).fill('Z01');
    const downloaded=page.waitForEvent('download');
    await supplement.getByRole('button',{name:'Tải danh sách 20 phiên'}).click();
    const sessions=await downloaded;
    assert.equal(sessions.suggestedFilename(),'sessions-Z01.csv');
    const requested=fs.readFileSync(await sessions.path(),'utf8').trim().split('\n');
    assert.equal(requested.length,21);
    assert.equal(requested[0],'ticker,exchange,date');
    assert.equal(requested.at(-1),'Z01,HOSE,2026-12-09');
    const file=supplement.getByLabel('Tệp bổ sung GTGD');
    assert.ok(await file.isDisabled());
    await supplement.getByRole('checkbox').check();
    const raw=sample.metrics().filter(x=>['Z01','Z03'].includes(x.ticker)).flatMap(m=>m.rows.slice(-20).map(b=>
      [b.ticker,b.exchange,b.date,Math.round((b.low+b.high)/2)*b.volume,b.volume].join(',')));
    const csv='ticker,exchange,date,value_matched_vnd,matched_volume\n'+raw.join('\n');
    await file.setInputFiles({name:'g1-fixture.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await supplement.getByText('GTGD lô chẵn: 2 mã đủ 20 phiên', {exact:false}).waitFor();
    await trigger.first().waitFor();
    assert.match(await trigger.first().locator('[data-trading-field="value20"]').innerText(),/lô chẵn/);
    assert.equal(await trigger.locator('[data-trading-ticker="Z03"]').count(),0,'turnover cannot supply missing bids');
    assert.equal(await page.evaluate(()=>TrackerDataBridge.getState().metrics.some(m=>m.rows.at(-1).valueMatchedVnd)),false);
    await supplement.getByRole('button',{name:'Bỏ tệp GTGD'}).click();
    await page.waitForFunction(()=>document.getElementById('tradingStatus').textContent.includes('Thiếu giá trị giao dịch'));
    assert.equal(await plans.locator('[data-trading-ticker]').count(),0);
    const fflate=require('../public/shared/fflate.min.js');
    const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const xrow=(v,r)=>'<row r="'+r+'">'+v.map((x,i)=>'<c r="'+String.fromCharCode(65+i)+r+'" t="inlineStr"><is><t>'+x+'</t></is></c>').join('')+'</row>';
    const rows=sample.metrics().find(m=>m.ticker==='Z01').rows.slice(-20).map(b=>
      ['Z01',b.date.split('-').reverse().join('/'),b.volume,((b.low+b.high)/2*b.volume/1e9).toFixed(2),'9999','200']);
    const hdr=['Mã','Ngày','Khối lượng khớp lệnh','Giá trị khớp lệnh','Khối lượng thỏa thuận','Giá trị thỏa thuận'];
    const worksheet='<worksheet xmlns="'+ns+'"><sheetData>'+[hdr,...rows].map((r,i)=>xrow(r,i+1)).join('')+'</sheetData></worksheet>';
    const bytes=fflate.zipSync({'xl/worksheets/sheet1.xml':fflate.strToU8(worksheet)});
    await supplement.getByRole('checkbox').check();
    await file.setInputFiles({name:'CafeF-test.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(bytes)});
    await supplement.getByText('Chọn sàn của tệp Excel CafeF trước khi nạp.',{exact:true}).waitFor();
    await supplement.getByRole('combobox',{name:'Sàn của tệp Excel CafeF'}).selectOption('HOSE');
    await file.setInputFiles({name:'CafeF-test.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(bytes)});
    await supplement.getByText(/CafeF .*1 mã đủ 20 phiên/).waitFor();
    await trigger.first().waitFor();
    assert.match(await trigger.first().locator('[data-trading-field="value20"]').innerText(),/CafeF \(làm tròn\)/);
    await assertFits(page,width,'#tradingPanel');
    if(process.env.CAFEF_REAL_XLSX&&width===1280){
      const vals=await page.evaluate(data=>{
        const parsed=TrackerMatchedTurnover.parseCafeF(new Uint8Array(data),'UPCOM',fflate,DOMParser);
        const last=parsed.get('MSR|UPCOM|2026-12-10');
        const sum=[...parsed].reverse().slice(-20).reduce((v,[,r])=>v+r.value,0);
        return {size:parsed.size,last,avg:sum/20};
      },[...fs.readFileSync(process.env.CAFEF_REAL_XLSX)]);
      assert.equal(vals.size,22);
      assert.deepEqual(vals.last,{value:27460000000,volume:483500,scope:'CAFEF'});
      assert.equal(vals.avg,66287000000);
    }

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
