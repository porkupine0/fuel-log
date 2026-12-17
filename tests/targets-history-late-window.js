// Dated targets: a past day is judged by the targets in force that day (Today, Stats, CSV, workout extra, water and caffeine goals), the
// history survives reload, backup and restore (merged, capped, cleaned), and a change made today applies from today.
// Late window: the "last night" rules (0-4 AM adds on yesterday, Repeat hidden, sheet default, Supper Board day, late caffeine) follow the
// bedtime: a night bedtime keeps them, a day sleeper (bedtime 08:00) logs 3 AM on today and a 3 AM coffee counts as after the cutoff.
// Newer backups: a backup with version above 1 warns on file and paste restore, and restores only if the user goes on.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/targets-history-late-window.js     (nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 15100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'America/New_York';
const D16 = '2026-12-16', D15 = '2026-12-15', D14 = '2026-12-14', D10 = '2026-12-10'; // D14 is a Monday, D16 a Wednesday
const at = hm => `${D16}T${hm}:00-05:00`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Chicken bowl', portion: '1 bowl', kind: 'food', dtype: 'none', ml: 0, alcohol: false, std: 0, mult: 1, kcal: 2000, protein: 150,
  carbs: 200, fat: 60, fiber: 5, sugar: 4, sodium: 800, caffeine: 0, ...o });
const entry = (id, date, hm, o) => ({ id, t: new Date(`${date}T${hm}:00-05:00`).getTime(), type: 'meal', meal: 'dinner', title: 'Chicken bowl', desc: '',
  src: 'manual', exact: true, reviewed: true, items: [item()], ...o });
const coffee = (id, date, hm) => entry(id, date, hm, { type: 'drink', title: 'Coffee', meal: undefined,
  items: [item({ name: 'Coffee', kind: 'drink', dtype: 'coffee', ml: 355, kcal: 4, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0, caffeine: 140 })] });
