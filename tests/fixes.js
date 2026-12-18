// Regression tests for amount and editor fixes: amounts with units and "k", editor number errors, "servings per container",
// long names cut at a word, standard-food sodium, "I ate half" with saved numbers, retry backoff, and the bundled fonts.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/fixes.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9600 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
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
    const errors = [], hosts = new Set();
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    page.on('request', r => { try { hosts.add(new URL(r.url()).hostname); } catch (e){} });
    // long retry timers (>= 45 s) are recorded instead of run, so the test can fire them itself
    await page.addInitScript(() => {
      const real = window.setTimeout.bind(window); window.__timers = [];
      window.setTimeout = (fn, ms, ...a) => { if (ms >= 45000){ window.__timers.push({ fn, ms }); return -1; } return real(fn, ms, ...a); };
    });
    const hooked = hook('Object.assign(window, { S, parseAmountU, cleanItem, clip, STD_FOODS, DRINKS, processQueue });\n');
    await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    let reply = null, status = 200;
    await page.route('https://api.anthropic.com/**', route => {
      if (status !== 200) return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'busy' } }) });
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
    });
    const dbRead = () => page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const db = r.result, out = { entries: [], kv: {}, queue: 0 }, t = db.transaction(['days', 'kv', 'queue']);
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
    const describe = async text => { await page.click('#describe'); await page.fill('#ds-text', text); await page.click('#ds-read'); await page.waitForSelector('#saveEdit'); };

    // ---------------------------------------------------------------- #6 amounts
    console.log('Typed amounts: units and k');
    await boot();
    const pa = t => page.evaluate(t => parseAmountU(t).n, t);
    for (const [t, v] of [['1.5k', 1500], ['2k', 2000], ['1.5 K', 1500], ['16 oz', 16], ['20g', 20], ['2 cups', 2], ['5 fl oz', 5], ['1 1/2 tbsp', 1.5], ['2 servings', 2], ['0.5 scoop', 0.5], ['300 kcal', 300], ['2x', 2], ['1.5 ×', 1.5], ['1/2', 0.5], ['½', 0.5], ['2,500', 2500]])
      ok(await pa(t) === v, `"${t}" reads as ${v}`);
    for (const t of ['12 apples', '5 foo', '1/', 'abc', 'k', '3 sl', '1.5.2']) ok(Number.isNaN(await pa(t)), `"${t}" is unreadable`);

    console.log('Item editor number fields');
    reply = meal('Rice', [item({ name: 'Rice', portion: '1 cup', kcal: 200, protein: 4, carbs: 44, fat: 1 })]);
    await boot(); await describe('rice');
    await page.click('#ed-0');
    await page.click('#f-0-protein'); await page.fill('#f-0-protein', '1/');
    ok(await page.locator('.ferr').count() === 0, 'typing "1/" shows no error while the field is focused');
    await page.fill('#f-0-protein', 'abc'); await page.click('#f-0-fat');
    ok(await page.locator('.ferr').count() === 1 && await page.getAttribute('#f-0-protein', 'aria-invalid') === 'true', 'leaving the field with "abc" shows an inline error');
    ok(await page.inputValue('#f-0-protein') === 'abc', 'the text you typed stays in the field');
    ok(await page.evaluate(() => S.sheet.draft.items[0].protein) === 4, 'the number is not silently turned into 0 (still 4)');
    await page.click('#saveEdit');
    ok(await page.locator('#sheet').isVisible() && (await dbRead()).entries.length === 0, 'Add is refused while a field is unreadable');
    await page.fill('#f-0-protein', '1/2'); await page.click('#f-0-fat');
    ok(await page.locator('.ferr').count() === 0 && await page.evaluate(() => S.sheet.draft.items[0].protein) === 0.5, '"1/2" clears the error and sets 0.5');
    await page.click('#saveEdit');
    ok(/"1\/2" in Protein logs 0\.5 g/.test(await page.locator('#ed-big').innerText().catch(() => '')), 'a fraction in a nutrient box asks once first');
    await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
    ok((await dbRead()).entries[0].items[0].protein === 0.5, 'saved with protein 0.5');

    // ---------------------------------------------------------------- #9 label plural
    console.log('Label sheet servings per container');
    await boot();
    const label = async n => { reply = { name: 'Bar', serving_size: '1 bar', servings_per_container: n, note: '', per_serving: item({ name: 'Bar', portion: '1 bar', kcal: 200, protein: 10 }) };
      await page.setInputFiles('#labelcam', file); await page.waitForSelector('#saveLabel'); const t = await page.textContent('.desc.num'); await page.keyboard.press('Escape'); await page.waitForTimeout(200); return t; };
    let t = await label(1); ok(/1 serving per container/.test(t) && !/1 servings/.test(t), 'one serving: "1 serving per container"');
    await page.evaluate(() => { const b = document.querySelector('#sheet [data-act="closeSheet"]'); if (b) b.click(); });
    await boot(); t = await label(8); ok(/8 servings per container/.test(t), 'eight: "8 servings per container"');

    // ---------------------------------------------------------------- #11 clipping
    console.log('Long names cut at a word');
    const ci = await page.evaluate(() => cleanItem({ name: 'Grilled chicken breast with roasted vegetables and a creamy garlic parmesan sauce served over rice', portion: 'one large plate with extra sauce on the side and a lemon wedge', kcal: 100 }));
    ok(ci.name.length <= 80 && ci.name.endsWith('…') && /sauce…$|parmesan…$|garlic…$/.test(ci.name), 'name cut at a word with …: ' + ci.name);
    { const cut = ci.portion.slice(0, -1), full = 'one large plate with extra sauce on the side and a lemon wedge'; ok(ci.portion.length <= 60 && ci.portion.endsWith('…') && full.startsWith(cut) && full[cut.length] === ' ', 'portion cut at a word with …: ' + ci.portion); }
    ok((await page.evaluate(() => cleanItem({ name: 'Short name', portion: '1 cup' }))).name === 'Short name', 'short names are untouched');
    ok((await page.evaluate(() => clip('x'.repeat(100), 80))).length === 80, 'one long word is cut hard at the limit');

    // ---------------------------------------------------------------- #10 sodium
    console.log('Standard-food sodium');
    const std = await page.evaluate(() => ({ prov: STD_FOODS.find(m => m.id === 'stdmuffincheese').items[2], iso: STD_FOODS.find(m => m.id === 'stdisopure2').items[0],
      prem: STD_FOODS.find(m => m.id === 'stdpremier').items[0], shake: DRINKS.find(d => d.name === 'Protein shake') }));
    ok(std.prov.sodium === 190 && std.iso.sodium === 320, 'provolone 190 mg per slice, Isopure 320 mg for 2 scoops');
    ok(std.prem.carbs === 4 && std.shake.carbs === 4, 'Premier and the built-in Protein shake are both 4 g carbs');
    const strip = m => { const c = JSON.parse(JSON.stringify(m)); c.items.forEach(i => delete i.sodium); return c; };
    const mc = await page.evaluate(() => JSON.parse(JSON.stringify(STD_FOODS.find(m => m.id === 'stdmuffincheese'))));
    const iso = await page.evaluate(() => JSON.parse(JSON.stringify(STD_FOODS.find(m => m.id === 'stdisopure2'))));
    const mcUser = JSON.parse(JSON.stringify(mc)); mcUser.id = 'stdmuffincheese'; mcUser.items[2].sodium = 0;          // the user set 0 on the provolone
    mcUser.items[0].sodium = 111; mcUser.items[1].sodium = 222;
    const mcMissing = strip(mc); mcMissing.id = 'stdmuffincheese';
    await boot({ saved: [mcMissing, strip(iso)] });
    let saved = (await dbRead()).kv.saved;
    const sm = saved.find(s => s.id === 'stdmuffincheese'), si = saved.find(s => s.id === 'stdisopure2');
    ok(sm.items[2].sodium === 190 && sm.items[0].sodium === 230 && sm.items[1].sodium === 90, 'the muffin meal gets provolone 190 (and its other parts their values)');
    ok(si.items[0].sodium === 320, 'Isopure gets 320');
    await boot({ saved: [mcUser, { ...strip(iso), items: [{ ...strip(iso).items[0], sodium: 55 }] }] });
    saved = (await dbRead()).kv.saved;
    ok(saved[0].items[2].sodium === 0 && saved[0].items[0].sodium === 111 && saved[0].items[1].sodium === 222, 'values you set (including 0) are never overwritten');
    ok(saved[1].items[0].sodium === 55, 'Isopure you set to 55 stays 55');

    // ---------------------------------------------------------------- carryover: "I ate half"
    console.log('"I ate half" keeps Claude\'s halved numbers');
    const FOODS = { banana: { name: 'Banana', portion: '1 medium', kind: 'food', ml: 0, kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, fiber: 3, sugar: 14, sodium: 1, caffeine: 0, updated: Date.now() } };
    await boot({ foods: FOODS });
    const last = async () => { await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300); const r = await dbRead(); return r.entries[r.entries.length - 1]; };
    reply = meal('Half banana', [item({ name: 'Banana', portion: '1 medium', kcal: 50, protein: 0.6, carbs: 13, fat: 0.2 })]);
    await page.fill('#caption', 'I ate half'); await page.setInputFiles('#cam', file); await page.waitForSelector('#saveEdit');
    let e = await last();
    ok(e.items[0].kcal === 50 && !e.items[0].mine, 'photo with caption "I ate half": Claude keeps portion "1 medium", 50 cal stays 50 (not your 105)');
    await describe('I ate half a banana'); e = await last();
    ok(e.items[0].kcal === 50 && !e.items[0].mine, 'describe "I ate half a banana": 50 cal stays 50');
    reply = meal('Banana', [item({ name: 'Banana', portion: '1 medium', kcal: 95, protein: 1.1, carbs: 24, fat: 0.3 })]);
    await page.fill('#caption', 'afternoon snack'); await page.setInputFiles('#cam', file); await page.waitForSelector('#saveEdit'); e = await last();
    ok(e.items[0].kcal === 105 && e.items[0].mine === true, 'a caption with no amount ("afternoon snack") still uses your saved 105 cal');
    await describe('a banana'); e = await last();
    ok(e.items[0].kcal === 105 && e.items[0].mine === true, 'describe "a banana" still uses your saved numbers');

    // ---------------------------------------------------------------- backoff
    console.log('Retry backoff for busy Claude');
    await boot();
    await page.evaluate(() => { window.__timers.length = 0; });
    await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.setInputFiles('#cam', file); await page.waitForTimeout(400);
    status = 529; await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const delays = () => page.evaluate(() => window.__timers.filter(t => t.fn === processQueue).map(t => t.ms));
    const waitN = async n => { await page.waitForFunction(n => window.__timers.filter(t => t.fn === processQueue).length >= n, n, { timeout: 15000 }); };
    await waitN(1);
    for (let i = 2; i <= 7; i++){ await page.evaluate(() => { const q = window.__timers.filter(t => t.fn === processQueue); q[q.length - 1].fn(); }); await waitN(i); }
    const d = await delays();
    ok(JSON.stringify(d) === JSON.stringify([45000, 90000, 180000, 360000, 600000, 600000, 600000]), 'delays double from 45 s and stop at 10 min: ' + d.map(x => x / 1000).join(', ') + ' s');
    status = 200; reply = meal('Toast', [item({ name: 'Toast', portion: '1 slice', kcal: 80 })]);
    await page.evaluate(() => { const q = window.__timers.filter(t => t.fn === processQueue); q[q.length - 1].fn(); });
    await page.waitForFunction(() => !S.queue.length, null, { timeout: 10000 });
    ok(true, 'a later success empties the queue');
    status = 529; await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.evaluate(() => { window.__timers.length = 0; });
    await page.setInputFiles('#cam', file); await page.waitForTimeout(400);
    await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await waitN(1);
    ok((await delays())[0] === 45000, 'after a success the next wait starts at 45 s again');
    await page.evaluate(() => { window.__timers.filter(t => t.fn === processQueue)[0].fn(); }); await waitN(2);
    ok((await delays())[1] === 90000, 'and doubles again');
    await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.evaluate(() => { window.__timers.length = 0; }); await waitN(1);
    ok((await delays())[0] === 45000, 'coming back online resets the wait to 45 s');
    status = 200;

    // ---------------------------------------------------------------- fonts
    console.log('Fonts are bundled');
    await boot();
    await page.waitForTimeout(500);
    ok(![...hosts].some(h => /fonts\.(googleapis|gstatic)\.com/.test(h)), 'no request goes to Google Fonts');
    const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/"/g, '')); });
    ok(fonts.includes('Archivo') && fonts.includes('Libre Franklin'), 'Archivo and Libre Franklin load from the app: ' + fonts.join(', '));
    const swSrc = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const files = fs.readdirSync(path.join(ROOT, 'fonts')).filter(f => f.endsWith('.woff2'));
    ok(files.length === 4 && files.every(f => swSrc.includes('./fonts/' + f)), 'every font file is in the sw.js cached list');
    ok(/shell-v5/.test(swSrc), 'sw.js cache is fuellog-shell-v5');

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++; console.log('FAIL (exception) ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
