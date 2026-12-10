'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_TEST_MODULE||'playwright'),Q=require('../public/shared/data-quality.js');
const site=path.resolve(process.argv[2]||'work/tracker-quant-preview');
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname,file=path.resolve(site,'.'+(p==='/'?'/index.html':p));
 if(!file.startsWith(site+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
 res.writeHead(200,{'content-type':({'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json'})[path.extname(file)]||'application/octet-stream'});fs.createReadStream(file).pipe(res);
});
function fixture(){
 const dates=[];for(let d='2026-12-09';dates.length<240;d=new Date(Date.parse(d+'T12:00:00Z')-86400000).toISOString().slice(0,10))if(Q.trading(d))dates.unshift(d);
 return ['ticker,exchange,date,open,high,low,close,volume',...['VNINDEX','AAA','BBB','CCC'].flatMap(t=>dates.map((d,i)=>{
  if(t==='BBB'&&i<150)return '';
  const c=Math.round((t==='VNINDEX'?1500+i:30000+i*18)*(t==='CCC'&&i>=230?.7:1));return [t,t==='VNINDEX'?'INDEX':'HOSE',d,c,c*1.01,c*.99,c,1000000].join(',');
 }).filter(Boolean))].join('\n')+'\n';
}
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+server.address().port+'/';
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
 try{
  for(const width of [1280,390]){
   const page=await b.newPage({viewport:{width,height:850}}),errors=[],network=[],workers=[];
   page.on('pageerror',e=>errors.push(e.message));page.on('worker',w=>workers.push(w.url()));
   await page.clock.setFixedTime(new Date('2026-12-10T04:00:00Z'));
   await page.route('**/*',r=>{if(r.request().url().startsWith(origin))return r.continue();network.push(r.request().url());return r.abort();});
   await page.goto(origin);await page.locator('#quantConfig').waitFor({state:'attached'});
   await page.locator('#csvInput').setInputFiles({name:'synthetic.csv',mimeType:'text/csv',buffer:Buffer.from(fixture())});
   await page.waitForFunction(()=>document.querySelector('#quantProgress')?.textContent?.startsWith('Đã tính xong'));
   const before=await page.evaluate(()=>{const s=TrackerDataBridge.getState();return {scores:s.metrics.map(x=>[x.ticker,x.historyTier,x.trackerScore]),short:s.analysisContext.shortTickers,excluded:s.analysisContext.excluded,warnings:s.corporateWarnings};});
   assert.deepEqual(before.short,['BBB']);
   assert.ok(before.excluded.some(x=>x.ticker==='CCC'&&x.reason==='SUSPECT_UNADJUSTED_SPLIT_OR_DIVIDEND'));
   assert.ok(before.scores.some(x=>x[0]==='AAA'&&x[1]==='full'&&Number.isFinite(x[2])));
   assert.ok(before.scores.some(x=>x[0]==='BBB'&&x[1]==='short'&&!Number.isFinite(x[2])));
   assert.ok(workers.some(w=>w.includes('tracker-worker.js')),workers.join('\n'));
   if(await page.locator('#settingsToggle').isVisible()){await page.locator('#settingsToggle').click();await page.locator('#settingsChildren [data-v=settings]').click();}else {await page.locator('[data-mx-view=more]').click();await page.locator('.mx-sheet').getByRole('button',{name:'Hiển thị & dữ liệu'}).click();}
   await page.locator('#compactSettingsTools summary').click();
   await page.locator('#quantProfile').selectOption('legacy');
   await page.waitForFunction(()=>document.querySelector('#quantProgress')?.textContent?.includes('· Công thức hiện tại ·'));
   assert.deepEqual(await page.evaluate(()=>TrackerDataBridge.getState().metrics.map(x=>x.ticker).sort()),['AAA','CCC']);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
   console.log(width+': CSV thật (fixture), Worker, IPO riêng, cảnh báo -30%, đối chiếu legacy OK');
   await page.close();
  }
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
