// Faster logging: type-ahead in Add food (matches from your log and your numbers in any script, keyboard combobox, the fill and how
// exact the result is), Quick add calories (limits, late-night day, Undo, no self-check flag, Stats' macro averages) and the weekly
// recap on Stats (averages against each day's targets, best day, fewer than 3 days, last night's hours, speed with 2 years of data).
// Layout at 320 px (with the keyboard up), and at 200% text. Screenshots go to FASTER_SHOTS (a folder) when it is set.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/faster-logging.js     (nothing leaves the machine)
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 18300 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'America/New_York';
const D16 = '2026-12-16';
const at = (date, hm) => `${date}T${hm}:00-05:00`;
const SHOTS = process.env.FASTER_SHOTS || '';

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const shift = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const item = o => ({ name: 'Chicken bowl', portion: '1 bowl', kind: 'food', ml: 0, alcohol: false, std: 0, mult: 1, kcal: 600, protein: 40,
  carbs: 60, fat: 20, fiber: 5, sugar: 4, sodium: 800, caffeine: 0, ...o });
let seq = 0;
const entry = (date, hm, o) => ({ id: 'f' + (++seq), t: new Date(at(date, hm)).getTime(), type: 'meal', meal: 'lunch', title: 'Chicken bowl', desc: '',
  src: 'manual', exact: true, reviewed: true, items: [item()], ...o });
const one = (date, hm, it, o) => entry(date, hm, { title: it.name, items: [item(it)], ...o });

