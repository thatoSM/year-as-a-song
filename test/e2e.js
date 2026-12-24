'use strict';
// Plays a whole song on a phone-sized screen with GitHub faked and the clock sped up.
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium, devices } = require('playwright');

const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  let file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (file.endsWith(path.sep)) file += 'index.html';
  fs.readFile(file, (err, data) => {
    res.writeHead(err ? 404 : 200, { 'content-type': types[path.extname(file)] || 'text/plain' });
    res.end(data);
  });
});

const ago = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

function github(route, mode) {
  const url = new URL(route.request().url());
  const send = (status, body, headers = {}) => route.fulfill({ status, json: body, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'x-ratelimit-remaining, x-ratelimit-reset', ...headers } });
  if (url.pathname.includes('nobody')) return send(404, {});
  if (mode === 'limited') return send(403, {}, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(Date.now() / 1000) + 600) });
  if (url.pathname.endsWith('/repos')) return send(200, [{ name: 'new', full_name: 'me/new', created_at: `${ago(20)}T00:00:00Z`, fork: false }]);
  if (url.pathname === '/search/commits') {
    const items = Array.from({ length: 40 }, (_, i) => ({ sha: `s${i}`, commit: { author: { date: `${ago(i * 3 + (i > 20 ? 60 : 0))}T10:00:00Z` } }, repository: { full_name: i < 7 ? 'me/new' : 'me/old' } }));
    return send(200, { total_count: 40, items });
  }
  if (mode === 'noci') return send(200, { workflow_runs: [] });
  const r = (n, conclusion) => ({ workflow_id: 1, head_branch: 'main', conclusion, event: 'push', created_at: `${ago(n)}T10:00:00Z` });
  return send(200, { workflow_runs: url.pathname.includes('me/new') ? [r(12, 'failure'), r(9, 'success')] : [] });
}

(async () => {
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const shots = process.env.SHOTS;
  try {
    for (const mode of ['full', 'noci', 'limited']) {
      const context = await browser.newContext({ ...devices['iPhone SE'], defaultBrowserType: undefined });
      let current = mode;
      await context.route('https://api.github.com/**', (route) => github(route, current));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(url);
      const snap = async (n) => shots && page.screenshot({ path: `${shots}/${mode}-${n}.png` });
      await snap('start');
      await page.fill('#name', 'nobody');
      await page.click('#go');
      if (mode !== 'limited') await page.waitForSelector('text=No public GitHub user');
      await page.fill('#name', 'me');
      await page.click('#go');
      if (mode === 'limited') {
        await page.waitForSelector('text=free limit is used up');
        await context.close();
        continue;
      }
      await page.waitForSelector('#ready', { state: 'visible' });
      const facts = await page.textContent('#facts');
      assert.match(facts, mode === 'full' ? /1 CI failure, 1 passed later/ : /commits only/);
      await snap('ready');
      // Shrink the song so the test does not take 90 seconds.
      await page.evaluate(() => {
        for (const list of [score.notes, score.marks]) for (const n of list) n.step = Math.floor(n.step / 20);
        score.tense = [];
        score.finaleStart = Math.floor(score.finaleStart / 20);
        score.bodyEnd = Math.max(1, Math.floor(score.bodyEnd / 20));
        score.endStep = Math.floor(score.endStep / 20);
      });
      await page.click('#play');
      await page.waitForTimeout(1500);
      await snap('playing');
      await page.waitForSelector('#end', { state: 'visible', timeout: 20000 });
      assert.strictEqual(await page.textContent('#end h2'), 'You kept going.');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(wide <= 0, `page is ${wide}px too wide`);
      await snap('end');
      await page.click('#again');
      await page.click('#stop');
      assert.ok(await page.isVisible('#ready'));
      assert.deepStrictEqual(errors, []);
      await context.close();
    }
    console.log('all checks passed');
  } finally {
    await browser.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
