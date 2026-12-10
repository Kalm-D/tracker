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
    for(const [width,height,theme] of [[1548,764,'soft'],[1834,900,'soft'],[1280,800,'dark'],[1190,790,'soft'],[768,850,'soft'],[390,844,'soft']]){
      const page=await browser.newPage({viewport:{width,height},hasTouch:width<=768}),errors=[],outside=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(mode => localStorage.setItem('tracker140_theme',JSON.stringify(mode)),theme);
      await page.route('**/*',async r=>{
        const u=new URL(r.request().url());
        if(u.origin!==origin){outside.push(u.href);return r.abort();}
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
      const chart=page.locator('#screenerQuickChart'),stage=chart.locator('.screener-candle-stage'),select=chart.getByRole('combobox');
      await chart.waitFor();
      const wide=width>=1190;
      assert.equal(await chart.evaluate(n=>n.open),wide);
      if(!wide)await chart.locator('summary').click();
      await stage.locator('canvas').first().waitFor();
      assert.ok(await stage.locator('canvas').count()>=6,'price and volume each have a chart pane');
      assert.ok(await stage.evaluate(n=>{
        const table=n.querySelector('table'),box=n.getBoundingClientRect(),cb=table?.getBoundingClientRect();
        const axes=[...n.querySelectorAll('table tr>td:last-child')].filter(td=>td.querySelector('canvas')&&td.getBoundingClientRect().width>18);
        return cb&&cb.width<=box.width+1&&cb.height<=box.height+1&&axes.length>=2&&axes.every(td=>{const r=td.getBoundingClientRect();return r.right<=box.right+1&&r.left>=box.left+box.width/2;});
      }),'price and volume axes must both be inside the right edge');
      assert.match(await chart.locator('#screenerChartMeta').innerText(),/DỮ LIỆU MẪU.*Đến 09\/12\/2026.*phiên/);
      const tickers=page.locator('#resultBody .compact-ticker'),second=tickers.nth(1);
      const name=await second.getAttribute('data-detail');
      if(wide){
        await second.hover();
        await page.waitForFunction(expected=>document.querySelector('#screenerChartSelect')?.value===expected,name);
      }else await select.selectOption(name);
      await stage.locator('canvas').first().waitFor();
      assert.match(await stage.getAttribute('aria-label'),new RegExp(name));
      const ma20=chart.getByRole('button',{name:'MA20',exact:true});
      const ma50=chart.getByRole('button',{name:'MA50',exact:true}),bb=chart.getByRole('button',{name:'BB (20, 2)',exact:true});
      assert.equal(await ma20.getAttribute('aria-pressed'),'true');
      await ma50.click();await bb.click();
      assert.equal(await ma50.getAttribute('aria-pressed'),'true');
      assert.equal(await bb.getAttribute('aria-pressed'),'true');
      await chart.getByRole('button',{name:'Phóng to biểu đồ'}).click();
      await chart.getByRole('button',{name:'Về 60 phiên mới nhất'}).click();
      if(width>768){
        await stage.press('ArrowLeft');
        const prior=await page.evaluate(ticker=>{
          const bars=TrackerDataBridge.getState().metrics.find(m=>m.ticker===ticker).rows;
          return bars.at(-2).date.split('-').reverse().join('/');
        },name);
        await page.waitForFunction(expected=>document.querySelector('#screenerQuoteDate').textContent===expected,prior);
      }
      await chart.getByRole('button',{name:'Về 60 phiên mới nhất'}).click();
      assert.match(await chart.locator('#screenerQuoteVolume').innerText(),/Khối lượng:.*cp/);
      const high=await page.evaluate(ticker=>{
        const bars=TrackerDataBridge.getState().metrics.find(m=>m.ticker===ticker).rows;
        return new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2}).format(bars.at(-1).high)+' đ';
      },name);
      assert.equal(await chart.locator('[data-screener-quote=high]').innerText(),high);
      for(const field of ['open','close','low'])assert.match(await chart.locator('[data-screener-quote="'+field+'"]').innerText(),/đ$/);
      assert.equal(await chart.locator('[data-screener-quote=avgMatchedPriceVnd]').innerText(),'Chưa có dữ liệu');
      const workspace=await page.locator('#screenerWorkspace').evaluate(w=>{
        const c=w.querySelector('#screenerQuickChart').getBoundingClientRect(),t=w.querySelector('#resultTableWrap').getBoundingClientRect();
        const svg=w.querySelector('.screener-candle-stage').getBoundingClientRect();
        const table=w.querySelector('#resultTableWrap');
        const head=table.querySelector('th[data-sort=ticker]').getBoundingClientRect();
        return {left:c.left,right:t.right,top:c.top,tableTop:t.top,chartWidth:c.width,tableWidth:t.width,
          total:w.clientWidth,graphHeight:svg.height,graphWidth:svg.width,tickerColumn:head.width,tableOverflow:table.scrollWidth-table.clientWidth};
      });
      if(wide){
        assert.ok(workspace.left>=workspace.right);assert.ok(Math.abs(workspace.top-workspace.tableTop)<40);
        assert.ok(workspace.chartWidth/workspace.total>=.26&&workspace.chartWidth/workspace.total<=.40,JSON.stringify(workspace));
        assert.ok(workspace.tickerColumn/workspace.tableWidth<=.12,JSON.stringify(workspace));
        assert.ok(workspace.tableOverflow<=2,JSON.stringify(workspace));
        assert.ok(workspace.graphWidth>=workspace.chartWidth-35,JSON.stringify(workspace));
        if(width===1834)assert.ok(workspace.graphHeight>=220,JSON.stringify(workspace));
      }
      else {assert.ok(workspace.top<workspace.tableTop);await chart.locator('summary').click();}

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
      if(width>768)assert.ok(geo.height<=(width>=1600?36:43),JSON.stringify(geo));
      if(shots){await page.locator('#toast').waitFor({state:'hidden'});await page.screenshot({path:path.join(shots,'table-'+width+'.png')});}
      await page.locator('.screener-help summary').press('Enter');
      await page.locator('.screener-help[open] dl').waitFor();
      await page.locator('.compact-columns summary').click();
      await page.locator('.screener-help:not([open])').waitFor();
      await page.getByRole('button',{name:'Đầy đủ cột',exact:true}).click();
      assert.equal(await child.locator('td:visible').count(),23);
      assert.equal(await page.locator('#screenerWorkspace').evaluate(n=>n.classList.contains('screener-default-columns')),false);
      assert.equal(await page.locator('#screenerWorkspace').evaluate(n=>n.classList.contains('screener-wide-columns')),true);
      assert.equal(await chart.evaluate(n=>n.open),false);
      await page.getByRole('button',{name:'Cột mặc định',exact:true}).click();
      assert.equal(await page.locator('#screenerWorkspace').evaluate(n=>n.classList.contains('screener-default-columns')),true);
      assert.equal(await child.locator('td:visible').count(),7);
      await page.locator('.compact-columns summary').click();
      assert.equal(await page.locator('#resultBody [data-watch]').count(),0);
      const ticker=await child.locator('.compact-ticker').innerText();
      const info=child.getByRole('button',{name:'Thông tin đánh giá '+ticker,exact:true});
      assert.equal(await info.innerText(),'i');
      const badge=child.locator('[data-label="Grade"] .pill');
      const original=await badge.innerText();
      for(const label of ['Watch','Avoid','Risky','IPO Watch','Data Check']){
        const fit=await badge.evaluate((el,label)=>{
          el.textContent=label;
          const cell=el.parentElement.getBoundingClientRect(),rect=el.getBoundingClientRect();
          return getComputedStyle(el).whiteSpace==='nowrap'&&rect.right<=cell.right+1&&rect.left>=cell.left-1;
        },label);
        assert.ok(fit,width+' '+label+' fits on one line');
      }
      await badge.evaluate((el,label)=>{el.textContent=label;},original);
      await info.click();
      const dialog=page.getByRole('dialog',{name:ticker+' · Đánh giá'});
      await dialog.waitFor();
      assert.match(await dialog.innerText(),/Vì sao xếp hạng/);
      assert.match(await dialog.innerText(),/Dữ liệu mẫu/);
      assert.match(await dialog.innerText(),/Theo dõi tiếp thế nào/);
      assert.ok(await dialog.evaluate(n=>{const r=n.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight}));
      
      await dialog.getByRole('button',{name:'Thêm vào Watchlist',exact:true}).click();
      await dialog.getByRole('button',{name:'Bỏ khỏi Watchlist',exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Đóng',exact:true}).press('Escape');
      await dialog.waitFor({state:'detached'});
      assert.ok(await info.evaluate(el=>el===document.activeElement));
      await info.click();
      await dialog.getByRole('button',{name:'Bỏ khỏi Watchlist',exact:true}).click();
      await dialog.getByRole('button',{name:'Thêm vào Watchlist',exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Đóng',exact:true}).click();
      await dialog.waitFor({state:'detached'});
      if(width===1548){
        const b=page.locator('#resultBody tr').filter({has:page.locator('[data-label="Grade"] .pill').getByText('B',{exact:true})}).first().locator('[data-screener-info]');
        await b.click();
        const assessment=page.getByRole('dialog');
        assert.match(await assessment.innerText(),/ngưỡng 58–69.*hạng B/);
        if(shots)await page.screenshot({path:path.join(shots,'assessment.png')});
        await assessment.getByRole('button',{name:'Đóng',exact:true}).click();
        await assessment.waitFor({state:'detached'});
        const code=await b.getAttribute('data-screener-info');
        await page.evaluate(ticker=>Object.assign(TrackerDataBridge.getState().metrics.find(m=>m.ticker===ticker),{distributionPass:true,downVol20:4}),code);
        await b.click();
        assert.match(await assessment.innerText(),/Có cảnh báo phân phối.*4 phiên/);
        assert.match(await assessment.innerText(),/Tạm không ưu tiên/);
        await assessment.getByRole('button',{name:'Đóng',exact:true}).click();
        await assessment.waitFor({state:'detached'});
      }
      assert.deepEqual(errors,[]);
      await page.locator('#resultBody tr').first().locator('.compact-ticker').click();
      await page.locator('#t140-v2lab.active, #modalBackdrop[style*="flex"]').first().waitFor({timeout:5000}).catch(async err=>{
        throw Error(String(err)+'; js='+JSON.stringify(errors)+'; views='+await page.locator('.t140-view.active').count());
      });
      await stage.waitFor({state:'detached'});
      assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
      console.log('Flat screener layout PASS',width,theme,geo.height);
      await page.close();
    }
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
