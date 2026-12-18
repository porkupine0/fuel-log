// Day, time and meal agree: after midnight the photo, describe and numbers sheets offer Yesterday (starting on a snack at 11:59 PM;
// a late dinner, one tap, goes on last night at dinner time); "Check it over" on an earlier day moves the time with the meal; one tap and Recent on an earlier day use that meal's
// usual time; a pasted Supper Board meal kept with "Not now" survives a reload; the Workout card starts off for a new install only.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/days.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 12200 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const LATE = new Date(2026, 11, 16, 0, 35), MORNING = new Date(2026, 11, 15, 8, 10);
const D16 = keyOf(LATE), D15 = keyOf(MORNING), D14 = keyOf(new Date(2026, 11, 14, 12)), D13 = keyOf(new Date(2026, 11, 13, 12));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Chili', portion: '1 bowl', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 300, protein: 20,
  carbs: 30, fat: 10, fiber: 1, sugar: 1, sodium_mg: 50, ...o });
const MEAL = { title: 'Chili', description: 'x', confidence: 'medium', note: '', items: [item()] };
let nextId = 0;
const payload = o => ({ v: 1, id: `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`, sentAt: new Date().toISOString(), date: D13, meal: 'dinner',
  name: 'Stew', recipeId: 'r-stew', servingsEaten: 1, recipeServings: 6, perServing: { kcal: 420, protein: 28, carbs: 35, fat: 16 }, ingredients: ['beef', 'carrot'], ...o });
const sbText = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

const dbEntries = pg => pg.evaluate(() => new Promise(res => {
  const r = indexedDB.open('fuel-log');
  r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date }))); };
    t.oncomplete = () => { db.close(); res(out); }; };
}));
const kvGet = (pg, k) => pg.evaluate(k => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
  const q = r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }), k);
const put = (pg, store, o) => pg.evaluate(([store, o]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
  const t = r.result.transaction(store, 'readwrite'); for (const [k, v] of Object.entries(o)) t.objectStore(store).put(v, k);
  t.oncomplete = () => { r.result.close(); res(); }; }; }), [store, o]);
