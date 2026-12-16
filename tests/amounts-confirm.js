// Amounts and second-tap confirms: the editor's Other multiplier (¾, 2 1/2, 3), Supper Board meals over 5,000 cal ask once,
// Supper Board numbers over the cap are called wrong (not missing), typed calories checked against protein, carbs, fat and alcohol,
// "Use N cal" for a typed alcoholic drink with no calories, one confirm listing every reason, typed drink types (Water 1.5 L counts 1,500 ml),
// the water reminder's "every N hours" and a caffeine limit of 0 refused with a message.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/amounts-confirm.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 12100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const AT = new Date(2026, 11, 15, 12, 10), TODAY = keyOf(AT);

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
let nextId = 0;
const payload = o => ({ v: 1, id: `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`, sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner',
  name: 'Lasagna', recipeId: 'r-1', servingsEaten: 1, recipeServings: 8, perServing: { kcal: 608, protein: 38, carbs: 6, fat: 49 }, ingredients: ['pasta', 'beef'], ...o });
const sbText = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;
const dbEntries = pg => pg.evaluate(() => new Promise(res => {
  const r = indexedDB.open('fuel-log');
  r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date }))); };
    t.oncomplete = () => { db.close(); res(out); }; };
}));
const kvPut = (pg, o) => pg.evaluate(o => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
  for (const [k, v] of Object.entries(o)) t.objectStore('kv').put(v, k); t.oncomplete = () => { r.result.close(); res(); }; }; }), o);

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    // the app keeps everything inside one closure: serve a copy that exposes a few names and counts Add to Calendar instead of opening it
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'openCalendarFile = () => { window.__cal = (window.__cal || 0) + 1; };\n' +
      'Object.assign(window, { S, render, makeEntry, addEntry, openExistingEdit, todayKey, sbReview, sumItems, entriesOf });\n' + src.slice(at);
    const errors = [];
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await ctx.route('https://api.anthropic.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message',
        role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
        content: [{ type: 'text', text: JSON.stringify(opts.meal || {}) }] }) }));
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.clock.install({ time: AT });
      await pg.goto(URL0); await pg.waitForSelector('#sbPaste');
      const kv = { settings: { quick: false, caffeine: true, ...(opts.settings || {}) }, ...(opts.key ? { secret: 'sk-test' } : {}) };
      await kvPut(pg, kv); await pg.reload(); await pg.waitForSelector('#sbPaste');
      return { ctx, pg };
    };
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const sheetOpen = pg => pg.evaluate(() => !!S.sheet);
    const errText = async pg => (await pg.$('#sheet .err')) ? (await pg.textContent('#sheet .err')) || '' : '';
    const toastText = async pg => (await pg.textContent('#toast')) || '';
    // the Add food form with typed numbers; drink: { amt, abv, type }
    const manual = async (pg, name, vals, drink) => {
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.fill('#mn-name', name);
      for (const [k, v] of Object.entries(vals)) await pg.fill('#mn-' + k, String(v));
      if (drink){
        await pg.click('#mn-drink'); await pg.waitForSelector('#mn-amt'); await pg.fill('#mn-amt', drink.amt);
        if (drink.type) await pg.click('#mn-dt-' + drink.type);
        if (drink.abv){ await pg.click('#mn-alc'); await pg.waitForSelector('#mn-abv'); await pg.fill('#mn-abv', drink.abv); }
      }
      await pg.click('#mn-add'); await pg.waitForTimeout(200);
    };
    const named = async (pg, title) => (await dbEntries(pg)).filter(e => e.title === title);

    await section('Entry editor: an Other chip takes ¾, 2 1/2 and 3, capped by the multiplier limit', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(() => { const e = makeEntry(todayKey(), 'meal', [{ name: 'Pizza', portion: '1 slice', kind: 'food', ml: 0, kcal: 300, protein: 12, carbs: 36, fat: 12, mult: 1 }],
        { title: 'Pizza', meal: 'lunch', src: 'manual', exact: true, reviewed: true }); addEntry(todayKey(), e); openExistingEdit(e.id); window.__id = e.id; });
      await pg.waitForSelector('#m-0-o');
      ok(/Other/.test(await pg.textContent('#m-0-o')), 'the editor has an Other chip next to ¼ ⅓ ½ 1× 1½ 2×');
      await pg.click('#ed-0'); await pg.click('#m-0-o'); await pg.waitForSelector('#mo-0');
      await pg.fill('#mo-0', '¾'); await pg.click('#mo-use-0'); await pg.waitForTimeout(100);
      let st = await pg.evaluate(() => ({ m: S.sheet.draft.items[0].mult, chip: document.querySelector('#m-0-o').textContent, pressed: document.querySelector('#m-0-o').getAttribute('aria-pressed'),
        logs: (document.querySelector('#lg-0-kcal') || {}).textContent || '', hidden: (document.querySelector('#lg-0-kcal') || {}).hidden }));
      ok(st.m === 0.75 && /¾/.test(st.chip) && st.pressed === 'true', '¾ sets the multiplier to 0.75 and the chip shows ¾: ' + JSON.stringify(st));
      ok(/Logs 225 \(at ¾\)/.test(st.logs) && !st.hidden, 'the "Logs N (at ×)" line follows: ' + st.logs);
      await pg.click('#m-0-o'); await pg.fill('#mo-0', '2 1/2'); await pg.click('#mo-use-0'); await pg.waitForTimeout(100);
      st = await pg.evaluate(() => ({ m: S.sheet.draft.items[0].mult, chip: document.querySelector('#m-0-o').textContent, logs: document.querySelector('#lg-0-kcal').textContent }));
      ok(st.m === 2.5 && /2½/.test(st.chip) && /Logs 750 \(at 2½\)/.test(st.logs), '2 1/2 → 2.5: ' + JSON.stringify(st));
      await pg.click('#m-0-o'); await pg.fill('#mo-0', '2.5'); await pg.click('#mo-use-0'); await pg.waitForTimeout(100);
      ok(await pg.evaluate(() => S.sheet.draft.items[0].mult) === 2.5, '2.5 typed as a decimal also works');
      await pg.click('#m-0-o'); await pg.fill('#mo-0', '5000'); await pg.click('#mo-use-0'); await pg.waitForTimeout(100);
      const err = (await pg.$('#mo-err-0')) ? await pg.textContent('#mo-err-0') : '';
      ok(/1,000/.test(err) && await pg.evaluate(() => S.sheet.draft.items[0].mult) === 2.5, 'over the 1,000× limit is refused with a message: ' + err);
      await pg.fill('#mo-0', 'lots'); await pg.click('#mo-use-0'); await pg.waitForTimeout(100);
      ok(await pg.evaluate(() => S.sheet.draft.items[0].mult) === 2.5 && !!(await pg.$('#mo-err-0')), 'unreadable text is refused');
      await pg.fill('#mo-0', '3'); await pg.press('#mo-0', 'Enter'); await pg.waitForTimeout(100);
      ok(await pg.evaluate(() => S.sheet.draft.items[0].mult) === 3 && /3×/.test(await pg.textContent('#m-0-o')), 'Enter in the box uses 3');
      await pg.click('#m-0-3'); await pg.waitForTimeout(100);
      ok(/Other/.test(await pg.textContent('#m-0-o')) && await pg.evaluate(() => S.sheet.draft.items[0].mult) === 1, 'tapping 1× goes back, and the chip says Other again');
      await pg.click('#m-0-o'); await pg.fill('#mo-0', '¾'); await pg.click('#mo-use-0'); await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      const e = (await dbEntries(pg)).find(x => x.title === 'Pizza');
      ok(e && e.items[0].mult === 0.75, 'saved at ¾: ' + (e && e.items[0].mult));
      const min = await pg.evaluate(() => Math.min(...[...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect().height)));
      ok(!(await sheetOpen(pg)) || min >= 44, 'targets stay at least 44 px');
      await ctx.close();
    });

    await section('Supper Board: 20 servings (12,160 cal) asks once before logging', async () => {
      const { ctx, pg } = await open();
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(payload({ servingsEaten: 20 }))); await pg.click('#sb-read');
      await pg.waitForSelector('#sb-add'); await pg.click('#sb-add'); await pg.waitForTimeout(200);
      const err = await errText(pg);
      ok(/That's a lot — 12,160 cal\? Tap Add again to log it\./.test(err) && !(await named(pg, 'Lasagna')).length, 'first tap asks and logs nothing: ' + err);
      await pg.click('#sb-add'); await pg.waitForTimeout(300);
      const e = await named(pg, 'Lasagna');
      ok(e.length === 1 && e[0].items[0].kcal === 12160, 'the second tap logs 12,160 cal');
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(payload({ name: 'Soup', servingsEaten: 2 }))); await pg.click('#sb-read');
      await pg.waitForSelector('#sb-add'); await pg.click('#sb-add'); await pg.waitForTimeout(300);
      ok((await named(pg, 'Soup')).length === 1, 'an ordinary meal logs on the first tap');
      await ctx.close();
    });

    await section('Supper Board: a Claude estimate over 5,000 cal asks once in the editor', async () => {
      const big = { title: 'Feast', description: 'x', confidence: 'medium', note: '', items: [{ name: 'Feast', portion: '20 servings', kind: 'food', drink_type: 'none', ml: 0,
        alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 12160, protein: 760, carbs: 120, fat: 980, fiber: 0, sugar: 0, sodium_mg: 0 }] };
      const { ctx, pg } = await open({ key: true, meal: big });
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(payload({ name: 'Feast', servingsEaten: 20, perServing: null })));
      await pg.click('#sb-read'); await pg.waitForSelector('#sb-est'); await pg.click('#sb-est'); await pg.waitForSelector('#saveEdit');
      await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      const msg = (await pg.$('#ed-big')) ? await pg.textContent('#ed-big') : '';
      ok(/12,160 cal/.test(msg) && !(await named(pg, 'Feast')).length, 'the estimate asks first: ' + msg);
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok((await named(pg, 'Feast')).length === 1, 'and logs on the second tap');
      await ctx.close();
    });

    await section('Supper Board: numbers over the cap are called wrong, not missing', async () => {
      const { ctx, pg } = await open();
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text');
      await pg.fill('#sb-text', sbText(payload({ name: 'Odd', perServing: { kcal: 5001, protein: 30, carbs: 20, fat: 10 } }))); await pg.click('#sb-read');
      await pg.waitForSelector('#sb-man');
      const note = await pg.textContent('#sheet .panel, #sheet');
      ok(/5,001 cal a serving is more than Fuel Log accepts/.test(note) && !/didn't send numbers/.test(note), 'says the numbers looked wrong: ' + (note.replace(/\s+/g, ' ').match(/The numbers[^.]*\./) || [''])[0]);
      await pg.reload(); await pg.waitForSelector('#sbPaste');
      await pg.evaluate(() => sbReview()); await pg.waitForSelector('#sb-man');
      ok(/5,001 cal a serving/.test(await pg.textContent('#sheet')), 'still says so after a reload (the waiting meal is kept)');
      await pg.click('#sb-man'); await pg.waitForSelector('#mn-kcal');
      ok(await pg.inputValue('#mn-name') === 'Odd', 'Enter the numbers opens with the name filled in');
      await ctx.close();
    });

    await section('Typed calories are checked against protein, carbs, fat and alcohol', async () => {
      const { ctx, pg } = await open();
      await manual(pg, 'Shake', { kcal: '1/2', protein: '17.5', carbs: '6' });
      let err = await errText(pg);
      ok(/add up to about 94 cal/.test(err) && !(await named(pg, 'Shake')).length, 'kcal "1/2" with P 17.5 and C 6 asks first: ' + err);
      ok(/Use 94 cal/.test((await pg.$('#mn-use')) ? await pg.textContent('#mn-use') : ''), 'and offers Use 94 cal');
      await pg.click('#mn-use'); await pg.waitForTimeout(300);
      let e = await named(pg, 'Shake');
      ok(e.length === 1 && e[0].items[0].kcal === 94, 'Use 94 cal logs 94: ' + (e[0] && e[0].items[0].kcal));
      await manual(pg, 'Label', { kcal: '120', protein: '30', carbs: '5', fat: '10' });
      err = await errText(pg);
      ok(/120 cal doesn't match/.test(err), '120 cal with 30/5/10 (230 cal) asks: ' + err);
      await pg.click('#mn-add'); await pg.waitForTimeout(300);
      e = await named(pg, 'Label');
      ok(e.length === 1 && e[0].items[0].kcal === 120, 'the second tap logs 120 as typed');
      await manual(pg, 'Hazy IPA', { kcal: '250', protein: '2', carbs: '0', fat: '0' }, { amt: '16 oz', abv: '7' });
      ok(!(await sheetOpen(pg)) && (await named(pg, 'Hazy IPA')).length === 1, 'a typed 16 oz 7% beer with 250 cal (P 2, C 0, F 0) logs at once: alcohol counts');
      await manual(pg, 'Ordinary', { kcal: '450', protein: '30' });
      ok(!(await sheetOpen(pg)) && (await named(pg, 'Ordinary')).length === 1, 'only some macros typed, under the calories: logs at once');
      await manual(pg, 'Close', { kcal: '500', protein: '30', carbs: '50', fat: '15' });
      ok(!(await sheetOpen(pg)) && (await named(pg, 'Close')).length === 1, '500 cal vs 455 from macros: logs at once');
      await manual(pg, 'Plain', { kcal: '300' });
      ok(!(await sheetOpen(pg)) && (await named(pg, 'Plain')).length === 1, 'no macros typed: no check');
      await manual(pg, 'Zeros', { kcal: '300', protein: '0', carbs: '0', fat: '0' });
      ok(!(await sheetOpen(pg)) && (await named(pg, 'Zeros')).length === 1, 'macros all zero: no check');
      await manual(pg, 'Small', { kcal: '10', protein: '5', carbs: '5' });
      ok(!(await sheetOpen(pg)) && (await named(pg, 'Small')).length === 1, 'differs by less than 50 cal: logs at once');
      await ctx.close();
    });

    await section('A typed alcoholic drink with no calories offers Use N cal; one confirm lists every reason', async () => {
      const { ctx, pg } = await open();
      await manual(pg, 'Hazy IPA', {}, { amt: '16 oz', abv: '7' });
      let err = await errText(pg), use = (await pg.$('#mn-use')) ? await pg.textContent('#mn-use') : '', note = (await pg.$('#mn-usenote')) ? await pg.textContent('#mn-usenote') : '';
      ok(/alcohol alone is about 183 cal/.test(err) && /Use 2[45]\d cal/.test(use) && /typical beer carbs/.test(note), `beer: ${err} | ${use} | ${note}`);
      await pg.click('#mn-use'); await pg.waitForTimeout(300);
      let e = await named(pg, 'Hazy IPA');
      ok(e.length === 1 && e[0].items[0].kcal >= 240 && e[0].items[0].kcal <= 260 && e[0].items[0].carbs > 0, 'Use logs the beer with its typical carbs: ' + (e[0] && e[0].items[0].kcal));
      await manual(pg, 'Vodka soda', {}, { amt: '8 oz', abv: '10' });
      use = (await pg.$('#mn-use')) ? await pg.textContent('#mn-use') : ''; note = (await pg.$('#mn-usenote')) ? await pg.textContent('#mn-usenote') : '';
      ok(/Use 131 cal/.test(use) && /alcohol alone/.test(note), `unknown kind: the alcohol alone, and it says so: ${use} | ${note}`);
      await pg.click('#mn-add'); await pg.waitForTimeout(300);
      e = await named(pg, 'Vodka soda');
      ok(e.length === 1 && e[0].items[0].kcal === 0, 'Add again still logs what was typed');
      await manual(pg, 'Bulk', { kcal: '6000', protein: '10', carbs: '10', fat: '10' });
      err = await errText(pg);
      ok(/That's a lot — 6,000 cal\?/.test(err) && /add up to about 170 cal/.test(err) && /Tap Add again/.test(err), 'two reasons in one message: ' + err);
      await pg.click('#mn-add'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await named(pg, 'Bulk')).length === 1, 'one second tap logs it (no chain of confirms)');
      await ctx.close();
    });

    await section('Typed drinks: a drink type, guessed from the name or picked', async () => {
      const { ctx, pg } = await open({ settings: { unit: 'oz', countDrinks: true } });
      const water = () => pg.evaluate(() => Math.round(sumItems(entriesOf(todayKey()).flatMap(e => e.items)).water));
      await manual(pg, 'Water', {}, { amt: '1.5 L' });
      let e = await named(pg, 'Water');
      ok(e.length === 1 && e[0].items[0].dtype === 'water' && await water() === 1500, `typed "Water, 1.5 L" counts 1,500 ml (${await water()})`);
      await manual(pg, 'Cold brew', { kcal: '5' }, { amt: '16 oz' });
      e = await named(pg, 'Cold brew');
      ok(e.length === 1 && e[0].items[0].dtype === 'coffee', 'cold brew is guessed as coffee: ' + (e[0] && e[0].items[0].dtype));
      await manual(pg, 'Mystery', {}, { amt: '12 oz', type: 'tea' });
      e = await named(pg, 'Mystery');
      ok(e.length === 1 && e[0].items[0].dtype === 'tea', 'a picked type wins: ' + (e[0] && e[0].items[0].dtype));
      await manual(pg, 'Lemonade', { kcal: '150' }, { amt: '12 oz' });
      e = await named(pg, 'Lemonade');
      ok(e.length === 1 && e[0].items[0].dtype === 'other', 'anything else is Other');
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.click('#mn-drink'); await pg.waitForSelector('#mn-dt-water');
      await pg.fill('#mn-name', 'Green tea');
      ok(await pg.getAttribute('#mn-dt-tea', 'aria-pressed') === 'true', 'the guess shows on the chips as the name is typed');
      const h = await pg.evaluate(() => Math.min(...[...document.querySelectorAll('[id^="mn-dt-"]')].map(b => b.getBoundingClientRect().height)));
      ok(h >= 44, 'drink type chips are at least 44 px: ' + h);
      await pg.click('#mn-alc'); await pg.waitForSelector('#mn-abv');
      ok(!(await pg.$('#mn-dt-water')), 'an alcoholic drink has no type chips (alcohol never counts toward water)');
      await ctx.close();
    });

    await section('Settings: water reminder every N hours outside 1–6 and a caffeine limit of 0 are refused with a message', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(() => { S.tab = 'settings'; render(); window.__cal = 0; });
      await pg.waitForSelector('#rw-every');
      await pg.fill('#rw-every', '8'); await pg.press('#rw-every', 'Tab'); await pg.waitForTimeout(150);
      let msg = (await pg.$('#rw-err')) ? await pg.textContent('#rw-err') : '';
      ok(/1 to 6 hours/.test(msg), 'every 8 hours shows a message: ' + msg);
      await pg.click('#calAdd'); await pg.waitForTimeout(150);
      ok(await pg.evaluate(() => window.__cal) === 0 && /1 to 6 hours/.test(await toastText(pg)), 'and Add to Calendar is refused: ' + await toastText(pg));
      await pg.fill('#rw-every', '0'); await pg.press('#rw-every', 'Tab'); await pg.waitForTimeout(150);
      await pg.click('#calAdd'); await pg.waitForTimeout(150);
      ok(await pg.evaluate(() => window.__cal) === 0, 'every 0 hours is refused too');
      await pg.fill('#rw-every', '3'); await pg.press('#rw-every', 'Tab'); await pg.waitForTimeout(150);
      ok(!(await pg.$('#rw-err')) && /9:00 AM, 12:00 PM, 3:00 PM, 6:00 PM/.test(await pg.textContent('body')), 'every 3 hours lists the times');
      await pg.click('#calAdd'); await pg.waitForTimeout(150);
      ok(await pg.evaluate(() => window.__cal) === 1, 'and adds to Calendar');
      await pg.fill('#c-max', '300'); await pg.click('#saveCaffeine'); await pg.waitForTimeout(150);
      await pg.fill('#c-max', '0'); await pg.click('#saveCaffeine'); await pg.waitForTimeout(150);
      msg = await toastText(pg);
      ok(await pg.evaluate(() => S.settings.caffeineMax) === 300 && /at least 1 mg/.test(msg), 'a caffeine limit of 0 is refused, not saved as 400: ' + msg);
      await pg.fill('#c-max', ''); await pg.click('#saveCaffeine'); await pg.waitForTimeout(150);
      ok(await pg.evaluate(() => S.settings.caffeineMax) === 300, 'an empty limit is refused too');
      await pg.fill('#c-max', '200'); await pg.click('#saveCaffeine'); await pg.waitForTimeout(150);
      ok(await pg.evaluate(() => S.settings.caffeineMax) === 200, '200 mg saves');
      await ctx.close();
    });

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++; console.log('  FAIL (setup) ' + (e && e.message || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll amounts-confirm checks passed');
  process.exit(failed ? 1 : 0);
})();
