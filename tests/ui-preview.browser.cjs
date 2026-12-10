'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_TEST_MODULE||'playwright');
const site=path.resolve(process.argv[2]||'work/ui-trial-01'),out=path.resolve('work/ui-preview-tests');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://test').pathname, file=path.resolve(site,'.'+(name==='/'?'/index.html':name));
 if(!file.startsWith(site+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return;}
 res.writeHead(200,{'content-type':types[path.extname(file)]||'application/octet-stream','cache-control':'no-store'});fs.createReadStream(file).pipe(res);
});
(async()=>{
 fs.mkdirSync(out,{recursive:true});if(!process.env.TRACKER_PREVIEW_BASE_URL)await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const url=process.env.TRACKER_PREVIEW_BASE_URL||'http://127.0.0.1:'+server.address().port+'/',results=[];
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--disable-gpu']});
 try{
  for(const [width,height] of [[1280,800],[375,812],[768,1024]]){
   const context=await browser.newContext({viewport:{width,height}}),page=await context.newPage(),errors=[],outside=[];
   page.on('pageerror',e=>errors.push(e.message));console.log('viewport',width);
   page.on('console',c=>{if(c.type()==='error')errors.push(c.text());});
   await page.route('**/*',r=>{if(r.request().url().startsWith(url))return r.continue();outside.push(r.request().url());return r.abort();});
   await page.addInitScript(()=>{window.open=(url)=>{window.__previewOutgoing=String(url);return null;};});
   await page.goto(url);await page.locator('#uiPreviewSummary').waitFor();
   const desktop=width>768;
   const tab=(old,mobile)=>page.locator(desktop?old:mobile);
   const screen=()=>tab('#tracker140Nav [data-v="screener"]','[data-mx-view="screener"]').click();
   const market=()=>tab('#tracker140Nav [data-v2="dashboard"]','[data-mx-view="dashboard"]').click();
   const maxX=()=>page.evaluate(()=>document.documentElement.scrollWidth);
   assert.equal(await page.locator('#uiPreviewSummary').getAttribute('data-state'),'missing');
   assert.equal(await page.locator('#settingsChildren > #trackerPreviewCsv').count(),1);
   assert.equal(await page.locator('#tracker140Nav > #trackerPreviewCsv').count(),0);
   assert.equal(await page.locator('#trackerPreviewCsv').isVisible(),false);
   const bell=desktop?page.locator('#v2NotifyBtn'):page.locator('#previewMobileNotify');
   await bell.click();await page.locator('#v2NotifyPanel').waitFor({state:'visible'});assert.match(await page.locator('#v2NotifyPanel').innerText(),/Chưa có thông báo/i);
   const h=await page.locator('#v2NotifyPanel').evaluate(n=>n.getBoundingClientRect().height);assert.ok(h>=100,h);
   await page.keyboard.press('Escape');await page.locator('#v2NotifyPanel').waitFor({state:'hidden'});
   const missing=page.locator('.app>.grid>main > .uip-missing');
   await missing.getByRole('button',{name:/Dùng demo/}).click();await page.locator('#uiPreviewSummary[data-state="demo"]').waitFor();
   assert.equal(await page.locator('#tracker140Nav button[hidden][data-v2=lab]').count(),1);
   await page.locator('#resultBody .compact-ticker').first().waitFor();
   assert.equal(await page.locator('#compactModes [aria-pressed=true]').innerText(),'Tất cả');
   assert.equal(await page.locator('#resultBody tr').first().locator('td:not(.compact-column-hidden)').count(),7);
   await page.locator('.compact-columns summary').click();
   await page.getByLabel('RS 3 tháng',{exact:true}).check();
   assert.equal(await page.locator('#resultBody tr').first().locator('td:not(.compact-column-hidden)').count(),8);
   await page.getByRole('button',{name:'Cột mặc định'}).click();await page.locator('.compact-columns summary').click();
   await page.locator('#compactModes [data-compact-mode=evidence]').click();
   await page.locator('#compactEvidenceHost tbody button').first().waitFor();await screen();
   await page.locator('#compactModes [data-compact-mode=all]').click();
   await page.locator('#resultBody .compact-ticker').first().click();
   await page.locator('#t140-v2lab .ui-preview-lab-chart').waitFor({state:'visible',timeout:25000});
   assert.ok(await page.locator('#t140-v2lab .ui-preview-lab-chart canvas').count());
   assert.equal(await page.getByRole('main').count(),1);
   const ma=page.locator('#t140-v2lab').getByRole('button',{name:'MA50',exact:true});
   const before=await ma.getAttribute('aria-pressed');await ma.click();assert.notEqual(await ma.getAttribute('aria-pressed'),before);
   await page.waitForFunction(()=>![...document.querySelectorAll('.header-market,.mx-market')].some(el=>el.textContent.includes('Đang tải')));
   const plot=page.locator('#t140-v2lab .ui-preview-chart-canvas');
   await plot.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
   await page.waitForFunction(()=>[...document.querySelectorAll('#t140-v2lab .ui-preview-chart-canvas canvas')].some(canvas=>{
    const ctx=canvas.getContext('2d');if(!ctx||!canvas.width||!canvas.height)return false;
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>150&&pixels[i+1]>135&&pixels[i+1]>pixels[i]+40&&pixels[i+1]>pixels[i+2]+10)return true;
    return false;
   }));
   assert.ok(await plot.evaluate(n=>{const a=n.getBoundingClientRect(),b=n.querySelector('table').getBoundingClientRect();return b.width<=a.width+1&&b.height<=a.height+1&&[...n.querySelectorAll('canvas')].every(c=>{const r=c.getBoundingClientRect();return r.left>=a.left-1&&r.right<=a.right+1&&r.bottom<=a.bottom+1;});}),'plot internal table overflows '+width);
   assert.ok(await plot.locator('canvas').evaluateAll(nodes=>nodes.every(n=>getComputedStyle(n).backgroundColor==='rgba(0, 0, 0, 0)')));
   await plot.screenshot({path:path.join(out,'lab-'+width+'.png')});
   assert.ok(await maxX()<=width+1,'overflow lab '+width+': '+await maxX());
   if(desktop){
    await page.evaluate(()=>scrollTo(0,420));await page.waitForTimeout(200);assert.ok((await page.locator('.topbar').boundingBox()).y<12);
    await market();await page.locator('#t140-v2dashboard [data-preview-playbook-open]').click();await page.locator('#playbookBackdrop').waitFor({state:'visible'});
    const front=await page.locator('#closePlaybookBtn').evaluate(e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});assert.equal(front,true);
    await page.keyboard.press('Escape');await page.locator('#playbookBackdrop').waitFor({state:'hidden'});
    await page.locator('#settingsToggle').click();
    await page.locator('#backtestMenu button').click();
    assert.match(await page.evaluate(()=>window.__previewOutgoing),/^https:\/\/tracker-ai-free\.onrender\.com\/#backtest$/);
    assert.equal(await page.locator('#settingsChildren button.active').count(),0);
    await page.locator('#settingsToggle').click();
    assert.equal(await page.locator('#trackerPreviewCsv').isVisible(),false);
    await page.locator('#settingsToggle').press('Enter');
    assert.equal(await page.locator('#trackerPreviewCsv').isVisible(),true);
    await page.locator('#settingsChildren > #trackerPreviewCsv').click();
    assert.equal(await page.locator('#settingsToggle').getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#trackerPreviewCsv').getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#dataCenterPanel').evaluate(n=>n===document.activeElement),true);

   }else{
    await page.locator('[data-mx-view="more"]').click();
    await page.locator('.mx-sheet').getByRole('button',{name:'Nhập CSV / Data Center',exact:true}).click();
   }
   await page.locator('#dataCenterPanel').waitFor({state:'visible'});
   assert.equal(await page.locator('#dataCenterPanel .slot-head label').count(),3);
   const file=page.locator('#hoseCsvInput');await file.setInputFiles({name:'hose-fixture.csv',mimeType:'text/csv',buffer:Buffer.from('ticker,date,open,high,low,close,volume\nFPT,2026-12-09,100,110,90,103,2000\n')});
   await page.waitForFunction(()=>document.getElementById('hoseSlotSub')?.textContent.includes('hose-fixture.csv'));
   assert.ok(await maxX()<=width+1,'overflow CSV '+width+': '+await maxX());
   assert.deepEqual(errors,[],'console errors '+width);
   assert.deepEqual(outside,[],'external requests '+width);
   results.push({width,height,notificationHeight:h,viewportOverflow:await maxX()-width,consoleErrors:errors.length});
   await context.close();
  }
  console.log(JSON.stringify(results,null,2));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
