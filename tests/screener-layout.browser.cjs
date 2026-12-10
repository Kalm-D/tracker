'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_TEST_MODULE||'playwright');
const root=path.resolve(process.argv[2]||'work/table-preview');
const shots=process.env.SCREENER_SCREENSHOTS;
if(shots)fs.mkdirSync(shots,{recursive:true});
const origin='http://tracker-screener.test';
const types={html:'text/html;charset=utf-8',js:'text/javascript;charset=utf-8',css:'text/css',svg:'image/svg+xml',json:'application/json'};
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
  try{
    for(const [width,height,theme] of [[1834,766,'soft'],[1280,800,'dark'],[768,850,'soft'],[390,844,'soft']]){
      const page=await browser.newPage({viewport:{width,height}}),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(mode => localStorage.setItem('tracker140_theme',JSON.stringify(mode)),theme);
      await page.route('**/*',async r=>{
        const u=new URL(r.request().url());
        if(u.origin!==origin)return r.abort();
        const p=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
        if(!p.startsWith(root+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile())return r.fulfill({status:404});
        return r.fulfill({path:p,contentType:types[path.extname(p).slice(1)]});
      });
      await page.goto(origin);
      await page.locator('#compactScreenerPanel').waitFor();
      await page.locator('.app>.grid>main .uip-missing [data-uip-demo]').click();
      await page.locator('#uiPreviewSummary[data-state=demo]').waitFor();
      const child=page.locator('#resultBody tr').first();
      await child.getByRole('button',{name:/^[A-Z0-9]{3}$/}).waitFor();
      assert.equal(await child.locator('td:visible').count(),7);
      assert.equal(await page.locator('#resultTableWrap .th-info').count(),0);
      assert.match(await page.locator('#compactResultCount').innerText(),/^\d+ mã$/);
      const geo=await child.evaluate(n=>{
        const cs=e=>getComputedStyle(e), cells=[...n.cells].filter(x=>cs(x).display!=='none'),
         price=n.querySelector('[data-label="Giá"]'), text=document.createRange();
        text.selectNodeContents(price);
        const rect=text.getBoundingClientRect(),box=price.getBoundingClientRect();
        return{height:n.getBoundingClientRect().height,rounded:cells.map(x=>parseFloat(cs(x).borderTopLeftRadius)),left:rect.left,right:rect.right,priceLeft:box.left,priceRight:box.right,wide:document.documentElement.scrollWidth,viewport:window.innerWidth,soft:document.body.classList.contains('t140-soft-theme')};
      });
      assert.equal(geo.soft,theme==='soft');
      assert.ok(geo.rounded.every(x=>x===0),JSON.stringify(geo));
      assert.ok(geo.left>=geo.priceLeft-1&&geo.right<=geo.priceRight+1,JSON.stringify(geo));
      assert.ok(geo.wide<=geo.viewport+1,JSON.stringify(geo));
      if(width>768)assert.ok(geo.height<=58,JSON.stringify(geo));
      if(shots)await page.screenshot({path:path.join(shots,'table-'+width+'.png')});
      await page.locator('.screener-help summary').press('Enter');
      await page.locator('.screener-help[open] dl').waitFor();
      await page.locator('.compact-columns summary').click();
      await page.locator('.screener-help:not([open])').waitFor();
      await page.getByRole('button',{name:'Đầy đủ cột',exact:true}).click();
      assert.equal(await child.locator('td:visible').count(),23);
      await page.getByRole('button',{name:'Cột mặc định',exact:true}).click();
      assert.equal(await child.locator('td:visible').count(),7);
      await page.locator('.compact-columns summary').click();
      const watch=child.getByRole('button',{name:'Lưu',exact:true});
      await watch.click();
      await page.locator('#resultBody [data-watch]').getByText('Bỏ lưu',{exact:true}).first().waitFor();
      await page.locator('#resultBody tr').first().locator('.compact-ticker').press('Enter');
      await page.locator('#t140-v2lab.active').waitFor();
      assert.deepEqual(errors,[]);
      console.log('Flat screener layout PASS',width,theme,geo.height);
      await page.close();
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
