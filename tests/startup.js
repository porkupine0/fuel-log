// Startup safety: a failed IndexedDB read at startup must never lead to stored entries being overwritten, bad stored or restored
// settings must not brick the app, and a view that throws shows a fallback that can still save a backup. Claude is mocked.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/startup.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 10000 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL0); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

// Fault injection, set per page load through localStorage (the init script runs before the app on every load):
//   __fail = 'days-once' | 'kv-once' | 'days-always'
// days fails the way WebKit does (the request errors out after the transaction aborts); kv throws right away.
const INJECT = `(() => {
  const mode = localStorage.getItem('__fail'); if (!mode) return;
  const [store, how] = mode.split('-');
  if (how === 'once') localStorage.removeItem('__fail');
  let left = how === 'once' ? 1 : Infinity;
  const orig = IDBObjectStore.prototype.openCursor;
  IDBObjectStore.prototype.openCursor = function (...a){
    if (this.name === store && left > 0){
      left--;
      if (store === 'kv') throw new DOMException('Connection to Indexed Database server lost. Refresh the page to try again', 'UnknownError');
      const r = orig.apply(this, a); this.transaction.abort(); return r;
    }
    return orig.apply(this, a);
  };
})();`;

const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
const noon = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 12).getTime();
const ent = (id, title, kcal, k) => ({ id, t: noon + k * 60000, type: 'meal', meal: 'lunch', title, items: [{ name: title, portion: '1', kind: 'food', kcal, protein: 1, carbs: 1, fat: 1 }] });
const SEED_DAYS = { [TODAY]: { date: TODAY, entries: [ent('e1', 'Oatmeal', 300, 0), ent('e2', 'Chicken rice', 650, 1), ent('e3', 'Apple', 95, 2)] } };
const SAVED = [{ id: 'm1', title: 'My shake', type: 'drink', items: [{ name: 'My shake', portion: '11 oz', kind: 'drink', dtype: 'shake', ml: 325, kcal: 160, protein: 30 }] },
  { id: 'm2', title: 'Toast', type: 'meal', items: [{ name: 'Toast', portion: '1 slice', kind: 'food', kcal: 80 }] }];

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    if (at < 0) throw new Error('could not find the end of the app script');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, render, saveDay, saveKV, saveSettings, addEntry, idbPut, idbDel });\n' + src.slice(at);

    const newPage = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', acceptDownloads: true });
      await ctx.addInitScript(INJECT);
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
      return { ctx, page, errors };
    };
    // the test reads and writes the database with get/getAll/put only, so the openCursor fault never hits it
    const dump = page => page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const db = r.result, out = { days: {}, kv: {} }, t = db.transaction(['days', 'kv']);
        const dk = t.objectStore('days').getAllKeys(), dv = t.objectStore('days').getAll();
        const kk = t.objectStore('kv').getAllKeys(), kv = t.objectStore('kv').getAll();
        t.oncomplete = () => { dk.result.forEach((k, i) => { out.days[k] = dv.result[i]; }); kk.result.forEach((k, i) => { out.kv[k] = kv.result[i]; }); db.close(); res(out); };
      };
    }));
    const seed = (page, days, kv) => page.evaluate(([days, kv]) => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const db = r.result, t = db.transaction(['days', 'kv'], 'readwrite');
        for (const [k, v] of Object.entries(days)) t.objectStore('days').put(v, k);
        for (const [k, v] of Object.entries(kv)) t.objectStore('kv').put(v, k);
        t.oncomplete = () => { db.close(); res(); };
      };
    }), [days, kv]);
    const ids = out => Object.values(out.days).flatMap(d => d.entries.map(e => e.id)).sort();
    const savedIds = out => (out.kv.saved || []).map(m => m.id).sort();
    const opened = page => page.waitForSelector('#describe, #readOnly, #fallback', { timeout: 8000 }).then(() => true, () => false);
    const fail = (page, mode) => page.evaluate(m => localStorage.setItem('__fail', m), mode);
    const toastText = page => page.evaluate(() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; });
    const noSide = async (page, label) => ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll: ${label}`);

    // ------------------------------------------------------------ one failed read, then a normal reopen
    for (const store of ['days', 'kv']){
      console.log(`One failed ${store} read at startup`);
      const { ctx, page, errors } = await newPage();
      await page.goto(URL0); await opened(page);
      await seed(page, SEED_DAYS, { saved: SAVED, settings: { kcal: 2500, quick: true }, meta: { settingsSaved: true, persistAsked: true, homeTipDone: true } });
      await page.reload(); await opened(page);
      const before = await dump(page);
      ok(ids(before).length === 3 && savedIds(before).length === 2, 'seeded 3 entries and 2 one-tap items');
      await fail(page, store + '-once');
      await page.reload();
      ok(await page.waitForSelector('#describe', { timeout: 8000 }).then(() => true, () => false), 'the log opens after a retry');
      ok(await page.locator('#readOnly').count() === 0, 'no read-only banner when the retry works');
      ok(await page.evaluate(() => S.days.size === 1 && S.saved.length === 2 && S.settings.kcal === 2500), 'entries, one-tap items and settings were all loaded');
      ok(!/private browsing/i.test(await toastText(page)), 'no "private browsing" toast');
      await page.click('[data-act="water"]'); await page.waitForTimeout(400);
      ok(await page.locator('[data-act="addSaved"]').count() === 2, 'both one-tap items show');
      await page.evaluate(() => localStorage.removeItem('__fail'));
      await page.reload(); await opened(page);
      const after = await dump(page);
      ok(['e1', 'e2', 'e3'].every(id => ids(after).includes(id)) && ids(after).length === 4, 'every original entry is still stored, plus the new water');
      ok(JSON.stringify(savedIds(after)) === JSON.stringify(['m1', 'm2']), 'every one-tap item is still stored');
      ok(after.kv.settings && after.kv.settings.kcal === 2500, 'settings are still stored');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    // ------------------------------------------------------------ reads keep failing: read-only, nothing written
    console.log('Reads keep failing at startup');
    {
      const { ctx, page, errors } = await newPage();
      await page.goto(URL0); await opened(page);
      await seed(page, SEED_DAYS, { saved: SAVED, meta: { homeTipDone: true } }); // no persistAsked: startup would normally write meta
      const before = await dump(page);
      await fail(page, 'days-always');
      await page.reload();
      ok(await page.waitForSelector('#readOnly', { timeout: 8000 }).then(() => true, () => false), 'a read-only banner shows');
      const msg = await page.locator('#readOnly').textContent();
      ok(/Couldn.t open your log/.test(msg) && /Close Fuel Log completely and reopen it/.test(msg), 'it says to close and reopen Fuel Log');
      ok(await page.locator('#readOnly [data-act="reload"]').count() === 1, 'it has a Reload button');
      ok(!/private browsing/i.test(msg + await toastText(page)), 'it does not blame private browsing');
      ok(await page.locator('[data-act="water"], [data-act="addSaved"], #describe').count() === 0, 'no add buttons are offered');
      await page.click('#tab-settings'); await page.waitForTimeout(200);
      ok(await page.locator('#readOnly').count() === 1, 'Settings shows the same read-only screen');
      // try every save path the page has: each must refuse, and not pretend it worked
      const tried = await page.evaluate(async () => {
        const e = { id: 'x1', t: Date.now(), type: 'water', title: 'Water', items: [{ name: 'Water', kind: 'water', ml: 250 }] };
        addEntry(S.date, e);
        const shown = (S.days.get(S.date) || { entries: [] }).entries.some(x => x.id === 'x1');
        S.days.set(S.date, { date: S.date, entries: [e] }); S.saved = [];
        const day = await saveDay(S.date); await saveKV('saved', []); saveSettings();
        const put = await idbPut('days', S.date, {}).then(() => 'stored', e => e.name), del = await idbDel('days', S.date).then(() => 'deleted', e => e.name);
        document.dispatchEvent(new Event('visibilitychange'));
        return { shown, day, put, del, toast: document.getElementById('toast').textContent };
      });
      await page.waitForTimeout(1500);
      ok(!tried.shown, 'a quick add does not pretend to work');
      ok(tried.day === false && tried.put === 'ReadOnly' && tried.del === 'ReadOnly', 'saveDay, idbPut and idbDel all refuse');
      ok(/nothing was saved/.test(tried.toast) && !/private/.test(tried.toast), 'the toast says nothing was saved');
      await page.evaluate(() => localStorage.removeItem('__fail'));
      const after = await dump(page);
      ok(JSON.stringify(after) === JSON.stringify(before), 'nothing was written to the stored log');
      await page.click('#readOnly [data-act="reload"]');
      ok(await page.waitForSelector('#describe', { timeout: 8000 }).then(() => true, () => false), 'Reload opens the log once reads work again');
      ok(JSON.stringify(ids(await dump(page))) === JSON.stringify(['e1', 'e2', 'e3']), 'the 3 original entries are all there');
      await noSide(page, 'after reload');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage();
      await page.goto(URL0); await opened(page);
      await page.evaluate(() => localStorage.setItem('__fail', 'days-always'));
      await page.reload(); await page.waitForSelector('#readOnly', { timeout: 8000 }).catch(() => {});
      await noSide(page, 'read-only screen at 390 px');
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'startup-readonly.png') });
      await ctx.close();
    }

    // ------------------------------------------------------------ restore with bad settings on a new phone
    console.log('Restoring a backup with bad settings');
    {
      const { ctx, page, errors } = await newPage();
      await page.goto(URL0); await opened(page);
      await page.click('#tab-settings'); await page.click('#pasteOpen');
      await page.fill('#pasteBox', '{"kind":"fuel-log-backup","days":[],"settings":{"bedtime":null}}');
      await page.click('#pasteRestore'); await page.waitForTimeout(400);
      await page.reload();
      ok(await page.waitForSelector('#describe', { timeout: 8000 }).then(() => true, () => false), 'the app opens after a reload');
      ok(await page.evaluate(() => S.settings.bedtime === '22:30'), 'bedtime fell back to 22:30');
      for (const tab of ['stats', 'history', 'settings', 'today']){ await page.click('#tab-' + tab); await page.waitForTimeout(100); }
      ok(await page.locator('#fallback').count() === 0, 'every tab shows normally');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    // ------------------------------------------------------------ hand-crafted bad stored settings
    console.log('Bad stored settings');
    {
      const { ctx, page, errors } = await newPage();
      await page.goto(URL0); await opened(page);
      const BAD = { kcal: 'lots', protein: -5, carbs: Infinity, fat: null, waterMl: 0, unit: 'gallons', quick: 'yes', countDrinks: 1, caffeine: true, caffeineMax: '400',
        bedtime: '25:99', cutoffHours: 99, extras: true, fiber: {}, sugar: [], sodium: 2000, weekly: true, weekStart: 9, askPhoto: null, trainV: 2,
        train: { on: true, days: [1, '3', 9, 2.5, 5], kcal: 'x', carbs: 60 }, helper: 'nope',
        remind: { meals: 'x', mealOn: true, waterOn: true, waterFrom: 9, waterTo: '19:00', waterEvery: 'often' } };
      await seed(page, SEED_DAYS, { settings: BAD, meta: { settingsSaved: true, persistAsked: true } });
      await page.reload();
      ok(await page.waitForSelector('#describe', { timeout: 8000 }).then(() => true, () => false), 'the app opens');
      const st = await page.evaluate(() => S.settings);
      ok(st.kcal === 2200 && st.protein === 150 && st.carbs === 220 && st.fat === 70 && st.waterMl > 0, 'bad targets fell back to defaults');
      ok(st.sodium === 2000 && st.caffeine === true && st.extras === true && st.weekly === true, 'good values were kept');
      ok(st.unit === 'oz' && st.quick === true && st.countDrinks === true && st.askPhoto === true, 'bad unit and booleans fell back');
      ok(st.bedtime === '22:30' && st.cutoffHours === 8 && st.caffeineMax === 400 && st.weekStart === 0, 'bad bedtime, cutoff, caffeine limit and week start fell back');
      ok(JSON.stringify(st.train) === JSON.stringify({ on: true, days: [1, 5], kcal: 300, carbs: 60 }), 'training days kept only real weekdays; bad extra fell back');
      ok(typeof st.helper === 'object' && st.helper.sex === 'male' && typeof st.remind.meals === 'object' && st.remind.meals.lunch === '12:30', 'bad nested objects fell back');
      ok(st.remind.waterFrom === '09:00' && st.remind.waterTo === '19:00' && st.remind.waterEvery === 2, 'reminder times and interval checked');
      for (const tab of ['stats', 'history', 'settings', 'today']){ await page.click('#tab-' + tab); await page.waitForTimeout(100); }
      ok(await page.locator('#fallback').count() === 0, 'every tab shows normally');
      ok(ids(await dump(page)).length === 3, 'the log is untouched');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }

    // ------------------------------------------------------------ a view that throws
    console.log('A view that throws');
    {
      const { ctx, page, errors } = await newPage();
      await page.goto(URL0); await opened(page);
      await seed(page, SEED_DAYS, { meta: { persistAsked: true, homeTipDone: true } });
      await page.reload(); await opened(page);
      await page.evaluate(() => { S.settings.caffeine = true; S.settings.bedtime = null; render(); }); // bedtime null breaks the caffeine cutoff
      ok(await page.locator('#fallback').count() === 1, 'a fallback view shows');
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'startup-fallback.png') });
      ok(/cutoff|bedtime|null|split/i.test(await page.locator('#fallback').textContent()), 'it shows the error briefly');
      await noSide(page, 'fallback view');
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#fallback [data-act="backup"]')]);
      ok(!!dl, 'its backup button saves a file');
      if (dl){ const p = await dl.path(), o = JSON.parse(fs.readFileSync(p, 'utf8')); ok(o.kind === 'fuel-log-backup' && o.days[0].entries.length === 3, 'the backup has all 3 entries'); }
      await page.click('#tab-settings'); await page.waitForTimeout(150);
      ok(await page.locator('#backupFile').count() === 1 || await page.locator('#fallback [data-act="backup"]').count() === 1, 'Settings → Backup can still be reached');
      const other = errors.filter(e => !/screen failed to show/.test(e));
      ok(!other.length, 'no other page errors' + (other.length ? ': ' + other.join(' | ') : ''));
      await ctx.close();
    }
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll startup checks passed');
  process.exit(failed ? 1 : 0);
})();