const HOOK = 'Object.assign(window, { __t: { S, taMatches, taIndex, recapOf, recapCard, aggregate, energyOff, targetsFor, dayTotals, shiftKey, ' +
  'todayKey, render } });\n';

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  const errors = [];
  try {
    await waitForServer();
    browser = await chromium.launch();
    const hooked = hook(HOOK);
    const put = (pg, store, o) => pg.evaluate(([store, o]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const t = r.result.transaction(store, 'readwrite'); for (const [k, v] of Object.entries(o)) t.objectStore(store).put(v, k);
      t.oncomplete = () => { r.result.close(); res(); }; }; }), [store, o]);
    const dbEntries = pg => pg.evaluate(() => new Promise(res => {
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
        t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date }))); };
        t.oncomplete = () => { db.close(); res(out); }; };
    }));
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: opts.height || 844 }, serviceWorkers: 'block', timezoneId: TZ,
        locale: 'en-US', deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: opts.dark ? 'dark' : 'light' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.clock.install({ time: new Date(opts.time || at(D16, '12:00')) });
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      if (opts.days || opts.kv){
        const days = {};
        for (const e of opts.days || []){ const d = e.day; delete e.day; (days[d] = days[d] || { date: d, entries: [] }).entries.push(e); }
        if (opts.days) await put(pg, 'days', days);
        if (opts.kv) await put(pg, 'kv', opts.kv);
        await pg.reload(); await pg.waitForSelector('#describe');
      }
      if (opts.zoom) await pg.addStyleTag({ content: 'html{font-size:200%!important}' });
      return { ctx, pg };
    };
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const shot = async (pg, name) => { if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, name + '.png') }); };
    const newOnes = async (pg, before) => { await pg.waitForTimeout(400); const ids = new Set(before.map(e => e.id)); return (await dbEntries(pg)).filter(e => !ids.has(e.id)); };
    const opts = pg => pg.$$eval('#mn-sugg [role="option"]', l => l.map(li => ({ id: li.id, name: li.querySelector('.sgn').textContent, sub: li.querySelector('.sgd').textContent,
      sel: li.getAttribute('aria-selected') })));
    const typeName = async (pg, text) => { await pg.click('#mn-name'); await pg.fill('#mn-name', ''); await pg.type('#mn-name', text); await pg.waitForTimeout(50); };

    // ------------------------------------------------------------------ the log the type-ahead learns from
    const day = n => shift(D16, -n), withDay = (d, e) => ({ ...e, day: d });
    const HIST = [
      withDay(day(1), one(day(1), '19:00', { name: 'Chicken burrito bowl', portion: '1 bowl', kcal: 650, protein: 42, carbs: 70, fat: 20 }, { src: 'photo', exact: false })),
      withDay(day(2), one(day(2), '12:00', { name: 'Chicken breast', portion: '6 oz', kcal: 280, protein: 52, carbs: 0, fat: 6, mult: 1.5 }, { src: 'label' })),
      withDay(day(3), one(day(3), '12:00', { name: 'Chicken breast', portion: '6 oz', kcal: 280, protein: 52, carbs: 0, fat: 6 }, { src: 'label' })),
      withDay(day(4), one(day(4), '12:00', { name: 'chicken  BREAST', portion: '4 oz', kcal: 190, protein: 35, carbs: 0, fat: 4 })),
      withDay(day(5), one(day(5), '13:00', { name: 'Chickpea salad', portion: '1 cup', kcal: 320, protein: 12, carbs: 40, fat: 12 })),
      withDay(day(6), one(day(6), '08:00', { name: 'Veggie omelet', portion: '3 eggs', kcal: 330, protein: 21, carbs: 6, fat: 24 })),
      withDay(day(9), one(day(9), '12:00', { name: '鮭おにぎり', portion: '1個', kcal: 180, protein: 5, carbs: 38, fat: 1 })),
      withDay(day(9), one(day(9), '15:00', { name: '🍙 Onigiri', portion: '1 piece', kcal: 200, protein: 4, carbs: 42, fat: 1 }, { exact: false })),
      withDay(day(10), entry(day(10), '09:00', { type: 'drink', meal: undefined, title: 'Café latte', items: [item({ name: 'Café latte', portion: '12 oz',
        kind: 'drink', dtype: 'coffee', ml: 355, kcal: 190, protein: 10, carbs: 15, fat: 10, caffeine: 150 })] })),
      withDay(day(11), entry(day(11), '20:00', { type: 'drink', meal: undefined, title: 'IPA', items: [item({ name: 'IPA', portion: '16 oz', kind: 'drink',
        dtype: 'beer', ml: 473, alcohol: true, std: 1.9, kcal: 250, protein: 3, carbs: 20, fat: 0 })] })),
      withDay(day(12), entry(day(12), '10:00', { type: 'water', meal: undefined, title: 'Water', items: [{ name: 'Water', portion: '16 oz', kind: 'water',
        dtype: 'water', ml: 473, kcal: 0, mult: 1 }] }))
    ];
    const FOODS = { 'chili con carne': { name: 'Chili con carne', portion: '1 bowl', kind: 'food', ml: 0, kcal: 410, protein: 30, carbs: 30, fat: 18, fiber: 8,
      sugar: 5, sodium: 900, caffeine: 0, updated: new Date(at(day(20), '12:00')).getTime() } };

    await section('type-ahead: matches from your log and your numbers, best first, no duplicates', async () => {
      const { ctx, pg } = await open({ days: HIST.map(e => ({ ...e })), kv: { foods: FOODS } });
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      const box = await pg.$eval('#mn-name', i => ({ role: i.getAttribute('role'), auto: i.getAttribute('aria-autocomplete'), ctl: i.getAttribute('aria-controls'),
        exp: i.getAttribute('aria-expanded'), focused: document.activeElement === i }));
      ok(box.role === 'combobox' && box.auto === 'list' && box.ctl === 'mn-sugg' && box.exp === 'false' && box.focused, 'the name box is a combobox, closed, focused');
      ok(await pg.$eval('#mn-sugg', u => u.getAttribute('role') === 'listbox' && u.hidden), 'its listbox starts hidden');
      await typeName(pg, 'chi');
      let o = await opts(pg);
      ok(o.length >= 3 && o.length <= 5, `"chi" suggests ${o.length} (at most 5): ${o.map(x => x.name).join(', ')}`);
      ok(o[0] && o[0].name === 'Chicken breast', 'the food used most lately comes first');
      ok(new Set(o.map(x => x.name.toLowerCase().replace(/\s+/g, ' '))).size === o.length, 'one suggestion per food ("chicken  BREAST" is the same food)');
      ok(o[0] && /6 oz · 280 cal · P 52 g/.test(o[0].sub), 'it shows its latest portion and numbers, for one portion: ' + (o[0] && o[0].sub));
      ok(o.some(x => x.name === 'Chili con carne'), 'a remembered food ("your numbers") is suggested');
      ok(!o.some(x => /Water/.test(x.name)), 'water is never suggested');
      ok(await pg.$eval('#mn-name', i => i.getAttribute('aria-expanded')) === 'true', 'aria-expanded is true while the list shows');
      ok(/suggestion/.test(await pg.textContent('#mn-sgn')), 'a status says how many: ' + await pg.textContent('#mn-sgn'));
      await typeName(pg, 'salad chick');
      o = await opts(pg);
      ok(o.length === 1 && o[0].name === 'Chickpea salad', 'every word typed must match, in any order');
      await typeName(pg, 'egg');
      o = await opts(pg);
      ok(o.length === 1 && o[0].name === 'Veggie omelet', '"egg" also finds a word that holds it (veggie)');
      await typeName(pg, 'zzz');
      ok((await opts(pg)).length === 0 && await pg.$eval('#mn-sugg', u => u.hidden) && await pg.$eval('#mn-name', i => i.getAttribute('aria-expanded')) === 'false',
        'no match: the list hides and aria-expanded is false');
      await ctx.close();
    });

    await section('type-ahead: Japanese, emoji and accents', async () => {
      const { ctx, pg } = await open({ days: HIST.map(e => ({ ...e })), kv: { foods: FOODS } });
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      await typeName(pg, 'おにぎり');
      let o = await opts(pg);
      ok(o.some(x => x.name === '鮭おにぎり'), '"おにぎり" finds 鮭おにぎり (no spaces between words)');
      await typeName(pg, '鮭');
      o = await opts(pg);
      ok(o.length === 1 && o[0].name === '鮭おにぎり', '"鮭" finds 鮭おにぎり');
      await typeName(pg, '🍙');
      o = await opts(pg);
      ok(o.length === 1 && o[0].name === '🍙 Onigiri', 'an emoji finds the food named with it');
      await typeName(pg, 'cafe');
      o = await opts(pg);
      ok(o.length === 1 && o[0].name === 'Café latte', '"cafe" finds Café latte (accents fold)');
      await shot(pg, 'typeahead-390');
      await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter');
      const f = await pg.evaluate(() => { const v = q => (document.querySelector(q) || {}).value; return { name: v('#mn-name'),
        drink: document.querySelector('#mn-drink').checked, amt: v('#mn-amt'), kcal: v('#mn-kcal'), coffee: document.querySelector('#mn-dt-coffee').getAttribute('aria-pressed') }; });
      ok(f.name === 'Café latte' && f.drink && f.amt === '12 oz' && f.kcal === '190' && f.coffee === 'true', 'a picked drink fills its amount and kind: ' + JSON.stringify(f));
      const before = await dbEntries(pg);
      await pg.click('#mn-add');
      const [e] = await newOnes(pg, before);
      ok(e && e.type === 'drink' && e.items[0].ml === 355 && e.items[0].caffeine === 150 && e.items[0].dtype === 'coffee' && e.items[0].portion === '12 oz',
        'it logs as that drink: 355 ml, 150 mg caffeine, coffee, "12 oz"');
      ok(e && e.exact === true && e.src === 'recent', 'from an exact entry: exact, marked as from your log (src recent)');
      await ctx.close();
    });

    await section('type-ahead: keyboard combobox, pick, edit, add', async () => {
      const { ctx, pg } = await open({ days: HIST.map(e => ({ ...e })), kv: { foods: FOODS } });
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      await typeName(pg, 'chicken');
      const act = () => pg.$eval('#mn-name', i => i.getAttribute('aria-activedescendant'));
      ok(await act() === null, 'nothing is chosen until an arrow key');
      await pg.keyboard.press('ArrowDown');
      let o = await opts(pg);
      ok(await act() === 'mn-sg-0' && o[0].sel === 'true' && o.filter(x => x.sel === 'true').length === 1, 'ArrowDown chooses the first (aria-activedescendant, aria-selected)');
      await pg.keyboard.press('ArrowDown'); ok(await act() === 'mn-sg-1', 'ArrowDown moves to the next');
      await pg.keyboard.press('ArrowUp'); ok(await act() === 'mn-sg-0', 'ArrowUp moves back');
      await pg.keyboard.press('ArrowUp'); ok(await act() === `mn-sg-${o.length - 1}`, 'ArrowUp from the first wraps to the last');
      ok(await pg.evaluate(() => document.activeElement.id) === 'mn-name', 'focus stays in the name box');
      await pg.keyboard.press('Escape');
      ok(await pg.$eval('#mn-sugg', u => u.hidden) && await pg.$('#mn-name') !== null, 'Escape closes the list, not the sheet');
      await pg.keyboard.press('ArrowDown');
      ok(!(await pg.$eval('#mn-sugg', u => u.hidden)) && await act() === 'mn-sg-0', 'ArrowDown opens it again');
      await pg.keyboard.press('Enter');
      const v = s => pg.$eval(s, i => i.value);
      ok(await v('#mn-name') === 'Chicken breast' && await v('#mn-portion') === '6 oz' && await v('#mn-kcal') === '280' && await v('#mn-protein') === '52'
        && await v('#mn-fat') === '6', 'Enter picks it: name, portion and numbers (for one portion) filled in');
      ok(await pg.$eval('#mn-sugg', u => u.hidden) && await pg.evaluate(() => document.activeElement.id) === 'mn-name', 'the list closes and focus stays in the name box');
      ok(/From your log, exact numbers/.test(await pg.textContent('#mn-from')), 'marked as from your log, exact: ' + await pg.textContent('#mn-from'));
      await shot(pg, 'typeahead-picked');
      await pg.keyboard.press('Escape');
      ok(await pg.$('#sheet:not([hidden])') === null, 'with the list closed, Escape closes the sheet');

      // an estimate picked, one number typed over
      await pg.click('#describe'); await typeName(pg, 'burrito');
      await pg.click('#mn-sg-0');
      ok(await pg.evaluate(() => document.activeElement.id) === 'mn-name', 'a tap on a suggestion keeps focus (and the keyboard) in the name box');
      ok(/estimated numbers/.test(await pg.textContent('#mn-from')), 'a photo estimate is marked estimated');
      await pg.fill('#mn-kcal', '700'); await pg.fill('#mn-portion', 'big bowl');
      const before = await dbEntries(pg);
      await pg.click('#mn-add');
      const [e] = await newOnes(pg, before);
      const it = e && e.items[0];
      ok(e && e.exact === false && it.kcal === 700 && it.protein === 42 && it.portion === 'big bowl', 'logs the edits: 700 cal, "big bowl", not exact');
      ok(it && Array.isArray(it.est) && !it.est.includes('kcal') && it.est.includes('protein') && it.est.includes('fat'),
        'the typed-over calories are yours; the numbers left as they came stay estimated: ' + JSON.stringify(it && it.est));
      ok(await pg.locator(`#e-${e.id} .tag`).first().textContent() === 'estimate', 'Today shows it as an estimate');

      // your numbers
      await pg.click('#describe'); await typeName(pg, 'chili'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter');
      ok(/your numbers/.test(await pg.textContent('#mn-from')), 'a remembered food is marked as your numbers');
      const b2 = await dbEntries(pg);
      await pg.click('#mn-add');
      const [c] = await newOnes(pg, b2);
      ok(c && c.items[0].kcal === 410 && c.items[0].sodium === 900 && c.items[0].mine === true && c.exact === false, 'it logs your numbers, all of them, marked mine');
      await ctx.close();
    });

    await section('type-ahead: 320 px, 200% text, keyboard up: the list never covers Add', async () => {
      for (const [w, h, zoom] of [[320, 568, false], [320, 300, false], [320, 568, true], [390, 480, true]]){
        const { ctx, pg } = await open({ width: w, height: h, zoom, days: HIST.map(e => ({ ...e })), kv: { foods: FOODS } });
        await pg.click('#describe'); await pg.waitForSelector('#mn-name');
        await typeName(pg, 'chi');
        const r = await pg.evaluate(() => {
          const u = document.querySelector('#mn-sugg'), add = document.querySelector('#mn-add'), a = u.getBoundingClientRect(), b = add.getBoundingClientRect();
          const lis = [...u.querySelectorAll('li')].map(li => li.getBoundingClientRect());
          return { pos: getComputedStyle(u).position, overlap: !(a.bottom <= b.top || b.bottom <= a.top || a.right <= b.left || b.right <= a.left),
            below: b.top >= a.bottom, inside: a.left >= 0 && a.right <= document.documentElement.clientWidth + 0.5, n: lis.length,
            tall: lis.every(x => x.height >= 44), seen: lis.length && lis[0].top >= 0 && lis[0].bottom <= innerHeight + 0.5,
            fits: [...u.querySelectorAll('li')].every(li => li.scrollHeight <= li.clientHeight + 1), hscroll: (p => p.scrollWidth > p.clientWidth + 1)(
              document.querySelector('#sheet-panel')) };
        });
        ok(r.n > 0 && r.pos === 'static' && !r.overlap && r.below, `${w}×${h}${zoom ? ' at 200%' : ''}: the list is in the page flow, above Add, never over it`);
        ok(r.seen && r.fits, `${w}×${h}${zoom ? ' at 200%' : ''}: the first suggestion is scrolled into view, its text not cut off`);
        ok(r.inside && !r.hscroll && r.tall, `${w}×${h}${zoom ? ' at 200%' : ''}: inside the screen, no sideways scroll, options at least 44 px tall`);
        if (w === 320 && zoom) await shot(pg, 'typeahead-320-200pct');
        await ctx.close();
      }
    });

    await section('quick add calories: one tap from Today, limits, Undo, no self-check flag', async () => {
      const { ctx, pg } = await open({});
      ok(await pg.isVisible('#quickCal'), 'Quick add calories is on Today');
      await pg.click('#quickCal');
      ok(await pg.textContent('#sheet-title') === 'Quick add calories' && await pg.evaluate(() => document.activeElement.id) === 'qc-kcal', 'it opens with the calories box focused');
      ok(await pg.getAttribute('#qc-kcal', 'inputmode') === 'decimal', 'a number keyboard');
      await shot(pg, 'quickadd-390');
      await pg.click('#qc-add');
      ok(/Enter the calories/.test(await pg.textContent('#sh-err')) && await pg.evaluate(() => document.activeElement.id) === 'qc-kcal', 'empty: says so, focus on the box');
      await pg.fill('#qc-kcal', '10000000'); await pg.click('#qc-add');
      ok(/can't be right|Over|at most|more than/i.test(await pg.textContent('#sh-err')), 'over the item max is refused: ' + await pg.textContent('#sh-err'));
      let before = await dbEntries(pg);
      await pg.fill('#qc-kcal', '7000'); await pg.click('#qc-add');
      ok(/That's a lot/.test(await pg.textContent('#sh-err')) && (await newOnes(pg, before)).length === 0, 'over the warn level asks once first');
      await pg.click('#qc-add');
      let [e] = await newOnes(pg, before);
      ok(e && e.items[0].kcal === 7000 && e.exact === false, 'Add again logs it, not exact');
      await pg.click('#toast-undo').catch(() => {});
      await pg.waitForTimeout(300);
      ok(!(await dbEntries(pg)).some(x => x.id === (e && e.id)), 'Undo removes it');

      before = await dbEntries(pg);
      await pg.click('#quickCal'); await pg.fill('#qc-kcal', '850'); await pg.click('#qc-add');
      [e] = await newOnes(pg, before);
      const it = e && e.items[0];
      ok(e && e.type === 'meal' && e.title === 'Quick add' && it.name === 'Quick add' && it.kcalOnly === true && it.kcal === 850 &&
        it.protein === 0 && it.carbs === 0 && it.fat === 0 && !it.kcalCheck, 'logged as a meal: "Quick add", 850 cal, macros 0, marked calories-only, no self-check flag');
      ok(e && e.meal === 'lunch', 'in the meal for the time of day');
      ok(/850 cal are quick adds/.test(await pg.textContent('#quickFoot')), 'Fuel Facts says the calories are quick adds, macros not counted');
      ok(/Added Quick add, 850 cal/.test(await pg.textContent('#toast')), 'the toast says what was added: ' + await pg.textContent('#toast'));
      const row = await pg.textContent(`#e-${e.id}`);
      await pg.locator(`#e-${e.id}`).scrollIntoViewIfNeeded(); await shot(pg, 'quickadd-row');
      ok(/quick add/i.test(row) && /Calories only/.test(row) && !/numbers off/i.test(row) && !/P 0/.test(row), 'Today marks it "quick add", "Calories only", no "numbers off"');
      ok(await pg.evaluate(() => { const T = window.__t; return !T.energyOff({ kind: 'food', kcalOnly: true, kcal: 900, protein: 0, carbs: 0, fat: 0 }) &&
        T.energyOff({ kind: 'food', kcal: 900, protein: 0, carbs: 0, fat: 0 }); }), 'the self-check skips calories-only items, and still checks ordinary ones');

      before = await dbEntries(pg);
      await pg.click('#quickCal'); await pg.fill('#qc-kcal', '1,250'); await pg.fill('#qc-name', 'Pad thai, Thai Basil'); await pg.click('#qm-dinner'); await pg.click('#qc-add');
      [e] = await newOnes(pg, before);
      ok(e && e.items[0].kcal === 1250 && e.title === 'Pad thai, Thai Basil' && e.meal === 'dinner', 'a name and a meal of your own; "1,250" reads as 1,250');
      await pg.click('#describe'); await typeName(pg, 'pad thai'); await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter');
      ok(/calories only/.test(await pg.textContent('#mn-from')), 'type-ahead finds the named quick add, marked calories only');
      before = await dbEntries(pg);
      await pg.click('#mn-add');
      [e] = await newOnes(pg, before);
      ok(e && e.items[0].kcalOnly === true && e.items[0].kcal === 1250, 'picked again, it is still calories-only');
      await ctx.close();
    });

    await section('quick add calories: late at night it goes on yesterday, like every add', async () => {
      const { ctx, pg } = await open({ time: at(D16, '01:00') });
      await pg.click('#quickCal');
      ok(await pg.getAttribute('#ld-yday', 'aria-pressed') === 'true' && await pg.getAttribute('#qm-snack', 'aria-pressed') === 'true', 'it starts on Yesterday · Snack');
      ok(/Add to yesterday/i.test(await pg.textContent('#qc-add')), 'the button says yesterday');
      const before = await dbEntries(pg);
      await pg.fill('#qc-kcal', '400'); await pg.click('#qc-add');
      const [e] = await newOnes(pg, before);
      ok(e && e.day === shift(D16, -1) && new Date(e.t).toLocaleTimeString('en-GB', { timeZone: TZ }).startsWith('23:'), 'logged on yesterday, late evening');
      ok(/to yesterday/.test(await pg.textContent('#toast')), 'the toast names yesterday');
      await pg.click('#quickCal'); await pg.click('#ld-today'); await pg.fill('#qc-kcal', '300');
      const b2 = await dbEntries(pg);
      await pg.click('#qc-add');
      const [t] = await newOnes(pg, b2);
      ok(t && t.day === D16, 'Today is one tap away');
      await ctx.close();
    });

    // ------------------------------------------------------------------ Stats
    // the last 7 finished days before D16 (Wed): D9..D15
    const statsDays = () => {
      const out = [];
      const add = (n, kcal, protein, o = {}) => out.push(withDay(day(n), one(day(n), '12:00', { name: 'Food ' + n, kcal, protein, carbs: Math.max(0, (kcal - protein * 4 - 600) / 4),
        fat: 60 }, o)));
      add(1, 2000, 150); add(5, 2100, 130); add(3, 1500, 90); add(4, 2600, 160); add(6, 1950, 145);
      out.push(withDay(day(2), one(day(2), '12:00', { name: 'Restaurant', kcal: 1900, protein: 0, carbs: 0, fat: 0, kcalOnly: true })));
      out.push(withDay(day(2), one(day(2), '08:00', { name: 'Eggs', kcal: 200, protein: 14, carbs: 2, fat: 15 })));
      out.push(withDay(day(7), entry(day(7), '10:00', { type: 'water', meal: undefined, title: 'Water', items: [{ name: 'Water', portion: '64 oz', kind: 'water',
        dtype: 'water', ml: 1893, kcal: 0, mult: 1 }] })));
      out.push(withDay(day(8), one(day(8), '12:00', { name: 'Old', kcal: 9999, protein: 1 })));
      out.push(withDay(D16, one(D16, '09:00', { name: 'Today so far', kcal: 300, protein: 20 })));
      return out;
    };

    await section('weekly recap: last 7 finished days against each day\'s targets', async () => {
      const { ctx, pg } = await open({ days: statsDays() });
      await pg.click('#tab-stats'); await pg.waitForSelector('#recap');
      const exp = await pg.evaluate(() => {
        const T = window.__t, days = Array.from({ length: 7 }, (_, i) => T.shiftKey(T.todayKey(), i - 7));
        const L = days.map(d => ({ d, t: T.dayTotals(d), g: T.targetsFor(d) })), food = L.filter(x => x.t.n), mac = food.filter(x => !(x.t.quick > x.t.kcal * 0.1));
        const avg = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length;
        return { days, nFood: food.length, kcal: avg(food, x => x.t.kcal), goal: avg(food, x => x.g.kcal), prot: avg(mac, x => x.t.protein),
          on: food.filter(x => Math.abs(x.t.kcal - x.g.kcal) <= x.g.kcal * 0.1).length, water: avg(L.filter(x => x.t.logged), x => x.t.water), nMac: mac.length };
      });
      const txt = await pg.textContent('#recap');
      const n = s => Math.round(s).toLocaleString('en-US');
      ok(exp.days[6] === shift(D16, -1) && exp.days[0] === shift(D16, -7), 'the 7 days end yesterday');
      ok(exp.nFood === 6 && exp.nMac === 5, 'six days with food; the quick-add day is left out of protein');
      ok(txt.includes(`${n(exp.kcal)}cal a day · target ${n(exp.goal)}`), `average calories vs average target: ${n(exp.kcal)} / ${n(exp.goal)}`);
      ok(txt.includes(`${(Math.round(exp.prot * 10) / 10).toLocaleString('en-US')} gprotein a day`), 'average protein without the quick-add day: ' + exp.prot.toFixed(1));
      ok(txt.includes(`${exp.on} of 6days within 10% of target`), `days on target: ${exp.on} of 6`);
      ok(!txt.includes('9,999') && !txt.includes('Today so far'), 'the day before the 7 and today are left out');
      ok(/Best day:/.test(txt), 'names a best day: ' + (await pg.textContent('#recapBest')));
      ok(/water a day/.test(txt), 'water average');
      const say = await pg.textContent('#recapSay');
      ok(say.length > 20 && !/fail|bad|should have|too much|shame/i.test(say), 'one plain, kind sentence: ' + say);
      ok(/This week so far/.test(txt) && (await pg.textContent('#recapWeek')).length > 5, 'this week so far: ' + await pg.textContent('#recapWeek'));
      const mac = await pg.textContent('#macNote').catch(() => '');
      ok(/quick adds/.test(mac), 'the Macros card says which days it leaves out: ' + mac);
      await shot(pg, 'recap-390');
      await pg.click('#statPrev');
      ok(await pg.$('#recap') === null, 'looking back at an earlier week, the recap (about now) is not shown');
      await ctx.close();
    });

    await section('weekly recap: the targets in force each day, with workout extras', async () => {
      const { ctx, pg } = await open({ days: statsDays() });
      const r = await pg.evaluate(d3 => {
        const T = window.__t, S = T.S, st = S.settings;
        st.targetLog = [{ ...JSON.parse(JSON.stringify(st)), from: '2000-01-01', kcal: 1500, protein: 100 }, { ...JSON.parse(JSON.stringify(st)), from: d3 }];
        const days = Array.from({ length: 7 }, (_, i) => T.shiftKey(T.todayKey(), i - 7)).filter(d => T.dayTotals(d).n);
        const goal = days.reduce((a, d) => a + T.targetsFor(d).kcal, 0) / days.length;
        T.S.tab = 'stats'; T.render();
        return { goal, now: st.kcal, txt: document.querySelector('#recap').textContent };
      }, shift(D16, -3));
      ok(Math.round(r.goal) !== r.now && r.txt.includes(`target ${Math.round(r.goal).toLocaleString('en-US')}`),
        `older days count against the targets they had: average target ${Math.round(r.goal)} (today's is ${r.now})`);
      await ctx.close();
    });

    await section('weekly recap: fewer than 3 days, last night, dark mode, 320 px at 200%', async () => {
      let { ctx, pg } = await open({ days: [withDay(day(2), one(day(2), '12:00', { name: 'Soup', kcal: 400, protein: 20 })), withDay(day(4), one(day(4), '12:00',
        { name: 'Toast', kcal: 300, protein: 9 }))] });
      await pg.click('#tab-stats'); await pg.waitForSelector('#recap');
      ok(/2 days of the last 7/.test(await pg.textContent('#recapSay')) && /part of the picture/.test(await pg.textContent('#recapSay')), 'fewer than 3 days: says so');
      ok(/350cal a day/.test(await pg.textContent('#recap')), 'and shows what there is (350 a day)');
      ok(await pg.$('#recapBest') !== null, 'best day of the two');
      await ctx.close();
      ({ ctx, pg } = await open({ days: [], time: at(D16, '12:00') }));
      await pg.click('#tab-stats'); await pg.waitForSelector('#recap');
      ok(/Nothing logged in the last 7 days/.test(await pg.textContent('#recapSay')), 'nothing logged: a kind line, no numbers');
      await ctx.close();
      ({ ctx, pg } = await open({ time: at(D16, '01:30'), days: [withDay(day(1), one(day(1), '21:00', { name: 'Late dinner', kcal: 1234, protein: 50 }))] }));
      await pg.click('#tab-stats'); await pg.waitForSelector('#recap');
      const rng = await pg.evaluate(() => document.querySelector('#recap .note').textContent);
      ok(!/1,234/.test(await pg.textContent('#recap')), 'at 1:30 AM yesterday is still going (last night), so it is not in the 7 days');
      ok(/Dec 8 – Dec 14/.test(rng), 'the 7 days end the day before yesterday: ' + rng);
      await ctx.close();
      ({ ctx, pg } = await open({ width: 320, height: 640, zoom: true, dark: true, days: statsDays() }));
      await pg.click('#tab-stats'); await pg.waitForSelector('#recap');
      const lay = await pg.evaluate(() => { const r = document.querySelector('#recap').getBoundingClientRect();
        return { inside: r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5, hs: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }; });
      ok(lay.inside && !lay.hs, '320 px at 200% text, dark: the card fits, no sideways scroll');
      await shot(pg, 'recap-320-200pct-dark');
      await ctx.close();
    });

    await section('speed with 2 years of data', async () => {
      const { ctx, pg } = await open({});
      const r = await pg.evaluate(() => {
        const T = window.__t, S = T.S, names = ['Oatmeal', 'Chicken salad', 'Rice bowl', 'Greek yogurt', 'Pasta', 'Apple', 'Sushi 寿司', 'Tacos 🌮'];
        for (let n = 1; n <= 730; n++){
          const d = T.shiftKey(T.todayKey(), -n), entries = [];
          for (let k = 0; k < 6; k++) entries.push({ id: `p${n}-${k}`, t: Date.now() - n * 864e5 + k * 3600e3, type: 'meal', meal: 'lunch', title: 'x', src: 'manual',
            exact: true, items: [0, 1].map(j => ({ name: names[(n + k + j) % names.length] + ' ' + ((n * 7 + k) % 40), portion: '1', kind: 'food', kcal: 300, protein: 20,
              carbs: 30, fat: 10, mult: 1 })) });
          S.days.set(d, { date: d, entries });
        }
        S.sheet = { kind: 'describe' };
        let t0 = performance.now(); const m1 = T.taMatches('chick'); const first = performance.now() - t0;
        t0 = performance.now(); for (let k = 0; k < 20; k++) T.taMatches('pasta ' + k); const next = (performance.now() - t0) / 20;
        t0 = performance.now(); T.recapCard(); const recap = performance.now() - t0;
        S.sheet = null;
        return { first, next, recap, n: m1.length, size: T.taIndex().length };
      });
      ok(r.n === 5, '8,760 items: still at most 5 suggestions');
      ok(r.first < 300, `first keystroke builds the list once: ${r.first.toFixed(0)} ms`);
      ok(r.next < 25, `each later keystroke: ${r.next.toFixed(1)} ms`);
      ok(r.recap < 50, `the weekly recap: ${r.recap.toFixed(1)} ms`);
      await ctx.close();
    });

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++; console.log('  FAIL (exception) ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
