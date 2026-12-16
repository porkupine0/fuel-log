// From midnight to 4 AM on Today, every one-tap add (water buttons, Other water, drinks, One tap and standard foods, Recent, Copy to today,
// Add it again, the coach's snack ideas) goes on yesterday at 11:59 PM with a toast that says so, with Today and Undo; 4:01 AM is the control.
// Repeat isn't offered in that window, a second-tap ask still works, and an entry at 0-4 AM never flags its own day as caffeine after the
// cutoff. Also: storage persistence is asked on every start until the browser keeps the log, and the Backup card says which; a multi-meal
// Supper Board paste names each meal it couldn't add and keeps the rest.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/late-night-adds.js     (nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 14100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'America/New_York';
const D16 = '2026-12-16', D15 = '2026-12-15', D14 = '2026-12-14';
const at = hm => `${D16}T${hm}:00-05:00`;
const SHOTS = process.env.LATE_SHOTS || '';

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Chicken bowl', portion: '1 bowl', kind: 'food', dtype: 'none', ml: 0, alcohol: false, std: 0, mult: 1, kcal: 600, protein: 40,
  carbs: 60, fat: 20, fiber: 5, sugar: 4, sodium: 800, caffeine: 0, ...o });
const entry = (id, date, hm, o) => ({ id, t: new Date(`${date}T${hm}:00-05:00`).getTime(), type: 'meal', meal: 'dinner', title: 'Chicken bowl', desc: '',
  src: 'manual', exact: true, reviewed: true, items: [item()], ...o });