const hm = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const entry = (id, title, date, h, m, meal, kcal) => ({ id, t: new Date(...date.split('-').map((x, i) => i === 1 ? x - 1 : +x), h, m).getTime(), type: 'meal', meal, title,
  src: 'manual', exact: true, reviewed: true, items: [{ name: title, portion: '1', kind: 'food', ml: 0, kcal, protein: 10, carbs: 10, fat: 5, mult: 1 }] });

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const errors = [];
    const open = async (time, opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message',
        role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(MEAL) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.clock.install({ time });
      if (opts.pre){ // stored before the app first opens, as for someone updating from an older version
        await pg.goto(URL0.replace('index.html', 'README.md'));
        await pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log', 1);
          r.onupgradeneeded = () => { for (const s of ['days', 'kv', 'queue']) r.result.createObjectStore(s); }; r.onsuccess = () => { r.result.close(); res(); }; }));
        await put(pg, 'days', opts.pre);
      }
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      const kv = { ...(opts.key ? { secret: 'sk-test' } : {}), ...(opts.kv || {}) };
      if (opts.key || opts.settings) kv.settings = { quick: false, ...(opts.settings || {}) };
      if (Object.keys(kv).length) await put(pg, 'kv', kv);
      if (opts.days) await put(pg, 'days', opts.days);
      if (Object.keys(kv).length || opts.days){ await pg.reload(); await pg.waitForSelector('#describe'); }
      return { ctx, pg };
    };
    const gone = pg => pg.waitForSelector('#sheet', { state: 'hidden' });
    const pressed = (pg, sel) => pg.getAttribute(sel, 'aria-pressed').then(v => v === 'true', () => false);
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };

    await section('12:35 AM: the numbers sheet offers Yesterday, and a late dinner goes on last night at dinner time (A)', async () => {
      const { ctx, pg } = await open(LATE);
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      ok(await pg.locator('#ld-yday').count() === 1 && await pg.locator('#ld-today').count() === 1, 'Today and Yesterday chips are there');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#mm-snack'), 'Yesterday and Snack are picked to start');
      ok(/Add to yesterday/.test(await pg.textContent('#mn-add')), `the button says "Add to yesterday" (${(await pg.textContent('#mn-add')).trim()})`);
      ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll at 390 px');
      await pg.click('#mm-dinner'); await pg.fill('#mn-name', 'Late pasta'); await pg.fill('#mn-kcal', '700'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      let e = (await dbEntries(pg)).find(x => x.title === 'Late pasta');
      ok(e && e.day === D15 && e.meal === 'dinner' && hm(e.t) === '18:30', `it's last night's dinner at 6:30 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.click('#ld-today');
      ok(await pressed(pg, '#ld-today') && await pressed(pg, '#mm-snack'), 'Today switches the meal to Snack (by the clock)');
      ok(/Add to today/.test(await pg.textContent('#mn-add')), 'and the button to "Add to today"');
      await pg.fill('#mn-name', 'Crackers'); await pg.fill('#mn-kcal', '120'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.title === 'Crackers');
      ok(e && e.day === D16 && e.meal === 'snack' && hm(e.t) === '00:35', `Today: a snack now (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.click('#mm-lunch'); await pg.click('#ld-today'); await pg.click('#ld-yday');
      ok(await pressed(pg, '#mm-lunch'), 'a meal picked by hand stays when the day changes');
      await pg.fill('#mn-name', 'Wrap'); await pg.fill('#mn-kcal', '400'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.title === 'Wrap');
      ok(e && e.day === D15 && e.meal === 'lunch' && hm(e.t) === '12:30', `yesterday's lunch at 12:30 PM (${e && e.day} ${e && hm(e.t)})`);
      await pg.click('#prevDay'); await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      ok(await pg.locator('#ld-yday').count() === 0, 'looking at an earlier day: no day chips');
      await ctx.close();
    });

    await section('12:35 AM: describing it with Claude offers Yesterday too, and "Check it over" opens on last night at 6:30 PM (A)', async () => {
      const { ctx, pg } = await open(LATE, { key: true });
      await pg.click('#describe'); await pg.waitForSelector('#ds-text');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#mm-snack'), 'Yesterday and Snack are picked to start');
      await pg.click('#mm-dinner');
      await pg.fill('#ds-text', 'a bowl of chili'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      ok(await pg.inputValue('#ed-date') === D15 && await pg.inputValue('#ed-time') === '18:30' && await pressed(pg, '#ml-dinner'),
        `opens on ${await pg.inputValue('#ed-date')} at ${await pg.inputValue('#ed-time')}, Dinner`);
      await pg.click('#saveEdit'); await gone(pg); await pg.waitForTimeout(300);
      let e = (await dbEntries(pg)).find(x => x.title === 'Chili');
      ok(e && e.day === D15 && e.meal === 'dinner' && hm(e.t) === '18:30', `saved on last night at 6:30 PM (${e && e.day} ${e && hm(e.t)})`);
      await ctx.close();
      const q = await open(LATE, { key: true, settings: { quick: true } });
      await q.pg.click('#describe'); await q.pg.waitForSelector('#ds-text'); await q.pg.click('#mm-dinner'); await q.pg.fill('#ds-text', 'a bowl of chili'); await q.pg.click('#ds-read');
      await q.pg.waitForSelector('#saveEdit');
      ok(await q.pg.inputValue('#ed-date') === D15 && await q.pg.inputValue('#ed-time') === '18:30', 'quick snap on, online: the description is read now, on last night at 6:30 PM');
      await q.pg.click('#sh-close'); await q.pg.waitForTimeout(200); if (await q.pg.isVisible('#sheet')) await q.pg.click('#sh-close');
      await q.ctx.setOffline(true); await q.pg.evaluate(() => window.dispatchEvent(new Event('offline')));
      await q.pg.click('#describe'); await q.pg.waitForSelector('#ds-text'); await q.pg.click('#mm-dinner'); await q.pg.fill('#ds-text', 'a bowl of chili'); await q.pg.click('#ds-read');
      await q.pg.waitForTimeout(800);
      e = (await dbEntries(q.pg))[0];
      ok(e && e.day === D15 && e.meal === 'dinner' && hm(e.t) === '18:30', `offline: it waits on last night at 6:30 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await q.ctx.close();
    });

    await section('12:35 AM: the photo sheet offers Yesterday, and the time follows the day (A)', async () => {
      const { ctx, pg } = await open(LATE);
      await pg.setInputFiles('#lib', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#ph-add');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#pm-snack') && await pg.inputValue('#ph-time') === '23:59',
        `Yesterday, Snack, 11:59 PM to start (${await pg.inputValue('#ph-time')})`);
      await pg.click('#ld-today');
      ok(await pressed(pg, '#pm-snack') && await pg.inputValue('#ph-time') === '00:35', `Today: Snack at 12:35 AM (${await pg.inputValue('#ph-time')})`);
      await pg.click('#ld-yday');
      ok(await pg.inputValue('#ph-time') === '23:59', 'back to Yesterday: 11:59 PM');
      await pg.click('#pm-dinner');
      ok(await pg.inputValue('#ph-time') === '18:30', 'Dinner is one tap away, at 6:30 PM');
      ok(/Add to yesterday/.test(await pg.textContent('#ph-add')), 'the button says "Add to yesterday"');
      await pg.click('#ph-add'); await gone(pg); await pg.waitForTimeout(400);
      const e = (await dbEntries(pg))[0];
      ok(e && e.day === D15 && e.meal === 'dinner' && hm(e.t) === '18:30', `the photo waits on last night at 6:30 PM, Dinner (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await ctx.close();
    });

    await section('9 AM: no day chips (A)', async () => {
      const { ctx, pg } = await open(new Date(2026, 11, 16, 9, 0));
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      ok(await pg.locator('#ld-yday').count() === 0, 'the numbers sheet has no day chips');
      await pg.click('#sh-close'); await gone(pg);
      await pg.setInputFiles('#lib', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#ph-add');
      ok(await pg.locator('#ld-yday').count() === 0, 'the photo sheet has no day chips');
      await ctx.close();
    });

    await section('"Check it over" on an earlier day: picking the meal moves the time, unless you set it (B)', async () => {
      const { ctx, pg } = await open(MORNING, { key: true });
      await pg.click('#prevDay'); await pg.click('#describe'); await pg.fill('#ds-text', 'a bowl of chili'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      await pg.click('#ml-dinner');
      ok(await pg.inputValue('#ed-time') === '18:30', `Dinner moves the time to 6:30 PM (${await pg.inputValue('#ed-time')})`);
      await pg.click('#ml-lunch');
      ok(await pg.inputValue('#ed-time') === '12:30', `Lunch moves it to 12:30 PM (${await pg.inputValue('#ed-time')})`);
      await pg.fill('#ed-time', '20:15'); await pg.click('#ml-breakfast');
      ok(await pg.inputValue('#ed-time') === '20:15', 'a time typed by hand stays');
      await pg.click('#saveEdit'); await gone(pg); await pg.waitForTimeout(300);
      const e = (await dbEntries(pg)).find(x => x.title === 'Chili');
      ok(e && e.day === D14 && e.meal === 'breakfast' && hm(e.t) === '20:15', `saved as typed (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await ctx.close();
    });

    await section('One tap and Recent on an earlier day use that day and the meal\'s usual time (C)', async () => {
      const days = { [D13]: { date: D13, entries: [entry('e-lunch', 'Turkey sandwich', D13, 12, 40, 'lunch', 450), entry('e-din', 'Salmon bowl', D13, 19, 5, 'dinner', 650)] } };
      const saved = [{ id: 'sv-a', from: 'e-din', title: 'Salmon bowl', type: 'meal', desc: '', exact: true, items: days[D13].entries[1].items },
        { id: 'sv-b', title: 'Shake', type: 'meal', desc: '', exact: true, items: [{ name: 'Shake', portion: '1', kind: 'food', ml: 0, kcal: 200, protein: 30, carbs: 5, fat: 2, mult: 1 }] }];
      const { ctx, pg } = await open(MORNING, { days, kv: { saved, meta: { stdAdded: true } } });
      await pg.click('#prevDay'); await pg.waitForSelector('#rc-e-lunch');
      await pg.click('#rc-e-lunch'); await pg.waitForTimeout(300);
      let e = (await dbEntries(pg)).find(x => x.title === 'Turkey sandwich' && x.day === D14);
      ok(e && e.meal === 'lunch' && hm(e.t) === '12:30', `Recent: yesterday's lunch at 12:30 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.click('#sv-sv-a'); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.title === 'Salmon bowl' && x.day === D14);
      ok(e && e.meal === 'dinner' && hm(e.t) === '18:30', `one tap: the meal it was saved from, dinner at 6:30 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.click('#sv-sv-b'); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.title === 'Shake' && x.day === D14);
      ok(e && e.meal === 'breakfast' && hm(e.t) === '08:00', `one tap with no meal: breakfast by the clock, at breakfast's 8:00 AM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.click('#goToday'); await pg.click('.chip[data-act="addRecent"]:has-text("Turkey sandwich")'); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.title === 'Turkey sandwich' && x.day === D15);
      ok(e && e.meal === 'breakfast' && hm(e.t) === '08:10', `on Today it's now, by the clock, as before (${e && e.meal} ${e && hm(e.t)})`);
      await pg.click(`#e-${e.id}`); await pg.waitForSelector('#copyAgain'); await pg.click('#copyAgain'); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).filter(x => x.title === 'Turkey sandwich' && x.day === D15 && hm(x.t) === '08:10').length === 2, '"Add it again" on Today: now');
      await ctx.close();
    });

    await section('A pasted Supper Board meal kept with "Not now" is still there after a reload (#6)', async () => {
      const { ctx, pg } = await open(MORNING);
      const p = payload();
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(p)); await pg.click('#sb-read'); await pg.waitForSelector('#sb-later');
      await pg.click('#sb-later'); await gone(pg); await pg.waitForTimeout(300);
      ok(await pg.locator('#sbWaiting').count() === 1, 'the Today banner offers it');
      await pg.reload(); await pg.waitForSelector('#describe'); await pg.waitForTimeout(300);
      ok(await pg.locator('#sbWaiting').count() === 1 && /Stew/.test(await pg.textContent('#sbWaiting')), 'after a reload, the banner still offers Stew');
      const kept = await kvGet(pg, 'sbPaste');
      ok(Array.isArray(kept) && kept.length === 1 && !JSON.stringify(kept).includes('sk-'), 'one small record on the phone');
      await pg.click('#sbReviewBtn'); await pg.waitForSelector('#sb-add'); await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(400);
      ok((await dbEntries(pg)).filter(x => x.sbId === p.id).length === 1, 'adding it logs it once');
      ok(((await kvGet(pg, 'sbPaste')) || []).length === 0, 'and it is no longer kept as waiting');
      await pg.reload(); await pg.waitForSelector('#describe'); await pg.waitForTimeout(300);
      ok(await pg.locator('#sbWaiting').count() === 0, 'after another reload, nothing waits');
      const p2 = payload({ name: 'Soup' });
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(p2)); await pg.click('#sb-read'); await pg.waitForSelector('#sb-later');
      await pg.click('#sb-later'); await gone(pg); await pg.click('#sbReviewBtn'); await pg.waitForSelector('#sb-discard'); await pg.click('#sb-discard'); await pg.waitForTimeout(300);
      ok(((await kvGet(pg, 'sbPaste')) || []).length === 0, 'Discard drops it');
      await pg.click('#toast-undo'); await pg.waitForTimeout(300);
      ok(((await kvGet(pg, 'sbPaste')) || []).length === 1, 'Undo keeps it again');
      await put(pg, 'kv', { sbPaste: [{ p: { v: 1, id: 'x', name: '<img src=x onerror=alert(1)>', date: 'bad' } }, 'junk', { p: p2 }, { p: p2 }] });
      await pg.reload(); await pg.waitForSelector('#describe'); await pg.waitForTimeout(300);
      ok(/^Soup$/.test((await pg.textContent('#sbWaiting span')).trim()), 'on load, bad or repeated records are dropped');
      await ctx.close();
    });

    await section('The Workout card starts off on a new install, and an existing setting is kept (#7)', async () => {
      let { ctx, pg } = await open(MORNING);
      ok(await pg.locator('#trainBox').count() === 0, 'a new install: no Workout day card on Today');
      await pg.reload(); await pg.waitForSelector('#describe');
      ok(await pg.locator('#trainBox').count() === 0, 'still off after a reload');
      await pg.click('#describe'); await pg.fill('#mn-name', 'Toast'); await pg.fill('#mn-kcal', '100'); await pg.click('#mn-add'); await gone(pg);
      await pg.reload(); await pg.waitForSelector('#describe');
      ok(await pg.locator('#trainBox').count() === 0, 'and once the log has entries');
      await ctx.close();
      ({ ctx, pg } = await open(MORNING, { kv: { settings: { kcal: 2000, train: { on: true, days: [], kcal: 300, carbs: 60 }, trainV: 2 } } }));
      ok(await pg.locator('#trainBox').count() === 1, 'saved settings with Workout day on keep the card');
      await ctx.close();
      ({ ctx, pg } = await open(MORNING, { kv: { settings: { kcal: 2000 } } }));
      ok(await pg.locator('#trainBox').count() === 1, 'older saved settings (no workout setting yet) still get it on, as before');
      await ctx.close();
      ({ ctx, pg } = await open(MORNING, { pre: { [D14]: { date: D14, entries: [entry('e1', 'Eggs', D14, 8, 0, 'breakfast', 200)] } } }));
      ok(await pg.locator('#trainBox').count() === 1, 'a log with entries but no saved settings is not a new install: the card stays');
      await ctx.close();
    });

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  } catch (e){ failed++; console.log('  FAIL (exception) ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll day checks passed');
  process.exit(failed ? 1 : 0);
})();
