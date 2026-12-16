// Core checks: totals and portion math, water from drinks, standard drinks, built-in numbers, stats, edit/delete/Undo,
// the photo, label and describe flows, the offline queue, and the standard-food sodium top-up. Claude is mocked.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/core.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9600 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const near = (a, b, tol = 0.01) => Math.abs(a - b) <= tol;

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL0); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const meal = (title, items) => ({ title, description: 'x', confidence: 'medium', note: '', items });

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    // the app keeps everything inside one closure, so the test serves a copy of the page that also exposes a few names to page.evaluate
    const fs = require('fs');
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    if (at < 0) throw new Error('could not find the end of the app script');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, dayTotals, DRINKS, STD_FOODS, HYD, todayKey, shiftKey, noonOf, newId, periodDays, aggregate });\n' + src.slice(at);
    await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    let reply = null, calls = 0;
    await page.route('https://api.anthropic.com/**', route => {
      calls++;
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
    });
    const dbRead = () => page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const db = r.result, out = { entries: [], kv: {}, queue: 0 };
        const t = db.transaction(['days', 'kv', 'queue']);
        t.objectStore('days').getAll().onsuccess = ev => { out.entries = ev.target.result.flatMap(d => d.entries); };
        t.objectStore('queue').count().onsuccess = ev => { out.queue = ev.target.result; };
        const c = t.objectStore('kv').openCursor(); c.onsuccess = () => { const x = c.result; if (x){ out.kv[x.key] = x.value; x.continue(); } };
        t.oncomplete = () => { db.close(); res(out); };
      };
    }));
    const kvPut = (k, v) => page.evaluate(([k, v]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => { r.result.close(); res(); }; }; }), [k, v]);
    const boot = async (kv = {}) => {
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const names = ['days', 'kv', 'queue']; const t = r.result.transaction(names, 'readwrite'); names.forEach(n => t.objectStore(n).clear()); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await kvPut('secret', 'sk-test'); await kvPut('settings', { quick: false, askPhoto: false });
      for (const [k, v] of Object.entries(kv)) await kvPut(k, v);
      await page.reload(); await page.waitForSelector('#describe');
    };
    const png = await (async () => { await page.goto(URL0); return page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillStyle = '#39c'; c.getContext('2d').fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; }); })();
    const file = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
    const lastEntry = async () => { const r = await dbRead(); return r.entries[r.entries.length - 1]; };
    const settle = () => page.waitForTimeout(350);

    // ---------------------------------------------------------------- math
    console.log('Totals, servings and water');
    await boot();
    const m = await page.evaluate(() => {
      S.settings.countDrinks = true;
      const today = todayKey();
      const mk = (type, items) => ({ id: newId(), t: noonOf(today), type, items, title: 'x' });
      S.days.set(today, { date: today, entries: [
        mk('meal', [{ name: 'Rice', portion: '1 cup', kind: 'food', kcal: 200, protein: 4, carbs: 44, fat: 0.5, sodium: 10, mult: 1.5 }, { name: 'Egg', portion: '1', kind: 'food', kcal: 70, protein: 6, fat: 5, mult: 2 }]),
        mk('water', [{ name: 'Water', kind: 'water', dtype: 'water', ml: 500, mult: 1 }]),
        mk('drink', [{ name: 'Coffee', kind: 'drink', dtype: 'coffee', ml: 355, caffeine: 140, kcal: 5, mult: 2 }]),
        mk('drink', [{ name: 'Beer', kind: 'drink', dtype: 'beer', ml: 355, alcohol: true, std: 1, kcal: 150, mult: 1.5 }]),
        mk('drink', [{ name: 'Cola', kind: 'drink', dtype: 'soda', ml: 355, kcal: 150, mult: 1 }]),
        Object.assign(mk('meal', [{ name: 'Pending', kind: 'food', kcal: 999, mult: 1 }]), { status: 'pending' }),
      ] });
      const t = dayTotals(today);
      S.settings.countDrinks = false; const off = dayTotals(today);
      return { t, off };
    });
    ok(near(m.t.kcal, 200 * 1.5 + 70 * 2 + 10 + 225 + 150), `day calories add up with portion multipliers (${m.t.kcal})`);
    ok(near(m.t.protein, 4 * 1.5 + 12) && near(m.t.carbs, 66) && near(m.t.fat, 0.75 + 10), 'protein, carbs and fat use the multiplier too');
    ok(near(m.t.caffeine, 280), 'caffeine: 2 × 140 mg = 280');
    ok(near(m.t.plain, 500), 'plain water is 500 ml');
    ok(near(m.t.fromDrinks, 355 * 2 * 1 + 355 * 0.9), `water from drinks: coffee counts fully, soda 90%, beer 0 (${m.t.fromDrinks})`);
    ok(near(m.t.water, m.t.plain + m.t.fromDrinks), 'total water = plain + from drinks');
    ok(near(m.off.fromDrinks, 0) && near(m.off.water, 500), 'with "count drinks" off only plain water counts');
    ok(near(m.t.std, 1.5) && near(m.t.alc, 1.5), 'one and a half beers = 1.5 standard drinks');
    ok(!(m.t.kcal > 2000), 'a read that is still pending is not in the totals');

    // ---------------------------------------------------------------- built-ins
    console.log('Built-in drinks and standard foods');
    const b = await page.evaluate(() => ({
      drinks: DRINKS.map(d => ({ n: d.name, ml: d.ml, kcal: d.kcal, std: d.std || 0, alc: !!d.alcohol, caf: d.caffeine || 0, dtype: d.dtype, known: HYD[d.dtype] != null, p: d.protein || 0, c: d.carbs || 0, f: d.fat || 0 })),
      foods: STD_FOODS.map(f => ({ id: f.id, items: f.items.map(i => ({ n: i.name, kcal: i.kcal, p: i.protein || 0, c: i.carbs || 0, f: i.fat || 0, na: i.sodium || 0 })) })),
    }));
    ok(b.drinks.every(d => d.known && d.ml > 0 && d.ml < 1000 && d.kcal >= 0 && d.kcal < 400 && d.caf <= 250), 'every built-in drink has a known type, a sensible size, calories and caffeine');
    ok(b.drinks.every(d => d.alc === d.std > 0), 'standard drinks are set exactly on the alcoholic drinks');
    ok(b.drinks.filter(d => d.alc).every(d => d.std >= 0.5 && d.std <= 2), 'alcoholic drinks are 0.5 to 2 standard drinks');
    ok(b.drinks.every(d => d.alc ? d.kcal >= 4 * d.p + 4 * d.c + 9 * d.f : Math.abs(d.kcal - (4 * d.p + 4 * d.c + 9 * d.f)) <= 60), 'drink calories roughly match their macros (alcoholic ones add the alcohol)');
    ok(b.foods.every(f => f.items.every(i => i.kcal > 0 && i.kcal < 700 && Math.abs(i.kcal - (4 * i.p + 4 * i.c + 9 * i.f)) <= i.kcal * 0.4 + 15)), 'standard foods: calories roughly match protein, carbs and fat');
    ok(b.foods.every(f => f.items.every(i => i.na >= 0 && i.na < 1500)), 'standard foods: sodium values are sane (under 1,500 mg)');
    ok(b.foods.find(f => f.id === 'stdcottage').items[0].na === 760, 'cottage cheese has 760 mg sodium per cup');

    // ---------------------------------------------------------------- sodium top-up
    console.log('Standard-food sodium top-up');
    const cottage = sodium => ({ id: 'stdcottage', title: 'Cottage cheese, 1 cup', type: 'meal', desc: '', exact: false, items: [{ name: 'Cottage cheese, Member’s Mark 4%', portion: '1 cup', kind: 'food', ml: 0, mult: 1, kcal: 220, protein: 24, carbs: 9, fat: 10, sugar: 6, ...(sodium === undefined ? {} : { sodium }) }] });
    const mine = { id: 'mine1', title: 'My own', type: 'meal', desc: '', exact: false, items: [{ name: 'Cottage cheese, Member’s Mark 4%', portion: '1 cup', kind: 'food', ml: 0, mult: 1, kcal: 220 }] };
    await boot({ saved: [cottage(undefined), mine] });
    let saved = (await dbRead()).kv.saved;
    ok(saved.find(s => s.id === 'stdcottage').items[0].sodium === 760, 'a saved cottage cheese with no sodium gets 760 mg');
    ok(saved.find(s => s.id === 'mine1').items[0].sodium === undefined, 'one-tap items with other ids are left alone');
    await boot({ saved: [cottage(500)] });
    saved = (await dbRead()).kv.saved;
    ok(saved[0].items[0].sodium === 500, 'a sodium value you set (500 mg) is never overwritten');
    await boot({ saved: [cottage(0)] });
    saved = (await dbRead()).kv.saved;
    ok(saved[0].items[0].sodium === 0, 'a sodium of 0 you set is kept too');

    // ---------------------------------------------------------------- stats
    console.log('Stats: day, week and month');
    await boot();
    const st = await page.evaluate(() => {
      S.settings.countDrinks = true;
      const today = todayKey(), seeds = { [today]: 500, [shiftKey(today, -1)]: 2000, [shiftKey(today, -2)]: 1000, [shiftKey(today, -10)]: 700, [shiftKey(today, -40)]: 3000 };
      for (const [d, kcal] of Object.entries(seeds)) S.days.set(d, { date: d, entries: [
        { id: newId(), t: noonOf(d), type: 'meal', meal: 'lunch', title: 'Lunch', items: [{ name: 'Lunch', kind: 'food', kcal, protein: kcal / 20, carbs: 0, fat: 0, mult: 1 }] },
        { id: newId(), t: noonOf(d) + 1000, type: 'drink', title: 'Beer', items: [{ name: 'Beer', kind: 'drink', dtype: 'beer', ml: 355, alcohol: true, std: 1, mult: 2 }] }] });
      const out = {};
      for (const mode of ['day', 'week', 'month']){
        S.statMode = mode; S.statDate = today;
        const days = periodDays(), A = aggregate(days), inc = Object.keys(seeds).filter(d => days.includes(d)).sort();
        out[mode] = { n: days.length, inc, sum: A.sum('kcal'), avg: A.avg('kcal'), std: A.sum('std'), alcDays: A.alcDays, logged: A.logged.length, partial: A.partial, expSum: inc.reduce((a, d) => a + seeds[d], 0),
          expAvg: (ds => ds.length ? ds.reduce((a, d) => a + seeds[d], 0) / ds.length : 0)(inc.filter(d => d < today).length ? inc.filter(d => d < today) : inc) };
      }
      out.fortyAgo = shiftKey(today, -40);
      return out;
    });
    ok(st.day.n === 1 && st.day.sum === 500 && st.day.std === 2, 'day: today = 500 cal and 2 standard drinks');
    ok(st.week.n === 7 && st.week.inc.length >= 1 && st.week.sum === st.week.expSum && st.week.std === 2 * st.week.inc.length, `week: ${st.week.inc.length} seeded days counted, sum ${st.week.sum}, standard drinks ${st.week.std}`);
    ok(st.week.avg === st.week.expAvg, `week average uses finished days (${st.week.avg})`);
    ok(st.week.inc.length <= 3 && st.week.sum <= 3500, 'week: the 10-day-old and 40-day-old days are left out');
    ok(st.month.n >= 28 && st.month.sum === st.month.expSum && st.month.avg === st.month.expAvg, `month: sum ${st.month.sum}, average ${st.month.avg}`);
    ok(st.month.logged === st.month.inc.length && st.month.alcDays === st.month.inc.length, 'month: logged days and days with alcohol match the seeded days');
    ok(st.month.inc.length <= 4 && !st.month.inc.includes(st.fortyAgo), 'month: the 40-day-old day is left out');
    await page.click('[data-tab="stats"]'); await page.waitForSelector('#statPrev');
    ok(/500/.test(await page.textContent('#view')), 'Stats tab shows today\'s 500 calories in Day view');
    await page.click('[data-act="statMode"][data-v="week"]');
    ok(/calories a day/.test(await page.textContent('#view')), 'Stats tab week view shows the calories-a-day average');
    await page.click('[data-act="statMode"][data-v="month"]');
    ok(/standard drinks/.test(await page.textContent('#view')), 'Stats tab month view shows standard drinks');
    ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll on Stats');
    await page.click('[data-tab="today"]');

    // ---------------------------------------------------------------- edit, delete, undo
    console.log('Quick add, edit, delete and Undo');
    await boot();
    await page.click('#w-500'); await settle();
    let e = await lastEntry();
    ok(e && e.type === 'water' && e.items[0].ml === 500, 'tapping 16.9 oz adds a 500 ml water entry');
    await page.click('#toast-undo'); await settle();
    ok((await dbRead()).entries.length === 0, 'Undo removes the water just added');
    await page.click('#drinksBtn'); await page.click('#dk-11'); await settle();
    e = await lastEntry();
    ok(e && e.title === 'Beer' && e.items[0].alcohol === true && e.items[0].std === 1, 'the Beer button logs one standard drink');
    await page.click(`#e-${e.id}`); await page.waitForSelector('#saveEdit');
    await page.click('#m-0-5');
    const live = await page.textContent('#sheet');
    ok(/300/.test(live), 'editing to ×2 shows 300 cal in the editor');
    await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle();
    e = await lastEntry();
    ok(e.items[0].mult === 2 && e.id, 'saved with multiplier 2 (two beers)');
    const tot = await page.evaluate(() => dayTotals(todayKey()));
    ok(near(tot.std, 2) && near(tot.kcal, 300), 'day total now 2 standard drinks, 300 cal');
    await page.click(`#e-${e.id}`); await page.waitForSelector('#delEntry');
    await page.click('#delEntry'); await page.click('#delEntry'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle();
    ok((await dbRead()).entries.length === 0, 'deleting removes the entry');
    await page.click('#toast-undo'); await settle();
    const back = await dbRead();
    ok(back.entries.length === 1 && back.entries[0].id === e.id && back.entries[0].items[0].mult === 2, 'Undo on delete brings back the same entry, still ×2');

    // ---------------------------------------------------------------- describe, photo, label
    console.log('Describe, photo and label with a mocked Claude');
    await boot();
    reply = meal('Chicken bowl', [item({ name: 'Chicken', portion: '1 bowl', kcal: 450, protein: 40, carbs: 30, fat: 15, sodium_mg: 600 })]);
    await page.click('#describe'); await page.fill('#ds-text', 'chicken bowl'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
    await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle();
    e = await lastEntry();
    ok(e.title === 'Chicken bowl' && e.items[0].kcal === 450 && e.items[0].sodium === 600 && e.type === 'meal', 'describe: saved "Chicken bowl", 450 cal, 600 mg sodium');
    reply = meal('Oatmeal', [item({ name: 'Oatmeal', portion: '1 bowl', kcal: 160, protein: 6, carbs: 28, fat: 3, fiber: 4 })]);
    await page.setInputFiles('#cam', file); await page.waitForSelector('#saveEdit');
    await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle();
    e = await lastEntry();
    ok(e.title === 'Oatmeal' && e.items[0].kcal === 160 && e.items[0].fiber === 4, 'photo: saved "Oatmeal", 160 cal, 4 g fibre');
    reply = { name: 'Protein bar', serving_size: '1 bar', servings_per_container: 12, note: '', per_serving: item({ name: 'Protein bar', portion: '1 bar', kcal: 200, protein: 20, carbs: 22, fat: 7 }) };
    await page.setInputFiles('#labelcam', file); await page.waitForSelector('#saveLabel');
    await page.click('[data-act="servings"][data-v="2"]');
    await page.click('#saveLabel'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle();
    e = await lastEntry();
    ok(e.title === 'Protein bar' && e.items[0].mult === 2 && e.items[0].kcal === 200, 'label: 2 servings of a 200 cal bar saved as mult 2');
    const day = await page.evaluate(() => dayTotals(todayKey()));
    ok(near(day.kcal, 450 + 160 + 400), `the day now totals ${day.kcal} cal (450 + 160 + 2 × 200)`);

    // ---------------------------------------------------------------- offline queue
    console.log('Offline queue');
    const before = calls;
    await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.setInputFiles('#cam', file); await settle();
    let r = await dbRead();
    ok(r.queue === 1 && calls === before, 'offline: the photo is saved in the queue and nothing is sent');
    ok(r.entries.some(x => x.status === 'pending'), 'a waiting entry shows in the log');
    reply = meal('Toast and jam', [item({ name: 'Toast', portion: '2 slices', kcal: 240, protein: 6, carbs: 44, fat: 4 })]);
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => !S.queue.length, null, { timeout: 8000 });
    await settle();
    r = await dbRead();
    ok(r.queue === 0 && calls === before + 1, 'back online: the queue is read once and emptied');
    e = r.entries.find(x => x.title === 'Toast and jam');
    ok(e && !e.status && e.items[0].kcal === 240, 'the waiting entry became "Toast and jam", 240 cal');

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
