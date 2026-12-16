// Regression test for number accuracy: saved "your numbers" only for the same portion, and label grams/calories kept to one decimal.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/numbers.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL0); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const item = (o) => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const FOODS = { banana: { name: 'Banana', portion: '1 medium', kind: 'food', ml: 0, kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, fiber: 3, sugar: 14, sodium: 1, caffeine: 0, updated: Date.now() } };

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
    // what Claude "says" next, and the last text it was sent
    let reply = null, sent = '';
    await page.route('https://api.anthropic.com/**', route => {
      try { sent = JSON.stringify(JSON.parse(route.request().postData()).messages); } catch (e){}
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
        content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
    });
    const meal = items => ({ title: 'Test meal', description: 'x', confidence: 'medium', note: '', items });
    const noSide = async label => ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll: ${label}`);
    const dbRead = () => page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const db = r.result, out = { entries: [], kv: {} };
        const t = db.transaction(['days', 'kv']);
        t.objectStore('days').getAll().onsuccess = ev => { out.entries = ev.target.result.flatMap(d => d.entries); };
        const c = t.objectStore('kv').openCursor(); c.onsuccess = () => { const x = c.result; if (x){ out.kv[x.key] = x.value; x.continue(); } };
        t.oncomplete = () => { db.close(); res(out); };
      };
    }));
    const kvPut = (k, v) => page.evaluate(([k, v]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => { r.result.close(); res(); }; }; }), [k, v]);
    const start = async () => { await page.goto(URL0); await page.waitForSelector('#describe'); await kvPut('secret', 'sk-test'); await kvPut('foods', FOODS); await kvPut('settings', { quick: false }); await page.reload(); await page.waitForSelector('#describe'); };
    const describe = async text => { await page.click('#describe'); await page.fill('#ds-text', text); await page.click('#ds-read'); await page.waitForSelector('#saveEdit'); };
    const saveAndRead = async () => { await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300); const r = await dbRead(); return r.entries[r.entries.length - 1]; };

    await start();

    console.log('Your numbers apply only to the portion you saved');
    reply = meal([item({ name: 'Banana', portion: '2 medium', kcal: 210, protein: 2.6, carbs: 54, fat: 0.8 })]);
    await describe('2 bananas');
    ok(/Banana \(1 medium\): 105 kcal/.test(sent), 'Claude is told your banana numbers are for "1 medium"');
    await noSide('check sheet, 2 bananas');
    let e = await saveAndRead();
    ok(e.items[0].kcal === 210 && e.items[0].portion === '2 medium' && !e.items[0].mine, '"2 bananas" (Claude: 2 medium, 210 cal) stays 210 cal, portion "2 medium", not marked as yours');
    ok(e.items[0].protein === 2.6 && e.items[0].fat === 0.8, 'its protein and fat are Claude\'s too (2.6 g, 0.8 g)');

    reply = meal([item({ name: 'Banana', portion: '1 Medium', kcal: 95, protein: 1.1, carbs: 24, fat: 0.3 })]);
    await describe('a banana');
    e = await saveAndRead();
    ok(e.items[0].kcal === 105 && e.items[0].fat === 0.4 && e.items[0].mine === true, '"a banana" (portion "1 Medium") gets your 105 cal and is marked as yours');

    reply = meal([item({ name: 'banana', portion: 'half of 1 medium', kcal: 50, protein: 0.6, carbs: 13, fat: 0.2 })]);
    await describe('I ate half a banana');
    e = await saveAndRead();
    ok(e.items[0].kcal === 50 && !e.items[0].mine, '"I ate half" (portion "half of 1 medium", 50 cal) keeps Claude\'s half numbers');

    console.log('Should I eat this? (Coach) and Fix it');
    await page.click('#coachBtn'); await page.waitForSelector('#co-text');
    reply = { title: 'Bananas', description: 'x', items: [item({ name: 'Banana', portion: '2 medium', kcal: 210, protein: 2.6, carbs: 54, fat: 0.8 })], verdict: 'yes', headline: 'Fits', advice: 'ok', suggested_multiplier: 1, suggested_portion: '' };
    await page.fill('#co-text', '2 bananas'); await page.click('#coachGo');
    await page.waitForSelector('#coachVerdict');
    ok(/210 cal/.test(await page.textContent('#coachVerdict')), 'Coach: "2 bananas" shows 210 cal, not 105');
    await noSide('Coach answer');
    reply.items[0].portion = '1 medium'; reply.items[0].kcal = 95;
    await page.click('#coachGo');
    await page.waitForFunction(() => /105 cal/.test((document.querySelector('#coachVerdict') || {}).textContent || ''));
    ok(true, 'Coach: "1 medium" shows your 105 cal');
    await page.click('#sh-close');

    // Fix it: the sheet is open on a banana that is already yours (105 cal); Claude's reply is the corrected entry
    const fix = async (words, items) => {
      reply = meal(items); await page.fill('#ed-fix', words); await page.click('#fixIt');
      await page.waitForFunction(() => !document.querySelector('#fixIt[disabled]') && !document.querySelector('#ed-fix').value);
      return page.$$eval('.item', els => els.map(el => ({ kcal: +el.querySelector('.ikcal').textContent.replace(/,/g, ''), mine: !!el.querySelector('.mine') })));
    };
    reply = meal([item({ name: 'Banana', portion: '1 medium', kcal: 95, protein: 1.1, carbs: 24, fat: 0.3 })]);
    await describe('a banana');
    let rows = await fix('I ate half the banana, plus a large one', [item({ name: 'Banana', portion: '1 medium', kcal: 50, protein: 0.6, carbs: 13, fat: 0.2 }), item({ name: 'Banana', portion: '1 large', kcal: 120, protein: 1.5, carbs: 31, fat: 0.5 })]);
    ok(rows.length === 2 && rows[0].kcal === 50 && rows[0].mine && rows[1].kcal === 120 && !rows[1].mine, 'Fix it: the half banana keeps Claude\'s 50 cal (still "your numbers"); a "1 large" banana keeps Claude\'s 120');
    await page.reload(); await page.waitForSelector('#describe');
    reply = meal([item({ name: 'Apple', portion: '1 medium', kcal: 95, protein: 0.5, carbs: 25, fat: 0.3 })]);
    await describe('an apple');
    rows = await fix('it was a banana', [item({ name: 'Banana', portion: '1 medium', kcal: 95, protein: 1.1, carbs: 24, fat: 0.3 })]);
    ok(rows.length === 1 && rows[0].kcal === 105 && rows[0].mine, 'Fix it: a new "Banana, 1 medium" gets your saved 105 cal');
    await page.reload(); await page.waitForSelector('#describe');

    console.log('Label reads keep one decimal');
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillStyle = '#c33'; c.getContext('2d').fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; });
    const snap = async lbl => { reply = lbl; await page.setInputFiles('#labelcam', { name: 'label.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await page.waitForSelector('#saveLabel'); };
    await snap({ name: 'Mamba chews', serving_size: '1 piece', servings_per_container: 8, note: '', per_serving: item({ name: 'Mamba', portion: '1 piece', kcal: 23, protein: 0.1, carbs: 4.8, fat: 1.5, sugar: 2.4 }) });
    let t = await page.textContent('.desc.num');
    ok(/23 cal/.test(t) && /F 1\.5 g/.test(t) && /C 4\.8 g/.test(t) && /P 0\.1 g/.test(t), 'label sheet shows 23 cal, F 1.5 g, C 4.8 g, P 0.1 g: ' + t.trim());
    await noSide('label sheet');
    await page.click('#saveLabel'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
    e = (await dbRead()).entries.pop();
    ok(e.items[0].fat === 1.5 && e.items[0].kcal === 23 && e.items[0].carbs === 4.8 && e.items[0].protein === 0.1 && e.exact === true, 'saved Mamba item keeps 1.5 g fat, 23 cal, 4.8 g carbs, 0.1 g protein');

    await snap({ name: 'Mints', serving_size: '1 mint', servings_per_container: 40, note: '', per_serving: item({ name: 'Mints', portion: '1 mint', kcal: 2, protein: 0, carbs: 0.5, fat: 0.5 }) });
    await page.fill('#lb-custom', '4');
    t = await page.textContent('#lb-tot');
    ok(/Fat 2 g/.test(t) && /8 cal/.test(t) && /Carbs 2 g/.test(t), '4 servings × 0.5 g fat shows "Fat 2 g", 8 cal: ' + t.trim());
    await page.click('#saveLabel'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
    e = (await dbRead()).entries.pop();
    ok(e.items[0].fat === 0.5 && e.items[0].mult === 4 && Math.abs(e.items[0].fat * e.items[0].mult - 2) < 1e-9, 'saved item is 0.5 g × 4 = 2 g fat (not 4 g)');

    await snap({ name: 'Odd bar', serving_size: '1 bar', servings_per_container: 1, note: '', per_serving: item({ name: 'Odd bar', portion: '1 bar', kcal: 183, protein: 24.5, carbs: 18.3, fat: 7.7 }) });
    await page.fill('#lb-custom', '3');
    t = await page.textContent('#lb-tot');
    ok(/549 cal/.test(t) && /Protein 73\.5 g/.test(t) && /Carbs 54\.9 g/.test(t) && /Fat 23\.1 g/.test(t) && !/\d\.\d{2,}/.test(t), '3 × (24.5 g P, 18.3 g C, 7.7 g F) reads cleanly with no long decimals: ' + t.trim());
    await page.click('#saveLabel'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
    await page.click('[data-tab="today"]');
    const day = await page.evaluate(() => document.body.innerText);
    ok(!/\d\.\d{3,}/.test(day), 'no long decimals anywhere on the day screen' + (day.match(/.{20}\d\.\d{3,}.{10}/) || [''])[0]);
    await noSide('day screen after label entries');

    console.log('Photo estimates still round to the nearest 5 cal, with one-decimal grams');
    reply = meal([item({ name: 'Toast', portion: '1 slice', kcal: 82, protein: 3.14, carbs: 13.96, fat: 1.04 })]);
    await describe('toast');
    await saveAndRead();
    e = (await dbRead()).entries.find(x => x.items[0].name === 'Toast');
    ok(e.items[0].kcal === 80 && e.items[0].protein === 3.1 && e.items[0].carbs === 14 && e.items[0].fat === 1, 'estimate: 82 cal → 80, 3.14 g → 3.1, 13.96 g → 14, 1.04 g → 1');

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
