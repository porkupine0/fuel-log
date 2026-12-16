// The "New version" bar for a deploy that changes only index.html (sw.js unchanged): the page records a fingerprint of index.html at startup (ETag,
// else Last-Modified, else a hash of the text) and looks again when the app comes back to the front, at most once every 10 minutes, only online.
// An unchanged page shows nothing, a changed one shows the bar (never a reload), offline does nothing, and sw.js sends that look to the network.
// index.html is served through page.route so the test can change its body and headers. Claude is not involved.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/updates.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const vm = require('vm');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 13200 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const MIN = 60000;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const until = async (fn, ms = 5000) => { const t0 = Date.now(); while (Date.now() - t0 < ms){ if (await fn()) return true; await new Promise(r => setTimeout(r, 40)); } return false; };

// sw.js: run the real file and ask what it does with a page's own look at index.html
function swAnswers(req){
  const handlers = {};
  const self = { addEventListener: (t, fn) => { handlers[t] = fn; }, clients: { claim: () => Promise.resolve() }, skipWaiting: () => Promise.resolve() };
  const caches = { match: () => Promise.resolve(new Response('SAVED')), open: () => Promise.resolve({ match: () => Promise.resolve(new Response('SAVED')), put: () => Promise.resolve() }),
    keys: () => Promise.resolve([]), delete: () => Promise.resolve(true) };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8'), { self, caches, fetch: () => Promise.resolve(new Response('NET')), Response, Request, URL,
    setTimeout, clearTimeout, location: new URL('http://x.test/fuel-log/sw.js'), console });
  let answered = false; handlers.fetch({ request: { method: 'GET', mode: 'cors', url: 'http://x.test/fuel-log/index.html', ...req }, respondWith: () => { answered = true; } });
  return answered;
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();

    console.log('sw.js: a no-store look at the page is not answered from the saved copy');
    ok(swAnswers({ cache: 'no-store' }) === false, 'a no-store request for index.html goes straight to the network');
    ok(swAnswers({ cache: 'default' }) === true, 'an ordinary request for index.html is still answered by the service worker');
    ok(/shell-v5/.test(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8')), 'the cache name was bumped for the sw.js change');

    browser = await chromium.launch();
    const open = async headers => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const st = { body: SRC, headers, hits: 0, gets: 0 }; // hits: the page itself and each look (a HEAD); gets: every GET
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.route('**/index.html', route => { const m = route.request().method(); if (m === 'GET') st.gets++;
        if (m === 'HEAD' || (m === 'GET' && st.gets === 1)) st.hits++; route.fulfill({ status: 200, contentType: 'text/html', body: st.body, headers: st.headers }); });
      await page.goto(URL0); await page.waitForSelector('#describe');
      await until(() => st.hits >= 2); // the page itself, then the startup look
      await page.waitForTimeout(300);
      return { ctx, page, st, errors };
    };
    const barShown = page => page.evaluate(() => { const b = document.getElementById('updbar'); return !!b && !b.hidden && /New version/.test(b.textContent); });
    const refocus = async (page, how) => {
      await page.evaluate(h => { if (h === 'focus') window.dispatchEvent(new Event('focus')); else document.dispatchEvent(new Event('visibilitychange')); }, how);
      await page.waitForTimeout(400);
    };

    console.log('A deploy that changes only index.html (ETag)');
    {
      const { ctx, page, st, errors } = await open({ ETag: '"aaa"' });
      await page.evaluate(() => { window.__still = true; });
      ok(st.hits === 2, 'startup: the page and one look at it: ' + st.hits);
      ok(!await barShown(page), 'no bar at startup');
      await refocus(page, 'visibility');
      ok(st.hits === 2 && !await barShown(page), 'refocus straight away: throttled, no new look, no bar');
      await page.clock.fastForward(11 * MIN);
      await refocus(page, 'visibility');
      ok(st.hits === 3, 'after 11 minutes a refocus looks again: ' + st.hits);
      ok(!await barShown(page), 'unchanged page: no bar');
      st.headers = { ETag: '"bbb"' };
      await refocus(page, 'focus');
      ok(st.hits === 3 && !await barShown(page), 'changed page but under 10 minutes since the last look: throttled, no bar yet');
      await page.clock.fastForward(11 * MIN);
      await refocus(page, 'focus');
      ok(st.hits === 4, 'window focus after 11 minutes looks again: ' + st.hits);
      ok(await barShown(page), 'changed page: the "New version" bar shows');
      ok(await page.evaluate(() => !!document.getElementById('updReload')), 'with its "Tap to reload" button');
      await page.waitForTimeout(300);
      ok(await page.evaluate(() => window.__still === true), 'nothing reloaded by itself');
      ok(st.gets === 1, 'each look is a HEAD request: index.html was downloaded only once, by the page itself (' + st.gets + ' GETs)');
      await page.clock.fastForward(11 * MIN);
      const before = st.hits; await refocus(page, 'focus');
      ok(st.hits === before, 'with the bar already showing there is no more looking');
      ok(!errors.length, 'no page errors or CSP violations' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    console.log('No ETag or Last-Modified: the text is compared');
    {
      const { ctx, page, st } = await open({});
      await page.clock.fastForward(11 * MIN); await refocus(page, 'visibility');
      ok(st.hits === 3 && !await barShown(page), 'same text: looked, no bar');
      ok(st.gets === 3, 'with no ETag or Last-Modified each look downloads the text: ' + st.gets + ' GETs');
      st.body = SRC + '\n<!-- next version -->\n';
      await page.clock.fastForward(11 * MIN); await refocus(page, 'visibility');
      ok(await barShown(page), 'different text: the bar shows');
      await ctx.close();
    }

    console.log('Last-Modified alone');
    {
      const { ctx, page, st } = await open({ 'Last-Modified': 'Tue, 15 Dec 2026 10:00:00 GMT' });
      await page.clock.fastForward(11 * MIN); await refocus(page, 'visibility');
      ok(!await barShown(page), 'same Last-Modified: no bar');
      st.headers = { 'Last-Modified': 'Wed, 16 Dec 2026 10:00:00 GMT' };
      await page.clock.fastForward(11 * MIN); await refocus(page, 'visibility');
      ok(await barShown(page), 'newer Last-Modified: the bar shows');
      await ctx.close();
    }

    console.log('Offline does nothing, and the look happens once back online');
    {
      const { ctx, page, st } = await open({ ETag: '"aaa"' });
      st.headers = { ETag: '"bbb"' };
      await ctx.setOffline(true);
      await page.clock.fastForward(11 * MIN);
      const before = st.hits; await refocus(page, 'visibility'); await refocus(page, 'focus');
      ok(st.hits === before && !await barShown(page), 'offline: no request and no bar');
      await ctx.setOffline(false);
      await refocus(page, 'visibility');
      ok(st.hits === before + 1 && await barShown(page), 'back online: the next refocus looks and shows the bar');
      await ctx.close();
    }

    console.log('A failed look is not a new version, and is tried again');
    {
      const { ctx, page, st } = await open({ ETag: '"aaa"' });
      const real = st.headers;
      await page.unroute('**/index.html');
      let mode = 'fail', hits = 0;
      await page.route('**/index.html', route => { hits++; if (mode === 'fail') return route.fulfill({ status: 503, body: 'down' });
        route.fulfill({ status: 200, contentType: 'text/html', body: st.body, headers: real }); });
      await page.clock.fastForward(11 * MIN); await refocus(page, 'visibility');
      ok(hits === 1 && !await barShown(page), 'a 503: no bar');
      mode = 'ok'; await refocus(page, 'visibility');
      ok(hits === 2 && !await barShown(page), 'the failure did not use up the 10 minutes, and the same page shows no bar');
      await ctx.close();
    }

    console.log(failed ? `\n${failed} FAILED` : '\nAll checks passed');
  } catch (e) { console.log('ERROR', e); failed++; }
  finally { if (browser) await browser.close(); server.kill(); }
  process.exit(failed ? 1 : 0);
})();
