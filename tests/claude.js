// Claude never changes what the person didn't ask to change: "Fix it" keeps untouched items exactly as they were (every field,
// exact flags and unrounded numbers), and a label read doesn't invent caffeine and marks numbers that weren't printed.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/claude.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9200 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const deq = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch (e){ return false; } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0,
  fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const meal = (title, items) => ({ title, description: 'x', confidence: 'medium', note: '', items });
const pad = n => String(n).padStart(2, '0');
const now = new Date(), TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const noon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0).getTime();

// the four items as the app stores them: a coffee, a beer, a label bar logged at 1.5 servings, and the person's own cold brew
const COFFEE = { name: 'Coffee', portion: '12 oz', kind: 'drink', dtype: 'coffee', ml: 355, alcohol: false, std: 0, caffeine: 142, kcal: 5, protein: 0.4, carbs: 0, fat: 0.1,
  fiber: 0, sugar: 0, sodium: 0, mult: 1 };
const BEER = { name: 'Beer', portion: '12 oz bottle', kind: 'drink', dtype: 'beer', ml: 355, alcohol: true, std: 1, caffeine: 0, kcal: 153, protein: 1.6, carbs: 12.6, fat: 0,
  fiber: 0, sugar: 0, sodium: 14, mult: 1 };
const BAR = { name: 'Harbor Trail bar', portion: '1 bar (40 g)', kind: 'food', ml: 0, alcohol: false, std: 0, caffeine: 0, kcal: 190.5, protein: 7.3, carbs: 24.6, fat: 7.1,
  fiber: 3.2, sugar: 9.4, sodium: 172.5, mult: 1.5, exact: true };
const BREW = { name: 'Homemade cold brew', portion: '20 oz homemade cold brew', kind: 'drink', dtype: 'coffee', ml: 591, alcohol: false, std: 0, caffeine: 300, kcal: 5,
  protein: 0.7, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 12, mult: 1, edited: true };
