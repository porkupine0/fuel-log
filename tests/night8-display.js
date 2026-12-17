// Typed descriptions are read by Claude Haiku (photos and labels stay on Opus, with a Haiku refusal retried once on Opus); grams show with one
// format everywhere; the restore toast counts "days or entries"; a read's note ends on a whole sentence.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/night8-display.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9200 + Math.floor(Math.random() * 400);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 1,
  carbs: 1, fat: 1, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const MEAL = { title: 'Toast', description: 'Toast', confidence: 'medium', note: '', items: [item({ name: 'Toast' })] };
const LONG_NOTE = 'Hidden oil is the biggest unknown here. The dressing could add another hundred calories. ' + 'Portion size is a guess. '.repeat(10) + 'The end.';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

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
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, readMeal, readLabel, restoreText, render });\n' + src.slice(at);
    await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    const calls = [];
    let replies = [];
    await page.route('https://api.anthropic.com/**', route => {
      let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch (e){}
      body._beta = route.request().headers()['anthropic-beta'] || '';
      calls.push(body);
      const r = replies.length > 1 ? replies.shift() : replies[0];
      const msg = (stop, data) => ({ id: 'msg_1', type: 'message', role: 'assistant', model: body.model, stop_reason: stop, stop_sequence: null,
        content: stop === 'refusal' ? [] : [{ type: 'text', text: JSON.stringify(data) }], usage: { input_tokens: 1, output_tokens: 1 } });
      if (r.status) return route.fulfill({ status: r.status, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: r.message } }) });
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(msg(r.stop || 'end_turn', r.data)) });
    });
    await page.goto(URL0); await page.waitForSelector('#describe');
    await page.evaluate(() => { S.apiKey = 'sk-test'; });
    const photo = () => page.evaluate(async b64 => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return new Blob([u], { type: 'image/png' }); }, png.toString('base64')).then(() => null);
    const run = async (fn, reps) => { calls.length = 0; replies = reps; return page.evaluate(fn).catch(e => ({ error: String(e) })); };
    const photoRead = 'const bin = atob("' + png.toString('base64') + '"), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); ';

    console.log('typed description');
    await run(() => readMeal({ text: 'toast with butter' }), [{ data: MEAL }]);
    ok(calls.length === 1 && calls[0].model === 'claude-haiku-5-5', 'a typed description sends claude-haiku-5-5: ' + (calls[0] && calls[0].model));
    ok(calls[0] && !('betas' in calls[0]) && !('fallbacks' in calls[0]) && !/fallback/.test(calls[0]._beta), 'and neither betas nor fallbacks');
    ok(calls[0] && calls[0].output_config && calls[0].output_config.effort === 'medium', 'effort stays medium');

    console.log('photo and label');
    await run(new Function(photoRead + 'return readMeal({ blob: new Blob([u], { type: "image/png" }) });'), [{ data: MEAL }]);
    ok(calls.length === 1 && calls[0].model === 'claude-opus-5-5' && calls[0].fallbacks === 'default', 'a photo read sends Opus with fallbacks: ' + (calls[0] && calls[0].model));
    ok(calls[0] && /server-side-fallback-2026-07-01/.test(calls[0]._beta), 'and the fallback beta header');
    const LABEL = { name: 'Bar', serving_size: '1 bar', servings_per_container: 1, caffeine_source: 'none', estimated: [], note: '', per_serving: item({ name: 'Bar' }) };
    await run(new Function(photoRead + 'return readLabel({ blob: new Blob([u], { type: "image/png" }) });'), [{ data: LABEL }]);
    ok(calls.length === 1 && calls[0].model === 'claude-opus-5-5' && calls[0].fallbacks === 'default', 'a label read sends Opus with fallbacks: ' + (calls[0] && calls[0].model));

    console.log('Haiku refusal and model errors');
    let r = await run(() => readMeal({ text: 'toast' }), [{ stop: 'refusal' }, { data: MEAL }]);
    ok(calls.length === 2 && calls[0].model === 'claude-haiku-5-5' && calls[1].model === 'claude-opus-5-5' && calls[1].fallbacks === 'default',
      'a Haiku refusal leads to one Opus retry: ' + calls.map(c => c.model).join(' then '));
    ok(r && r.title === 'Toast', 'and the Opus answer is the result');
    r = await run(() => readMeal({ text: 'toast' }), [{ status: 400, message: 'model claude-haiku-5-5 does not support output_config.effort' }, { data: MEAL }]);
    ok(calls.length === 2 && calls[1].model === 'claude-opus-5-5' && r && r.title === 'Toast', 'a 400 that names the model is retried once on Opus');
    r = await run(() => readMeal({ text: 'toast' }), [{ stop: 'refusal' }]);
    ok(calls.length === 2 && r && r.error, 'a refusal from Opus too is not retried again: ' + calls.length + ' calls');
    r = await run(() => readMeal({ text: 'toast' }), [{ status: 400, message: 'something unrelated to the request' }]);
    ok(calls.length === 1 && r && r.error, 'an unrelated 400 is not retried');

    console.log('notes end on a whole sentence');
    r = await run(() => readMeal({ text: 'toast' }), [{ data: { ...MEAL, note: LONG_NOTE } }]);
    ok(r && r.note.length <= 300 && /[.!?]$/.test(r.note) && r.note.startsWith('Hidden oil'), 'a long meal note ends at a sentence end: …' + (r && r.note.slice(-30)));
    r = await run(new Function(photoRead + 'return readLabel({ blob: new Blob([u], { type: "image/png" }) });'), [{ data: { ...LABEL, note: LONG_NOTE } }]);
    ok(r && r.note.length <= 300 && /[.!?]$/.test(r.note), 'a long label note ends at a sentence end: …' + (r && r.note.slice(-30)));
    r = await run(new Function(photoRead + 'return readLabel({ blob: new Blob([u], { type: "image/png" }) });'), [{ data: { ...LABEL, note: 'Sodium is estimated.' } }]);
    ok(r && r.note === 'Sodium is estimated.', 'a short note is unchanged');
    ok(/one or two short sentences/.test(JSON.stringify(calls[0])), 'the prompt asks for one or two short sentences');

    console.log('grams use one format');
    const day = new Date(), key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const entry = { id: 'e1', t: new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12).getTime(), title: 'Oat bar', type: 'meal', meal: 'lunch', items: [
      { name: 'Oat bar', portion: '1', kind: 'food', ml: 0, alcohol: false, std: 0, caffeine: 0, kcal: 200, protein: 7.3, carbs: 24.6, fat: 7.1, fiber: 3.2, sugar: 9.4, sodium: 100, mult: 1 }] };
    await page.evaluate(([k, e]) => new Promise(res => { const q = indexedDB.open('fuel-log'); q.onsuccess = () => { const t = q.result.transaction('days', 'readwrite');
      t.objectStore('days').put({ date: k, entries: [e] }, k); t.oncomplete = () => { q.result.close(); res(); }; }; }), [key, entry]);
    await page.reload(); await page.waitForSelector('#describe');
    const facts = await page.locator('.facts').innerText();
    ok(/Protein\s*7\.3 g/.test(facts) && /Carbs\s*24\.6 g/.test(facts) && /Fat\s*7\.1 g/.test(facts), 'Fuel Facts shows grams to one decimal: ' + facts.replace(/\s+/g, ' ').slice(60, 200));
    if (process.env.FUELLOG_SHOT) await page.locator('.facts').screenshot({ path: process.env.FUELLOG_SHOT });
    const row = await page.evaluate(() => [...document.querySelectorAll('button.entry')].map(b => b.innerText).join('|') || document.querySelector('main, #view, body').innerHTML.slice(0, 400));
    ok(/P 7\.3 · C 24\.6 · F 7\.1/.test(row), 'the entry row matches: ' + row);
    await page.evaluate(() => { S.tab = 'history'; render(); });
    const hist = await page.locator('.dayrow').first().innerText();
    ok(/Protein 7\.3 g · Carbs 24\.6 g · Fat 7\.1 g/.test(hist), 'History shows the same: ' + hist.replace(/\s+/g, ' '));
    await page.evaluate(() => { S.tab = 'stats'; render(); });
    const stats = await page.locator('main, #view, body').first().innerText();
    ok(/7\.3 g/.test(stats) && /24\.6 g/.test(stats) && /7\.1 g/.test(stats), 'Stats shows the same');

    console.log('restore wording');
    await page.evaluate(() => { S.tab = 'today'; render(); });
    const text = JSON.stringify({ app: 'fuel-log', v: 1, days: [{ date: key, entries: [null, 42] }, 'bad day', { entries: 7 }] });
    await page.evaluate(t => restoreText(t), text);
    await page.waitForTimeout(600);
    const toast = await page.locator('#toast, .toast').first().innerText().catch(() => '');
    ok(/4 days or entries couldn't be read/.test(toast), 'the toast says days or entries: ' + toast.replace(/\n/g, ' '));

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
