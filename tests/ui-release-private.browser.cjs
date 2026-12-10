'use strict';
// Browser smoke of the exact Pages output. Every simulated response is local and synthetic.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto'),zlib=require('node:zlib');
const {chromium}=require(process.env.PLAYWRIGHT_TEST_MODULE||'playwright');
const quality=require('../public/shared/data-quality.js'),site=path.resolve(process.argv[2]||'work/pages');
const api='https://tracker-ai-free.onrender.com/api/ai/',asOf='2026-12-09';
const rows=[];
for(let day=asOf;rows.length<225;day=new Date(Date.parse(day+'T12:00:00Z')-86400000).toISOString().slice(0,10)){
 if(quality.trading(day)){const c=100+(rows.length%7);rows.unshift([day,c,c+2,c-2,c+1,20000]);}
}
const input=JSON.stringify({meta:{schema:'shared-market-v1',isDemo:false,asOf,source:'DNSE · TEST FIXTURE',sourceProviders:['DNSE'],snapshotKind:'EOD',symbolCount:2,rowCount:rows.length*2,coverage:{attempted:2,failedTickers:[]}},symbols:[{ticker:'VNINDEX',exchange:'INDEX',rows},{ticker:'AAA',exchange:'HOSE',rows}]});
const id=crypto.createHash('sha256').update(input).digest('hex'),file='snapshots/'+id+'.json.gz';
const server=http.createServer((req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname,pathOnDisk=path.resolve(site,'.'+(pathname==='/'?'/index.html':pathname));
 const type={'.css':'text/css','.js':'text/javascript','.html':'text/html;charset=utf-8','.json':'application/json'}[path.extname(pathOnDisk)]||'application/octet-stream';
 if(!pathOnDisk.startsWith(site+path.sep)||!fs.existsSync(pathOnDisk)||!fs.statSync(pathOnDisk).isFile())return res.writeHead(404).end();
 res.writeHead(200,{'Content-Type':type});fs.createReadStream(pathOnDisk).pipe(res);
});
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const local='http://127.0.0.1:'+server.address().port+'/';
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,headless:true,args:['--disable-gpu']});
 try{
  for(const [width,height] of [[1280,800],[390,844]]){
   const page=await browser.newPage({viewport:{width,height}}),errors=[],seen=[];
   page.on('pageerror',e=>errors.push(e.message));await page.clock.setFixedTime(new Date('2026-12-10T04:00:00Z'));
   let deny=true,breakMarket=false;
   await page.route('**/*',async r=>{
    const url=r.request().url();
    if(url.startsWith(local))return r.continue();
    if(!url.startsWith(api)){errors.push('Unexpected URL '+url);return r.abort();}
    const route=url.slice(api.length);
    const headers={'access-control-allow-origin':local.slice(0,-1),'access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, OPTIONS'};
    if(r.request().method()==='OPTIONS')return r.fulfill({status:204,headers});
    seen.push(route);
    if(route==='session')return r.fulfill({status:401,headers,json:{error:'Signed out'}});
    if(route==='login'){
     assert.equal(r.request().postDataJSON().username,'owner');
     return deny?r.fulfill({status:401,headers,json:{error:'Sai mật khẩu mẫu'}}):r.fulfill({headers,json:{role:'owner',identity:{id:'owner'},token:'fixture-owner-token',csrf:'fixture-csrf'}});
    }
    assert.equal(await r.request().headerValue('authorization'),'Bearer fixture-owner-token');
    if(route==='market/status.json')return r.fulfill({status:404,headers});
    if(route==='market/active.json')return breakMarket?r.fulfill({status:503,headers}):r.fulfill({headers,json:{version:1,active:{id,file,kind:'EOD',tradingDate:asOf}}});
    if(route==='market/'+file)return r.fulfill({headers,body:zlib.gzipSync(input)});
    errors.push('Unexpected request '+route);return r.abort();
   });
   await page.goto(local);
   await page.getByRole('button',{name:'Dùng demo (giả lập)',exact:true}).first().click();
   await page.locator('#uiPreviewSummary[data-state=demo]').waitFor();
   await page.getByRole('button',{name:'Đăng nhập',exact:true}).click();
   const field=page.locator('#privateMarketLogin input');
   assert.equal(await field.evaluate(n=>n===document.activeElement),true);
   assert.equal(await page.locator('#privateMarketLogin form').count(),1);
   assert.equal(seen.some(x=>x.startsWith('market/')),false);
   await field.fill('synthetic-test');await page.getByRole('button',{name:'Đăng nhập Owner',exact:true}).click();
   await page.getByText('Sai mật khẩu mẫu',{exact:true}).waitFor();
   assert.equal(seen.some(x=>x.startsWith('market/')),false);
   deny=false;await field.fill('synthetic-test');await page.getByRole('button',{name:'Đăng nhập Owner',exact:true}).click();
   await page.locator('#uiPreviewSummary[data-state=fresh]').waitFor();
   assert.equal(await page.locator('#quantProfile').inputValue(),'trial');
   await page.waitForFunction(()=>TrackerDataBridge.getState().analysisContext?.engineVersion===TrackerEngine.QUANT_VERSION);
   assert.match(await page.evaluate(()=>TrackerDataBridge.getState().analysisContext.cohortId),/^sha256:/);

   assert.match(await page.locator('#uiPreviewSummary').innerText(),/Owner/);
   assert.equal(await field.inputValue(),'');
   assert.equal(await page.evaluate(()=>!!localStorage.getItem('fixture-owner-token')),false);
   await page.locator('#marketPublicationStatus').getByText(/Phiên đang xem: 2026-12-09/).waitFor();
   await page.keyboard.press('Escape');
   await page.locator('#resultBody .compact-ticker').filter({hasText:'AAA'}).click();
   await page.locator('#t140-v2lab .ui-preview-lab-chart canvas').first().waitFor();
   assert.equal(await page.evaluate(()=>TrackerDataBridge.getState().dataMeta.isDemo),false);
   if(width>768){await page.locator('#settingsToggle').click();await page.locator('#settingsChildren [data-v=settings]').click();}
   else {await page.locator('[data-mx-view=more]').click();await page.locator('.mx-sheet').getByRole('button',{name:'Hiển thị & dữ liệu'}).click();}
   await page.locator('#compactSettingsTools summary').click();
   await page.locator('#quantProfile').selectOption('legacy');
   await page.waitForFunction(()=>document.querySelector('#quantProgress')?.textContent.includes('Công thức cũ'));
   assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('trackerQuantPrefs_v1')).quantProfile),'legacy');
   await page.locator('#quantProfile').selectOption('trial');
   await page.waitForFunction(()=>document.querySelector('#quantProgress')?.textContent.includes('Quant v2'));
   assert.equal(await page.locator('#quantConfig').getByText(/Bản thử/).count(),0);

   await page.getByRole('button',{name:'Chi tiết',exact:true}).click();
   breakMarket=true;
   await page.getByRole('button',{name:'Kiểm tra phiên mới',exact:true}).click();
   await page.getByText(/Chưa tải được phiên công bố \(HTTP 503\)/).waitFor();
   assert.equal(await page.evaluate(()=>TrackerDataBridge.getState().dataMeta.asOf),asOf);
   assert.notEqual(await page.locator('#uiPreviewSummary').getAttribute('data-state'),'fresh');
   assert.deepEqual(errors,[]);
   console.log(width+': Pages, Owner fixture, dữ liệu riêng, chart và mất kết nối OK');
   await page.close();
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>server.close());
