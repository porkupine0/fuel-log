// Between midnight and 4 AM a Supper Board meal sent for today offers Today and Yesterday, Yesterday chosen (4:00 AM is daytime); a label added
// to yesterday says so; a late quick snap's toast has Today and Undo. In a sheet, the one-tap amount check (Copy to today, Add it again) speaks
// in the sheet's live region, tied to the button, instead of a toast outside the dialog.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/night8.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { hook } = require('./_hook');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 16100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'America/New_York';
const D16 = '2026-12-16', D15 = '2026-12-15', D14 = '2026-12-14';
const at = hm => `${D16}T${hm}:00-05:00`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const cl = o => ({ name: 'Granola bar', portion: '1 bar', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 190,
  protein: 4, carbs: 29, fat: 7, fiber: 2, sugar: 9, sodium_mg: 90, ...o });
const LABEL = { name: 'Granola bar', serving_size: '1 bar (40 g)', servings_per_container: 6, per_serving: cl(), note: '', caffeine_source: 'none', estimated: [] };
const item = o => ({ name: 'Big burrito', portion: '1 burrito', kind: 'food', dtype: 'none', ml: 0, alcohol: false, std: 0, mult: 1, kcal: 6000, protein: 40,
  carbs: 60, fat: 20, fiber: 5, sugar: 4, sodium: 800, caffeine: 0, ...o });
const entry = (id, date, hm, o) => ({ id, t: new Date(`${date}T${hm}:00-05:00`).getTime(), type: 'meal', meal: 'lunch', title: 'Big burrito', desc: '',
  src: 'manual', exact: true, reviewed: true, items: [item()], ...o });
const sbLine = (id, date, meal = 'dinner') => 'SBFL1:' + JSON.stringify({ v: 1, id, sentAt: '2026-12-16T06:00:00Z', date, meal, name: 'Skirt steak',
  recipeId: null, servingsEaten: 1, recipeServings: 4, perServing: { kcal: 608, protein: 38, carbs: 6, fat: 49 }, ingredients: null });

const dbEntries = pg => pg.evaluate(() => new Promise(res => {
  const r = indexedDB.open('fuel-log');
  r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date }))); };
    t.oncomplete = () => { db.close(); res(out); }; };
}));
const put = (pg, store, o) => pg.evaluate(([store, o]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
  const t = r.result.transaction(store, 'readwrite'); for (const [k, v] of Object.entries(o)) t.objectStore(store).put(v, k);
  t.oncomplete = () => { r.result.close(); res(); }; }; }), [store, o]);
