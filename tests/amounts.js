// Regression test for typed amounts ("1/2", "1 1/2", "½", "1,5"), the units each box takes ("1 L" of water, no "30g" servings) and the
// Supper Board protein add-on calories.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/amounts.js
// Needs Playwright with Chromium and python3 (serves the folder). Exits 1 if anything fails.
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;

// the sample payload from docs/fuel-log-handoff.md: 608 cal, 38 g protein per serving, 14 g protein add-on
const SAMPLE = { v: 1, id: '', sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name: 'Skirt Steak', recipeId: 'r-skirt', servingsEaten: 1.5,
  recipeServings: 4, perServing: { kcal: 608, protein: 38, carbs: 6, fat: 49 }, ingredients: null, addOnProtein: 14 };
let nextId = 0;
const sample = () => ({ ...SAMPLE, id: `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });
const text = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

// the app keeps its state private, so read what it saved straight from IndexedDB
const dbRead = pg => pg.evaluate(() => new Promise((res, rej) => {
  const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const db = r.result, out = { entries: [] };
    const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { out.entries = ev.target.result.flatMap(d => d.entries); };
    t.oncomplete = () => { db.close(); res(out); };
  };
}));

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const errors = [];
    // a fresh phone (new context) per area, so saved data from one part never leaks into another
    const open = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      pg.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await pg.goto(URL); await pg.waitForSelector('#sbPaste');
      return { ctx, pg };
    };
    const noSide = async (pg, label) => ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll at 390 px: ${label}`);
    const sheetGone = pg => pg.waitForSelector('#sheet', { state: 'hidden' });

    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };

    // the number reader lives inside the app, so exercise it through the Supper Board servings box (608 cal per serving, 1 to 20 allowed)
    await section('Typed amounts are read the same way everywhere', async () => {
      const { ctx, pg } = await open();
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', text(sample())); await pg.click('#sb-read'); await pg.waitForSelector('#sb-add');
      const good = [['2', 1216], ['0.5', 304], ['.5', 304], ['1,5', 912], ['0,5', 304], ['1/2', 304], ['1 1/2', 912], ['3/4', 456], ['½', 304], ['1½', 912], ['1 ½', 912], ['¼', 152],
        ['¾', 456], [' 2 ', 1216], ['1.5 servings', 912], ['2x', 1216]];
      for (const [t, kcal] of good){
        await pg.fill('#sb-serv', t);
        const got = (await pg.textContent('#sb-tot')).replace(/,/g, '');
        ok(new RegExp(`^${kcal} cal`).test(got), `${JSON.stringify(t)} is read as ${kcal / 608} servings (${kcal} cal)`);
      }
      for (const t of ['', 'abc', '1/0', '-2', '1//2', '1/2/3', '12abc34', '1.2.3', 'Infinity', '1e5', '0', '21', '1/']){
        await pg.fill('#sb-serv', t);
        ok(await pg.isDisabled('#sb-add'), `${JSON.stringify(t)} is refused (Add is off)`);
      }
      await ctx.close();
    });

    await section('Label servings', async () => {
      const { ctx, pg } = await open();
      await pg.route('https://api.anthropic.com/**', route => {
        const per = { name: 'Granola bar', portion: '1 bar', kind: 'food', kcal: 230, protein: 5, carbs: 30, fat: 10 };
        const r = { name: 'Granola bar', serving_size: '1 bar', servings_per_container: 6, note: '', per_serving: per };
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
          content: [{ type: 'text', text: JSON.stringify(r) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
      });
      await pg.evaluate(() => new Promise(res => {
        const r = indexedDB.open('fuel-log');
        r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.oncomplete = () => { r.result.close(); res(); }; };
      }));
      await pg.reload(); await pg.waitForSelector('#sbPaste');
      const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      const label = async () => { await pg.setInputFiles('#labelcam', { name: 'label.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#lb-custom'); };
      await label();
      await pg.fill('#lb-custom', '1/2');
      ok(/115 cal/.test(await pg.textContent('#lb-tot')), 'typing 1/2 servings shows 115 cal (not 2,760)');
      await noSide(pg, 'label sheet');
      await pg.click('#saveLabel'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      ok(e.length === 1 && e[0].items[0].mult === 0.5, 'saved with half a serving' + (e.length ? ` (mult ${e[0].items[0].mult})` : ''));
      await label();
      await pg.fill('#lb-custom', '1 1/2'); await pg.click('#saveLabel'); await sheetGone(pg); await pg.waitForTimeout(300);
      e = (await dbRead(pg)).entries;
      ok(e.length === 2 && e.some(x => x.items[0].mult === 1.5), '1 1/2 saves as 1.5 servings');
      await label();
      await pg.fill('#lb-custom', 'lots'); await pg.click('#saveLabel');
      await pg.waitForSelector('#sheet-panel .err');
      ok(/number/i.test(await pg.textContent('#sheet-panel .err')), 'unreadable servings shows an error');
      ok((await dbRead(pg)).entries.length === 2, 'and nothing is logged for it');
      await ctx.close();
    });

    await section('Supper Board servings and protein add-on', async () => {
      const { ctx, pg } = await open();
      const paste = async p => {
        await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', text(p));
        await pg.click('#sb-read'); await pg.waitForSelector('#sb-add');
      };
      await paste(sample());
      await pg.fill('#sb-serv', '1/2');
      ok(/304 cal/.test(await pg.textContent('#sb-tot')), 'servings 1/2: 304 cal (608 x 0.5), not 7,296');
      ok(!(await pg.isDisabled('#sb-add')), 'Add stays enabled for 1/2');
      await pg.fill('#sb-serv', '1 1/2');
      ok(/912 cal/.test(await pg.textContent('#sb-tot')), 'servings 1 1/2: 912 cal');
      await pg.fill('#sb-serv', '½');
      ok(/304 cal/.test(await pg.textContent('#sb-tot')), 'servings ½: 304 cal');
      await pg.fill('#sb-serv', 'abc');
      ok(await pg.isDisabled('#sb-add'), 'unreadable servings: Add is off');
      await pg.fill('#sb-serv', '1.5');
      ok(/about/i.test(await pg.textContent('label[for="sb-addon"]')), 'the add-on label says "about"');
      await pg.check('#sb-addon');
      const t = await pg.textContent('#sb-tot');
      ok(/996 cal/.test(t) && /Protein 78 g/.test(t), 'add-on on: 912 + 14 g x 4 x 1.5 = 996 cal, protein 78 g (got ' + t.replace(/\s+/g, ' ') + ')');
      await noSide(pg, 'Supper Board sheet');
      await pg.click('#sb-add'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      ok(e.length === 1 && e[0].items[0].kcal === 996 && e[0].items[0].protein === 78, 'the add-on calories are what gets saved (996 cal)' + (e.length ? ` (got ${e[0].items[0].kcal})` : ''));
      await paste(sample());
      await pg.fill('#sb-serv', '1/2'); await pg.click('#sb-add'); await sheetGone(pg); await pg.waitForTimeout(300);
      e = (await dbRead(pg)).entries;
      ok(e.length === 2 && e.some(x => x.items[0].kcal === 304), '1/2 serving is saved as 304 cal');
      await ctx.close();
    });

    await section('Manual numbers', async () => {
      const { ctx, pg } = await open();
      const manual = async () => { await pg.click('#describe'); await pg.waitForSelector('#mn-kcal'); };
      await manual();
      await noSide(pg, 'manual sheet');
      await pg.fill('#mn-name', 'Half a gel'); await pg.fill('#mn-kcal', '1/2'); await pg.fill('#mn-protein', '1,5');
      await pg.click('#mn-add');
      ok(/"1\/2" in Calories logs 0\.5 cal/.test(await pg.textContent('#sheet-panel .err').catch(() => '')), 'Calories 1/2 asks once first');
      await pg.click('#mn-add'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      const got = e.length ? ` (got ${e[0].items[0].kcal}, ${e[0].items[0].protein})` : '';
      ok(e.length === 1 && e[0].items[0].kcal === 0.5 && e[0].items[0].protein === 1.5, 'Calories 1/2 saves 0.5 (not 12) and Protein 1,5 saves 1.5' + got);
      await manual();
      await pg.fill('#mn-name', 'Mystery'); await pg.fill('#mn-kcal', '2 and a bit'); await pg.click('#mn-add');
      await pg.waitForSelector('#sheet-panel .err');
      ok(/number|read/i.test(await pg.textContent('#sheet-panel .err')), 'unreadable Calories shows an error');
      ok((await dbRead(pg)).entries.length === 1, 'and nothing is logged for it');
      await ctx.close();
    });

    await section('Water, Other', async () => {
      const { ctx, pg } = await open();
      const other = async v => { await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', v); await pg.click('#wo-add'); };
      await other('1/2 oz'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      ok(e.length === 1 && e[0].items[0].ml === 15, 'half an ounce typed with its unit is 15 ml (not 12 oz = 355 ml)' + (e.length ? ` (got ${e[0].items[0].ml})` : ''));
      await other('1 1/2 oz'); await sheetGone(pg); await pg.waitForTimeout(300);
      e = (await dbRead(pg)).entries;
      ok(e.length === 2 && e.some(x => x.items[0].ml === 44), '1 1/2 oz is 44 ml');
      await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', '1/2'); await pg.click('#wo-add');
      await pg.waitForSelector('#sheet-panel .err');
      ok(/oz\?/.test(await pg.textContent('#sheet-panel .err')) && (await dbRead(pg)).entries.length === 2, 'a plain "1/2" in the oz setting is questioned, not logged');
      await pg.click('#sh-close');
      await pg.click('#w-other'); await pg.waitForSelector('#wo-amt');
      await pg.fill('#wo-amt', 'lots'); await pg.click('#wo-add');
      await pg.waitForSelector('#sheet-panel .err');
      ok((await dbRead(pg)).entries.length === 2, 'unreadable amount logs nothing');
      await ctx.close();
    });

    // every unit family, read by each kind of amount box (vol = a drink amount, its bare number in the oz or ml setting)
    await section('Units: each kind of box takes its own units and refuses the rest', async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      const hooked = hook('Object.assign(window, { amountIn, parseAmountU, DRINKS });\n');
      await ctx.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      const pg = await ctx.newPage(); pg.on('pageerror', e => errors.push(String(e)));
      await pg.goto(URL); await pg.waitForSelector('#sbPaste');
      const OZ = 29.5735, CUP = 236.588, X = 'refused';
      const UNITS = ['', ' oz', ' fl oz', ' ml', ' L', ' cups', ' g', ' kg', ' lb', 'k'];
      const want = {
        kcal: [2, X, X, X, X, X, X, X, X, 2000],
        g: [2, X, X, X, X, X, 2, X, X, X],
        mg: [2, X, X, X, X, X, X, X, X, X],
        count: [2, X, X, X, X, X, X, X, X, X],
        h: [2, X, X, X, X, X, X, X, X, X],
        'vol oz': [2 * OZ, 2 * OZ, 2 * OZ, 2, 2000, 2 * CUP, X, X, X, X],
        'vol ml': [2, 2 * OZ, 2 * OZ, 2, 2000, 2 * CUP, X, X, X, X]
      };
      for (const [kind, row] of Object.entries(want)){
        const got = await pg.evaluate(([kind, units]) => units.map(u => { const [k, b] = kind.split(' '), r = amountIn('2' + u, k, b);
          return isNaN(r.n) ? (r.err ? 'refused' : 'refused, no message') : r.n; }), [kind, UNITS]);
        UNITS.forEach((u, i) => ok(row[i] === X ? got[i] === X : Math.abs(got[i] - row[i]) < 0.01, `${kind}: "2${u}" → ${row[i] === X ? X : Math.round(row[i] * 100) / 100} (got ${got[i]})`));
      }
      const ex = await pg.evaluate(() => [['2 kcal', 'kcal'], ['250 cal', 'kcal'], ['2 servings', 'count'], ['2x', 'count'], ['1 1/2 servings', 'count'], ['2 mg', 'mg'],
        ['6 hours', 'h'], ['1 liter', 'vol'], ['1 litre', 'vol'], ['1l', 'vol'], ['500ml', 'vol'], ['16 fl. oz.', 'vol'], ['1 cup', 'vol']].map(([t, k]) => amountIn(t, k, 'ml').n));
      ok(JSON.stringify(ex.map(n => Math.round(n))) === JSON.stringify([2, 250, 2, 2, 2, 2, 6, 1000, 1000, 1000, 500, 473, 237]), 'spelled-out units read right: ' + ex.map(n => Math.round(n)).join(', '));
      const msgs = await pg.evaluate(() => ({ k: amountIn('1.5k', 'g').err, w: amountIn('500 g', 'vol', 'oz').err, s: amountIn('30g', 'count').err }));
      ok(/calories/i.test(msgs.k), '"1.5k" in a gram box says k is only for calories: ' + msgs.k);
      ok(/weight/i.test(msgs.w), '"500 g" of water says it is a weight: ' + msgs.w);
      ok(/number of servings/i.test(msgs.s), '"30g" servings asks for a number of servings: ' + msgs.s);
      const u = await pg.evaluate(() => [parseAmountU('2 cups'), parseAmountU('2'), parseAmountU('1.5k'), parseAmountU('2 bananas')]);
      ok(u[0].n === 2 && u[0].unit === 'cup' && u[1].n === 2 && u[1].unit === null && u[2].n === 1500 && u[2].unit === 'k' && isNaN(u[3].n),
        'parseAmountU gives the number and the unit typed (null when none): ' + JSON.stringify(u));
      ok(await pg.evaluate(() => parseAmountU('2 cups').n === 2 && parseAmountU('16 oz').n === 16 && parseAmountU('1.5k').n === 1500), 'parseAmountU reads "2 cups", "16 oz", "1.5k" as before');
      const cola = await pg.evaluate(() => DRINKS.find(d => /cola/i.test(d.name)));
      ok(cola && cola.kcal === 140 && cola.sugar === 39 && cola.carbs === 39, 'built-in cola matches a Coca-Cola can: 140 cal, 39 g sugar (got ' + (cola && cola.kcal) + ')');
      await ctx.close();
    });

    await section('Water, Other: units typed in either setting', async () => {
      const cases = [['1 L', 1000], ['2 cups', 473], ['500 ml', 500], ['16 oz', 473], ['16 fl oz', 473], ['1 liter', 1000], ['1 litre', 1000], ['1l', 1000], ['500ml', 500]];
      for (const unit of ['oz', 'ml']){
        const { ctx, pg } = await open();
        await pg.evaluate(u => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
          t.objectStore('kv').put({ unit: u }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }), unit);
        await pg.reload(); await pg.waitForSelector('#w-other');
        let n = 0;
        for (const [t, ml] of [...cases, ['12', unit === 'oz' ? 355 : 12]]){
          await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', t); await pg.click('#wo-add');
          await sheetGone(pg); await pg.waitForTimeout(150); n++;
          const e = (await dbRead(pg)).entries, last = e.sort((a, z) => a.t - z.t)[e.length - 1];
          ok(e.length === n && last && last.items[0].ml === ml, `${unit} setting: "${t}" logs ${ml} ml (got ${last && last.items[0].ml})`);
        }
        for (const t of ['500 g', '1 kg', '2 lb', '1.5k', '2 bananas']){
          await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', t); await pg.click('#wo-add');
          await pg.waitForSelector('#sheet-panel .err');
          const msg = await pg.textContent('#sheet-panel .err');
          ok((await dbRead(pg)).entries.length === n && msg.length > 10, `${unit} setting: "${t}" is refused with a message: ${msg}`);
          await pg.keyboard.press('Escape'); await sheetGone(pg);
        }
        await ctx.close();
      }
    });

    await section('Servings boxes refuse units', async () => {
      const { ctx, pg } = await open();
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', text(sample())); await pg.click('#sb-read'); await pg.waitForSelector('#sb-add');
      for (const t of ['2 cups', '30g', '1 oz', '12 fl oz', '100 ml', '1 L', '1 kg', '1 lb', '1.5k']){
        await pg.fill('#sb-serv', t);
        ok(await pg.isDisabled('#sb-add') && /number of servings/i.test(await pg.textContent('#sb-tot')), `Supper Board servings "${t}" is refused and says why`);
      }
      for (const [t, kcal] of [['2 servings', 1216], ['2x', 1216], ['1/2', 304]]){
        await pg.fill('#sb-serv', t);
        ok(new RegExp(`^${kcal} cal`).test((await pg.textContent('#sb-tot')).replace(/,/g, '')), `Supper Board servings "${t}" is still read (${kcal} cal)`);
      }
      await ctx.close();
    });

    await section('Label servings: units refused, big counts confirmed', async () => {
      const { ctx, pg } = await open();
      await pg.route('https://api.anthropic.com/**', route => {
        const per = { name: 'Chips', portion: '28 g', kind: 'food', kcal: 160, protein: 2, carbs: 15, fat: 10 };
        const r = { name: 'Chips', serving_size: '28 g', servings_per_container: 8, note: '', per_serving: per };
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn',
          stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(r) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
      });
      await pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log');
        r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await pg.reload(); await pg.waitForSelector('#sbPaste');
      const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      await pg.setInputFiles('#labelcam', { name: 'label.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#lb-custom');
      for (const t of ['30g', '2 cups', '1 oz', '12 fl oz', '100 ml', '1 L', '1 kg', '1 lb', '1.5k']){
        await pg.fill('#lb-custom', t); await pg.click('#saveLabel'); await pg.waitForSelector('#sheet-panel .err');
        ok(/number of servings/i.test(await pg.textContent('#sheet-panel .err')) && (await dbRead(pg)).entries.length === 0, `label servings "${t}" is refused and says why`);
      }
      await pg.fill('#lb-custom', '30'); await pg.click('#saveLabel'); await pg.waitForSelector('#sheet-panel .err');
      ok(/a lot.*30 servings/i.test(await pg.textContent('#sheet-panel .err')) && (await dbRead(pg)).entries.length === 0, '30 servings asks first: ' + await pg.textContent('#sheet-panel .err'));
      await pg.click('#saveLabel'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      ok(e.length === 1 && e[0].items[0].mult === 30, 'tapping Add again logs the 30 servings');
      await pg.setInputFiles('#labelcam', { name: 'label.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#lb-custom');
      await pg.fill('#lb-custom', '2 servings'); await pg.click('#saveLabel'); await sheetGone(pg); await pg.waitForTimeout(300);
      e = (await dbRead(pg)).entries;
      ok(e.length === 2 && e.some(x => x.items[0].mult === 2), '"2 servings" still logs 2');
      await ctx.close();
    });

    await section('Nutrient boxes: k only for calories, each box its own unit', async () => {
      const { ctx, pg } = await open();
      const manual = async (vals) => {
        await pg.click('#describe'); await pg.waitForSelector('#mn-kcal'); await pg.fill('#mn-name', 'Test');
        for (const [k, v] of Object.entries(vals)) await pg.fill('#mn-' + k, v);
        await pg.click('#mn-add');
      };
      let n = 0;
      for (const [vals, field, want] of [[{ kcal: '1.5k' }, 'kcal', 1500], [{ kcal: '250 kcal' }, 'kcal', 250], [{ kcal: '250', protein: '20 g' }, 'protein', 20]]){
        await manual(vals); await sheetGone(pg); await pg.waitForTimeout(200); n++;
        const e = (await dbRead(pg)).entries.sort((a, z) => a.t - z.t), last = e[e.length - 1];
        ok(e.length === n && last.items[0][field] === want, `manual ${field} ${JSON.stringify(vals[field])} saves ${want}`);
      }
      for (const [k, v] of [['fat', '1.5k'], ['protein', '1 oz'], ['carbs', '2 cups'], ['protein', '100 ml'], ['kcal', '250 g'], ['kcal', '1 L'], ['fat', '1 lb']]){
        await manual({ kcal: '250', [k]: v }); await pg.waitForSelector('#sheet-panel .err');
        const msg = await pg.textContent('#sheet-panel .err');
        ok((await dbRead(pg)).entries.length === n && /like/.test(msg), `manual ${k} "${v}" is refused: ${msg}`);
        await pg.keyboard.press('Escape'); await sheetGone(pg);
      }
      await ctx.close();
    });

    await section('Settings boxes read units the same way', async () => {
      const { ctx, pg } = await open();
      const kv = () => pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log');
        r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get('settings'); q.onsuccess = () => { r.result.close(); res(q.result || {}); }; }; }));
      await pg.click('#tab-settings'); await pg.waitForSelector('#t-kcal');
      const save = async (vals) => { for (const [id, v] of Object.entries(vals)) await pg.fill(id, v); await pg.click('#saveTargets'); await pg.waitForTimeout(200); };
      await save({ '#t-kcal': '2.2k', '#t-water': '2 L' });
      let s = await kv();
      ok(s.kcal === 2200 && s.waterMl === 2000, `targets: calories "2.2k" → 2200, water "2 L" → 2000 ml (got ${s.kcal}, ${s.waterMl})`);
      await save({ '#t-kcal': '2200', '#t-water': '64 oz' });
      s = await kv(); ok(s.waterMl === 1893, `water goal "64 oz" → 1893 ml (got ${s.waterMl})`);
      for (const [id, v] of [['#t-protein', '1.5k'], ['#t-water', '3 kg'], ['#t-fat', '2 cups'], ['#t-kcal', '2000 g']]){
        await pg.click('#tab-today'); await pg.click('#tab-settings'); await pg.waitForSelector('#t-kcal');
        const before = JSON.stringify(await kv());
        await save({ [id]: v });
        ok(!(await pg.isHidden('#tErr')) && JSON.stringify(await kv()) === before, `targets ${id} "${v}" is refused: ${await pg.textContent('#tErr')}`);
      }
      await pg.click('#tab-today'); await pg.click('#tab-settings'); await pg.waitForSelector('#sw-caffeine');
      if (!(await pg.$('#c-hours'))) await pg.click('#sw-caffeine');
      await pg.waitForSelector('#c-hours');
      await pg.fill('#c-hours', '6 h'); await pg.fill('#c-max', '300 mg'); await pg.click('#saveCaffeine'); await pg.waitForTimeout(200);
      s = await kv(); ok(s.cutoffHours === 6 && s.caffeineMax === 300, `caffeine "300 mg", "6 h" saved (got ${s.caffeineMax}, ${s.cutoffHours})`);
      await pg.fill('#c-hours', '6 cups'); await pg.click('#saveCaffeine'); await pg.waitForTimeout(200);
      ok((await kv()).cutoffHours === 6 && /hours/i.test(await pg.textContent('.toast')), 'caffeine hours "6 cups" is refused');
      await ctx.close();
    });

    await section('Item editor boxes read units like the rest', async () => {
      const { ctx, pg } = await open();
      await pg.click('#describe'); await pg.waitForSelector('#mn-kcal'); await pg.fill('#mn-name', 'Toast'); await pg.fill('#mn-kcal', '100'); await pg.click('#mn-add'); await sheetGone(pg);
      await pg.click('#drinksBtn'); await pg.click('.drinkbtn:has-text("Cola")'); await sheetGone(pg); await pg.waitForTimeout(300);
      const es = (await dbRead(pg)).entries, food = es.find(e => e.title === 'Toast'), water = es.find(e => e !== food);
      ok(water && water.items[0].kcal === 140, 'the built-in Cola logs 140 cal' + (water ? ` (got ${water.items[0].kcal})` : ''));
      await pg.click(`#e-${food.id}`); await pg.waitForSelector('#ed-0'); await pg.click('#ed-0'); await pg.waitForSelector('#f-0-protein');
      await pg.fill('#f-0-protein', '1.5k'); await pg.click('#f-0-fat');
      ok(/calories/i.test(await pg.textContent('.ferr') || ''), 'editor protein "1.5k" shows "k is only for calories"');
      await pg.fill('#f-0-protein', '2 cups'); await pg.click('#f-0-fat');
      ok(await pg.locator('.ferr').count() === 1, 'editor protein "2 cups" is refused');
      await pg.fill('#f-0-protein', '12 g'); await pg.fill('#f-0-kcal', '0.2k'); await pg.click('#f-0-fat');
      await pg.click('#saveEdit'); await sheetGone(pg); await pg.waitForTimeout(300);
      let it = (await dbRead(pg)).entries.find(e => e.id === food.id || e.title === 'Toast').items[0];
      ok(it.protein === 12 && it.kcal === 200, `editor "12 g" protein and "0.2k" calories save 12 and 200 (got ${it.protein}, ${it.kcal})`);
      await pg.click(`#e-${water.id}`); await pg.waitForSelector('#ed-0'); await pg.click('#ed-0'); await pg.waitForSelector('#f-0-ml');
      await pg.fill('#f-0-ml', '1 L'); await pg.click('#f-0-kcal');
      await pg.click('#saveEdit'); await sheetGone(pg); await pg.waitForTimeout(300);
      it = (await dbRead(pg)).entries.find(e => e.items[0].kind !== 'food').items[0];
      ok(it.ml === 1000, `editor volume "1 L" saves 1000 ml (got ${it.ml})`);
      await ctx.close();
    });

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