const SET = o => ({ kcal: 2000, protein: 150, carbs: 220, fat: 70, waterMl: 2000, unit: 'ml', train: { on: true, days: [1], kcal: 300, carbs: 60 }, trainV: 2, ...o });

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
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), cut = src.lastIndexOf('})();');
    const names = ['S', 'targetsFor', 'dayTotals', 'aggregate', 'csvDays', 'mergeSettings', 'entryTime', 'lateNight', 'sbPlan', 'backupObject', 'restoreText',
      'isTraining', 'render'];
    const hooked = src.slice(0, cut) + `Object.assign(window, { __t: { ${names.map(n => `${n}: typeof ${n} === 'undefined' ? null : ${n}`).join(', ')} } });\n` +
      src.slice(cut);
    const errors = [];
    const open = async (time, opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: TZ, locale: 'en-US' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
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
    const toastText = pg => pg.textContent('#toast span').catch(() => '');
    const T = (pg, date, k = 'kcal') => pg.evaluate(([d, k]) => window.__t.targetsFor(d)[k], [date, k]);
    const log = pg => pg.evaluate(() => window.__t.S.settings.targetLog);
    const csvRow = (pg, date) => pg.evaluate(d => window.__t.csvDays().split('\r\n').find(l => l.startsWith(d)) || '', date);
    const DAYS = { [D14]: [entry('d14', D14, '18:00', { items: [item({ kcal: 2300 })] })], [D15]: [entry('d15', D15, '18:00')],
      [D16]: [entry('d16', D16, '08:00', { meal: 'breakfast', items: [item({ kcal: 500, protein: 30 })] })] };
    let backup = null;

    await section('targets: an existing log keeps its judgement, and a change today leaves past days alone', async () => {
      const { ctx, pg } = await open(at('12:00'), { days: DAYS, kv: { settings: SET(), meta: { settingsSaved: true } } });
      ok(await T(pg, D14) === 2300 && await T(pg, D15) === 2000 && await T(pg, D16) === 2000, 'before any change: Monday has the workout extra, the rest 2,000');
      const l0 = await log(pg);
      ok(Array.isArray(l0) && l0.length === 1, `an old settings record gets a one-entry history on load (got ${JSON.stringify(l0)})`);
      const aggBefore = await pg.evaluate(([a, b]) => { const g = window.__t.aggregate([a, b]); return [g.kcalOK, g.protOK, g.waterOK]; }, [D14, D15]);

      await pg.click('#tab-settings');
      await pg.fill('#t-kcal', '2600'); await pg.fill('#t-protein', '180'); await pg.fill('#t-water', '3000');
      await pg.click('#saveTargets'); await pg.waitForTimeout(250);
      await pg.click('[data-act="trainDay"][data-v="1"]'); await pg.waitForTimeout(250); // Monday off the plan from today
      ok(await T(pg, D16) === 2600 && await T(pg, D16, 'protein') === 180, 'today uses the new targets');
      ok(await T(pg, D14) === 2300, `last Monday keeps 2,000 + its 300 workout extra (got ${await T(pg, D14)})`);
      ok(await T(pg, D15) === 2000 && await T(pg, D15, 'protein') === 150, `yesterday keeps 2,000 cal and 150 g protein (got ${await T(pg, D15)})`);
      ok(await T(pg, D15, 'water') === 2000, `yesterday keeps its 2,000 ml water goal (got ${await T(pg, D15, 'water')})`);
      ok(await pg.evaluate(d => window.__t.isTraining(d), D14), 'last Monday is still a workout day');
      const aggAfter = await pg.evaluate(([a, b]) => { const g = window.__t.aggregate([a, b]); return [g.kcalOK, g.protOK, g.waterOK]; }, [D14, D15]);
      ok(JSON.stringify(aggAfter) === JSON.stringify(aggBefore) && aggAfter[0] === 2 && aggAfter[1] === 2,
        `Stats "within 10%", "hit protein" and water days don't change (before ${aggBefore}, after ${aggAfter})`);
      const r14 = await csvRow(pg, D14), r15 = await csvRow(pg, D15), r16 = await csvRow(pg, D16);
      ok(r14.split(',')[2] === '2300' && r15.split(',')[2] === '2000' && r16.split(',')[2] === '2600',
        `CSV calorie target is each day's own (${r14.split(',')[2]}, ${r15.split(',')[2]}, ${r16.split(',')[2]})`);
      ok(/yes$/.test(r14), 'CSV still says last Monday was a workout day');
      await pg.click('#tab-today'); await pg.click('#prevDay');
      ok(/of your 2,000 target/.test(await pg.textContent('#view')), 'yesterday on Today shows its own 2,000 target');

      await pg.click('#tab-settings'); await pg.fill('#t-kcal', '2700'); await pg.click('#saveTargets'); await pg.waitForTimeout(250);
      ok((await log(pg)).length === 2, `a second change the same day replaces today's entry (history ${(await log(pg)).length})`);
      ok(await T(pg, D15) === 2000 && await T(pg, D16) === 2700, 'yesterday still 2,000, today 2,700');
      await pg.reload(); await pg.waitForSelector('#describe');
      ok(await T(pg, D14) === 2300 && await T(pg, D15) === 2000 && await T(pg, D16) === 2700, 'after reload the history still holds');
      ok(await pg.evaluate(() => window.__t.S.settings.kcal) === 2700, 'the screen value is the latest');
      backup = await pg.evaluate(() => JSON.stringify(window.__t.backupObject(false)));
      ok(Array.isArray(JSON.parse(backup).settings.targetLog) && JSON.parse(backup).settings.targetLog.length === 2, 'the backup carries the history');
      await ctx.close();
    });

    await section('targets: the next day the change stands, and its own change starts a new entry', async () => {
      const { ctx, pg } = await open(`2026-12-17T12:00:00-05:00`, { days: DAYS, kv: { settings: JSON.parse(backup).settings, meta: { settingsSaved: true } } });
      ok(await T(pg, D15) === 2000 && await T(pg, D16) === 2700 && await T(pg, '2026-12-17') === 2700, 'the day of the change and after use it');
      await pg.click('#tab-settings'); await pg.fill('#t-kcal', '2100'); await pg.click('#saveTargets'); await pg.waitForTimeout(250);
      ok((await log(pg)).length === 3 && await T(pg, D16) === 2700 && await T(pg, '2026-12-17') === 2100, 'a change on a later day keeps the day before');
      await ctx.close();
    });

    await section('targets: restore brings the history and merges it', async () => {
      { // a new phone: the backup's settings and history come in
        const { ctx, pg } = await open(at('12:00'));
        await pg.evaluate(b => window.__t.restoreText(b), backup); await pg.waitForTimeout(300);
        ok(await T(pg, D14) === 2300 && await T(pg, D15) === 2000 && await T(pg, D16) === 2700, 'a new phone judges each day as the old one did');
        const once = JSON.stringify(await log(pg));
        await pg.evaluate(b => window.__t.restoreText(b), backup); await pg.waitForTimeout(300);
        ok(JSON.stringify(await log(pg)) === once, 'restoring twice changes nothing');
        await ctx.close();
      }
      { // a phone with its own saved targets and no changes yet: screen values stay, the backup fills in the past
        const { ctx, pg } = await open(at('12:00'), { days: DAYS, kv: { settings: SET({ kcal: 1800, train: { on: false, days: [], kcal: 300, carbs: 60 } }),
          meta: { settingsSaved: true } } });
        await pg.evaluate(b => window.__t.restoreText(b), backup); await pg.waitForTimeout(300);
        const s = await pg.evaluate(() => window.__t.S.settings);
        ok(s.kcal === 1800 && s.train.on === false, `the screen's own targets are kept (kcal ${s.kcal}, workout ${s.train.on})`);
        ok(await T(pg, D15) === 2000 && await T(pg, D14) === 2300, `past days take the backup's history (${await T(pg, D15)}, ${await T(pg, D14)})`);
        ok(await T(pg, D16) === 1800, `today stays on this phone's 1,800 (got ${await T(pg, D16)})`);
        const once = JSON.stringify(await log(pg));
        await pg.evaluate(b => window.__t.restoreText(b), backup); await pg.waitForTimeout(300);
        ok(JSON.stringify(await log(pg)) === once, 'restoring twice changes nothing');
        await pg.reload(); await pg.waitForSelector('#describe');
        ok(await T(pg, D15) === 2000 && await T(pg, D16) === 1800, 'the merged history is saved');
        await ctx.close();
      }
      { // a phone with its own history: its own period wins, the backup only adds what came before it
        const own = SET({ kcal: 1800, targetLog: [{ from: '2000-01-01', ...SET({ kcal: 1500 }) }, { from: D10, ...SET({ kcal: 1800 }) }] });
        const { ctx, pg } = await open(at('12:00'), { days: DAYS, kv: { settings: own, meta: { settingsSaved: true } } });
        await pg.evaluate(b => window.__t.restoreText(b), backup); await pg.waitForTimeout(300);
        ok(await T(pg, D15) === 1800 && await T(pg, '2026-12-01') === 2000, `this phone's own period wins (${await T(pg, D15)}, Dec 1: ${await T(pg, '2026-12-01')})`);
        const old = JSON.parse(backup); delete old.settings.targetLog;
        const before = JSON.stringify(await log(pg));
        await pg.evaluate(b => window.__t.restoreText(b), JSON.stringify(old)); await pg.waitForTimeout(300);
        ok(JSON.stringify(await log(pg)) === before, 'a backup from before dated targets leaves the history alone');
        await ctx.close();
      }
    });

    await section('targets: a log with no saved settings keeps the starting numbers for its past days', async () => {
      const { ctx, pg } = await open(at('12:00'), { days: DAYS });
      await pg.click('#tab-settings'); await pg.fill('#t-kcal', '1900'); await pg.click('#saveTargets'); await pg.waitForTimeout(250);
      ok(await T(pg, D15) === 2200 && await T(pg, D16) === 1900, `yesterday keeps the starting 2,200, today 1,900 (${await T(pg, D15)}, ${await T(pg, D16)})`);
      await ctx.close();
    });

    await section('targets: stored history is cleaned and capped', async () => {
      const { ctx, pg } = await open(at('12:00'));
      const r = await pg.evaluate(() => {
        const L = [];
        for (let i = 0; i < 1200; i++){ const d = new Date(2020, 0, 1 + i); L.push({ from: d.toISOString().slice(0, 10), kcal: 2000 + i, protein: 'x', fat: -5 }); }
        L.push(null, 5, { from: 'yesterday', kcal: 1 }, { from: '2025-02-30', kcal: 1 }, JSON.parse('{"from":"2024-06-01","__proto__":{"polluted":1},"kcal":1e12}'));
        const o = window.__t.mergeSettings({ kcal: 2100, targetLog: L }), t = o.targetLog;
        const sorted = t.every((x, i) => !i || t[i - 1].from < x.from);
        return { n: t.length, sorted, keys: t.every(x => /^\d{4}-\d{2}-\d{2}$/.test(x.from)), nums: t.every(x => x.kcal >= 500 && x.kcal <= 10000 && x.fat >= 0 &&
          typeof x.protein === 'number'), polluted: ({}).polluted, last: t[t.length - 1].kcal, plain: window.__t.mergeSettings({ targetLog: 'junk' }).targetLog.length };
      });
      ok(r.n <= 400 && r.n > 300, `a long history is capped (kept ${r.n})`);
      ok(r.sorted && r.keys, 'entries are real dates, oldest first, one per date');
      ok(r.nums, 'numbers out of range or not numbers are mended');
      ok(r.polluted === undefined, 'a __proto__ key does nothing');
      ok(r.last === 2100, `the latest entry matches the screen's targets (got ${r.last})`);
      ok(r.plain === 1, 'a history that is not a list starts over with one entry');
      await ctx.close();
    });

    for (const [bed, late] of [['08:00', false], ['00:30', true], ['22:30', true]]){
      await section(`late window, bedtime ${bed}, 3 AM: ${late ? 'last night rules' : 'a day sleeper logs on today'}`, async () => {
        const days = { [D15]: [entry('y1', D15, '03:10', { meal: late ? 'snack' : 'dinner', title: 'Toast', items: [item({ name: 'Toast', kcal: 200 })] })],
          [D16]: [coffee('c1', D16, '02:30')] };
        const { ctx, pg } = await open(at('03:00'), { days, kv: { settings: SET({ bedtime: bed, cutoffHours: 8 }), meta: { settingsSaved: true } } });
        const r = await pg.evaluate(([y, t]) => ({ ln: window.__t.lateNight(), et: window.__t.entryTime(y), caf: window.__t.dayTotals(t).lateCaf,
          sb: window.__t.sbPlan({ date: t }) }), [D15, D16]);
        ok(r.ln === late, `the sheets ${late ? 'start on Yesterday' : 'start on Today'} (lateNight ${r.ln})`);
        ok((hm(r.et) === '23:59') === late, `an add to yesterday ${late ? 'goes at 11:59 PM' : 'keeps the clock time'} (got ${hm(r.et)})`);
        ok(r.sb === (late ? D15 : D16), `a Supper Board meal for today is offered on ${late ? 'yesterday' : 'today'} (got ${r.sb})`);
        ok(r.caf === !late, `a 2:30 AM coffee ${late ? "doesn't flag today (it is last night's)" : 'counts as after the midnight cutoff'} (got ${r.caf})`);
        const rep = late ? '#repeat-snack' : '#repeat-dinner';
        ok((await pg.locator(rep).count() > 0) === !late, `Repeat yesterday's ${late ? 'snack' : 'dinner'} is ${late ? 'hidden' : 'offered'}`);
        const before = await dbEntries(pg);
        await pg.click('[data-act="water"]'); await pg.waitForTimeout(400);
        const e = (await dbEntries(pg)).find(x => !before.some(b => b.id === x.id));
        ok(e && e.day === (late ? D15 : D16), `a water tap goes on ${late ? 'yesterday' : 'today'} (got ${e && e.day} ${e && hm(e.t)})`);
        ok(/yesterday/.test(await toastText(pg)) === late, `the toast ${late ? 'says yesterday' : "doesn't mention yesterday"}`);
        await ctx.close();
      });
    }
    await section('late window, bedtime 08:00: a midday coffee is not late, and 4:01 AM on a night bedtime still logs on today', async () => {
      const { ctx, pg } = await open(at('13:00'), { days: { [D16]: [coffee('c2', D16, '12:30')] },
        kv: { settings: SET({ bedtime: '08:00', cutoffHours: 8 }), meta: { settingsSaved: true } } });
      ok(await pg.evaluate(d => window.__t.dayTotals(d).lateCaf, D16) === false, 'a 12:30 PM coffee with an 8 AM bedtime is fine');
      await ctx.close();
      const b = await open(at('04:01'), { kv: { settings: SET({ bedtime: '22:30' }), meta: { settingsSaved: true } } });
      ok(await b.pg.evaluate(() => window.__t.lateNight()) === false, 'at 4:01 AM with a 10:30 PM bedtime the day has begun');
      await b.ctx.close();
    });

    const NEWER = JSON.stringify({ kind: 'fuel-log-backup', version: 99, settings: SET({ kcal: 1234 }), settingsSaved: true,
      days: [{ date: D14, entries: [entry('nw1', D14, '12:00', { title: 'Future soup' })] }] });
    await section('newer backup: paste warns, stopping keeps the log as it was, going on restores', async () => {
      const { ctx, pg } = await open(at('12:00'));
      await pg.click('#tab-settings'); await pg.click('#pasteOpen'); await pg.fill('#pasteBox', NEWER); await pg.click('#pasteRestore');
      await pg.waitForTimeout(300);
      const msg = await toastText(pg);
      ok(/This backup is from a newer Fuel Log — reload to update first/.test(msg), `the toast warns ("${msg}")`);
      ok((await pg.textContent('#toast-more').catch(() => '')) === 'Restore anyway', 'it offers Restore anyway');
      ok(!(await dbEntries(pg)).length && await pg.evaluate(() => window.__t.S.settings.kcal) !== 1234, 'nothing is restored yet');
      ok(await pg.locator('#pasteBox').count() === 1, 'the paste box stays open');
      await pg.click('#toast-more'); await pg.waitForTimeout(500);
      ok((await dbEntries(pg)).some(e => e.id === 'nw1'), 'Restore anyway restores it');
      ok(await pg.locator('#pasteBox').count() === 0, 'and closes the paste box');
      await ctx.close();
    });
    await section('newer backup: file restore warns too; an ordinary backup does not', async () => {
      const { ctx, pg } = await open(at('12:00'));
      await pg.click('#tab-settings');
      await pg.setInputFiles('#restorefile', { name: 'fuel-log-backup.json', mimeType: 'application/json', buffer: Buffer.from(NEWER) });
      await pg.waitForTimeout(400);
      ok(/newer Fuel Log/.test(await toastText(pg)), `the file restore warns ("${await toastText(pg)}")`);
      ok(!(await dbEntries(pg)).length, 'nothing is restored while the warning is up');
      await pg.evaluate(() => { const b = document.querySelector('#toast'); b.hidden = true; });
      await pg.setInputFiles('#restorefile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(NEWER.replace('"version":99', '"version":1')) });
      await pg.waitForTimeout(500);
      ok(!/newer/.test(await toastText(pg)) && (await dbEntries(pg)).some(e => e.id === 'nw1'), 'a version 1 backup restores with no warning');
      await ctx.close();
    });

    ok(!errors.length, `no page errors (${errors.slice(0, 3).join(' | ')})`);
  } catch (e){ failed++; console.log('FAIL (exception) ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
