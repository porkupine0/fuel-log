// Regression tests for restore hardening: a malformed one-tap meal or remembered food, whether restored
// or already on the phone, can't break Today or Settings; an entry moved to another day isn't duplicated by restoring the same backup
// again; restored numbers are clamped (no negative day totals). Claude is mocked (nothing leaves the test).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/hardening.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 13100 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const d0 = new Date(), TODAY = key(d0);
const ago = n => { const d = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - n, 12); return { k: key(d), t: d.getTime() }; };
const item = (name, kcal) => ({ name, portion: '1 cup', kind: 'food', kcal, protein: 1, carbs: 1, fat: 1 });
const GOOD = { id: 'g1', title: 'Good oats', type: 'meal', desc: '', exact: false, items: [item('oats', 300)], extraField: 'kept' };

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++){ try { if ((await fetch(URL0)).ok) break; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, render, restoreText, saveKV, saveDay, dayTotals, sumItems, findEntry });\n' + src.slice(at);
    const newPage = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await page.route('https://api.anthropic.com/**', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
      await page.goto(URL0); await page.waitForSelector('#describe');
      return { ctx, page, errors };
    };
    const settle = page => page.waitForTimeout(300);
    const reload = async page => { await page.reload(); await page.waitForSelector('#describe', { timeout: 8000 }).catch(() => ok(false, 'Today opens after a reload')); await settle(page); };
    // every tab renders, and Settings shows its one-tap meals and remembered foods
    const allViews = async (page, errors, label) => { try {
      ok(await page.locator('#sv-g1').count() === 1, `${label}: the good one-tap meal shows on Today`);
      for (const t of ['stats', 'history', 'settings']){ await page.click('#tab-' + t); await settle(page); }
      ok(await page.locator('#ds-g1').count() === 1, `${label}: Settings lists the good one-tap meal`);
      ok(await page.locator('#ds-x1').count() === 1, `${label}: Settings lists the bad one-tap meal, so it can be removed`);
      await page.click('#tab-today'); await settle(page);
      ok(await page.locator('#describe').isVisible(), `${label}: Today still works`);
      ok(!errors.length, `${label}: no script errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    } catch (e){ ok(false, `${label}: ${String(e.message).split('\n')[0]}`); } };
    const BAD_SAVED = [{ id: 'x1', title: 'Bad', items: 5 }, GOOD, 7, null, { id: 'x2', title: { a: 1 }, items: [null, 3, item('pear', 'abc')] }];
    const BAD_FOODS = { 'a': 5, 'b': { name: 'Bread', kcal: 'x', protein: -4, portion: 2 }, 'c': [1, 2], 'd': null, 'oats': { name: 'Oats', kcal: 150, portion: '1 cup' } };

    // ------------------------------------------------------------ #2 a bad list already on the phone repairs itself on load
    try {
      const { ctx, page, errors } = await newPage();
      await page.evaluate(([s, f]) => Promise.all([saveKV('saved', s), saveKV('foods', f)]), [BAD_SAVED, BAD_FOODS]);
      await reload(page);
      await allViews(page, errors, 'bad saved/foods on the phone');
      const st = await page.evaluate(() => ({ saved: S.saved, foods: S.foods }));
      ok(st.saved.every(m => m && typeof m.id === 'string' && typeof m.title === 'string' && Array.isArray(m.items)), 'loaded one-tap meals all have string id, title and an items list');
      ok(st.saved.some(m => m.id === 'g1' && m.extraField === 'kept' && m.items[0].kcal === 300), 'the good one-tap meal is kept exactly, unknown field too');
      const x2 = st.saved.find(m => m && m.id === 'x2');
      ok(x2 && x2.items.length === 1 && x2.items[0].kcal === 0, 'bad items inside a one-tap meal are dropped or zeroed');
      ok(st.foods.oats && st.foods.oats.kcal === 150 && st.foods.b && st.foods.b.kcal === 0 && st.foods.b.protein === 0 && st.foods.b.portion === '2',
        'remembered foods: good kept, bad numbers fixed');
      ok(!('a' in st.foods) && !('c' in st.foods) && !('d' in st.foods), 'remembered foods that are not objects are dropped');
      ok(await page.evaluate(() => sumItems(5).kcal === 0 && sumItems(null).kcal === 0 && sumItems([null, 3]).kcal === 0), 'sumItems takes a non-array or junk items');
      // the bad meal can be removed in the app
      await page.click('#tab-settings'); await settle(page);
      await page.click('#ds-x1', { timeout: 3000 }).catch(() => {}); await settle(page); await page.click('#ds-x1', { timeout: 3000 }).catch(() => {}); await settle(page);
      ok(await page.evaluate(() => !S.saved.some(m => m.id === 'x1')), 'the bad one-tap meal can be removed in Settings');
      // the repaired list was saved, so a reload still works
      await reload(page);
      ok(await page.evaluate(() => S.saved.some(m => m.id === 'g1') && !S.saved.some(m => m.id === 'x1')), 'repair persisted across a reload');
      ok(!errors.length, 'no script errors after removing it');
      await ctx.close();
    } catch (e){ ok(false, String(e && e.message).split('\n')[0]); }

    // ------------------------------------------------------------ #2 restoring a bad list from a backup
    try {
      const { ctx, page, errors } = await newPage();
      const bk = { kind: 'fuel-log-backup', version: 1, days: [], saved: BAD_SAVED, foods: BAD_FOODS };
      await page.evaluate(t => restoreText(t), JSON.stringify(bk)); await settle(page);
      await reload(page);
      await allViews(page, errors, 'bad saved/foods restored');
      ok(await page.evaluate(() => typeof S.foods.b.name === 'string' && !('a' in S.foods)), 'restored foods were checked');
      // restoring again adds nothing new
      const n = await page.evaluate(() => S.saved.length);
      await page.evaluate(t => restoreText(t), JSON.stringify(bk)); await settle(page);
      ok(await page.evaluate(() => S.saved.length) === n, 'restoring the same one-tap meals again adds no copies');
      await ctx.close();
    } catch (e){ ok(false, String(e && e.message).split('\n')[0]); }

    // ------------------------------------------------------------ #4 an entry moved to another day isn't duplicated by re-restoring
    try {
      const { ctx, page } = await newPage();
      const y = ago(1), y2 = ago(2);
      const bk = { kind: 'fuel-log-backup', version: 1, days: [{ date: y.k, entries: [{ id: 'mv1', t: y.t, type: 'meal', meal: 'lunch', title: 'Moved soup',
        items: [item('soup', 200)] }] }] };
      await page.evaluate(t => restoreText(t), JSON.stringify(bk)); await settle(page);
      await page.evaluate(([a, b, t]) => { const da = S.days.get(a), e = da.entries.find(x => x.id === 'mv1');
        da.entries = da.entries.filter(x => x !== e); e.t = t; if (!S.days.has(b)) S.days.set(b, { date: b, entries: [] });
        S.days.get(b).entries.push(e); saveDay(a); saveDay(b); }, [y.k, y2.k, y2.t]);
      await page.evaluate(t => restoreText(t), JSON.stringify(bk)); await settle(page);
      const copies = await page.evaluate(() => [...S.days.values()].flatMap(d => d.entries).filter(e => e.id === 'mv1').map(e => e.t));
      ok(copies.length === 1, `exactly 1 copy after re-restoring a moved entry (got ${copies.length})`);
      ok(copies[0] === y2.t, 'the copy is the moved one');
      await reload(page);
      ok(await page.evaluate(() => [...S.days.values()].flatMap(d => d.entries).filter(e => e.id === 'mv1').length) === 1, 'still 1 copy after a reload');
      await ctx.close();
    } catch (e){ ok(false, String(e && e.message).split('\n')[0]); }

    // ------------------------------------------------------------ restore never changes an entry the app itself could have made
    try {
      const { ctx, page } = await newPage();
      const noon = ago(0).t;
      const cookies = { name: 'Cookies', portion: '1 cookie', kind: 'food', kcal: 70, protein: 1, carbs: 9, fat: 3.5, mult: 12, exact: true };
      const chili = { name: 'Chili', portion: '20 servings (recipe makes 20)', kind: 'food', kcal: 140000, protein: 30000, carbs: 20000, fat: 20000 };
      const bk = { kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries: [
        { id: 'rt1', t: noon, type: 'meal', meal: 'lunch', title: 'Cookies', items: [cookies] },
        { id: 'rt2', t: noon + 1000, type: 'meal', meal: 'dinner', title: 'Chili', items: [chili] }] }] };
      await page.evaluate(t => restoreText(t), JSON.stringify(bk)); await settle(page);
      const r = await page.evaluate(() => [findEntry('rt1').e.items[0], findEntry('rt2').e.items[0]]);
      ok(JSON.stringify(r[0]) === JSON.stringify(cookies), 'a label entry at 12 servings comes back exactly as it was');
      ok(JSON.stringify(r[1]) === JSON.stringify(chili), 'a 20-serving Supper Board meal (140,000 cal) comes back exactly as it was');
      await ctx.close();
    } catch (e){ ok(false, String(e && e.message).split('\n')[0]); }

    // ------------------------------------------------------------ #12 restored numbers are clamped
    try {
      const { ctx, page } = await newPage();
      const noon = ago(0).t;
      const bk = { kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries: [
        { id: 'neg1', t: noon, type: 'meal', meal: 'lunch', title: 'Negative', items: [item('bad', -500), item('rice', 100)] },
        { id: 'big1', t: noon + 1000, type: 'drink', title: 'Huge', items: [{ name: 'beer', kind: 'drink', alcohol: true, kcal: 1e15, ml: -300,
          std: -2, caffeine: 1e9, mult: 1e6, extra: 'x' }] }] }] };
      await page.evaluate(t => restoreText(t), JSON.stringify(bk)); await settle(page);
      const r = await page.evaluate(() => ({ neg: findEntry('neg1').e.items.map(i => i.kcal), big: findEntry('big1').e.items[0] }));
      ok(r.neg[0] === 0 && r.neg[1] === 100, `kcal -500 restored as 0 (got ${r.neg})`);
      ok(r.big.ml === 0 && r.big.std === 0, 'negative ml and standard drinks restored as 0');
      ok(r.big.kcal > 0 && r.big.kcal <= 150000 && r.big.caffeine <= 20000 && r.big.mult <= 1000, 'huge numbers are capped');
      ok(r.big.extra === 'x' && r.big.alcohol === true, 'unknown and other fields are kept');
      const t = await page.evaluate(() => dayTotals(S.date));
      ok(t.kcal >= 100 && Number.isFinite(t.kcal), `the day total is not negative (got ${t.kcal})`);
      ok(await page.evaluate(() => sumItems([{ name: 'n', kcal: -500 }, { name: 'r', kcal: 100 }]).kcal) === 100, 'a negative number never subtracts from a total');
      const kc = await page.evaluate(() => { const el = document.querySelector('.entry .ekcal'); return el ? el.textContent : ''; });
      ok(!/^-/.test(kc), 'no negative calories shown on Today');
      await ctx.close();
    } catch (e){ ok(false, String(e && e.message).split('\n')[0]); }
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
