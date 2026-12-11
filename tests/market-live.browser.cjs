'use strict';
// Real Pages bundle, real DOM/canvas. All quotes, prices, sessions, and network responses are synthetic.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_TEST_MODULE||'playwright');
const quality=require('../public/shared/data-quality.js');
const site=path.resolve(process.argv[2]||'work/live-candidate');
const server=http.createServer((req,res)=>{
  const route=new URL(req.url,'http://localhost').pathname;
  const file=path.resolve(site,'.'+(route==='/'?'/index.html':route));
  if(!file.startsWith(site+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':{'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css'}[path.extname(file)]||'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port,proxy='https://private-fixture.workers.dev',auth='https://tracker-ai-free.onrender.com/api/ai/';
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-gpu']});
  try{
    for(const width of [1280,390]){
      const p=await browser.newPage({viewport:{width,height:820}}),errors=[],requests=[];
      let limited=false;
      p.on('pageerror',e=>errors.push(e.message));
      await p.clock.install({time:new Date('2026-12-11T03:01:00Z')});
      await p.route('**/*',async r=>{
        const u=new URL(r.request().url());
        if(u.origin===origin){if(u.pathname.endsWith('market_snapshot.json'))errors.push('private Pages tried to load a public snapshot');return r.continue();}
        if(u.href.startsWith(auth))return r.fulfill({status:401,headers:{'Access-Control-Allow-Origin':origin},json:{error:'fixture signed out'}});
        if(u.origin!==proxy){errors.push('unexpected '+u.href);return r.abort();}
        const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true','Retry-After':'180'};
        assert.equal(await r.request().headerValue('authorization'),null);
        requests.push(u.pathname);
        if(limited)return r.fulfill({status:429,headers,json:{error:'fixture quota'}});
        const base={source:'Test Feed',priceUnit:'VND',volumeUnit:'shares'};
        if(u.pathname==='/v1/quotes'){
          const quotes=u.searchParams.get('symbols').split(',').map(x=>{const [exchange,symbol]=x.split(':');return {exchange,symbol,time:1796958050,price:56000,volume:10000,reference:55000}});
          return r.fulfill({headers,json:{...base,quotes}});
        }
        if(u.pathname==='/v1/bars'){
          const {symbol,exchange,resolution,from,to}=Object.fromEntries(u.searchParams);
          const t=Math.floor(Number(to)/60)*60-60;
          assert.ok(t>Number(from));
          return r.fulfill({headers,json:{...base,symbol,exchange,resolution,bars:[{time:t-60,open:55000,high:56100,low:54900,close:56000,volume:1000},{time:t,open:56000,high:57000,low:55900,close:56100,volume:2000}]}});
        }
        return r.abort();
      });
      await p.goto(origin);
      await p.locator('#trackerLiveStatus').getByText(/Thiếu dữ liệu/).waitFor();
      await p.evaluate(()=>window.Tracker140.switchView('settings'));
      await p.locator('#trackerLiveProxyUrl').fill(proxy);
      await p.getByRole('button',{name:'Lưu cấu hình'}).click();
      assert.equal(requests.length,0,'saving with automatic refresh off must not request quotes');
      await p.getByRole('button',{name:'Làm mới ngay'}).click();
      await p.locator('#trackerLiveStatus').getByText(/Live Proxy/).waitFor();
      assert.equal(requests.length,1);
      const candles=[];let d='2026-12-10';
      while(candles.length<225){
        if(quality.trading(d))for(const [i,ticker] of ['VNINDEX','AAA'].entries())candles.push({ticker,exchange:i?'HOSE':'INDEX',date:d,open:52000,high:55000,low:51000,close:54100,volume:30000,sector:'Fixture'});
        d=new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10);
      }
      await p.evaluate(rows=>TrackerDataBridge.loadRows(rows,'CSV fixture',{source:'CSV fixture',asOf:'2026-12-10',snapshotKind:'EOD',isDemo:false}),candles);
      const eod=await p.evaluate(()=>[TrackerDataBridge.getState().rawRows.length,TrackerDataBridge.getState().dataMeta.asOf]);
      await p.waitForFunction(()=>window.Tracker2?.show);
      await p.evaluate(()=>Tracker2.show('dashboard'));
      await p.locator('#t140-v2dashboard [data-live-chart]').click();
      const modal=p.locator('#trackerLiveChartDialog');
      await modal.locator('canvas').first().waitFor();
      await modal.getByRole('button',{name:'1m',exact:true}).click();
      await modal.getByText(/Test Feed/).waitFor();
      await modal.getByRole('button',{name:'Đóng',exact:true}).click();
      await p.evaluate(()=>Tracker140.switchView('settings'));
      await p.getByRole('checkbox',{name:'Tự động cập nhật trong phiên'}).check();
      const calls=requests.length;
      await p.clock.fastForward(26*1000);
      await p.waitForFunction(()=>document.querySelector('#trackerLiveStatus')?.textContent.includes('Live Proxy'));
      assert.ok(requests.length>=calls);
      limited=true;
      await p.getByRole('button',{name:'Làm mới ngay'}).click();
      await p.locator('[data-live-settings-status]').getByText(/giới hạn/).waitFor();
      assert.deepEqual(await p.evaluate(()=>[TrackerDataBridge.getState().rawRows.length,TrackerDataBridge.getState().dataMeta.asOf]),eod);
      await p.evaluate(()=>Object.defineProperty(document,'visibilityState',{get:()=> 'hidden',configurable:true}));
      await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      const stopped=requests.length;
      await p.clock.fastForward(200000);
      assert.equal(requests.length,stopped,'hidden tab must not poll');
      assert.deepEqual(errors,[]);
      console.log(width+': settings, quote status, real candle/volume chart, 429 retention and hidden-tab polling passed');
      await p.close();
    }
  }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exit(1)});
