'use strict';
const {chromium}=require(process.env.PLAYWRIGHT_TEST_MODULE||'playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const site=path.resolve(process.argv[2]||'work/tracker-quant-preview');
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'){res.setHeader('Content-Type','text/html;charset=utf-8');return res.end('<!doctype html><title>Test AI lazy</title><script>window.TRACKER_AI_CONFIG={enabled:true};</script><script defer src="/ai/lazy-load.js"></script>');}
 if(url.pathname==='/api/ai/health'||url.pathname==='/api/ai/session'){res.writeHead(url.pathname.endsWith('health')?200:401,{'Content-Type':'application/json'});return res.end('{"ok":true,"error":"Signed out"}');}
 const file=path.resolve(site,'.'+url.pathname);if(!file.startsWith(path.join(site,'ai')+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
 res.writeHead(200,{'Content-Type':file.endsWith('.css')?'text/css':'text/javascript'});return fs.createReadStream(file).pipe(res);
});
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
 try{
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const page=await browser.newPage(),seen=[],errors=[];
  page.on('request',r=>seen.push(new URL(r.url()).pathname));page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  await page.getByRole('button',{name:'Mở trợ lý nghiên cứu Tracker AI'}).waitFor();
  assert.ok(!seen.some(p=>p.startsWith('/api/')||p==='/ai/chat.js'||p.endsWith('accounts-ui.js')));
  await page.getByRole('button',{name:'Mở trợ lý nghiên cứu Tracker AI'}).click();
  await page.locator('#tracker-ai-root').getByRole('dialog').waitFor();
  assert.ok(seen.includes('/ai/chat.js'));assert.ok(seen.includes('/ai/accounts-ui.js'));
  assert.deepEqual(errors,[]);
  console.log('AI: chỉ tải tính năng sau khi mở.');
 } finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>server.close());
