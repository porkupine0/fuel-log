// One limits table for every number: a typed impossible amount is refused in Add food and the item editor, a plausible-but-unusual one asks
// for a second tap, label servings have an upper bound, the largest thing each screen logs survives backup → restore unchanged, the
// editor can't put an entry on Today in the future, and the target helper never suggests under 800 cal.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/limits.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 13100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
// the limits this test expects (the page's LIMITS must say the same)
const ITEM_MAX = { kcal: 150000, protein: 50000, carbs: 50000, fat: 50000, fiber: 5000, sugar: 50000, sodium: 200000, caffeine: 20000, ml: 50000 };
const NUTR = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine'];
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const dbEntries = pg => pg.evaluate(() => new Promise(res => {
  const r = indexedDB.open('fuel-log');
  r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date }))); };
    t.oncomplete = () => { db.close(); res(out); }; };
}));
const sbPayload = o => ({ v: 1, id: '00000000-0000-4000-8000-000000000601', sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name: 'Feast',
  recipeId: 'r-feast', servingsEaten: 20, recipeServings: 20, perServing: { kcal: 5000, protein: 1000, carbs: 1000, fat: 1000 }, ingredients: null, addOnProtein: 500, ...o });
const sbText = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, render, restoreText, helperCalc, helperOut, backupObject, openSheet, normItem, cleanItem, ' +
      'mergeSettings, saveSettings, findEntry, actTable, LIM: typeof LIMITS === "undefined" ? null : LIMITS, ' +
      'SETN: typeof SET_NUM === "undefined" ? null : SET_NUM, NMAX: typeof NUM_MAX === "undefined" ? null : NUM_MAX });\n' + src.slice(at);
    const errors = [];
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      if (opts.at) await pg.clock.setFixedTime(opts.at);
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      return { ctx, pg };
    };
    const sheetOpen = pg => pg.isVisible('#sheet-panel');
    const errText = async pg => (await pg.$('#sheet-panel .err')) ? (await pg.textContent('#sheet-panel .err')).trim() : '';
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const backup = entries => JSON.stringify({ kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries }] });
    // a tap that may need a second (or third) tap; true when the sheet closed, i.e. it was logged
    const tapUntilDone = async (pg, sel, n = 3) => { for (let i = 0; i < n; i++){ if (!(await sheetOpen(pg))) return true; await pg.click(sel); await pg.waitForTimeout(150); }
      return !(await sheetOpen(pg)); };
    const closeSheet = async pg => { if (await sheetOpen(pg)){ await pg.click('#sh-close'); await pg.waitForTimeout(150); } };
    const extrasOn = pg => pg.evaluate(() => { S.settings.extras = true; S.settings.caffeine = true; S.settings.train.on = true; saveSettings(); render(); });
    const addFood = async (pg, name, vals, drinkAmt) => {
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      await pg.fill('#mn-name', name);
      for (const [k, v] of Object.entries(vals)) await pg.fill('#mn-' + k, String(v));
      if (drinkAmt != null){ await pg.check('#mn-drink'); await pg.waitForSelector('#mn-amt'); await pg.fill('#mn-amt', drinkAmt); }
      const done = await tapUntilDone(pg, '#mn-add');
      const err = done ? '' : await errText(pg);
      await closeSheet(pg);
      return { done, err };
    };

    await section('the page has one limits table, and restore caps come from it', async () => {
      const { ctx, pg } = await open();
      const r = await pg.evaluate(() => ({ L: LIM, N: NMAX, SN: SETN }));
      ok(!!r.L, 'LIMITS exists');
      if (r.L){
        ok(Object.entries(ITEM_MAX).every(([k, v]) => r.L.item[k].max === v && r.N[k] === v), 'NUM_MAX is LIMITS.item max: ' + JSON.stringify(r.N));
        ok(Object.values(r.L.item).every(x => x.warn > 0 && x.warn < x.max), 'every item number has a warn below its max');
        const sb = r.L.sb, sbMax = { kcal: (sb.kcal + sb.addOn * 4) * sb.servings, protein: (sb.grams + sb.addOn) * sb.servings, carbs: sb.grams * sb.servings };
        ok(sbMax.kcal === 140000 && sbMax.kcal <= r.L.item.kcal.max && sbMax.protein <= r.L.item.protein.max && sbMax.carbs <= r.L.item.carbs.max,
          'a 20-serving Supper Board meal with its add-on (140,000 cal, 30,000 g protein) fits under the item max: ' + JSON.stringify(sbMax));
        ok(r.L.servings.max <= r.L.mult.max && 2 <= r.L.mult.max && 4 <= r.L.mult.max, 'label servings, the editor (2×) and the coach (4×) stay under the multiplier cap');
        ok(r.L.drinkMl.max <= r.L.item.ml.max, 'a typed drink or water fits under the item ml max');
        const T = r.L.target;
        ok(Object.entries(T).every(([k, x]) => x.keep[0] <= (x.min || 0) && x.max <= x.keep[1]), 'every target saves inside the range restore keeps');
        ok(['kcal', 'protein', 'carbs', 'fat', 'waterMl', 'fiber', 'sugar', 'sodium', 'caffeineMax', 'cutoffHours'].every(k => same(r.SN[k], T[k].keep)),
          'SET_NUM is built from LIMITS.target');
      }
      await ctx.close();
    });

    await section('Add food: 10,000,000 cal is refused; 6,000 cal asks for a second tap and logs on the second', async () => {
      const { ctx, pg } = await open();
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      await pg.fill('#mn-name', 'Typo'); await pg.fill('#mn-kcal', '10000000');
      await pg.click('#mn-add'); await pg.waitForTimeout(150);
      let err = await errText(pg);
      ok(/can't be right/.test(err) && /150,000 cal/.test(err), '10,000,000 cal is refused with a clear message: ' + err);
      await pg.click('#mn-add'); await pg.waitForTimeout(150);
      ok(await sheetOpen(pg) && (await dbEntries(pg)).length === 0, 'a second tap still logs nothing');
      await pg.fill('#mn-kcal', '6000'); await pg.click('#mn-add'); await pg.waitForTimeout(150);
      err = await errText(pg);
      ok(/That's a lot — 6,000 cal\? Tap Add again to log it\./.test(err), '6,000 cal asks first: ' + err);
      ok((await dbEntries(pg)).length === 0, 'and nothing is logged yet');
      await pg.click('#mn-add'); await pg.waitForTimeout(300);
      const e = await dbEntries(pg);
      ok(!(await sheetOpen(pg)) && e.length === 1 && e[0].items[0].kcal === 6000, 'the second tap logs 6,000 cal');
      const r = await addFood(pg, 'Bulk', { kcal: 500, protein: '700' });
      ok(r.done, '700 g protein logs after a second tap');
      const r2 = await addFood(pg, 'Ordinary', { kcal: 450, protein: 30 });
      ok(r2.done && (await dbEntries(pg)).length === 3, 'an ordinary 450 cal meal logs on one tap');
      await ctx.close();
    });

    await section('item editor: 10,000,000 cal is refused; 6,000 cal asks for a second tap', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(b => restoreText(b), backup([{ id: 'ed1', t: Date.now() - 60000, type: 'meal', meal: 'lunch', title: 'Oats',
        items: [{ name: 'Oats', portion: '1 cup', kind: 'food', kcal: 150, protein: 5, carbs: 27, fat: 3, mult: 1 }] }]));
      await pg.waitForTimeout(300);
      await pg.click('#e-ed1'); await pg.waitForSelector('#saveEdit'); await pg.click('#ed-0'); await pg.waitForSelector('#f-0-kcal');
      await pg.fill('#f-0-kcal', '10000000'); await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      const ferr = (await pg.$('#sheet-panel .ferr')) ? await pg.textContent('#sheet-panel .ferr') : '';
      ok(await sheetOpen(pg) && /can't be right/.test(ferr), 'saving 10,000,000 cal is refused, the box says why: ' + ferr);
      await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      ok((await dbEntries(pg))[0].items[0].kcal === 150, 'and the entry keeps 150 cal, even on a second tap');
      await pg.fill('#f-0-kcal', '6000'); await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      const big = (await pg.$('#ed-big')) ? await pg.textContent('#ed-big') : '';
      ok(await sheetOpen(pg) && /That's a lot — 6,000 cal\? Tap Save again/.test(big), '6,000 cal asks first: ' + big);
      ok((await dbEntries(pg))[0].items[0].kcal === 150, 'nothing is saved yet');
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await dbEntries(pg))[0].items[0].kcal === 6000, 'the second tap saves 6,000 cal');
      await pg.click('#e-ed1'); await pg.waitForSelector('#saveEdit'); await pg.fill('#ed-title', 'Big oats'); await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await dbEntries(pg))[0].title === 'Big oats', 'renaming an entry whose numbers were not touched saves on one tap');
      await ctx.close();
    });

    await section('label servings: above the limit is refused, a lot asks first', async () => {
      const { ctx, pg } = await open();
      const label = () => pg.evaluate(t => openSheet({ kind: 'label', date: t, t: Date.now(), name: 'Bar', serving: '1 bar', perContainer: 0, note: '',
        item: { name: 'Bar', portion: '1 bar', kind: 'food', ml: 0, kcal: 200, protein: 10, carbs: 20, fat: 5, mult: 1 }, servings: 1, custom: '', meal: 'snack', caption: '' }), TODAY);
      await label(); await pg.waitForSelector('#lb-custom');
      await pg.fill('#lb-custom', '5000'); await pg.click('#saveLabel'); await pg.waitForTimeout(150);
      let err = await errText(pg);
      ok(/at most 100/.test(err), '5,000 servings is refused: ' + err);
      await pg.click('#saveLabel'); await pg.waitForTimeout(150);
      ok(await sheetOpen(pg) && (await dbEntries(pg)).length === 0, 'and a second tap logs nothing');
      await pg.fill('#lb-custom', '101'); await pg.click('#saveLabel'); await pg.click('#saveLabel'); await pg.waitForTimeout(150);
      ok(await sheetOpen(pg) && (await dbEntries(pg)).length === 0, '101 servings is refused too');
      await pg.fill('#lb-custom', '30'); await pg.click('#saveLabel'); await pg.waitForTimeout(150);
      err = await errText(pg);
      ok(/That's a lot — 30 servings\? Tap Add again/.test(err), '30 servings asks first: ' + err);
      await pg.click('#saveLabel'); await pg.waitForTimeout(300);
      const e = await dbEntries(pg);
      ok(e.length === 1 && e[0].items[0].mult === 30, 'and logs 30 on the second tap');
      await ctx.close();
    });

    await section('property: the largest thing every screen accepts survives backup → restore (and reload) unchanged', async () => {
      const { ctx, pg } = await open();
      await extrasOn(pg);
      const over = Object.fromEntries(NUTR.map(k => [k, ITEM_MAX[k] + 1])), max = Object.fromEntries(NUTR.map(k => [k, ITEM_MAX[k]]));
      // Add food
      let r = await addFood(pg, 'Over', over);
      ok(!r.done, 'Add food refuses one past every item max: ' + r.err);
      r = await addFood(pg, 'Max food', max);
      ok(r.done, 'Add food accepts every item max (after a second tap)');
      r = await addFood(pg, 'Over drink', { kcal: 1 }, '50 L');
      ok(!r.done, 'a 50 L drink is refused: ' + r.err);
      r = await addFood(pg, 'Max drink', { kcal: 1 }, '5 L');
      ok(r.done, 'a 5 L drink is accepted');
      // water Other
      for (const amt of ['50 L', '5 L']){
        await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', amt); await pg.click('#wo-add'); await pg.waitForTimeout(150);
        ok(amt === '5 L' ? !(await sheetOpen(pg)) : await sheetOpen(pg), `water ${amt} is ${amt === '5 L' ? 'logged' : 'refused'}`); await closeSheet(pg);
      }
      // the item editor, on a drink so the volume box shows too
      await pg.evaluate(b => restoreText(b), backup([{ id: 'edmax', t: Date.now() - 60000, type: 'drink', title: 'Jug',
        items: [{ name: 'Jug', portion: '1 jug', kind: 'drink', dtype: 'other', ml: 500, kcal: 10, protein: 0, carbs: 2, fat: 0, mult: 1 }] }]));
      await pg.waitForTimeout(300);
      const edit = async (vals, chip = '#m-0-5') => {
        await pg.click('#e-edmax'); await pg.waitForSelector('#saveEdit'); await pg.click(chip); await pg.click('#ed-0'); await pg.waitForSelector('#f-0-kcal');
        for (const [k, v] of Object.entries(vals)) await pg.fill(`#f-0-${k}`, String(v));
        const done = await tapUntilDone(pg, '#saveEdit'); await closeSheet(pg); return done;
      };
      ok(!(await edit({ ...over, ml: ITEM_MAX.ml + 1 })), 'the editor refuses one past every item max');
      ok(!(await edit({ ...max, ml: ITEM_MAX.ml })), 'the editor refuses every item max at 2× (it would log twice the max)');
      ok(await edit({ ...max, ml: ITEM_MAX.ml }, '#m-0-3'), 'the editor saves every item max at 1× (after a second tap)');
      // label
      await pg.evaluate(t => openSheet({ kind: 'label', date: t, t: Date.now() - 30000, name: 'Max bar', serving: '1 bar', perContainer: 0, note: '',
        item: { name: 'Max bar', portion: '1 bar', kind: 'food', ml: 0, kcal: 150000, protein: 50000, carbs: 50000, fat: 50000, fiber: 5000, sugar: 50000, sodium: 200000,
          caffeine: 20000, mult: 1 }, servings: 1, custom: '', meal: 'snack', caption: '' }), TODAY);
      await pg.waitForSelector('#lb-custom');
      await pg.fill('#lb-custom', '1000'); ok(!(await tapUntilDone(pg, '#saveLabel')), 'a label refuses 1,000 servings');
      await pg.fill('#lb-custom', '100'); ok(!(await tapUntilDone(pg, '#saveLabel')), 'a label refuses 100 servings of every item max (it would log 100× the max)');
      await pg.fill('#lb-custom', '1'); ok(await tapUntilDone(pg, '#saveLabel'), 'a label accepts 1 serving of every item max (after a second tap)');
      // a Claude read is held to the same caps before it is shown
      const c = await pg.evaluate(() => { const c = cleanItem({ name: 'x', kind: 'drink', drink_type: 'beer', alcohol: true, ml: 1e9, std_drinks: 1e9, caffeine_mg: 1e9,
        kcal: 1e9, protein: 1e9, carbs: 1e9, fat: 1e9, fiber: 1e9, sugar: 1e9, sodium_mg: 1e9 }, true); return { c, n: normItem(c) }; });
      ok(same(c.c, c.n), "Claude's biggest possible read is unchanged by restore's check: " + JSON.stringify(c.c));
      // Supper Board: 20 servings of the biggest per-serving numbers, add-on on
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(sbPayload({}))); await pg.click('#sb-read');
      await pg.waitForSelector('#sb-name'); await pg.check('#sb-addon'); await pg.click('#sb-add'); await pg.waitForTimeout(200);
      ok(/That's a lot — 140,000 cal\?/.test(await errText(pg)), 'it asks once first: ' + await errText(pg));
      await pg.click('#sb-add'); await pg.waitForTimeout(300); await closeSheet(pg);
      const sb = (await dbEntries(pg)).find(e => e.title === 'Feast');
      ok(sb && sb.items[0].kcal === 140000 && sb.items[0].protein === 30000, 'Supper Board logs 140,000 cal and 30,000 g protein: ' + (sb && sb.items[0].kcal));
      // Settings
      await pg.evaluate(() => { S.settings.unit = 'ml'; saveSettings(); S.tab = 'settings'; render(); });
      await pg.waitForSelector('#t-kcal');
      const targets = async v => { for (const [id, x] of Object.entries(v)) await pg.fill(id, String(x)); await pg.click('#saveTargets'); await pg.waitForTimeout(150);
        return pg.evaluate(() => ({ kcal: S.settings.kcal, protein: S.settings.protein, carbs: S.settings.carbs, fat: S.settings.fat, waterMl: S.settings.waterMl })); };
      let t = await targets({ '#t-kcal': 8000, '#t-protein': 500, '#t-carbs': 1000, '#t-fat': 400, '#t-water': '25 L' });
      ok(t.waterMl !== 25000, 'a 25 L water goal is refused: ' + t.waterMl);
      t = await targets({ '#t-water': '20 L' });
      ok(same(t, { kcal: 8000, protein: 500, carbs: 1000, fat: 400, waterMl: 20000 }), 'the biggest targets save: ' + JSON.stringify(t));
      const field = async (ids, btn) => { for (const [id, x] of Object.entries(ids)) await pg.fill(id, String(x)); await pg.click(btn); await pg.waitForTimeout(150); };
      await field({ '#x-fiber': 2000, '#x-sugar': 2000, '#x-sodium': 50000 }, '#saveExtras');
      ok(await pg.evaluate(() => S.settings.fiber) !== 2000, 'a 2,000 g fiber goal is refused');
      await field({ '#x-fiber': 1000 }, '#saveExtras');
      await field({ '#c-max': 9000, '#c-hours': 16 }, '#saveCaffeine');
      ok(await pg.evaluate(() => S.settings.caffeineMax) !== 9000, 'a 9,000 mg caffeine limit is refused');
      await field({ '#c-max': 5000 }, '#saveCaffeine');
      await field({ '#tr-kcal': 9000, '#tr-carbs': 1000 }, '#saveTrain');
      ok(await pg.evaluate(() => S.settings.train.kcal) !== 9000, 'a 9,000 cal workout extra is refused');
      await field({ '#tr-kcal': 5000 }, '#saveTrain');
      const st = await pg.evaluate(() => S.settings);
      ok(st.fiber === 1000 && st.sugar === 2000 && st.sodium === 50000 && st.caffeineMax === 5000 && st.cutoffHours === 16 && st.train.kcal === 5000 && st.train.carbs === 1000,
        'the biggest extras, caffeine and workout numbers save: ' + JSON.stringify([st.fiber, st.sugar, st.sodium, st.caffeineMax, st.cutoffHours, st.train.kcal, st.train.carbs]));
      // backup → restore into a new phone, and a reload of this one
      const A = await pg.evaluate(() => ({ b: JSON.stringify(backupObject(false)), days: [...S.days.values()].flatMap(d => d.entries), settings: S.settings,
        normed: [...S.days.values()].flatMap(d => d.entries).map(e => e.items.map(normItem)) }));
      ok(A.days.length === 6, `${A.days.length} entries were logged across the screens (Add food, drink, water, editor, label, Supper Board)`);
      ok(A.days.every((e, i) => same(e.items, A.normed[i])), "every item the screens saved already passes restore's check unchanged");
      ok(same(A.settings, await pg.evaluate(s => mergeSettings(s), A.settings)), "the saved settings pass restore's check unchanged");
      await pg.reload(); await pg.waitForSelector('#describe'); await pg.waitForTimeout(400);
      const R1 = await pg.evaluate(() => ({ days: [...S.days.values()].flatMap(d => d.entries), settings: S.settings }));
      ok(same(R1.days, A.days) && same(R1.settings, A.settings), 'a reload changes nothing');
      const B = await open();
      await B.pg.evaluate(b => restoreText(b), A.b); await B.pg.waitForTimeout(500);
      const R2 = await B.pg.evaluate(() => ({ days: [...S.days.values()].flatMap(d => d.entries), settings: S.settings }));
      const byId = l => Object.fromEntries(l.map(e => [e.id, e]));
      const diff = A.days.filter(e => !same(e, byId(R2.days)[e.id])).map(e => e.title);
      ok(R2.days.length === A.days.length && !diff.length, 'every entry restores deep-equal' + (diff.length ? ': changed ' + diff.join(', ') : ''));
      ok(same(R2.settings, A.settings), 'the settings restore deep-equal');
      await B.ctx.close();
      await ctx.close();
    });

    await section("#7 the item editor can't put an entry on Today in the future", async () => {
      const n = new Date(), at = new Date(n.getFullYear(), n.getMonth(), n.getDate(), 15, 0).getTime(), day = TODAY;
      const { ctx, pg } = await open({ at });
      await pg.evaluate(b => restoreText(b), backup([{ id: 'ft1', t: at - 3600000, type: 'meal', meal: 'snack', title: 'Apple',
        items: [{ name: 'Apple', portion: '1', kind: 'food', kcal: 95, protein: 0, carbs: 25, fat: 0, mult: 1 }] }]));
      await pg.waitForTimeout(300);
      await pg.click('#e-ft1'); await pg.waitForSelector('#ed-time');
      await pg.fill('#ed-time', '23:59'); await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      const e = (await dbEntries(pg)).find(x => x.id === 'ft1');
      ok(e && e.day === day && e.t <= at, 'at 3 PM, typing 11:59 PM keeps the entry at or before now: ' + (e && new Date(e.t).toTimeString().slice(0, 5)));
      await pg.click('#e-ft1'); await pg.waitForSelector('#ed-time'); await pg.fill('#ed-time', '09:30'); await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      const e2 = (await dbEntries(pg)).find(x => x.id === 'ft1');
      ok(e2 && new Date(e2.t).getHours() === 9 && new Date(e2.t).getMinutes() === 30, 'an earlier time is kept as typed');
      await ctx.close();
    });

    await section('the target helper never suggests under 800 cal, and warns under 1,200', async () => {
      const { ctx, pg } = await open();
      const r = await pg.evaluate(() => {
        const out = [], acts = actTable().map(a => a[0]);
        for (const sex of ['male', 'female']) for (const age of [14, 30, 60, 90, 120]) for (const lb of [56, 80, 120, 200, 400, 700])
          for (const ft of [3, 5, 6, 8]) for (const goal of ['cut', 'maintain', 'build']) for (const activity of acts){
            const c = helperCalc({ sex, age, hUnit: 'ft', ft, inch: 6, cm: '', wUnit: 'lb', weight: lb, goal, activity });
            if (c.ok) out.push([c.kcal, c.protein, c.carbs, c.fat]);
          }
        return out;
      });
      ok(r.length > 500 && r.every(x => x[0] >= 800), `no suggestion under 800 cal in ${r.length} cases (lowest ${Math.min(...r.map(x => x[0]))})`);
      ok(r.every(x => x[0] <= 8000 && x[1] <= 500 && x[2] <= 1000 && x[3] <= 400), 'and none above what Save targets accepts');
      await pg.evaluate(() => { Object.assign(S.settings.helper, { sex: 'female', age: '90', hUnit: 'ft', ft: '4', inch: '0', wUnit: 'lb', weight: '60', goal: 'cut', activity: 'sedentary' });
        S.helperOpen = true; S.tab = 'settings'; render(); });
      await pg.waitForSelector('#helperOut');
      const low = (await pg.$('#helperLow')) ? (await pg.textContent('#helperLow')).replace(/\s+/g, ' ') : '';
      ok(/800/.test(low) && /1,200/.test(low), 'a tiny, old, cutting person is told about the floor and that under 1,200 is very low: ' + low);
      await pg.click('#useHelper'); await pg.waitForTimeout(200);
      ok(await pg.evaluate(() => S.settings.kcal) >= 800, 'Use these targets saves at least 800 cal');
      await pg.evaluate(() => { Object.assign(S.settings.helper, { sex: 'male', age: '35', ft: '5', inch: '10', weight: '185', goal: 'maintain', activity: 'moderate' }); render(); });
      ok(!(await pg.$('#helperLow')), 'an ordinary person sees no warning');
      await ctx.close();
    });

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll limits checks passed');
  process.exit(failed ? 1 : 0);
})();
