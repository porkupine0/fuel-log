// Queued Claude reads retry by themselves after a network error and after a busy 529 (no retry storm), sw.js falls back to the
// saved page on a 404/500, and the "New version" bar appears only on a signal and reloads only when tapped. Claude is mocked.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/retry.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 10400 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const meal = (title, items) => ({ title, description: 'x', confidence: 'medium', note: '', items });

// ---- sw.js page(): run the real file against fake caches and fetch
async function swPage(netRes, cached){
  const handlers = {}, store = { [`./index.html`]: cached }, puts = [];
  const caches = {
    match: () => Promise.resolve(store['./index.html'] ? store['./index.html'].clone() : undefined),
    open: () => Promise.resolve({ put: (k, v) => { puts.push(k); store[k] = v; return Promise.resolve(); } }),
    keys: () => Promise.resolve([]), delete: () => Promise.resolve(true)
  };
  const self = { addEventListener: (t, fn) => { handlers[t] = fn; }, clients: { claim: () => Promise.resolve() }, skipWaiting: () => Promise.resolve() };
  const fetchFn = () => netRes instanceof Error ? Promise.reject(netRes) : Promise.resolve(netRes.clone());
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), { self, caches, fetch: fetchFn, Response, Request, URL, setTimeout, clearTimeout,
    location: new URL(`http://x.test/fuel-log/sw.js`), console });
  let out; const ev = { request: { method: 'GET', mode: 'navigate', url: 'http://x.test/fuel-log/' }, respondWith: p => { out = p; } };
  handlers.fetch(ev);
  const res = await out;
  await new Promise(r => setTimeout(r, 20));
  return { res, text: await res.text(), puts };
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();

    console.log('sw.js: the saved page when the network answers with an error');
    ok(/shell-v5/.test(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8')), 'cache name is fuellog-shell-v5');
    const saved = () => new Response('SAVED PAGE', { status: 200 });
    let r = await swPage(new Response('boom', { status: 500 }), saved());
    ok(r.text === 'SAVED PAGE', 'a 500 from the host serves the saved copy');
    ok(!r.puts.length, 'a 500 does not overwrite the saved copy');
    r = await swPage(new Response('nope', { status: 404 }), saved());
    ok(r.text === 'SAVED PAGE', 'a 404 serves the saved copy');
    r = await swPage(new Response('nope', { status: 404 }), undefined);
    ok(r.text === 'nope' && r.res.status === 404, 'a 404 with nothing saved still shows the network answer');
    r = await swPage(new Error('offline'), saved());
    ok(r.text === 'SAVED PAGE', 'a network failure serves the saved copy');
    r = await swPage(new Response('NEW PAGE', { status: 200 }), saved());
    ok(r.text === 'NEW PAGE' && r.puts.length === 1, 'a good answer is served and saved');

    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    // long retry timers (>= 45 s) are recorded instead of run, so the test fires them itself
    await page.addInitScript(() => {
      const real = window.setTimeout.bind(window); window.__timers = [];
      window.setTimeout = (fn, ms, ...a) => { if (ms >= 45000){ window.__timers.push({ fn, ms }); return -1; } return real(fn, ms, ...a); };
      // pretend a page controlled by a service worker, so a controllerchange means "new version"
      const fake = new EventTarget(); fake.controller = {}; fake.getRegistration = () => Promise.resolve(undefined); fake.register = () => Promise.resolve({});
      try { Object.defineProperty(navigator, 'serviceWorker', { value: fake, configurable: true }); } catch (e){}
    });
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, processQueue });\n' + src.slice(at);
    await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    let mode = 'ok', calls = 0, reply = null;
    await page.route('https://api.anthropic.com/**', route => {
      calls++;
      if (mode === 'abort') return route.abort('internetdisconnected');
      if (mode === 'ok') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant',
        model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
      route.fulfill({ status: +mode, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }) });
    });
    const kvPut = (k, v) => page.evaluate(([k, v]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
      t.objectStore('kv').put(v, k); t.oncomplete = () => { r.result.close(); res(); }; }; }), [k, v]);
    const boot = async (settings = {}) => {
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const names = ['days', 'kv', 'queue'];
        const t = r.result.transaction(names, 'readwrite'); names.forEach(n => t.objectStore(n).clear()); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await kvPut('secret', 'sk-test'); await kvPut('settings', { quick: false, askPhoto: false, ...settings });
      await page.reload(); await page.waitForSelector('#describe');
      await page.waitForTimeout(1200); // the app's own first queue check runs 0.8 s after it opens
      await page.evaluate(() => { window.__timers.length = 0; });
    };
    const timersOf = () => page.evaluate(() => window.__timers.filter(t => t.fn === processQueue).map(t => t.ms));
    const png = await (async () => { await page.goto(URL0); return page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64;
      c.getContext('2d').fillStyle = '#39c'; c.getContext('2d').fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; }); })();
    const file = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
    const fireLast = () => page.evaluate(() => { const q = window.__timers.filter(t => t.fn === processQueue); q[q.length - 1].fn(); });

    // ---------------------------------------------------------------- #6
    console.log('A network error while online retries by itself (read now)');
    await boot();
    ok(await page.evaluate(() => navigator.onLine), 'the phone says it is online');
    mode = 'abort'; calls = 0;
    await page.setInputFiles('#cam', file);
    await page.waitForFunction(() => S.queue.length === 1, null, { timeout: 15000 });
    await page.waitForFunction(() => window.__timers.some(t => t.fn === processQueue), null, { timeout: 5000 }).catch(() => {});
    let d = await timersOf();
    ok(d.length === 1 && d[0] === 45000, 'a 45 s retry is scheduled without waiting for an online event: ' + JSON.stringify(d));
    mode = 'ok'; reply = meal('Toast', [item({ name: 'Toast', portion: '1 slice', kcal: 80 })]);
    if (d.length) await fireLast();
    ok(await page.waitForFunction(() => !S.queue.length && [...S.days.values()].some(x => x.entries.some(e => e.title === 'Toast')), null, { timeout: 10000 })
      .then(() => true, () => false), 'when the route comes back the queued read succeeds on its own');

    console.log('A network error while online retries by itself (already queued)');
    await boot({ quick: true });
    mode = 'abort';
    await page.click('#describe'); await page.fill('#ds-text', 'a toast'); await page.click('#ds-read');
    await page.waitForFunction(() => S.queue.length === 1, null, { timeout: 15000 });
    await page.waitForTimeout(3000);
    d = await timersOf();
    ok(d.length === 1 && d[0] === 45000, 'the queue schedules a retry after a network error: ' + JSON.stringify(d));
    ok(await page.evaluate(() => S.queue.length === 1 && !S.queue[0].error || S.queue[0].error.kind === 'offline'), 'the read stays queued');
    mode = 'ok';
    if (d.length) await fireLast();
    ok(await page.waitForFunction(() => !S.queue.length, null, { timeout: 10000 }).then(() => true, () => false), 'and it succeeds when the route is back');

    // ---------------------------------------------------------------- #14
    console.log('A busy 529 does not cause a retry storm');
    await boot();
    mode = '529'; calls = 0;
    await page.setInputFiles('#cam', file);
    await page.waitForFunction(() => S.queue.length === 1, null, { timeout: 20000 });
    await page.waitForTimeout(8000);
    ok(calls <= 2, `at most 2 Claude calls after one 529 (got ${calls})`);
    d = await timersOf();
    ok(d.length === 1 && d[0] === 45000, 'the next try waits 45 s: ' + JSON.stringify(d));
    ok(await page.evaluate(() => S.queue.length === 1 && S.days.size > 0), 'the photo is saved and queued, not lost');
    const before = calls;
    mode = 'ok'; reply = meal('Rice', [item({ name: 'Rice', portion: '1 cup', kcal: 200 })]);
    await fireLast();
    ok(await page.waitForFunction(() => !S.queue.length, null, { timeout: 10000 }).then(() => true, () => false), 'the timer then retries and succeeds');
    ok(calls === before + 1, 'with exactly one more call');

    // ---------------------------------------------------------------- the reload bar
    console.log('New version bar');
    await boot();
    const bar = page.locator('#updbar');
    ok(await bar.isHidden(), 'no bar on a fresh page');
    await page.evaluate(() => { window.__marker = 'same page'; });
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); });
    ok(await bar.isHidden(), 'no bar when nothing new was signalled');
    await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new Event('controllerchange')));
    ok(await bar.isVisible(), 'the bar shows when a new service worker takes over');
    ok(await bar.getAttribute('role') === 'status', 'it is role=status');
    ok(/new version/i.test(await bar.textContent()) && /reload/i.test(await bar.textContent()), 'it says: ' + (await bar.textContent()).trim());
    const bb = await page.locator('#updbar button').boundingBox();
    ok(bb && bb.height >= 44 && bb.width >= 44, `the button is at least 44 px (${bb && Math.round(bb.width)}x${bb && Math.round(bb.height)})`);
    ok(await page.locator('#updbar button').getAttribute('data-act') === 'newVersion', 'it uses the delegated data-act switch');
    await page.waitForTimeout(1500);
    ok(await page.evaluate(() => window.__marker === 'same page'), 'it does not reload by itself');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
    // a sheet is open: the bar steps aside, and a stray tap does nothing
    await page.click('#describe');
    ok(await bar.isHidden(), 'the bar is hidden while a sheet is open');
    await page.evaluate(() => document.querySelector('#updbar button').click());
    await page.waitForTimeout(500);
    ok(await page.evaluate(() => window.__marker === 'same page' && !!S.sheet), 'a tap while a sheet is open reloads nothing');
    await page.click('#sh-close');
    ok(await bar.isVisible(), 'the bar is back after the sheet closes');
    // typing something somewhere
    await page.click('#tab-settings');
    const inp = page.locator('#view input[type=text], #view input[type=number], #view input:not([type])').first();
    if (await inp.count()){
      await inp.focus(); await page.keyboard.type('12');
      await page.evaluate(() => document.querySelector('#updbar button').click());
      await page.waitForTimeout(500);
      ok(await page.evaluate(() => window.__marker === 'same page'), 'a tap while something is being typed reloads nothing');
      ok(/finish/i.test(await page.evaluate(() => document.getElementById('toast').textContent)), 'it tells you to finish first');
    } else ok(false, 'found a settings field to type in');
    await page.evaluate(() => document.activeElement.blur());
    await page.click('#tab-today');
    await Promise.all([page.waitForEvent('load'), page.locator('#updbar button').click()]);
    await page.waitForSelector('#describe');
    ok(await page.evaluate(() => window.__marker === undefined), 'tapping it reloads the page');
    ok(await page.locator('#updbar').isHidden(), 'and the new page starts without the bar');

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++; console.log('FAIL (exception) ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
