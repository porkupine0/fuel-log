// Restored entries with a numeric id still open and delete, per-item number caps match the README, water "Other" in oz
// questions a tiny unit-less amount and takes gal/qt/pt, dead code is gone, the target helper's protein uses a reference weight, the item
// editor says its number boxes are per 1× and shows what is logged, and a Supper Board entry's portion text names the protein add-on.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/restore-ids-caps.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 12700 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
const noon = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 12).getTime();
const SHOTS = process.env.FUELLOG_SHOTS || '';

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = (o) => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 5, carbs: 10, fat: 2, fiber: 1, sugar: 1, sodium_mg: 50, ...o });
const MEAL = { title: 'Rice bowl', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Rice', portion: '1 cup', kcal: 300, protein: 8, carbs: 60, fat: 2 })] };
const sbPayload = o => ({ v: 1, id: '00000000-0000-4000-8000-000000000051', sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name: 'Chili', recipeId: 'r-chili',
  servingsEaten: 0.5, recipeServings: 8, perServing: { kcal: 460, protein: 30, carbs: 40, fat: 20 }, ingredients: ['beans'], addOnProtein: 14, ...o });
const sbText = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;
const dbEntries = pg => pg.evaluate(() => new Promise(res => {
  const r = indexedDB.open('fuel-log');
  r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date }))); };
    t.oncomplete = () => { db.close(); res(out); }; };
}));

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const hooked = hook('Object.assign(window, { S, render, restoreText, helperCalc, amountIn, tinyMl, findEntry, saveSettings, normItem });\n');
    const errors = [];
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await ctx.route('https://api.anthropic.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(MEAL) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      if (opts.key){ await pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
        t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; })); await pg.reload(); await pg.waitForSelector('#describe'); }
      if (opts.root) await pg.addStyleTag({ content: `html{font-size:${opts.root}!important}` });
      return { ctx, pg };
    };
    const gone = pg => pg.waitForSelector('#sheet', { state: 'hidden' });
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const backup = entries => JSON.stringify({ kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries }] });
    const ent = o => ({ t: noon, type: 'meal', meal: 'lunch', title: 'Oats', items: [{ name: 'Oats', portion: '1 cup', kind: 'food', kcal: 150, protein: 5, carbs: 27, fat: 3 }], ...o });

    await section('#3 an entry restored with a numeric id opens, edits and deletes', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(t => restoreText(t), backup([ent({ id: 12345 })]));
      await pg.waitForTimeout(300);
      const r = await pg.evaluate(() => ({ id: S.days.get(S.date).entries[0].id, found: !!findEntry('12345') }));
      ok(r.id === '12345' && r.found, 'the restored id is the string "12345" and findEntry finds it: ' + JSON.stringify(r));
      await pg.click('#e-12345'); await pg.waitForSelector('#saveEdit');
      ok(true, 'tapping it opens the entry');
      await pg.fill('#ed-title', 'Oats and fruit'); await pg.click('#saveEdit'); await gone(pg); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).some(e => e.title === 'Oats and fruit'), 'an edit is saved');
      await pg.click('#e-12345'); await pg.waitForSelector('#delEntry'); await pg.click('#delEntry'); await pg.click('#delEntry'); await gone(pg); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).length === 0, 'and it can be deleted');
      await ctx.close();
    });

    await section('#3 a numeric id already stored on the phone is repaired when the app opens, and nothing else changes', async () => {
      const { ctx, pg } = await open();
      const stored = ent({ id: 777, title: 'Stored', extra: { keep: 1 }, items: [{ name: 'Rice', portion: '1 cup', kind: 'food', kcal: 1e5, protein: 5, carbs: 1, fat: 1, mult: 1 }] });
      await pg.evaluate(([date, e]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('days', 'readwrite');
        t.objectStore('days').put({ date, entries: [e] }, date); t.oncomplete = () => { r.result.close(); res(); }; }; }), [TODAY, stored]);
      await pg.reload(); await pg.waitForSelector('#describe'); await pg.waitForTimeout(400);
      const s = await pg.evaluate(() => { const e = S.days.get(S.date).entries[0]; return { id: e.id, title: e.title, extra: e.extra, kcal: e.items[0].kcal }; });
      ok(s.id === '777' && s.title === 'Stored' && s.extra && s.extra.keep === 1 && s.kcal === 1e5, 'the id is a string; title, extra fields and numbers are as stored: ' + JSON.stringify(s));
      await pg.click('#e-777'); await pg.waitForSelector('#saveEdit');
      ok(true, 'the repaired entry opens');
      const e = await dbEntries(pg);
      ok(e.length === 1 && e[0].id === '777', 'the repair is saved back (id "777")');
      await ctx.close();
    });

    await section('per-item caps sit just above what the app can log (150,000 cal, 50,000 g), and the README says the same', async () => {
      const { ctx, pg } = await open();
      const r = await pg.evaluate(() => {
        const n = normItem({ name: 'x', kcal: '1e9', protein: 5000, carbs: 1e9, fat: 999, fiber: 400, sugar: 3000, sodium: 1e9, caffeine: 1e9, ml: 1e9, std: 1e9, mult: 100 });
        const f = normItem({ name: 'y', kcal: 9999, protein: 120, carbs: 250, fat: 80, sodium: 2300, caffeine: 400, ml: 1000, std: 4, mult: 2 });
        return { n, f };
      });
      ok(r.n.kcal === 150000, 'kcal 1e9 is capped at 150,000 (got ' + r.n.kcal + ')');
      ok(r.n.protein === 5000 && r.n.carbs === 50000 && r.n.fat === 999 && r.n.sugar === 3000 && r.n.fiber === 400, 'grams are capped at 50,000, real values kept: ' + JSON.stringify([r.n.protein, r.n.carbs, r.n.fat, r.n.sugar]));
      ok(r.n.sodium === 200000 && r.n.caffeine === 20000 && r.n.ml === 50000 && r.n.std === 500 && r.n.mult === 1,
        'sodium, caffeine, ml and standard drinks are capped to sane values, and the multiplier so the item logs no more: ' +
        JSON.stringify([r.n.sodium, r.n.caffeine, r.n.ml, r.n.std, r.n.mult]));
      ok(r.f.kcal === 9999 && r.f.protein === 120 && r.f.sodium === 2300 && r.f.caffeine === 400 && r.f.ml === 1000 && r.f.std === 4 && r.f.mult === 2, 'ordinary numbers pass through untouched');
      await pg.evaluate(t => restoreText(t), backup([ent({ id: 'big', items: [{ name: 'Oops', kind: 'food', kcal: '1e9', protein: 1, carbs: 1, fat: 1 }] })]));
      await pg.waitForTimeout(300);
      ok(await pg.evaluate(() => findEntry('big').e.items[0].kcal) === 150000, 'a restored "1e9" calorie entry is 150,000 at most');
      const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
      ok(/150,000 cal/.test(readme) && /50,000 g/.test(readme), 'the README names the 150,000 cal and 50,000 g per-item caps');
      await ctx.close();
    });

    await section('#5 water Other in oz: a tiny unit-less amount is questioned, gal/qt/pt work', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(() => { S.settings.unit = 'oz'; saveSettings(); });
      const tryAmt = async v => { await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', v); await pg.click('#wo-add'); await pg.waitForTimeout(150);
        const err = await pg.$('#sheet-panel .err') ? await pg.textContent('#sheet-panel .err') : ''; const open = await pg.isVisible('#sheet-panel');
        if (open) await pg.click('#sh-close'); await pg.waitForTimeout(100); return err; };
      const water = () => dbEntries(pg).then(e => e.filter(x => x.type === 'water').map(x => x.items[0].ml));
      let err = await tryAmt('1/2');
      ok(/oz\?/.test(err) && /16 oz/.test(err) && /0\.5 L/.test(err), 'half an oz typed as "1/2" is questioned: ' + err);
      ok((await water()).length === 0, 'and nothing was logged');
      err = await tryAmt('1');
      ok(/oz\?/.test(err), '"1" (an ounce, no unit) is questioned too: ' + err);
      err = await tryAmt('1 oz');
      ok(!err && (await water()).length === 1, 'but "1 oz" typed on purpose is accepted');
      err = await tryAmt('2');
      ok(!err && (await water()).length === 2, '"2" (2 oz) is accepted');
      err = await tryAmt('½ gallon');
      ok(!err && (await water()).includes(1893), '"½ gallon" logs 1,893 ml: ' + JSON.stringify(await water()) + err);
      err = await tryAmt('1 qt'); ok(!err && (await water()).includes(946), '"1 qt" logs 946 ml');
      err = await tryAmt('2 pints'); ok(!err && (await water()).includes(946) && (await water()).length >= 5, '"2 pints" logs 946 ml');
      err = await tryAmt('2 gal'); ok(/5 liters/.test(err), '"2 gal" is over the 5 L limit: ' + err);
      const u = await pg.evaluate(() => ['1 gal', '1 gallon', '1 qt', '1 quart', '1 pt', '1 pint'].map(t => Math.round(amountIn(t, 'vol', 'oz').n)));
      ok(u.join() === '3785,3785,946,946,473,473', 'gal 3,785 ml, qt 946, pt 473: ' + u);
      const g = await pg.evaluate(() => amountIn('1 gal', 'kcal', 'oz'));
      ok(isNaN(g.n), 'a gallon is not a calorie amount');
      await pg.evaluate(() => { S.settings.unit = 'ml'; saveSettings(); });
      err = await tryAmt('0.5');
      ok(/less than a sip/.test(err) && /0\.5 L/.test(err), 'in the ml setting the old "less than a sip" message is unchanged: ' + err);
      await ctx.close();
    });

    await section('#10 dead code is gone', async () => {
      ok(!/function parseAmount\(/.test(src) && !/\bparseAmount\(/.test(src), 'parseAmount (never called) is removed');
      const ci = src.slice(src.indexOf('function cleanItem'), src.indexOf('function applyMine'));
      ok(ci && !/\bstr\(|const str\b/.test(ci), 'cleanItem has no unused str helper');
      ok(!/const UNIT_RE\b/.test(src), 'UNIT_RE, used only by parseAmount, is removed');
      ok(src.split('\n').every(l => l.length <= 200), 'every line of index.html is at most 200 characters');
    });

    await section('#11 target helper: protein follows a reference weight, and says so', async () => {
      const { ctx, pg } = await open();
      const calc = h => pg.evaluate(h => helperCalc({ sex: 'male', age: 40, ft: '5', inch: '10', cm: '', hUnit: 'ft', wUnit: 'lb', goal: 'maintain', ...h }), h);
      const heavy = await calc({ weight: '300' }), heavyCut = await calc({ weight: '300', goal: 'cut' }), light = await calc({ weight: '150' }), lightCut = await calc({ weight: '150', goal: 'cut' });
      ok(heavy.protein >= 130 && heavy.protein <= 145, '300 lb at 5\'10": 0.8 g per lb of the BMI-25 weight (~174 lb) = ~139 g, not 240 g: ' + heavy.protein);
      ok(heavyCut.protein >= 170 && heavyCut.protein <= 180, 'cutting: 1 g per lb of that weight = ~174 g, not 300 g: ' + heavyCut.protein);
      ok(light.protein === 120 && lightCut.protein === 150, 'a lighter person (150 lb at 5\'10") still gets 0.8 and 1 g per lb of their own weight: ' + [light.protein, lightCut.protein]);
      ok(heavy.kcal === (await calc({ weight: '300' })).kcal && heavy.kcal > light.kcal, 'calories still use the real weight');
      const kg = await calc({ weight: '136.1', wUnit: 'kg' });
      ok(Math.abs(kg.protein - heavy.protein) <= 2, 'the same in kg: ' + kg.protein);
      const note = async o => { await pg.evaluate(o => { Object.assign(S.settings.helper, o); S.helperOpen = true; S.tab = 'settings'; render(); }, o);
        await pg.waitForSelector('#helperOut .note'); return (await pg.textContent('#helperOut .note')).replace(/\s+/g, ' '); };
      let t = await note({ sex: 'male', age: '40', ft: '5', inch: '10', hUnit: 'ft', wUnit: 'lb', weight: '300', goal: 'maintain' });
      ok(/Protein is 0\.8 g per pound of 174 lb/.test(t) && /BMI of 25/.test(t), 'the helper says what weight protein is based on: ' + t.slice(t.indexOf('Protein is')));
      t = await note({ weight: '150' });
      ok(/Protein is 0\.8 g per pound of body weight/.test(t), 'for a lighter person it still says body weight: ' + t.slice(t.indexOf('Protein is')));
      await ctx.close();
    });

    await section('D the item editor says its number boxes are for the whole item and shows what is logged', async () => {
      const { ctx, pg } = await open({ key: true, width: 320, root: '34px' });
      await pg.click('#describe'); await pg.waitForSelector('#ds-text'); await pg.fill('#ds-text', 'rice'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      await pg.click('#ed-0'); await pg.waitForSelector('#f-0-kcal');
      let lab = (await pg.textContent('label[for="f-0-kcal"]')).replace(/\s+/g, ' ').trim();
      ok(/per 1× \(whole item\)/.test(lab), 'the calories label says "per 1× (whole item)": ' + lab);
      ok(!(await pg.isVisible('#lg-0-kcal')), 'at 1× there is nothing extra to show');
      await pg.click('#m-0-2');
      await pg.waitForSelector('#f-0-kcal');
      ok(await pg.isVisible('#f-0-kcal'), 'the number boxes stay open after choosing ½');
      await pg.fill('#f-0-kcal', '450');
      const lg = (await pg.textContent('#lg-0-kcal')).replace(/\s+/g, ' ').trim();
      ok(/Logs 225/.test(lg) && await pg.isVisible('#lg-0-kcal'), 'with ½ chosen, 450 in the box shows "Logs 225": ' + lg);
      ok((await pg.textContent('#ik-0')).trim() === '225', 'and the item shows 225');
      const lgp = (await pg.textContent('#lg-0-protein')).replace(/\s+/g, ' ').trim();
      ok(/Logs 4/.test(lgp), 'every box shows what it logs (protein 8 g → 4): ' + lgp);
      ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll at 320 px and 200% text');
      if (SHOTS) { await pg.evaluate(() => document.getElementById('f-0-kcal').scrollIntoView({ block: 'center' })); await pg.screenshot({ path: `${SHOTS}/editor-320-200.png` }); }
      await pg.click('#m-0-3');
      ok(!(await pg.isVisible('#lg-0-kcal')), 'back at 1× the "Logs" line goes away');
      await ctx.close();
    });

    await section('E a Supper Board entry names the protein add-on in its portion text', async () => {
      const { ctx, pg } = await open();
      const run = async (p, addon) => {
        await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(p)); await pg.click('#sb-read'); await pg.waitForSelector('#sb-name');
        if (addon) await pg.check('#sb-addon');
        await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(300);
      };
      await run(sbPayload({}), true);
      await run(sbPayload({ id: '00000000-0000-4000-8000-000000000052', name: 'Soup' }), false);
      const e = await dbEntries(pg);
      const a = e.find(x => x.title === 'Chili'), b = e.find(x => x.title === 'Soup');
      ok(a && a.items[0].portion === '½ serving (recipe makes 8) + protein add-on', 'with the add-on: ' + (a && a.items[0].portion));
      ok(a && a.items[0].protein === 22 && a.items[0].kcal === 258, 'the numbers still include the add-on (protein 22 g, 258 cal): ' + (a && [a.items[0].protein, a.items[0].kcal]));
      ok(b && b.items[0].portion === '½ serving (recipe makes 8)', 'without the add-on the portion text is as before: ' + (b && b.items[0].portion));
      await ctx.close();
    });

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  } catch (e){
    failed++; console.log('  FAIL (exception) ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
