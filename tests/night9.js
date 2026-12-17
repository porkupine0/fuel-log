// Saves that fail are never shown as done: the warning comes back after every "Added" toast, a Not saved banner stays on every tab until
// Try again stores the changes, and a storage open that never answers fails after 10 s. A repeat sheet error on the field that already has
// focus is spoken. Editing an entry without touching its day or time keeps its stored time and day (after a flight west, on a fall-back
// night). A Supper Board paste that starts with a byte-order mark is read. The no-Segmenter text cut keeps flag pairs whole. A page whose
// script never starts says so after 12 s.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/night9.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { hook, SRC } = require('./_hook');
const { withHashes } = require('../tools/csp-hash');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 18100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const it = o => ({ name: 'Item', portion: '1', kind: 'food', ml: 0, mult: 1, kcal: 100, protein: 1, carbs: 1, fat: 1, fiber: 0, sugar: 0, sodium: 0,
  caffeine: 0, alcohol: false, std: 0, ...o });
const HOOK = 'Object.assign(window, { __t: { S, render, renderSheet, openSheet, todayKey, shiftKey, findEntry, sbFind, cutText, resetDB, ' +
  'saveDay, saveKV } });\n';

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  const errors = [];
  const open = async (o = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: o.tz || 'America/New_York', locale: 'en-US' });
    if (o.now) await ctx.clock.install({ time: new Date(o.now) });
    if (o.init) await ctx.addInitScript(o.init);
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    await ctx.route('https://api.anthropic.com/**', r => r.abort());
    await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: o.body || hook(HOOK) }));
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(URL0);
    if (!o.body) await page.waitForSelector('#describe');
    return { ctx, page };
  };
  const stored = (page, store, key) => page.evaluate(([store, key]) => new Promise((res, rej) => {
    const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
    r.onsuccess = () => { const g = r.result.transaction(store).objectStore(store).get(key); g.onsuccess = () => { res(g.result); r.result.close(); }; };
  }), [store, key]);
  const toastIs = (page, re) => page.waitForFunction(s => { const t = document.querySelector('#toast'); return t && !t.hidden && new RegExp(s).test(t.textContent); },
    re.source, { timeout: 3000 }).then(() => true, () => false);
  try {
    await waitForServer();
    browser = await chromium.launch();

    console.log('a save that fails is never left looking done');
    {
      const { ctx, page } = await open();
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        window.__fail = true;
        IDBObjectStore.prototype.put = function (...a){ if (window.__fail) throw new DOMException('Quota exceeded', 'QuotaExceededError'); return put.apply(this, a); };
      });
      ok(!(await page.$('#unsaved')), 'no banner while saves work');
      await page.click('[data-act="water"]');
      ok(await toastIs(page, /Couldn't save/), 'first failed save warns');
      await page.clock.fastForward('00:04');
      await page.click('[data-act="water"]');
      ok(await toastIs(page, /Couldn't save/), 'a second failure 4 s later warns again, in place of "Added Water"');
      ok(await page.isVisible('#unsaved') && /Not saved on this phone/.test(await page.textContent('#unsaved')), 'the Not saved banner is on Today');
      await page.click('#tab-settings');
      ok(await page.isVisible('#unsaved'), 'and on Settings');
      await page.click('#tab-stats');
      ok(await page.isVisible('#unsaved'), 'and on Stats');
      await page.click('#tab-today');
      const before = await page.$eval('#unsaved', e => e.getBoundingClientRect().width);
      ok(before <= 390, 'the banner fits at 390 px');
      await page.click('#retrySave');
      ok(await toastIs(page, /Couldn't save/) && await page.isVisible('#unsaved'), 'Try again while it still fails: warns, banner stays');
      const today = await page.evaluate(() => window.__t.todayKey());
      ok(!(await stored(page, 'days', today)), 'nothing was stored');
      await page.evaluate(() => { window.__fail = false; });
      await page.click('#retrySave');
      ok(await toastIs(page, /^Saved/), 'Try again once there is room: "Saved"');
      ok(!(await page.$('#unsaved')), 'and the banner is gone');
      const d = await stored(page, 'days', today);
      ok(d && d.entries.filter(e => e.type === 'water').length === 2, 'both waters are stored (' + (d ? d.entries.length : 0) + ')');

      console.log('a saved value (settings) that fails is retried too');
      await page.evaluate(() => { window.__fail = true; const { S, saveKV } = window.__t; S.settings.waterMl = 2900; saveKV('settings', S.settings); });
      await page.waitForSelector('#unsaved');
      ok(true, 'a failed settings save puts the banner up');
      await page.evaluate(() => { window.__fail = false; });
      await page.click('#retrySave');
      await page.waitForFunction(() => !document.querySelector('#unsaved'));
      ok(((await stored(page, 'kv', 'settings')) || {}).waterMl === 2900, 'Try again stores the settings');

      console.log('a day whose failed change is undone needs no banner');
      await page.evaluate(() => { window.__fail = true; });
      await page.click('[data-act="water"]');
      await page.waitForSelector('#unsaved');
      await page.evaluate(() => { window.__fail = false; });
      await page.click('[data-act="water"]');
      await page.waitForFunction(() => !document.querySelector('#unsaved'));
      ok(((await stored(page, 'days', today)) || { entries: [] }).entries.filter(e => e.type === 'water').length === 4, 'the next good save of that day stores the failed one too');
      await ctx.close();
    }

    console.log('a storage open that never answers fails after 10 s');
    {
      const { ctx, page } = await open();
      await page.evaluate(() => {
        window.__t.resetDB();
        window.__open = indexedDB.open.bind(indexedDB);
        IDBFactory.prototype.open = function (){ return {}; };
      });
      await page.click('[data-act="water"]');
      await page.waitForTimeout(200);
      ok(!(await page.$('#unsaved')), 'still waiting: no banner yet');
      await page.clock.fastForward('00:11');
      ok(await toastIs(page, /Couldn't save/), 'after 10 s: "Couldn\'t save"');
      ok(await page.isVisible('#unsaved'), 'and the Not saved banner');
      await page.evaluate(() => { delete IDBFactory.prototype.open; IDBFactory.prototype.open = function (...a){ return window.__open(...a); }; });
      await page.clock.fastForward('00:11'); // any other open started while it hung gives up too
      await page.click('#retrySave');
      await page.waitForFunction(() => !document.querySelector('#unsaved'));
      ok(((await stored(page, 'days', await page.evaluate(() => window.__t.todayKey()))) || { entries: [] }).entries.length === 1, 'Try again stores it once storage answers');
      await ctx.close();
    }

    console.log('a repeat sheet error on the field that has focus is spoken');
    {
      const { ctx, page } = await open();
      await page.evaluate(() => {
        window.__said = [];
        new MutationObserver(() => { const t = document.querySelector('#sheet-live'); if (t.textContent) window.__said.push(t.textContent); })
          .observe(document.querySelector('#sheet-live'), { childList: true, characterData: true, subtree: true });
      });
      await page.click('[data-act="waterOther"]'); await page.waitForSelector('#wo-amt');
      await page.fill('#wo-amt', '0');
      await page.focus('#wo-amt');
      const tap = () => page.evaluate(() => document.getElementById('wo-add').click()); // VoiceOver's double tap: focus stays on the field
      await tap(); await page.waitForTimeout(250);
      ok(await page.evaluate(() => document.activeElement.id) === 'wo-amt', 'focus is on the field');
      let said = await page.evaluate(() => window.__said);
      ok(said.length === 1 && /above 0/.test(said[0]), 'the first failure is spoken: ' + said.join(' | '));
      await tap(); await page.waitForTimeout(250);
      said = await page.evaluate(() => window.__said);
      ok(said.length === 2 && /above 0/.test(said[1]), 'the same failure again is spoken again');
      await page.fill('#wo-amt', '');
      await page.click('#wo-add'); await page.waitForTimeout(250);
      ok(await page.evaluate(() => document.activeElement.id) === 'wo-amt' && (await page.evaluate(() => window.__said)).length === 2,
        'from the button, focus moves to the field and the live region stays quiet (read once)');
      await page.keyboard.press('Escape');

      console.log('the "That\'s a lot" ask on a button that has focus is spoken');
      await page.evaluate(() => { window.__said = []; });
      await page.click('#describe'); await page.waitForSelector('#mn-name');
      await page.fill('#mn-name', 'Pasta'); await page.fill('#mn-kcal', '6000');
      await page.click('#mn-add'); await page.waitForTimeout(250);
      const ask = await page.evaluate(() => ({ said: window.__said, focus: document.activeElement.id, err: [...document.querySelectorAll('#sheet-panel .err')].map(e => e.textContent) }));
      ok(ask.err.length && ask.said.some(s => ask.err.some(e => s.includes(e.trim()))), 'the ask is in the live region: ' + ask.said.join(' | ').slice(0, 90));
      await page.keyboard.press('Escape');
      await ctx.close();
    }

    console.log('editing an entry without touching its day or time keeps both');
    {
      const { ctx, page } = await open({ tz: 'America/Los_Angeles', now: '2026-12-16T17:00:00-08:00' });
      const T = Date.parse('2026-12-17T12:30:00+09:00'); // lunch in Tokyo, 7:30 PM the evening before in Los Angeles
      await page.evaluate(([T, item]) => {
        const { S, saveDay, render } = window.__t, k = '2026-12-17';
        S.days.set(k, { date: k, entries: [{ id: 'tk1', t: T, type: 'meal', meal: 'lunch', title: 'Ramen', items: [item], reviewed: true }] });
        saveDay(k); S.date = k; render();
      }, [T, it({ name: 'Ramen', kcal: 550 })]);
      await page.click('#e-tk1'); await page.waitForSelector('#saveEdit');
      await page.evaluate(() => { window.__t.S.sheet.draft.items[0].kcal = 600; window.__t.renderSheet(); });
      await page.click('#saveEdit'); await page.waitForTimeout(300);
      let f = await page.evaluate(() => { const f = window.__t.findEntry('tk1'); return f && { date: f.date, t: f.e.t, kcal: f.e.items[0].kcal }; });
      ok(f && f.date === '2026-12-17' && f.t === T && f.kcal === 600, `the Tokyo lunch stays on December 17 at its time, with the new number (${JSON.stringify(f)})`);
      ok(!/Moved/.test(await page.textContent('#toast')), 'and no "Moved to today"');
      await page.click('#e-tk1'); await page.waitForSelector('#saveEdit');
      await page.evaluate(() => { const R = window.__t.S.sheet; R.date = window.__t.todayKey(); window.__t.renderSheet(); });
      await page.click('#saveEdit'); await page.waitForTimeout(300);
      f = await page.evaluate(() => { const f = window.__t.findEntry('tk1'); return f && { date: f.date }; });
      ok(f && f.date === '2026-12-16', 'picking another day still moves it');
      await ctx.close();
    }
    {
      const { ctx, page } = await open({ tz: 'America/New_York', now: '2026-11-01T12:00:00-05:00' });
      const T = Date.parse('2026-11-01T01:30:00-05:00'); // the second 1:30 AM of the fall-back night
      await page.evaluate(([T, item]) => {
        const { S, saveDay, render } = window.__t, k = '2026-11-01';
        S.days.set(k, { date: k, entries: [{ id: 'fb1', t: T, type: 'meal', meal: 'snack', title: 'Toast', items: [item], reviewed: true }] });
        saveDay(k); render();
      }, [T, it({ name: 'Toast' })]);
      await page.click('#e-fb1'); await page.waitForSelector('#saveEdit');
      await page.click('#saveEdit'); await page.waitForTimeout(300);
      const t = await page.evaluate(() => window.__t.findEntry('fb1').e.t);
      ok(t === T, 'the second 1:30 AM of a fall-back night stays the second one');
      await ctx.close();
    }

    console.log('Supper Board paste with a byte-order mark; flags in the no-Segmenter cut');
    {
      const { ctx, page } = await open({ init: 'try { delete Intl.Segmenter; } catch (e){}' });
      const r = await page.evaluate(() => {
        const { sbFind, cutText } = window.__t;
        return { bom: sbFind('\uFEFFSBFL1:{"v":1}').length, nbsp: sbFind('Line\n\u00A0SBFL1:{"v":1}').length, seg: typeof Intl.Segmenter,
          f1: cutText('🇺🇸🇬🇧', 6), f2: cutText('ab🇺🇸🇬🇧🇫🇷', 12), f3: cutText('🇺🇸🇬🇧', 8), f4: cutText('x🇺🇸', 4) };
      });
      ok(r.bom === 1 && r.nbsp === 1, 'a paste starting with a byte-order mark or a no-break space is found');
      ok(r.seg === 'undefined', 'this page has no Intl.Segmenter');
      ok(r.f1 === '🇺🇸' && r.f2 === 'ab🇺🇸🇬🇧' && r.f3 === '🇺🇸🇬🇧' && r.f4 === 'x', `flags are never split: ${JSON.stringify(r)}`);
      await ctx.close();
    }

    console.log('a page whose script never starts says so');
    {
      const at = SRC.indexOf('<script>'), end = SRC.indexOf('</script>', at);
      const dead = withHashes(SRC.slice(0, at) + '<script>;' + SRC.slice(end));
      const { ctx, page } = await open({ body: dead });
      await page.waitForSelector('#bootSlow', { state: 'attached' });
      ok(!(await page.isVisible('#bootSlow')), 'at first only "Opening your log…" shows');
      await page.evaluate(() => document.getAnimations().forEach(a => { a.currentTime = 13000; }));
      ok(await page.isVisible('#bootSlow') && /Reload Fuel Log/.test(await page.textContent('#bootSlow')), 'after 12 s it says Fuel Log is taking too long, with Reload');
      await ctx.close();
      const live = await open();
      ok(!(await live.page.$('#bootSlow')), 'the app that starts replaces it');
      await live.ctx.close();
    }
    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++;
    console.log('FAIL (exception) ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
