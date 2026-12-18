// A typed drink can be alcohol (% ABV → standard drinks, nothing toward water); between midnight and 4 AM, Describe / Add food / photo / label
// start on Yesterday · Snack · 11:59 PM (Dinner one tap away) and a quick snap lands on yesterday; "cl" is understood; the One tap row hints
// at items off the edge at 320 px.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/drinks-late.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 13100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'America/New_York';
const LATE = '2026-12-16T00:05:00-05:00', LATE2 = '2026-12-16T00:35:00-05:00', NOON = '2026-12-16T12:00:00-05:00';
const D16 = '2026-12-16', D15 = '2026-12-15';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Granola bar', portion: '1 bar', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 190, protein: 4,
  carbs: 29, fat: 7, fiber: 2, sugar: 9, sodium_mg: 90, ...o });
const LABEL = { name: 'Granola bar', serving_size: '1 bar (40 g)', servings_per_container: 6, per_serving: item(), note: '', caffeine_source: 'none', estimated: [] };
const MEAL = { title: 'Oatmeal', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Oatmeal', kcal: 150 })] };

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
      const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 844 }, serviceWorkers: 'block', timezoneId: TZ, locale: 'en-US' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message',
        role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(opts.label ? LABEL : MEAL) }],
        usage: { input_tokens: 1, output_tokens: 1 } }) }));
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.clock.install({ time: new Date(time) });
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      const kv = { ...(opts.key ? { secret: 'sk-test' } : {}) };
      if (opts.key || opts.settings) kv.settings = { quick: false, ...(opts.settings || {}) };
      if (Object.keys(kv).length){ await put(pg, 'kv', kv); await pg.reload(); await pg.waitForSelector('#describe'); }
      return { ctx, pg };
    };
    const gone = pg => pg.waitForSelector('#sheet', { state: 'hidden' });
    const pressed = (pg, sel) => pg.getAttribute(sel, 'aria-pressed').then(v => v === 'true', () => false);
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };

    await section('A typed drink can be alcohol: 16 oz at 7% is about 1.9 standard drinks and adds nothing to water', async () => {
      const { ctx, pg } = await open(NOON);
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.click('#mn-drink');
      ok(await pg.locator('#mn-alc').count() === 1 && await pg.locator('#mn-abv').count() === 0, 'an Alcohol box under the drink amount, strength hidden until it is ticked');
      await pg.fill('#mn-name', 'Hazy IPA'); await pg.fill('#mn-kcal', '250'); await pg.fill('#mn-amt', '16 oz'); await pg.click('#mn-alc');
      ok(await pg.locator('#mn-abv').count() === 1, 'ticking Alcohol shows the % ABV box');
      await pg.click('#mn-add');
      ok(/strength|%/i.test(await pg.textContent('.err')), 'no strength typed: asks for it');
      await pg.fill('#mn-abv', '120'); await pg.click('#mn-add');
      ok(/0\.5 and 95/.test(await pg.textContent('.err')), 'over 95%: refused with the allowed range');
      await pg.fill('#mn-abv', '0.2'); await pg.click('#mn-add');
      ok(/0\.5 and 95/.test(await pg.textContent('.err')), 'under 0.5%: refused');
      await pg.fill('#mn-abv', 'strong'); await pg.click('#mn-add');
      ok(/0\.5 and 95/.test(await pg.textContent('.err')), 'words: refused');
      await pg.fill('#mn-abv', '7%'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      const e = (await dbEntries(pg)).find(x => x.title === 'Hazy IPA'), it = e && e.items[0];
      ok(it && it.alcohol === true && it.kind === 'drink' && Math.round(it.ml) === 473, `stored as an alcoholic drink of 473 ml (${it && it.alcohol} ${it && it.ml})`);
      ok(it && it.std >= 1.85 && it.std <= 1.9, `about 1.9 standard drinks (${it && it.std})`);
      ok(!/from other drinks/.test(await pg.textContent('#view')) && /1\.9/.test(await pg.textContent('#view')), 'Today: no water from the beer, 1.9 standard drinks shown');
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.click('#mn-drink');
      await pg.fill('#mn-name', 'Lemonade'); await pg.fill('#mn-amt', '12 oz'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      const l = (await dbEntries(pg)).find(x => x.title === 'Lemonade').items[0];
      ok(!l.alcohol && !l.std && /from other drinks/.test(await pg.textContent('#view')), 'a drink without Alcohol ticked still counts toward water');
      await ctx.close();
    });

    await section('"33 cl" is 330 ml in water and drink amounts', async () => {
      const { ctx, pg } = await open(NOON);
      await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', '33 cl'); await pg.click('#wo-add'); await gone(pg); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).some(x => x.type === 'water' && x.items[0].ml === 330), 'water: 33 cl logs 330 ml');
      await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', '50 centiliters'); await pg.click('#wo-add'); await gone(pg); await pg.waitForTimeout(300);
      ok((await dbEntries(pg)).some(x => x.type === 'water' && x.items[0].ml === 500), 'water: 50 centiliters logs 500 ml');
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.click('#mn-drink');
      await pg.fill('#mn-name', 'Lager'); await pg.fill('#mn-kcal', '140'); await pg.fill('#mn-amt', '33 cl'); await pg.click('#mn-alc'); await pg.fill('#mn-abv', '5'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      const it = (await dbEntries(pg)).find(x => x.title === 'Lager').items[0];
      ok(it.ml === 330 && it.alcohol && Math.abs(it.std - 0.93) < 0.02, `drink: 33 cl lager at 5% is 330 ml, ${it.std} standard drinks`);
      await ctx.close();
    });

    await section('12:05 AM: Add food starts on Yesterday, Snack, 11:59 PM, with Dinner one tap away', async () => {
      const { ctx, pg } = await open(LATE);
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#mm-snack') && !(await pressed(pg, '#mm-dinner')), 'Yesterday and Snack are picked to start');
      await pg.fill('#mn-name', 'Oatmeal'); await pg.fill('#mn-kcal', '150'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      let e = (await dbEntries(pg)).find(x => x.title === 'Oatmeal');
      ok(e && e.day === D15 && e.meal === 'snack' && hm(e.t) === '23:59', `oatmeal is last night's snack at 11:59 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.click('#mm-dinner');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#mm-dinner'), 'one tap on Dinner keeps Yesterday');
      await pg.fill('#mn-name', 'Stew'); await pg.fill('#mn-kcal', '500'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      e = (await dbEntries(pg)).find(x => x.title === 'Stew');
      ok(e && e.day === D15 && e.meal === 'dinner' && hm(e.t) === '18:30', `Dinner puts it at 6:30 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await ctx.close();
    });

    await section('12:05 AM: Describe (with a key, quick add) and the photo sheet start on Yesterday, Snack, 11:59 PM', async () => {
      const { ctx, pg } = await open(LATE, { key: true, settings: { quick: true } });
      await pg.click('#describe'); await pg.waitForSelector('#ds-text');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#mm-snack'), 'Describe: Yesterday and Snack are picked to start');
      await pg.fill('#ds-text', 'a bowl of oatmeal'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
      ok(await pg.inputValue('#ed-date') === D15 && await pg.inputValue('#ed-time') === '23:59', 'Describe: read now, and Check it over opens on last night at 11:59 PM');
      await pg.click('#saveEdit'); await pg.waitForSelector('#sheet', { state: 'hidden' }); await pg.waitForTimeout(300);
      let e = (await dbEntries(pg)).find(x => x.day === D15);
      ok(e && e.meal === 'snack' && hm(e.t) === '23:59', `Describe: last night's snack at 11:59 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.setInputFiles('#lib', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#ph-add');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#pm-snack') && await pg.inputValue('#ph-time') === '23:59',
        `Photo: Yesterday, Snack, 11:59 PM to start (${await pg.inputValue('#ph-time')})`);
      await pg.click('#pm-dinner');
      ok(await pg.inputValue('#ph-time') === '18:30' && await pressed(pg, '#ld-yday'), 'Photo: Dinner is one tap away, at 6:30 PM');
      await pg.click('#pm-snack'); await pg.click('#ph-add'); await gone(pg); await pg.waitForTimeout(500);
      e = (await dbEntries(pg)).filter(x => x.day === D15 && x.src === 'photo')[0];
      ok(e && e.meal === 'snack' && hm(e.t) === '23:59', `Photo: saved on last night, snack, 11:59 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await ctx.close();
    });

    await section('12:35 AM: the label sheet has Today / Yesterday chips, starting on Yesterday · Snack', async () => {
      const { ctx, pg } = await open(LATE2, { key: true, label: true });
      await pg.setInputFiles('#labelcam', { name: 'l.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#saveLabel');
      ok(await pg.locator('#ld-today').count() === 1 && await pg.locator('#ld-yday').count() === 1, 'Today and Yesterday chips are there');
      ok(await pressed(pg, '#ld-yday') && await pressed(pg, '#lm-snack') && /Add to yesterday/.test(await pg.textContent('#saveLabel')), 'Yesterday and Snack to start; button says "Add to yesterday"');
      await pg.click('#ld-today');
      ok(await pressed(pg, '#ld-today') && /Add to today/.test(await pg.textContent('#saveLabel')), 'Today switches the day');
      await pg.click('#ld-yday'); await pg.click('#saveLabel'); await gone(pg); await pg.waitForTimeout(300);
      const e = (await dbEntries(pg)).find(x => x.src === 'label');
      ok(e && e.day === D15 && e.meal === 'snack' && hm(e.t) === '23:59', `saved on last night, snack, 11:59 PM (${e && e.day} ${e && e.meal} ${e && hm(e.t)})`);
      await pg.setInputFiles('#labelcam', { name: 'l.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#saveLabel');
      await pg.click('#lm-dinner'); await pg.click('#saveLabel'); await gone(pg); await pg.waitForTimeout(300);
      const d = (await dbEntries(pg)).filter(x => x.src === 'label' && x.id !== e.id)[0];
      ok(d && d.day === D15 && d.meal === 'dinner' && hm(d.t) === '18:30', `Dinner is one tap away (${d && d.day} ${d && d.meal} ${d && hm(d.t)})`);
      await ctx.close();
      const n = await open(NOON, { key: true, label: true });
      await n.pg.setInputFiles('#labelcam', { name: 'l.png', mimeType: 'image/png', buffer: PNG }); await n.pg.waitForSelector('#saveLabel');
      ok(await n.pg.locator('#ld-today').count() === 0, 'at noon: no day chips');
      await n.ctx.close();
    });

    await section('12:35 AM: a quick snap goes on yesterday as a snack at 11:59 PM, and the toast says so', async () => {
      const { ctx, pg } = await open(LATE2, { key: true, settings: { quick: true, askPhoto: false } });
      await pg.evaluate(() => { window.__toasts = []; new MutationObserver(() => window.__toasts.push(document.querySelector('#toast').textContent))
        .observe(document.querySelector('#toast'), { childList: true, subtree: true, characterData: true }); });
      await pg.setInputFiles('#cam', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForTimeout(700);
      const toast = (await pg.evaluate(() => window.__toasts)).find(t => /yesterday/i.test(t)) || '';
      ok(/yesterday/i.test(toast) && /snack/i.test(toast) && /11:59 PM/.test(toast), `toast: "${toast.trim()}"`);
      const e = (await dbEntries(pg))[0];
      ok(e && e.day === D15 && e.meal === 'snack' && hm(e.t) === '23:59', `entry: ${e && e.day} ${e && e.meal} ${e && hm(e.t)}`);
      await ctx.close();
      const n = await open(NOON, { key: true, settings: { quick: true, askPhoto: false } });
      await n.pg.setInputFiles('#cam', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await n.pg.waitForTimeout(700);
      const x = (await dbEntries(n.pg))[0];
      ok(x && x.day === D16, 'at noon the snap stays on today');
      await n.ctx.close();
    });

    await section('At 320 px the One tap row hints that more items sit off the edge, and every item can be reached', async () => {
      const { ctx, pg } = await open(NOON, { width: 320 });
      await pg.click('#addStd'); await pg.waitForSelector('#oneTap');
      const info = () => pg.evaluate(() => { const w = document.querySelector('#oneTap'), s = w.firstElementChild;
        return { more: w.dataset.more, op: +getComputedStyle(w, '::after').opacity, opL: +getComputedStyle(w, '::before').opacity, over: s.scrollWidth > s.clientWidth, left: s.scrollLeft,
          min: Math.min(...[...s.children].map(c => c.getBoundingClientRect().height)), n: s.children.length }; });
      await pg.waitForTimeout(300); let i = await info();
      ok(i.over && i.n >= 7, `the row overflows with ${i.n} items`);
      ok(/\br\b/.test(i.more) && i.op === 1 && i.opL === 0, `right-edge hint shown, none on the left (more="${i.more}")`);
      ok(i.min >= 44, `every item is at least 44 px tall (${i.min})`);
      await pg.evaluate(() => { const s = document.querySelector('#oneTap').firstElementChild; s.scrollLeft = s.scrollWidth; });
      await pg.waitForTimeout(300); i = await info();
      ok(!/\br\b/.test(i.more) && /\bl\b/.test(i.more) && i.op === 0 && i.opL === 1, `at the end the hint moves to the left edge (more="${i.more}")`);
      await ctx.close();
    });

    if (errors.length){ failed++; console.log('  FAIL page errors:\n    ' + errors.join('\n    ')); }
  } catch (e){
    failed++; console.log('FAIL', e);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall ok');
  process.exit(failed ? 1 : 0);
})();
