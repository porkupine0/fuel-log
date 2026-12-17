// Real-day bug hunt: entries on an earlier day get their meal's usual time, water amounts read the way they were typed, tiny or
// unit-less amounts in the ml setting are questioned, CSV grams keep a decimal, and closing, stopping, discarding or removing has Undo.
// Also: the caffeine cutoff warning on typed and checked-over drinks, the day in the late-night toast, and Undo for remembered numbers and helper targets.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/hunt.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 11700 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const AT = new Date(2026, 11, 15, 8, 10), TODAY = keyOf(AT), YDAY = keyOf(new Date(2026, 11, 14, 12)), PLAN = keyOf(new Date(2026, 11, 13, 12));
// a 1x1 JPEG
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////' +
  '2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/' +
  'xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKAA/9k=', 'base64');

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
let nextId = 0;
const payload = o => ({ v: 1, id: `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`, sentAt: new Date().toISOString(), date: PLAN, meal: 'dinner',
  name: 'Chili', recipeId: 'r-chili', servingsEaten: 1, recipeServings: 8, perServing: { kcal: 460, protein: 30, carbs: 40, fat: 20 }, ingredients: null, ...o });
const sbText = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;
const item = o => ({ name: 'Chili', portion: '1 bowl', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 300, protein: 20,
  carbs: 30, fat: 10, fiber: 1, sugar: 1, sodium_mg: 50, ...o });
const MEAL = { title: 'Chili', description: 'x', confidence: 'medium', note: '', items: [item()] };

const dbEntries = pg => pg.evaluate(() => new Promise(res => {
  const r = indexedDB.open('fuel-log');
  r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date }))); };
    t.oncomplete = () => { db.close(); res(out); }; };
}));
const kvGet = (pg, k) => pg.evaluate(k => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
  const q = r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }), k);
const kvPut = (pg, o) => pg.evaluate(o => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
  for (const [k, v] of Object.entries(o)) t.objectStore('kv').put(v, k); t.oncomplete = () => { r.result.close(); res(); }; }; }), o);
