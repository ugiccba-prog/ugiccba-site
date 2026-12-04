// Browser smoke check for Comunidad Muni "Próximamente" page (no login, no push, no backend calls).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.MUNI360_PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '../../..');
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png'
};

let port;
const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let name = decodeURIComponent(url.pathname).replace(/^\//, '');
    if (name.endsWith('/')) name += 'index.html';
    const file = path.resolve(root, name);
    const first = name.split('/')[0];
    if (!file.startsWith(root + path.sep) || !['comunidad', 'assets', 'escudo-ccba.png'].includes(first)) {
      res.writeHead(403);
      return res.end();
    }
    const bytes = fs.readFileSync(file);
    res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    res.end(bytes);
  } catch (err) {
    res.writeHead(404);
    res.end();
  }
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  port = server.address().port;

  const browser = await chromium.launch({
    headless: true,
    ...(process.env.MUNI360_BROWSER_PATH ? { executablePath: process.env.MUNI360_BROWSER_PATH } : {})
  });

  try {
    for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
      const context = await browser.newContext({ viewport });
      const page = await context.newPage();
      const errors = [];
      const external = [];
      await page.route('**/*', r => {
        const u = new URL(r.request().url());
        if (u.hostname === '127.0.0.1') return r.continue();
        if (u.hostname === 'fonts.googleapis.com') return r.fulfill({ status: 200, contentType: 'text/css', body: '' });
        external.push(u.href);
        return r.abort();
      });
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });

      await page.goto(`http://127.0.0.1:${port}/comunidad/`);
      await page.locator('#titulo-comunidad').waitFor({ state: 'visible' });
      const text = await page.locator('main').textContent();
      assert.ok(text.includes('Próximamente'));
      assert.ok(text.includes('Qué va a ser Comunidad Muni'));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
      assert.deepEqual(errors, []);
      assert.equal(external.filter(u => new RegExp('firebase|supabase|google' + 'tagmanager|google-' + 'analytics').test(u)).length, 0);
      await context.close();
    }
    console.log(JSON.stringify({ ok: true, comingSoon: true, overflowFree: true, errors: [] }));
  } finally {
    await browser.close();
    server.close();
  }
})();