const hm = t => new Date(t).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const errors = [];
    const open = async (time, opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: TZ, locale: 'en-US' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      if (opts.hooked) await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hook('window.__S = S;\n') }));
      await ctx.route('https://api.anthropic.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1',
        type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(LABEL) }],
        usage: { input_tokens: 1, output_tokens: 1 } }) }));
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.clock.install({ time: new Date(time) });
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      if (opts.days) await put(pg, 'days', Object.fromEntries(Object.entries(opts.days).map(([date, entries]) => [date, { date, entries }])));
      if (opts.kv) await put(pg, 'kv', opts.kv);
      if (opts.days || opts.kv){ await pg.reload(); await pg.waitForSelector('#describe'); }
      await pg.evaluate(() => { window.__toasts = []; new MutationObserver(() => { const s = document.querySelector('#toast span'); if (s) window.__toasts.push(s.textContent); })
        .observe(document.querySelector('#toast'), { childList: true, subtree: true, characterData: true }); });
      return { ctx, pg };
    };
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const toasts = pg => pg.evaluate(() => window.__toasts);
    const pressed = (pg, sel) => pg.getAttribute(sel, 'aria-pressed').then(v => v === 'true', () => false);
    const paste = async (pg, line) => {
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', line); await pg.click('#sb-read'); await pg.waitForSelector('#sb-add');
    };

    await section('1:00 AM: a Supper Board meal sent for today offers Today and Yesterday, Yesterday chosen, and goes on last night at dinner time', async () => {
      const { ctx, pg } = await open(at('01:00'));
      await paste(pg, sbLine('sb1', D16));
      ok(await pg.locator('#sbd-today').count() === 1 && await pg.locator('#sbd-plan').count() === 1, 'two day chips');
      ok(await pressed(pg, '#sbd-plan') && /Yesterday/.test(await pg.textContent('#sbd-plan')), 'Yesterday is chosen');
      ok(/Add to yesterday/.test(await pg.textContent('#sb-add')), 'the button says "Add to yesterday"');
      await pg.click('#sb-add'); await pg.waitForTimeout(400);
      const e = (await dbEntries(pg)).find(x => x.sbId === 'sb1');
      ok(e && e.day === D15 && hm(e.t) === '18:30' && e.meal === 'dinner', `on yesterday at dinner's usual time (got ${e && e.day} ${e && hm(e.t)} ${e && e.meal})`);
      ok((await toasts(pg)).some(t => /Added Skirt steak to yesterday/.test(t)), 'the toast names yesterday');
      await ctx.close();
    });

    await section('1:00 AM: Today puts it on the new day; at 4:00 AM exactly a meal for today has no day chips and goes on today', async () => {
      let { ctx, pg } = await open(at('01:00'));
      await paste(pg, sbLine('sb2', D16));
      await pg.click('#sbd-today'); await pg.click('#sb-add'); await pg.waitForTimeout(400);
      let e = (await dbEntries(pg)).find(x => x.sbId === 'sb2');
      ok(e && e.day === D16, `Today: on the new day (got ${e && e.day})`);
      await ctx.close();
      ({ ctx, pg } = await open(at('04:00')));
      await paste(pg, sbLine('sb3', D16));
      ok(await pg.locator('#sbd-today').count() === 0, 'no day chips at 4:00 AM');
      await pg.click('#sb-add'); await pg.waitForTimeout(400);
      e = (await dbEntries(pg)).find(x => x.sbId === 'sb3');
      ok(e && e.day === D16 && hm(e.t) === '04:00', `on today at 4:00 (got ${e && e.day} ${e && hm(e.t)})`);
      await ctx.close();
    });

    await section('4:00 AM exactly: a water button is daytime (today at 4:00, no Today button)', async () => {
      const { ctx, pg } = await open(at('04:00'));
      await pg.click('[data-act="water"]'); await pg.waitForTimeout(400);
      const e = (await dbEntries(pg))[0];
      ok(e && e.day === D16 && hm(e.t) === '04:00', `today at 4:00 (got ${e && e.day} ${e && hm(e.t)})`);
      ok(await pg.locator('#toast-more').count() === 0, 'no Today button');
      await ctx.close();
    });

    await section('12:30 AM: a label put on yesterday says so in its toast', async () => {
      const { ctx, pg } = await open(at('00:30'), { kv: { secret: 'sk-test', settings: { quick: false } } });
      await pg.setInputFiles('#labelcam', { name: 'l.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#saveLabel');
      await pg.click('#saveLabel'); await pg.waitForSelector('#sheet', { state: 'hidden' }); await pg.waitForTimeout(300);
      const e = (await dbEntries(pg))[0];
      ok(e && e.day === D15, `on yesterday (got ${e && e.day})`);
      ok((await toasts(pg)).some(t => /Added Granola bar to yesterday/.test(t)), `toast: "${(await toasts(pg)).pop()}"`);
      ok(await pg.locator('#toast-undo').count() === 1, 'with Undo');
      await ctx.close();
    });

    await section('12:30 AM: a quick snap on yesterday has Today and Undo; Today moves it to the new day, Undo takes it off', async () => {
      const kv = { secret: 'sk-test', settings: { quick: true, askPhoto: false } };
      let { ctx, pg } = await open(at('00:30'), { kv });
      await ctx.route('https://api.anthropic.com/**', r => r.abort()); // the read waits, so the entry stays as snapped
      await pg.setInputFiles('#cam', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#toast-more');
      ok(/yesterday/.test(await pg.textContent('#toast span')) && await pg.textContent('#toast-more') === 'Today' && await pg.locator('#toast-undo').count() === 1,
        'the toast says yesterday, with Today and Undo');
      await pg.click('#toast-more'); await pg.waitForTimeout(400);
      let all = await dbEntries(pg);
      ok(all.length === 1 && all[0].day === D16, `Today: the photo is on the new day (got ${all.map(x => x.day)})`);
      await ctx.close();
      ({ ctx, pg } = await open(at('00:30'), { kv }));
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      await pg.setInputFiles('#cam', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#toast-undo');
      await pg.click('#toast-undo'); await pg.waitForTimeout(400);
      all = await dbEntries(pg);
      ok(all.length === 0, `Undo: nothing left (got ${all.length})`);
      await ctx.close();
    });

    await section('In the item editor, "Add it again" over 5,000 cal asks in the sheet (live region, tied to the button), and a second tap logs it', async () => {
      const { ctx, pg } = await open(at('12:00'), { days: { [D16]: [entry('b1', D16, '11:00')] } });
      await pg.click('#e-b1'); await pg.waitForSelector('#copyAgain');
      await pg.click('#copyAgain'); await pg.waitForTimeout(200);
      const live = (await pg.textContent('.err')).trim(), moved = await pg.evaluate(() => document.activeElement.id);
      ok(/That's a lot — 6,000 cal\? Tap Add it again once more to log it\./.test(live) && moved === 'copyAgain', `the sheet says it, and focus goes to the button ("${live}")`);
      ok(!(await toasts(pg)).some(t => /a lot/.test(t)), 'not as a toast');
      ok(await pg.isVisible('#sheet'), 'the sheet stays open');
      const desc = await pg.getAttribute('#copyAgain', 'aria-describedby') || '', errId = await pg.$eval('#sheet .err', p => p.id).catch(() => '');
      ok(errId && desc.split(' ').includes(errId), 'the message is tied to the button');
      ok(await pg.evaluate(() => document.activeElement && document.activeElement.id) === 'copyAgain', 'focus stays on the button');
      await pg.click('#copyAgain'); await pg.waitForSelector('#sheet', { state: 'hidden' }); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).length === 2, 'the second tap logs it');
      await ctx.close();
    });

    await section('"Copy to today" over the max is refused in the sheet, not by a toast', async () => {
      const { ctx, pg } = await open(at('12:00'), { days: { [D14]: [entry('h1', D14, '12:00', { items: [item({ kcal: 300, mult: 600 })] })] }, hooked: true });
      // load caps the stored item at 150,000 cal, so it is set over the max in memory to check the guard
      await pg.evaluate(() => { for (const d of window.__S.days.values()) for (const e of d.entries) if (e.id === 'h1') e.items[0].mult = 600; });
      await pg.click('#prevDay'); await pg.click('#prevDay'); await pg.click('#e-h1'); await pg.waitForSelector('#copyToday');
      await pg.click('#copyToday'); await pg.waitForTimeout(200);
      const live = (await pg.textContent('.err')).trim();
      ok(/^Not added\. 600 × Big burrito logs 180,000 cal/.test(live), `refused in the sheet ("${live}")`);
      ok(!(await toasts(pg)).some(t => /Not added/.test(t)), 'not as a toast');
      await pg.click('#copyToday'); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).length === 1, 'a second tap still adds nothing');
      await ctx.close();
    });

    await section('Off a sheet, One tap still asks by toast', async () => {
      const SAVED = [{ id: 'sv1', title: 'Big burrito', type: 'meal', desc: '', exact: false, items: [item()] }];
      const { ctx, pg } = await open(at('12:00'), { kv: { saved: SAVED } });
      await pg.click('#sv-sv1'); await pg.waitForTimeout(200);
      ok((await toasts(pg)).some(t => /That's a lot — 6,000 cal\? Tap it again/.test(t)), 'a toast asks');
      await ctx.close();
    });

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){ console.log('ERROR', e); failed++; }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll night8 checks passed');
  process.exit(failed ? 1 : 0);
})();