const FOUR = [COFFEE, BEER, BAR, BREW];
// how a drifting Claude might hand them back: re-guessed numbers, but it says which original each one is and that it didn't change it
const drift = [
  item({ name: 'Coffee', portion: '12 oz', kind: 'drink', drink_type: 'coffee', ml: 355, caffeine_mg: 140, kcal: 5, sodium_mg: 7, from: 0, unchanged: true }),
  item({ name: 'Beer', portion: '12 oz bottle', kind: 'drink', drink_type: 'beer', ml: 355, alcohol: true, std_drinks: 1, kcal: 155, protein: 2, carbs: 13, sodium_mg: 14, from: 1, unchanged: true }),
  item({ name: 'Harbor Trail bar', portion: '1 bar (40 g)', kcal: 285, protein: 11, carbs: 37, fat: 10.7, fiber: 4.8, sugar: 14.1, sodium_mg: 150, from: 2, unchanged: true }),
  item({ name: 'Homemade cold brew', portion: '20 oz homemade cold brew', kind: 'drink', drink_type: 'coffee', ml: 591, caffeine_mg: 200, kcal: 5, sodium_mg: 12, from: 3, unchanged: true }),
];
const COOKIE = item({ name: 'Chocolate chip cookie', portion: '1 medium cookie', kcal: 148, protein: 1.7, carbs: 20.4, fat: 7.3, fiber: 0.8, sugar: 11.6, sodium_mg: 109, from: -1, unchanged: false });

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
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, queueRead });\n' + src.slice(at);
    await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    let reply = null, sent = null;
    await page.route('https://api.anthropic.com/**', route => {
      try { sent = JSON.parse(route.request().postData() || '{}'); } catch (e){ sent = null; }
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn',
        stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
    });
    const sentText = () => ((sent && sent.messages && sent.messages[0].content) || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
    const dbEntries = () => page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => { const t = r.result.transaction('days'); t.objectStore('days').getAll().onsuccess = ev => { r.result.close(); res(ev.target.result.flatMap(d => d.entries)); }; };
    }));
    const boot = async (entries = [], settings = {}) => {
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(([day, entries, settings]) => new Promise(res => {
        const r = indexedDB.open('fuel-log');
        r.onsuccess = () => {
          const names = ['days', 'kv', 'queue'], t = r.result.transaction(names, 'readwrite');
          names.forEach(n => t.objectStore(n).clear());
          t.objectStore('kv').put('sk-test', 'secret');
          t.objectStore('kv').put({ quick: false, askPhoto: false, extras: true, ...settings }, 'settings');
          if (entries.length) t.objectStore('days').put({ date: day, entries }, day);
          t.oncomplete = () => { r.result.close(); res(); };
        };
      }), [TODAY, entries, settings]);
      await page.reload(); await page.waitForSelector('#describe');
    };
    const entry = (id, items, o) => ({ id, t: noon, type: 'meal', meal: 'lunch', title: 'Lunch', desc: '', caption: '', items, src: 'manual', exact: false, reviewed: true, ...o });
    const fixIt = async (id, words) => {
      await page.click(`#e-${id}`); await page.waitForSelector('#fixIt');
      await page.fill('#ed-fix', words); await page.click('#fixIt');
      await page.waitForFunction(() => { const b = document.querySelector('#fixIt'); return b && !b.disabled && /Fix it/.test(b.textContent); });
      return page.evaluate(() => JSON.parse(JSON.stringify(S.sheet.draft)));
    };
    const save = async () => { await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }).catch(() => {}); await page.waitForTimeout(300); };

    // ---------------------------------------------------------------- Fix it: add an item
    console.log('Fix it: "I also had a chocolate chip cookie" leaves the four items alone');
    await boot([entry('e1', FOUR)]);
    reply = meal('Lunch', [...drift, COOKIE]);
    let d = await fixIt('e1', 'I also had a chocolate chip cookie');
    const t = sentText();
    ok(/"caffeine_mg":300\b/.test(t) && /"ml":591\b/.test(t), 'Claude is sent the cold brew\'s 300 mg caffeine and 591 ml');
    ok(/"std_drinks":1\b/.test(t) && /"alcohol":true/.test(t) && /"drink_type":"beer"/.test(t), 'Claude is sent the beer\'s alcohol, standard drinks and drink type');
    ok(/"sodium_mg":258\.75\b/.test(t) && /"fiber":4\.8/.test(t) && /"sugar":14\.1/.test(t), 'Claude is sent the bar\'s fiber, sugar and unrounded sodium at ×1.5');
    ok(/"exact":true/.test(t), 'Claude is told which item is exact');
    ok(/"amount":1\.5\b/.test(t), 'Claude is told the bar\'s amount');
    ok(d.items.length === 5, `five items after the fix (got ${d.items.length})`);
    for (const [i, it] of FOUR.entries()) ok(deq(d.items[i], it), `${it.name} is deep-equal to before` + (deq(d.items[i], it) ? '' : ` (got ${JSON.stringify(d.items[i])})`));
    const ck = d.items[4] || {};
    ok(ck.name === 'Chocolate chip cookie' && ck.kcal === 150 && ck.sodium === 109 && ck.mult === 1 && !ck.exact, 'the cookie is added as a new estimate (150 cal, not exact)');
    await save();
    let e1 = (await dbEntries()).find(e => e.id === 'e1');
    ok(e1 && FOUR.every((it, i) => { const { edited, ...rest } = it; return deq(e1.items[i], edited ? rest : it); }), 'stored: the four items are unchanged (the editor\'s own edited flag aside)');
    ok(e1 && e1.items.length === 5 && e1.items[4].name === 'Chocolate chip cookie', 'stored: the cookie is the fifth item');
    ok(e1 && e1.items[2].exact === true && e1.items[2].sodium === 172.5 && e1.items[2].mult === 1.5, 'stored: the label bar keeps exact, 172.5 mg sodium and ×1.5');

    // ---------------------------------------------------------------- Fix it: change one item
    console.log('Fix it: changing the beer changes only the beer');
    await boot([entry('e2', FOUR)]);
    reply = meal('Lunch', [
      item({ name: 'Coffee', portion: '12 oz', kind: 'drink', drink_type: 'coffee', ml: 355, caffeine_mg: 142, kcal: 5, protein: 0.4, fat: 0.1, from: 0, unchanged: false }),
      item({ name: 'Beer', portion: '16 oz can', kind: 'drink', drink_type: 'beer', ml: 473, alcohol: true, std_drinks: 1.3, kcal: 204, protein: 2.1, carbs: 16.8, sodium_mg: 19, from: 1, unchanged: false }),
      { ...drift[2] }, { ...drift[3] },
    ]);
    d = await fixIt('e2', 'the beer was a 16 oz can');
    ok(d.items.length === 4, `four items (got ${d.items.length})`);
    ok(deq(d.items[0], COFFEE), 'the coffee Claude sent back with the same numbers stays exactly as it was');
    ok(deq(d.items[2], BAR) && deq(d.items[3], BREW), 'the bar and the cold brew are deep-equal to before');
    const b = d.items[1] || {};
    ok(b.portion === '16 oz can' && b.ml === 473 && b.kcal === 205 && b.std === 1.3 && b.alcohol === true && b.dtype === 'beer' && b.mult === 1, 'the beer is now a 16 oz can (473 ml, 205 cal, 1.3 std)');

    console.log('Fix it: dropping an item removes only that item');
    await boot([entry('e3', FOUR)]);
    reply = meal('Lunch', [drift[0], drift[2], drift[3]]);
    d = await fixIt('e3', "I didn't have the beer");
    ok(d.items.length === 3 && deq(d.items, [COFFEE, BAR, BREW]), 'coffee, bar and cold brew remain, unchanged');

    console.log('Fix it on an exact label entry keeps exact per item');
    const LB = { ...BAR, mult: 1 };
    await boot([entry('e4', [LB], { src: 'label', exact: true, title: 'Harbor Trail bar' })]);
    reply = meal('Harbor Trail bar', [item({ name: 'Harbor Trail bar', portion: '1 bar (40 g)', kcal: 190, protein: 7, carbs: 25, fat: 7, sodium_mg: 170, from: 0, unchanged: true }),
      item({ name: 'Coffee', portion: '12 oz', kind: 'drink', drink_type: 'coffee', ml: 355, caffeine_mg: 140, kcal: 5, from: -1, unchanged: false })]);
    d = await fixIt('e4', 'I also had a coffee');
    ok(deq(d.items[0], LB), 'the label bar is deep-equal to before (exact, 190.5 cal, 172.5 mg sodium)');
    ok(d.items[1] && d.items[1].name === 'Coffee' && !d.items[1].exact, 'the added coffee is an estimate');
    ok(d.exact === false, 'the entry as a whole is no longer exact');
    await save();
    const e4 = (await dbEntries()).find(e => e.id === 'e4');
    ok(e4 && e4.exact === false && e4.items[0].exact === true && e4.items[0].kcal === 190.5, 'stored: entry not exact, the bar still exact at 190.5 cal');

    console.log('Fix it that changes nothing keeps an exact entry exact');
    await boot([entry('e5', [LB], { src: 'label', exact: true, title: 'Harbor Trail bar' })]);
    reply = meal('Harbor Trail bar', [{ ...drift[2], from: 0 }]);
    d = await fixIt('e5', 'looks right');
    ok(d.exact === true && deq(d.items, [LB]), 'still exact, item unchanged');

    // ---------------------------------------------------------------- label reads
    const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillStyle = '#39c'; c.getContext('2d').fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; });
    const file = { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
    const label = (per, o) => ({ name: 'Harbor Trail bar', serving_size: '1 bar (40 g)', servings_per_container: 6, per_serving: item(per), note: '', caffeine_source: 'none', estimated: [], ...o });

    console.log('Label read: no caffeine printed means 0 caffeine, and estimated fields are marked');
    await boot();
    reply = label({ name: 'Harbor Trail bar', portion: '1 bar (40 g)', kcal: 190, protein: 7, carbs: 25, fat: 7, fiber: 3, sugar: 9, sodium_mg: 150, caffeine_mg: 3 },
      { estimated: ['sodium', 'caffeine'], note: 'Sodium is not printed; estimated.' });
    await page.setInputFiles('#labelcam', file); await page.waitForSelector('#saveLabel');
    ok(/caffeine/.test(sentText()) && /printed/.test(sentText()), 'the label prompt tells Claude about caffeine and printed values');
    ok(sent && sent.output_config && JSON.stringify(sent.output_config).includes('"estimated"'), 'the label schema asks which fields were estimated');
    const est = await page.textContent('#lb-est').catch(() => '');
    ok(/sodium/i.test(est) && !/caffeine/i.test(est), `the label sheet names sodium as estimated, not caffeine ("${est.trim()}")`);
    await page.click('#saveLabel'); await page.waitForTimeout(400);
    let le = (await dbEntries()).find(e => e.src === 'label');
    const li = le && le.items[0];
    ok(li && li.caffeine === 0, `stored caffeine is 0, not the invented 3 mg (got ${li && li.caffeine})`);
    ok(li && deq(li.est, ['sodium']), `stored item marks sodium as estimated (got ${li && JSON.stringify(li.est)})`);
    ok(le && le.exact === true && li.exact === true && li.kcal === 190, 'the entry and item are exact with the printed 190 cal');
    await page.click(`#e-${le.id}`); await page.waitForSelector('#saveEdit');
    ok(/sodium/i.test(await page.textContent('#ie-0').catch(() => '')), 'the editor shows sodium as estimated');
    await page.click('#ed-0'); await page.fill('#f-0-sodium', '160'); await page.click('#saveEdit'); await page.waitForTimeout(400);
    le = (await dbEntries()).find(e => e.src === 'label');
    ok(le && le.items[0].sodium === 160 && !('est' in le.items[0]), 'typing the sodium yourself clears its estimated mark');

    console.log('Label read: a known caffeinated drink keeps its estimate, marked; printed caffeine is not marked');
    await boot();
    reply = label({ name: 'Cold brew', portion: '1 bottle (325 ml)', kind: 'drink', drink_type: 'coffee', ml: 325, kcal: 15, caffeine_mg: 200 }, { name: 'Cold brew', caffeine_source: 'known' });
    await page.setInputFiles('#labelcam', file); await page.waitForSelector('#saveLabel');
    ok(/caffeine/i.test(await page.textContent('#lb-est').catch(() => '')), 'the sheet says the caffeine is estimated');
    await page.click('#saveLabel'); await page.waitForTimeout(400);
    let ci = (await dbEntries()).find(e => e.src === 'label').items[0];
    ok(ci.caffeine === 200 && deq(ci.est, ['caffeine']), 'stored 200 mg caffeine, marked estimated');
    await boot();
    reply = label({ name: 'Energy drink', portion: '1 can (473 ml)', kind: 'drink', drink_type: 'energy', ml: 473, kcal: 10, caffeine_mg: 300 }, { name: 'Energy drink', caffeine_source: 'printed' });
    await page.setInputFiles('#labelcam', file); await page.waitForSelector('#saveLabel');
    ok(!(await page.$('#lb-est')), 'nothing is marked estimated when everything was printed');
    await page.click('#saveLabel'); await page.waitForTimeout(400);
    ci = (await dbEntries()).find(e => e.src === 'label').items[0];
    ok(ci.caffeine === 300 && !('est' in ci), 'printed 300 mg caffeine is stored without an estimated mark');

    console.log('Queued label read: same rules, and the note says what was estimated');
    await boot();
    reply = label({ name: 'Harbor Trail bar', portion: '1 bar (40 g)', kcal: 190, sodium_mg: 150, caffeine_mg: 3 }, { estimated: ['sodium'] });
    await page.evaluate(async png => {
      const blob = new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: 'image/png' });
      await queueRead({ kind: 'photo', mode: 'label', blob, caption: '', date: S.date });
    }, png);
    await page.waitForFunction(() => [...S.days.values()].some(d => d.entries.some(e => e.src === 'label' && !e.status)), null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    const qe = (await dbEntries()).find(e => e.src === 'label');
    ok(qe && !qe.status && qe.items[0].caffeine === 0 && deq(qe.items[0].est, ['sodium']), 'queued read: 0 caffeine, sodium marked estimated');
    ok(qe && /sodium/i.test(qe.note || '') && /estimated/i.test(qe.note || ''), `queued read: the note names the estimated sodium ("${qe && qe.note}")`);

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++; console.log('  FAIL threw: ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll Claude-reply checks passed');
  process.exit(failed ? 1 : 0);
})();
