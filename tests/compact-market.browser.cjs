'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_TEST_MODULE || 'playwright');
const root = path.resolve(process.argv[2] || 'public');
const origin = 'http://tracker-market.test';
const types = { '.html':'text/html', '.js':'application/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml' };

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--no-sandbox'] });
  try {
    for (const width of [1280,390]) {
      const page = await browser.newPage({ viewport: { width, height: 820 } });
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', request => {
        const url = new URL(request.request().url());
        if (url.origin !== origin) return request.abort();
        const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
        if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return request.fulfill({ status: 404 });
        return request.fulfill({ path: file, contentType: types[path.extname(file)] });
      });
      await page.goto(origin);
      await page.waitForFunction(() => !!window.Tracker2);
      await page.evaluate(() => window.Tracker2.show('dashboard'));
      const market = page.locator('#t140-v2dashboard');
      await market.locator('.compact-market-summary').waitFor();
      assert.equal(await market.getByRole('heading', { name: 'Sector Rotation', exact: true }).count(), 1);
      assert.equal(await market.locator('#compactMarketRankings').evaluate(node => node.open), false);
      assert.equal(await market.getByRole('heading',{name:/Top Setups|Data Engine/}).count(),0);
      await market.locator('#compactMarketRankings summary').click();
      const gainers = market.getByRole('tab', { name: 'Tăng giá' });
      await gainers.focus();
      await page.keyboard.press('ArrowRight');
      assert.equal(await market.getByRole('tab',{ name:'Giảm giá' }).getAttribute('aria-selected'),'true');
      await market.getByRole('tab',{name:'Thanh khoản'}).click();
      assert.equal(await market.locator('[data-compact-rank-exchange]').isVisible(),false);
      await market.getByRole('tabpanel').getByRole('heading',{name:/Top 10 khối lượng/}).waitFor();
      assert.equal(await market.locator('#periodRankingResults table').count(),1);
      await market.locator('[data-preview-playbook-open]').click();
      await page.locator('#playbookBackdrop').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#playbookBackdrop').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#compactEvidenceHost [data-v2ticker]').count(),0);
      if (await page.evaluate(() => window.TRACKER_PRIVATE_MARKET_WEB)) {
        assert.equal(await page.locator('#compactOfflineHost button').count(),0);
      }

      await page.evaluate(() => document.getElementById('loadDemoBtn').click());
      await market.locator('#compactMarketChart summary').click();
      await market.locator('#compactMarketChart polyline').waitFor({ timeout: 25000 });
      assert.equal(await market.locator('#compactMarketRankings').evaluate(node => node.open),true);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width + 1);
      const rows = page.locator('#compactEvidenceHost [data-v2ticker]');
      await rows.first().waitFor({state:'attached',timeout:25000});
      const ticker = await rows.first().getAttribute('data-v2ticker');
      await page.evaluate(() => window.Tracker140.switchView('screener'));
      await page.locator('[data-compact-mode="evidence"]').click();
      await rows.first().getByRole('button').click();
      await page.locator('#t140-v2lab.active').waitFor();
      await page.waitForFunction(expected => document.querySelector('#v2TickerSelect')?.value === expected, ticker);
      assert.deepEqual(errors, []);
      console.log('Compact Market and Evidence routing PASS at', width);
      await page.close();
    }
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