const coffee = (id, date, hm) => entry(id, date, hm, { type: 'drink', title: 'Coffee', meal: undefined,
  items: [item({ name: 'Coffee', kind: 'drink', dtype: 'coffee', ml: 355, kcal: 4, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, caffeine: 140 })] });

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
    // storage: { persisted, persist } stand in for navigator.storage's answers (undefined: the browser's own)
    const open = async (time, opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 844 }, serviceWorkers: 'block', timezoneId: TZ, locale: 'en-US',
        deviceScaleFactor: opts.shot ? 2 : 1 });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      if (opts.storage) await ctx.addInitScript(o => {
        const calls = JSON.parse(sessionStorage.getItem('pcalls') || '{"persisted":0,"persist":0}');
        const save = () => sessionStorage.setItem('pcalls', JSON.stringify(calls));
        const st = navigator.storage;
        Object.defineProperty(st, 'persisted', { configurable: true, value: async () => { calls.persisted++; save(); return o.persisted; } });
        Object.defineProperty(st, 'persist', { configurable: true, value: async () => { calls.persist++; save(); return o.persist; } });
      }, opts.storage);
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.clock.install({ time: new Date(time) });
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      if (opts.days || opts.kv){
        if (opts.days) await put(pg, 'days', Object.fromEntries(Object.entries(opts.days).map(([date, entries]) => [date, { date, entries }])));
        if (opts.kv) await put(pg, 'kv', opts.kv);
        await pg.reload(); await pg.waitForSelector('#describe');
      }
      return { ctx, pg };
    };
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const newEntry = async (pg, before, wait = 400) => {
      await pg.waitForTimeout(wait);
      const ids = new Set(before.map(e => e.id));
      return (await dbEntries(pg)).filter(e => !ids.has(e.id));
    };
    const toastText = pg => pg.textContent('#toast span').catch(() => '');
    const has = (pg, sel) => pg.locator(sel).count().then(n => n > 0);

    // each one-tap path: what to tap, and what kind of entry it makes
    const SAVED = [{ id: 'sv1', title: 'Big burrito', type: 'meal', desc: '', exact: false, items: [item({ name: 'Big burrito', kcal: 6000 })] }];
    const OLD = { [D14]: [entry('old1', D14, '12:30', { title: 'Tuna wrap', meal: 'lunch', items: [item({ name: 'Tuna wrap', kcal: 450 })] })] };
    const PATHS = [
      ['a water button', async pg => pg.click('[data-act="water"]'), 'water'],
      ['Other water', async pg => { await pg.click('#w-other'); await pg.fill('#wo-amt', '12'); await pg.click('#wo-add'); }, 'water'],
      ['a one-tap drink (coffee)', async pg => { await pg.click('#drinksBtn'); await pg.click('#dk-0'); }, 'drink'],
      ['a standard food in One tap', async pg => { await pg.click('#addStd'); await pg.click('#sv-stdbanana'); }, 'meal'],
      ['a Recent meal', async pg => pg.click('#rc-old1'), 'meal'],
      ['Copy to today from an earlier day', async pg => {
        await pg.click('#prevDay'); await pg.click('#prevDay'); await pg.click('#e-old1'); await pg.click('#copyToday'); }, 'meal'],
      ['Add it again on Today', null, 'meal', true],
      ['a coach snack idea', async pg => { await pg.click('#addStd'); await pg.click('#coachBtn'); await pg.click('#cm-snack'); await pg.click('#coachGo');
        await pg.click('#snack-0'); }, null],
    ];

    for (const [time, late] of [['00:01', true], ['03:59', true], ['04:01', false]]){
      for (const [name, tap, type, twoStep] of PATHS){
        await section(`${time}: ${name}`, async () => {
          const { ctx, pg } = await open(at(time), { days: OLD });
          let before = await dbEntries(pg);
          if (twoStep){ // the entry to add again is made first (it lands where the rule puts it), then "Add it again" on Today
            await pg.click('#rc-old1'); await pg.waitForTimeout(300);
            const w = (await dbEntries(pg)).find(e => e.id !== 'old1');
            if (w.day !== D16){ await pg.click('#toast-more'); await pg.waitForTimeout(300); }
            before = await dbEntries(pg);
            await pg.click(`#e-${w.id}`); await pg.click('#copyAgain');
          } else await tap(pg);
          const add = await newEntry(pg, before), e = add[0];
          ok(add.length === 1 && (!type || e.type === type), `one new ${type || 'entry'}`);
          if (!e) return;
          const msg = await toastText(pg);
          if (late){
            ok(e.day === D15 && hm(e.t) === '23:59', `it goes on yesterday at 11:59 PM (got ${e.day} ${hm(e.t)})`);
            ok(e.type !== 'meal' || e.meal === 'snack', `a meal goes on as a snack (got ${e.meal})`);
            ok(/yesterday at 11:59 PM/.test(msg), `the toast says it went on yesterday ("${msg}")`);
            ok(await has(pg, '#toast-undo') && (await pg.textContent('#toast-more').catch(() => '')) === 'Today', 'the toast has Today and Undo');
            ok(!(await dbEntries(pg)).some(x => x.day === D16 && !before.some(b => b.id === x.id)), 'nothing new on the new day');
          } else {
            ok(e.day === D16 && hm(e.t) === '04:01', `at 4:01 AM it goes on today at 4:01 (got ${e.day} ${hm(e.t)})`);
            ok(!/yesterday/.test(msg) && !(await has(pg, '#toast-more')), `the usual toast, no Today button ("${msg}")`);
          }
          await ctx.close();
        });
      }
    }

    await section('00:01: Undo takes the late entry off; Today moves it to today at the time it was logged', async () => {
      const { ctx, pg } = await open(at('00:01'));
      await pg.click('[data-act="water"]'); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).length === 1, 'water added');
      await pg.click('#toast-undo'); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).length === 0, 'Undo removes it');
      await pg.click('#drinksBtn'); await pg.click('#dk-0'); await pg.waitForTimeout(300);
      if (SHOTS) await pg.screenshot({ path: path.join(SHOTS, 'late-toast.png') });
      const box = await pg.locator('#toast').boundingBox();
      ok(box && box.x >= 0 && box.x + box.width <= 390, 'the toast with two buttons fits at 390 px');
      await pg.click('#toast-more'); await pg.waitForTimeout(400);
      const e = (await dbEntries(pg))[0];
      ok(e && e.day === D16 && hm(e.t) === '00:01', `Today moves it to today at 12:01 AM (got ${e && e.day} ${e && hm(e.t)})`);
      ok(/Moved Coffee, black to today/.test(await toastText(pg)), 'says it moved');
      await pg.click('#toast-undo'); await pg.waitForTimeout(400);
      const b = (await dbEntries(pg))[0];
      ok(b && b.day === D15 && hm(b.t) === '23:59', 'Undo on the move puts it back on yesterday');
      await ctx.close();
    });

    await section('00:01 coffee: no "after your cutoff" on the new day; yesterday shows it', async () => {
      const { ctx, pg } = await open(at('00:01'));
      await pg.click('#drinksBtn'); await pg.click('#dk-0'); await pg.waitForTimeout(400);
      const view = await pg.textContent('#view');
      ok(!/after your .*cutoff/.test(view), 'Today has no late-caffeine flag');
      await pg.click('#prevDay'); await pg.waitForTimeout(200);
      ok(/after your 2:30 PM cutoff/.test(await pg.textContent('#view')), 'yesterday shows caffeine after the cutoff');
      await ctx.close();
    });

    await section('a coffee stored at 12:30 AM on today (put there by hand) never flags today', async () => {
      const { ctx, pg } = await open(at('01:00'), { days: { [D16]: [coffee('c1', D16, '00:30')] } });
      const view = await pg.textContent('#view');
      ok(/Last at 12:30 AM/.test(view) && !/after your .*cutoff/.test(view), 'Today: last caffeine 12:30 AM, no late flag');
      await ctx.close();
      const n = await open(at('15:00'), { days: { [D16]: [coffee('c2', D16, '14:45')] } });
      ok(/after your 2:30 PM cutoff/.test(await n.pg.textContent('#view')), 'control: a 2:45 PM coffee is flagged');
      await n.ctx.close();
    });

    await section('Repeat yesterday\'s meal is not offered before 4 AM (yesterday\'s meal is still tonight\'s); at 4:01 it is', async () => {
      const days = { [D15]: [entry('y1', D15, '21:30', { meal: 'snack', title: 'Popcorn' }), entry('y2', D15, '07:30', { meal: 'breakfast', title: 'Eggs' })] };
      for (const [time, shown] of [['00:01', false], ['03:59', false], ['04:01', true]]){
        const { ctx, pg } = await open(at(time), { days });
        ok(await has(pg, '[data-act="repeat"]') === shown, `${time}: Repeat ${shown ? 'shown' : 'not shown'}`);
        await ctx.close();
      }
    });

    await section('00:01: a One tap meal over the warn level asks first, then the second tap puts it on yesterday with the late toast', async () => {
      const { ctx, pg } = await open(at('00:01'), { kv: { saved: SAVED } });
      await pg.click('#sv-sv1'); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).length === 0 && /Tap it again/.test(await toastText(pg)), 'first tap asks, nothing logged');
      await pg.click('#sv-sv1'); await pg.waitForTimeout(400);
      const e = (await dbEntries(pg))[0];
      ok(e && e.day === D15 && hm(e.t) === '23:59', 'second tap logs it on yesterday at 11:59 PM');
      ok(/yesterday at 11:59 PM/.test(await toastText(pg)) && await has(pg, '#toast-more'), 'and the late toast replaces the ask');
      await ctx.close();
    });

    await section('storage persistence: asked on every start until kept, even with the old "asked once" flag saved', async () => {
      const calls = pg => pg.evaluate(() => JSON.parse(sessionStorage.getItem('pcalls') || '{}'));
      const card = async pg => { await pg.click('#tab-settings'); await pg.waitForSelector('#backupCard'); return pg.textContent('#backupCard'); };
      let { ctx, pg } = await open(at('12:00'), { storage: { persisted: false, persist: false }, kv: { meta: { persistAsked: true, stdAdded: true } } });
      ok((await calls(pg)).persist >= 2, `not kept: persist() asked on each start, old flag or not (${(await calls(pg)).persist} times in 2 starts)`);
      let txt = await card(pg);
      ok(/may clear your log if space runs low/.test(txt), 'Backup card: the phone may clear it, back up');
      await pg.setViewportSize({ width: 390, height: 844 });
      if (SHOTS) await pg.locator('#backupCard').screenshot({ path: path.join(SHOTS, 'backup-not-kept.png') });
      await ctx.close();
      ({ ctx, pg } = await open(at('12:00'), { storage: { persisted: true, persist: true } }));
      ok((await calls(pg)).persist === 0, 'already kept: not asked again');
      txt = await card(pg);
      ok(/Stored to keep/.test(txt) && !/may clear/.test(txt), 'Backup card: Stored to keep');
      if (SHOTS) await pg.locator('#backupCard').screenshot({ path: path.join(SHOTS, 'backup-kept.png') });
      await ctx.close();
      ({ ctx, pg } = await open(at('12:00'), { storage: { persisted: false, persist: true } }));
      ok(/Stored to keep/.test(await card(pg)), 'not kept, then granted on asking: Stored to keep');
      await ctx.close();
    });

    await section('Supper Board paste: each meal from a newer Supper Board is named, the rest are kept', async () => {
      const P = (id, name, o) => ({ v: 1, id, sentAt: '2026-12-16T12:00:00Z', date: D16, meal: 'dinner', name, recipeId: null, servingsEaten: 1, recipeServings: 4,
        perServing: { kcal: 500, protein: 30, carbs: 40, fat: 20 }, ingredients: null, ...o });
      const line = p => `SBFL1:${JSON.stringify(p)}`;
      const { ctx, pg } = await open(at('12:00'));
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text');
      const unnamed = P('u3', 'x', { v: 2 }); delete unnamed.name;
      await pg.fill('#sb-text', [line(P('ok1', 'Lentil soup')), line(P('v2a', 'Skirt steak', { v: 2 })), line(unnamed), line(P('ok2', 'Fish tacos'))].join('\n'));
      await pg.click('#sb-read'); await pg.waitForTimeout(300);
      const msg = await toastText(pg);
      ok(/“Skirt steak”/.test(msg) && /one meal|1 more/.test(msg) && /Update Fuel Log to read this/.test(msg), `names the dropped meals ("${msg}")`);
      ok(!/Lentil soup|Fish tacos/.test(msg), 'does not name the meals it kept');
      const sheet = await pg.textContent('#sheet').catch(() => ''), first = await pg.inputValue('#sb-name').catch(() => '');
      ok(first === 'Lentil soup' && /1 more waiting/.test(sheet), `the other two go on to review (${first}; "${sheet.slice(0, 40)}")`);
      await ctx.close();
      const b = await open(at('12:00'));
      await b.pg.click('#sbPaste'); await b.pg.waitForSelector('#sb-text');
      await b.pg.fill('#sb-text', line(P('v2b', 'Pad thai', { v: 3 })));
      await b.pg.click('#sb-read'); await b.pg.waitForTimeout(300);
      const err = await b.pg.textContent('#sheet-panel .err');
      ok(/“Pad thai”/.test(err) && /Update Fuel Log to read this/.test(err), `one dropped meal alone: named in the sheet ("${err}")`);
      ok((await dbEntries(b.pg)).length === 0, 'nothing logged');
      await b.ctx.close();
    });

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  } catch (e){ failed++; console.log('FAIL (exception) ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll late-night add checks passed');
  process.exit(failed ? 1 : 0);
})();
