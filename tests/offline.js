// Offline: after one visit the service worker opens the app with no network (at ./ and ./index.html, with its fonts and the Claude library), and
// descriptions saved while offline in two open copies are each read once, oldest first, when the connection comes back: no duplicates, none lost.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/offline.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 19600 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const BASE = `http://127.0.0.1:${PORT}/`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(BASE + 'index.html'); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0,
  fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const reply = name => JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify({ title: name, description: 'x', confidence: 'medium', note: '', items: [item({ name, kcal: 200, protein: 10 })] }) }],
  usage: { input_tokens: 1, output_tokens: 1 } });

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();

    console.log('the service worker opens the app offline after one visit');
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(BASE + 'index.html'); await page.waitForSelector('#describe');
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.waitForFunction(() => caches.keys().then(k => k.some(n => n.startsWith('fuellog-shell-'))).then(() => true));
      const cached = await page.evaluate(async () => { const n = (await caches.keys()).find(k => k.startsWith('fuellog-shell-')); return (await (await caches.open(n)).keys()).length; });
      ok(cached >= 10, `the shell is saved after one visit (${cached} files)`);
      await ctx.setOffline(true);
      for (const u of ['index.html', '']){
        await page.goto(BASE + u); await page.waitForSelector('#describe', { timeout: 8000 }).catch(() => {});
        ok(await page.isVisible('#describe') && await page.isVisible('#tab-settings'), `offline, ./${u} opens the app`);
      }
      const fonts = await page.evaluate(() => document.fonts.ready.then(() => [...document.fonts].filter(f => f.status === 'loaded').length));
      ok(fonts > 0, `the bundled fonts load offline (${fonts})`);
      const sdk = await page.evaluate(() => fetch('vendor/anthropic-sdk-0.131.0.js').then(r => r.ok && r.text()).then(t => !!t && t.length > 1000, () => false));
      ok(sdk, 'the Claude library is there offline');
      ok(await page.isVisible('#netpill'), 'the offline pill shows');
      await page.click('[data-act="water"]'); await page.waitForTimeout(300);
      ok(!(await page.$('#unsaved')), 'logging works offline (nothing unsaved)');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('descriptions saved offline in two copies are read once each, oldest first, when back online');
    {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'en-US' });
      const sent = [];
      let hold = null;
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', async r => {
        const b = JSON.parse(r.request().postData() || '{}'), text = JSON.stringify(b.messages || []), m = text.match(/meal (\d)/);
        const name = m ? 'Meal ' + m[1] : 'Unknown';
        sent.push(name);
        if (hold) await hold;
        r.fulfill({ status: 200, contentType: 'application/json', body: reply(name) });
      });
      await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hook('Object.assign(window, { __t: { S, todayKey } });\n') }));
      const a = await ctx.newPage(), errors = [];
      a.on('pageerror', e => errors.push(String(e)));
      await a.goto(BASE + 'index.html'); await a.waitForSelector('#describe');
      await a.evaluate(() => new Promise(res => {
        const r = indexedDB.open('fuel-log');
        r.onsuccess = () => {
          const t = r.result.transaction('kv', 'readwrite');
          t.objectStore('kv').put('sk-test', 'secret');
          t.objectStore('kv').put({ homeTipDone: true, targetsTipDone: true, persistAsked: true, moveDone: true }, 'meta');
          t.oncomplete = () => { r.result.close(); res(); };
        };
      }));
      await a.reload(); await a.waitForSelector('#describe');
      const b = await ctx.newPage();
      b.on('pageerror', e => errors.push(String(e)));
      await b.goto(BASE + 'index.html'); await b.waitForSelector('#describe');
      await ctx.setOffline(true);
      const describe = async (page, text) => {
        await page.click('[data-act="describe"]'); await page.fill('#ds-text', text); await page.click('#ds-read');
        await page.waitForFunction(() => /back online/.test(document.getElementById('toast').textContent), null, { timeout: 3000 });
        await page.waitForTimeout(150); await page.clock.fastForward(60000);
      };
      await describe(a, 'meal 1'); await describe(b, 'meal 2'); await describe(a, 'meal 3'); await describe(b, 'meal 4');
      const stored = () => a.evaluate(() => new Promise(res => {
        const r = indexedDB.open('fuel-log');
        r.onsuccess = () => {
          const t = r.result.transaction(['days', 'queue']), d = t.objectStore('days').getAll(), q = t.objectStore('queue').getAll();
          t.oncomplete = () => { r.result.close(); res({ entries: d.result.flatMap(x => x.entries), queue: q.result.map(x => x.text) }); };
        };
      }));
      let st = await stored();
      ok(st.queue.length === 4 && st.entries.filter(e => e.status === 'pending').length === 4, 'offline: four descriptions waiting, each with its placeholder');
      let release; hold = new Promise(r => { release = r; });
      await ctx.setOffline(false);
      await a.waitForTimeout(1500);
      ok(sent.length === 1, `one read at a time across both copies (${sent.length} in flight)`);
      release(); hold = null;
      await a.waitForFunction(() => window.__t.S.queue.length === 0 && ![...window.__t.S.days.values()].some(d => d.entries.some(e => e.status)), null, { timeout: 15000 })
        .catch(() => {});
      await b.waitForTimeout(1000);
      st = await stored();
      ok(JSON.stringify(sent) === JSON.stringify(['Meal 1', 'Meal 2', 'Meal 3', 'Meal 4']), `each read once, oldest first (${sent.join(', ')})`);
      const names = st.entries.map(e => e.title).sort();
      ok(JSON.stringify(names) === JSON.stringify(['Meal 1', 'Meal 2', 'Meal 3', 'Meal 4']) && !st.queue.length, `stored once each, queue empty (${names.join(', ')})`);
      for (const [n, p] of [['first', a], ['second', b]]){
        await p.bringToFront(); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(400);
        const shown = await p.evaluate(() => [...window.__t.S.days.values()].flatMap(d => d.entries).map(e => e.title + (e.status ? '?' : '')).sort());
        ok(JSON.stringify(shown) === JSON.stringify(['Meal 1', 'Meal 2', 'Meal 3', 'Meal 4']), `the ${n} copy shows the four read meals (${shown.join(', ')})`);
      }
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll offline checks passed');
  process.exit(failed ? 1 : 0);
})();