const hm = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const errors = [];
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', async r => {
        if (opts.hold) return opts.hold(r);
      const meal = opts.meal || MEAL;
        r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x',
          stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(meal) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
      });
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.clock.install({ time: opts.at || AT });
      await pg.goto(URL0); await pg.waitForSelector('#sbPaste');
      const kv = { ...(opts.key ? { secret: 'sk-test' } : {}), ...(opts.kv || {}) };
      if (opts.key || opts.settings) kv.settings = { quick: false, ...(opts.settings || {}) };
      if (Object.keys(kv).length){ await kvPut(pg, kv); await pg.reload(); await pg.waitForSelector('#sbPaste'); }
      return { ctx, pg };
    };
    const gone = pg => pg.waitForSelector('#sheet', { state: 'hidden' });
    const toastText = async pg => (await pg.textContent('#toast')) || '';
    const undo = async pg => { await pg.click('#toast-undo'); await pg.waitForTimeout(300); };
    const paste = async (pg, p) => { await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(p)); await pg.click('#sb-read'); };
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };

    await section('A meal logged on an earlier day gets that meal\'s usual time, not the clock time', async () => {
      const { ctx, pg } = await open({ key: true });
      await pg.click('#prevDay'); await pg.click('#describe'); await pg.click('#ds-manual'); await pg.waitForSelector('#mn-name');
      await pg.fill('#mn-name', 'Pizza'); await pg.fill('#mn-kcal', '600'); await pg.click('#mm-dinner'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      let e = (await dbEntries(pg)).find(x => x.title === 'Pizza');
      ok(e && e.day === YDAY && hm(e.t) === '18:30', `yesterday's dinner typed at 8:10 AM is at 6:30 PM yesterday (${e && e.day} ${e && hm(e.t)})`);
      await pg.click('#goToday');
      await paste(pg, payload()); await pg.waitForSelector('#sb-add'); await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.src === 'supperboard');
      ok(e && e.day === PLAN && hm(e.t) === '18:30', `a Supper Board dinner for an earlier plan day is at 6:30 PM (${e && e.day} ${e && hm(e.t)})`);
      await paste(pg, payload({ name: 'Oats', meal: 'breakfast' })); await pg.waitForSelector('#sb-add'); await pg.click('#sbd-today'); await pg.click('#sb-add');
      await gone(pg); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.title === 'Oats');
      ok(e && e.day === TODAY && hm(e.t) === '08:10', `today keeps the clock time (${e && e.day} ${e && hm(e.t)})`);
      await paste(pg, payload({ name: 'Stew', perServing: null, ingredients: ['beef'] })); await pg.waitForSelector('#sb-est'); await pg.click('#sb-est');
      await pg.waitForSelector('#saveEdit');
      ok(await pg.inputValue('#ed-time') === '18:30' && await pg.inputValue('#ed-date') === PLAN, 'the Claude estimate for that plan day opens at 6:30 PM');
      await ctx.close();
    });

    await section('Water reads the way it was typed or tapped', async () => {
      const { ctx, pg } = await open();
      await pg.click('#w-500'); await pg.waitForTimeout(300);
      let e = await dbEntries(pg);
      ok(e[0] && e[0].items[0].portion === '16.9 oz', `the 16.9 oz button logs "16.9 oz" (${e[0] && e[0].items[0].portion})`);
      await pg.click('#w-other'); await pg.fill('#wo-amt', '12 oz'); await pg.click('#wo-add'); await gone(pg); await pg.waitForTimeout(300);
      e = await dbEntries(pg);
      ok(e.some(x => x.items[0].portion === '12 oz'), '12 oz still reads "12 oz"');
      ok((await pg.textContent('main')).includes('16.9 oz'), 'Today shows 16.9 oz');
      await ctx.close();
    });

    await section('In the ml setting, a tiny unit-less amount is questioned, not logged as a few ml', async () => {
      const { ctx, pg } = await open({ settings: { unit: 'ml' } });
      await pg.click('#w-other'); await pg.fill('#wo-amt', '0.5'); await pg.click('#wo-add'); await pg.waitForTimeout(200);
      ok(/0\.5 L/.test(await pg.textContent('#sheet')), 'water "0.5" asks for 0.5 L');
      ok((await dbEntries(pg)).length === 0, 'nothing logged');
      await pg.fill('#wo-amt', '0,33'); await pg.click('#wo-add'); await pg.waitForTimeout(200);
      ok((await dbEntries(pg)).length === 0 && /L\./.test(await pg.textContent('#sheet')), 'water "0,33" is not logged as 0 ml');
      await pg.fill('#wo-amt', '0.5 L'); await pg.click('#wo-add'); await gone(pg); await pg.waitForTimeout(300);
      let e = await dbEntries(pg);
      ok(e.length === 1 && e[0].items[0].ml === 500, '"0.5 L" logs 500 ml');
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.fill('#mn-name', 'Juice'); await pg.fill('#mn-kcal', '100');
      await pg.click('#mn-drink'); await pg.waitForSelector('#mn-amt'); await pg.fill('#mn-amt', '0.3'); await pg.click('#mn-add'); await pg.waitForTimeout(200);
      ok((await dbEntries(pg)).length === 1 && /0\.3 L/.test(await pg.textContent('#sheet')), 'a typed drink of "0.3" asks for 0.3 L');
      await pg.fill('#mn-amt', '300'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      e = await dbEntries(pg);
      ok(e.some(x => x.title === 'Juice' && x.items[0].ml === 300), '"300" logs 300 ml');
      await pg.click('#tab-settings'); await pg.waitForSelector('#t-water');
      await pg.fill('#t-water', '2.5'); await pg.click('#saveTargets'); await pg.waitForTimeout(200);
      ok(/2\.5 L/.test(await pg.textContent('#tErr')), 'a water goal of "2.5" asks for 2.5 L');
      ok(((await kvGet(pg, 'settings')) || {}).waterMl !== 3, 'the 3 ml goal was not saved');
      await pg.fill('#t-water', '2.5 L'); await pg.click('#saveTargets'); await pg.waitForTimeout(300);
      ok(((await kvGet(pg, 'settings')) || {}).waterMl === 2500, '"2.5 L" saves 2,500 ml');
      await ctx.close();
    });

    await section('CSV grams keep one decimal, like the app', async () => {
      const { ctx, pg } = await open();
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.fill('#mn-name', 'Crackers'); await pg.fill('#mn-kcal', '60');
      await pg.fill('#mn-fat', '1.5'); await pg.fill('#mn-protein', '0.5'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      await pg.click('#tab-settings'); await pg.waitForSelector('#csvEntries');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hunt-'));
      const get = async id => { const [d] = await Promise.all([pg.waitForEvent('download'), pg.click(id)]); const f = path.join(dir, id.slice(1)); await d.saveAs(f);
        return fs.readFileSync(f, 'utf8').split('\r\n'); };
      const en = await get('#csvEntries'), dy = await get('#csvDays');
      const h = en[0].split(','), row = en[1].split(',');
      ok(row[h.indexOf('Fat (g)')] === '1.5' && row[h.indexOf('Protein (g)')] === '0.5', `entry CSV: fat 1.5, protein 0.5 (${en[1]})`);
      const dh = dy[0].split(','), drow = dy[1].split(',');
      ok(drow[dh.indexOf('Fat (g)')] === '1.5', `daily CSV: fat 1.5 (${dy[1]})`);
      fs.rmSync(dir, { recursive: true, force: true });
      await ctx.close();
    });

    await section('Closing a read that was not added yet, or a photo not sent yet, has Undo', async () => {
      const { ctx, pg } = await open({ key: true });
      await pg.click('#describe'); await pg.fill('#ds-text', 'chili'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      await pg.click('#m-0-2'); await pg.click('#sh-close'); await gone(pg);
      ok(/wasn't added/.test(await toastText(pg)), 'closing "Check it over" says it was not added: ' + await toastText(pg));
      await undo(pg); await pg.waitForSelector('#saveEdit');
      ok((await pg.textContent('#ik-0')).trim() === '150', 'Undo brings the read back, with the ½ still chosen');
      await pg.click('#saveEdit'); await gone(pg); await pg.waitForTimeout(300);
      let e = await dbEntries(pg);
      ok(e.length === 1 && e[0].items[0].kcal * e[0].items[0].mult === 150, 'and it can be added');
      await pg.setInputFiles('#cam', { name: 'meal.jpg', mimeType: 'image/jpeg', buffer: JPG }); await pg.waitForSelector('#ph-add');
      await pg.keyboard.press('Escape'); await gone(pg);
      ok(/Photo not added/.test(await toastText(pg)), 'closing the photo sheet says the photo was not added');
      await undo(pg); await pg.waitForSelector('#ph-add');
      ok(await pg.$eval('#sheet img', i => i.complete && i.naturalWidth > 0).catch(() => false), 'Undo brings the photo back, still showing');
      await pg.click('#ph-add'); await pg.waitForSelector('#saveEdit'); await pg.click('#saveEdit'); await gone(pg); await pg.waitForTimeout(300);
      e = await dbEntries(pg);
      ok(e.length === 2, 'and it can be read and added');
      await ctx.close();
    });

    await section('Stop on a photo read has Undo, which keeps the photo to be read', async () => {
      let held = [];
      const { ctx, pg } = await open({ key: true, hold: r => { held.push(r); } });
      await pg.setInputFiles('#cam', { name: 'meal.jpg', mimeType: 'image/jpeg', buffer: JPG }); await pg.waitForSelector('#ph-add');
      await pg.click('#ph-add'); await pg.waitForSelector('#rd-stop'); await pg.waitForTimeout(300);
      await pg.click('#rd-stop'); await gone(pg); await pg.waitForTimeout(200);
      ok(/Stopped/.test(await toastText(pg)) && await pg.$('#toast-undo'), 'Stop says so and offers Undo');
      ok((await dbEntries(pg)).length === 0, 'nothing in the log after Stop');
      await undo(pg); await pg.waitForTimeout(300);
      const e = await dbEntries(pg);
      ok(e.length === 1 && e[0].src === 'photo', 'Undo puts the photo in the log to be read');
      held.forEach(r => r.abort().catch(() => {}));
      await ctx.close();
    });

    await section('Discarding a Supper Board meal, removing a one-tap meal and forgetting your numbers have Undo', async () => {
      const saved = [{ id: 'm1', title: 'Oats', type: 'meal', desc: '', exact: true, items: [item({ name: 'Oats', kcal: 150, mult: 1 })] }];
      const foods = { 'greek yogurt': { name: 'Greek yogurt', portion: '1 cup', kind: 'food', ml: 0, kcal: 130, protein: 22, carbs: 9, fat: 0, updated: 1 } };
      const { ctx, pg } = await open({ kv: { saved, foods } });
      const p = payload({ date: TODAY });
      await paste(pg, p); await pg.waitForSelector('#sb-discard'); await pg.click('#sb-discard'); await gone(pg);
      ok(/Discarded/.test(await toastText(pg)) && await pg.$('#toast-undo'), 'Discard offers Undo');
      await undo(pg);
      ok(await pg.$('#sbWaiting'), 'Undo brings the meal back to the Today banner');
      await pg.click('#sbReviewBtn'); await pg.waitForSelector('#sb-add'); await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).some(e => e.sbId === p.id), 'and it can still be added');
      await pg.click('#tab-settings'); await pg.waitForSelector('#ds-m1');
      await pg.click('#ds-m1'); await pg.click('#ds-m1'); await pg.waitForTimeout(300);
      ok(!(await pg.$('#ds-m1')) && /Removed Oats/.test(await toastText(pg)), 'removing a one-tap meal says so');
      await undo(pg);
      ok(await pg.$('#ds-m1') && ((await kvGet(pg, 'saved')) || []).some(m => m.id === 'm1'), 'Undo puts the one-tap meal back, stored');
      await pg.click('#df-greek-yogurt'); await pg.click('#df-greek-yogurt'); await pg.waitForTimeout(300);
      ok(!(await pg.$('#df-greek-yogurt')) && /Forgot Greek yogurt/.test(await toastText(pg)), 'forgetting your numbers says so');
      await undo(pg);
      ok(await pg.$('#df-greek-yogurt') && ((await kvGet(pg, 'foods')) || {})['greek yogurt'], 'Undo puts your numbers back, stored');
      await ctx.close();
    });

    await section('Waiting reads are named, and a meal deleted since says how to log it again', async () => {
      const { ctx, pg } = await open({ key: true });
      await ctx.setOffline(true);
      await pg.click('#describe'); await pg.fill('#ds-text', 'two eggs'); await pg.click('#ds-read'); await gone(pg); await pg.waitForTimeout(300);
      const b = await pg.textContent('#queueTip');
      ok(/1 description waiting/.test(b) && !/photo/.test(b), 'one waiting description: ' + b);
      await ctx.setOffline(false); await pg.waitForTimeout(1500);
      const p = payload({ date: TODAY, name: 'Tacos' });
      await paste(pg, p); await pg.waitForSelector('#sb-add'); await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(400);
      const e = (await dbEntries(pg)).find(x => x.sbId === p.id);
      await pg.click(`[data-act="open"][data-id="${e.id}"]`); await pg.click('#delEntry'); await pg.click('#delEntry'); await gone(pg); await pg.waitForTimeout(400);
      await paste(pg, p); await pg.waitForTimeout(300);
      const msg = await pg.textContent('#sheet');
      ok(/Already logged/.test(msg) && /deleted from your log/.test(msg) && /Send to Fuel Log/.test(msg), 'a deleted meal pasted again says how to log it again');
      await ctx.close();
    });

    await section('A caffeinated drink typed by hand or checked over after the cutoff says so', async () => {
      const COFFEE = { ...MEAL, title: 'Cold brew', items: [item({ name: 'Cold brew', portion: '16 oz', kind: 'drink', drink_type: 'coffee', ml: 473,
        caffeine_mg: 200, kcal: 5, protein: 0, carbs: 0, fat: 0 })] };
      const { ctx, pg } = await open({ key: true, settings: { caffeine: true }, at: new Date(2026, 11, 15, 21, 5), meal: COFFEE });
      await pg.click('#describe'); await pg.click('#ds-manual'); await pg.waitForSelector('#mn-name');
      await pg.fill('#mn-name', 'Cold brew'); await pg.fill('#mn-kcal', '5'); await pg.fill('#mn-caffeine', '200');
      await pg.click('#mn-drink'); await pg.fill('#mn-amt', '16'); await pg.click('#mn-add'); await gone(pg);
      ok(/after your .* caffeine cutoff/.test(await toastText(pg)), 'typed numbers: ' + await toastText(pg));
      await pg.click('#describe'); await pg.fill('#ds-text', 'cold brew'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      await pg.click('#saveEdit'); await gone(pg);
      ok(/after your .* caffeine cutoff/.test(await toastText(pg)), 'checked over: ' + await toastText(pg));
      await ctx.close();
    });

    await section('After midnight, a meal that goes on yesterday says so when it is added', async () => {
      const { ctx, pg } = await open({ key: true, at: new Date(2026, 11, 16, 0, 35) });
      await pg.click('#describe'); await pg.fill('#ds-text', 'chili'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      await pg.click('#saveEdit'); await gone(pg);
      ok(/Added Chili to yesterday/.test(await toastText(pg)), 'the toast names the day: ' + await toastText(pg));
      await ctx.close();
    });

    await section('Undo after "remembered your numbers" also puts the remembered numbers back', async () => {
      const foods = { chili: { name: 'Chili', portion: '1 bowl', kind: 'food', ml: 0, kcal: 400, protein: 25, carbs: 30, fat: 15, updated: 1 } };
      const { ctx, pg } = await open({ key: true, kv: { foods } });
      await pg.click('#describe'); await pg.fill('#ds-text', 'chili'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      await pg.click('#ed-0'); await pg.fill('#f-0-kcal', '4000'); await pg.click('#saveEdit'); await gone(pg);
      ok(/remembered your numbers/.test(await toastText(pg)) && ((await kvGet(pg, 'foods')) || {}).chili.kcal === 4000, 'the typo is remembered at first');
      await undo(pg);
      let f = (await kvGet(pg, 'foods')) || {};
      ok((await dbEntries(pg)).length === 0 && f.chili && f.chili.kcal === 400, `Undo removes the entry and keeps 400, not 4000 (${f.chili && f.chili.kcal})`);
      await pg.click('#describe'); await pg.fill('#ds-text', 'tacos'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      await pg.click('#ed-0'); await pg.fill('#f-0-name', 'Tacos'); await pg.fill('#f-0-kcal', '500'); await pg.click('#saveEdit'); await gone(pg);
      await pg.waitForTimeout(300);
      const e = (await dbEntries(pg))[0];
      await pg.click(`[data-act="open"][data-id="${e.id}"]`); await pg.waitForSelector('#saveEdit');
      await pg.click('#ed-0'); await pg.fill('#f-0-kcal', '5000'); await pg.click('#saveEdit'); await gone(pg);
      await undo(pg);
      f = (await kvGet(pg, 'foods')) || {};
      ok(f.tacos && f.tacos.kcal === 500, `Undo on a saved change keeps the tacos at 500 (${f.tacos && f.tacos.kcal})`);
      ok((await dbEntries(pg))[0].items[0].kcal === 500, 'and the entry is back at 500');
      await ctx.close();
    });

    await section('"Use these targets" has Undo, and a half-hour caffeine cutoff is kept', async () => {
      const helper = { sex: 'female', age: 30, hUnit: 'cm', cm: 165, wUnit: 'kg', weight: 60, activity: 'light', goal: 'maintain' };
      const { ctx, pg } = await open({ settings: { kcal: 1850, protein: 140, carbs: 170, fat: 60, helper, caffeine: true }, kv: { meta: { settingsSaved: true } } });
      await pg.click('#tab-settings'); await pg.waitForSelector('#helper');
      await pg.click('#helper summary'); await pg.waitForSelector('#useHelper'); await pg.click('#useHelper'); await pg.waitForTimeout(200);
      ok(((await kvGet(pg, 'settings')) || {}).kcal !== 1850, 'the helper sets new targets');
      await undo(pg);
      const st = (await kvGet(pg, 'settings')) || {};
      ok(st.kcal === 1850 && st.protein === 140 && st.carbs === 170 && st.fat === 60, `Undo puts 1850/140/170/60 back (${st.kcal}/${st.protein}/${st.carbs}/${st.fat})`);
      await pg.fill('#c-hours', '8.5'); await pg.click('#saveCaffeine'); await pg.waitForTimeout(200);
      ok(((await kvGet(pg, 'settings')) || {}).cutoffHours === 8.5 && /2:00 PM/.test(await toastText(pg)), '8.5 hours before 10:30 PM is 2:00 PM: ' + await toastText(pg));
      await ctx.close();
    });

    await section('A typed alcoholic drink with no calories asks first; over 20 standard drinks asks first', async () => {
      const { ctx, pg } = await open({ at: new Date(2026, 11, 15, 19, 30), settings: {} });
      const drink = async (name, kcal, amt, abv) => {
        await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.fill('#mn-name', name); if (kcal != null) await pg.fill('#mn-kcal', kcal);
        await pg.click('#mn-drink'); await pg.fill('#mn-amt', amt); await pg.click('#mn-alc'); await pg.fill('#mn-abv', abv); await pg.click('#mn-add'); await pg.waitForTimeout(200);
      };
      await drink('Hazy IPA', null, '16 oz', '7');
      const msg = (await pg.textContent('#sheet .err')) || '';
      ok(/alcohol alone is about 18\d cal/.test(msg) && (await dbEntries(pg)).length === 0, '16 oz at 7% with no calories: says the alcohol alone is about 183 cal, logs nothing: ' + msg);
      await pg.fill('#mn-kcal', '250'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(200);
      ok((await dbEntries(pg)).some(e => e.title === 'Hazy IPA' && e.items[0].kcal === 250), 'with 250 cal typed it logs at once');
      await drink('Odd label', '0', '12 oz', '5'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(200);
      ok((await dbEntries(pg)).some(e => e.title === 'Odd label' && e.items[0].kcal === 0), 'a second tap logs what was typed');
      await drink('Vodka', '2300', '1 L', '40');
      const big = (await pg.textContent('#sheet .err')) || '';
      ok(/That's a lot — 22\.5 standard drinks/.test(big) && !(await dbEntries(pg)).some(e => e.title === 'Vodka'), '1 L at 40% (22.5 standard drinks) asks for a second tap: ' + big);
      await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(200);
      ok((await dbEntries(pg)).some(e => e.title === 'Vodka'), 'and logs on the second');
      await ctx.close();
    });

    await section('Changing a drink\'s volume in the editor changes its standard drinks and the portion', async () => {
      const { ctx, pg } = await open({ at: new Date(2026, 11, 15, 19, 30), settings: {} });
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.fill('#mn-name', 'IPA'); await pg.fill('#mn-kcal', '250');
      await pg.click('#mn-drink'); await pg.fill('#mn-amt', '16 oz'); await pg.click('#mn-alc'); await pg.fill('#mn-abv', '7'); await pg.click('#mn-add'); await gone(pg);
      await pg.waitForTimeout(200);
      const e = (await dbEntries(pg))[0];
      await pg.click(`[data-act="open"][data-id="${e.id}"]`); await pg.waitForSelector('#saveEdit'); await pg.click('#ed-0');
      await pg.fill('#f-0-ml', ''); await pg.fill('#f-0-ml', '12 oz');
      ok(await pg.inputValue('#f-0-portion') === '12 oz', 'the portion box follows: ' + await pg.inputValue('#f-0-portion'));
      await pg.click('#saveEdit'); await gone(pg); await pg.waitForTimeout(200);
      const it = (await dbEntries(pg))[0].items[0];
      ok(Math.round(it.ml) === 355 && Math.abs(it.std - 1.4) < 0.02 && it.portion === '12 oz', `12 oz at 7% is 1.4 standard drinks, not 1.87 (${it.ml} ml, ${it.std}, ${it.portion})`);
      await ctx.close();
    });

    await section('A snack idea from Claude is held to the item limits', async () => {
      const ideas = { ideas: [{ name: 'Mega bar', portion: '1 bar', why: 'x', from_your_foods: false, kcal: 1e9, protein: 1e9, carbs: 5, fat: 5 }] };
      const { ctx, pg } = await open({ key: true, meal: ideas });
      await pg.click('#coachBtn'); await pg.click('#cm-snack'); await pg.click('#coachGo'); await pg.waitForSelector('#snack-0');
      await pg.click('#snack-0'); await pg.waitForTimeout(200);
      const asked = (await pg.textContent('#sheet-live')).trim(); // in a sheet the ask is the sheet's error, read out there
      ok(!(await dbEntries(pg)).length && /That's a lot — 150,000 cal\? Tap Log this once more/.test(asked), 'the first tap asks: ' + asked);
      await pg.click('#snack-0'); await gone(pg); await pg.waitForTimeout(200);
      const it = (await dbEntries(pg))[0].items[0];
      ok(it.kcal <= 150000 && it.protein <= 50000, `logged at most 150,000 cal and 50,000 g protein (${it.kcal}, ${it.protein})`);
      await ctx.close();
    });

    await section('"Stop before bed" over 16 hours is refused with a message, not changed to 16', async () => {
      const { ctx, pg } = await open({ settings: { caffeine: true } });
      await pg.click('#tab-settings'); await pg.waitForSelector('#c-hours');
      await pg.fill('#c-hours', '20'); await pg.click('#saveCaffeine'); await pg.waitForTimeout(200);
      ok((((await kvGet(pg, 'settings')) || {}).cutoffHours ?? 8) === 8 && /at most 16 hours/.test(await toastText(pg)), '20 hours: kept 8, says ' + await toastText(pg));
      await ctx.close();
    });

    await section('"Describe it instead" while offline has Undo that puts the waiting photo back', async () => {
      const { ctx, pg } = await open({ key: true, settings: { quick: true, askPhoto: false },
        hold: r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"type":"error","error":{"type":"api_error","message":"x"}}' }) });
      await pg.setInputFiles('#cam', { name: 'meal.jpg', mimeType: 'image/jpeg', buffer: JPG }); await pg.waitForTimeout(1500);
      const photo = (await dbEntries(pg))[0];
      await pg.click(`[data-act="open"][data-id="${photo.id}"]`); await pg.click('#sheet [data-act="describeInstead"]'); await pg.waitForSelector('#ds-text');
      await pg.fill('#ds-text', 'two slices of toast');
      await ctx.setOffline(true); await pg.evaluate(() => window.dispatchEvent(new Event('offline')));
      await pg.click('#ds-read'); await gone(pg); await pg.waitForTimeout(400);
      let es = await dbEntries(pg);
      ok(es.length === 1 && es[0].id !== photo.id, 'the description waits in place of the photo');
      ok(await pg.isVisible('#toast-undo'), 'the toast has Undo: ' + await toastText(pg));
      if (await pg.isVisible('#toast-undo')) await undo(pg);
      es = await dbEntries(pg);
      const q = await pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
        const g = r.result.transaction('queue').objectStore('queue').getAll(); g.onsuccess = () => { r.result.close(); res(g.result); }; }; }));
      ok(es.length === 1 && es[0].id === photo.id && q.length === 1 && q[0].entryId === photo.id && q[0].kind !== 'text',
        `Undo: the photo is back with its waiting read, the description is gone (${es.map(e => e.title)}; queue ${q.map(x => x.kind)})`);
      await ctx.close();
    });

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++; console.log('  FAIL (setup) ' + (e && e.message || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll hunt checks passed');
  process.exit(failed ? 1 : 0);
})();
