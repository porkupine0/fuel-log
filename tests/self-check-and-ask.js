// Plain water logs as water however it is typed or read; an entry logged past any "tap again" question is never exact; a fraction in a
// nutrient box asks first; the photo sheet says up front that a photo waits for a key; every Claude-read item's calories are checked
// against its macros (flagged, never exact, numbers kept); and a vague typed description may get one tap-able question.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/self-check-and-ask.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { hook } = require('./_hook');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 17900 + Math.floor(Math.random() * 400);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const p2 = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${p2(d0.getMonth() + 1)}-${p2(d0.getDate())}`;
const item = o => ({ name: 'Item', portion: '1 serving', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0,
  carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const meal = (title, items, extra) => ({ title, description: '', items, confidence: 'medium', note: '', ...extra });
const label = (per, extra) => ({ name: per.name, serving_size: per.portion, servings_per_container: 1, per_serving: per, caffeine_source: 'none', estimated: [],
  note: '', ...extra });
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    const hooked = hook('Object.assign(window, { __t: { S, render, openSheet, readMeal, readLabel, saveKV } });\n');
    await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    let replies = [], sent = [];
    await page.route('https://api.anthropic.com/**', route => {
      let body = {}; try { body = JSON.parse(route.request().postData() || '{}'); } catch (e){}
      sent.push(body);
      const reply = replies.length > 1 ? replies.shift() : replies[0];
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x',
        stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
    });
    const textOf = b => ((b && b.messages && b.messages[0].content) || []).filter(x => x.type === 'text').map(x => x.text).join('\n');
    const schemaOf = b => (b && b.output_config && b.output_config.format && b.output_config.format.schema) || {};
    const dbEntries = () => page.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => { const t = r.result.transaction('days'); t.objectStore('days').getAll().onsuccess = ev => { r.result.close();
        res(ev.target.result.flatMap(d => d.entries)); }; };
    }));
    const boot = async ({ entries = [], settings = {}, key = true, saved = [] } = {}) => {
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(([day, entries, settings, key, saved]) => new Promise(res => {
        const r = indexedDB.open('fuel-log');
        r.onsuccess = () => {
          const names = ['days', 'kv', 'queue'], t = r.result.transaction(names, 'readwrite');
          names.forEach(n => t.objectStore(n).clear());
          if (key) t.objectStore('kv').put('sk-test', 'secret');
          t.objectStore('kv').put({ quick: false, askPhoto: true, ...settings }, 'settings');
          if (saved.length) t.objectStore('kv').put(saved, 'saved');
          if (entries.length) t.objectStore('days').put({ date: day, entries }, day);
          t.oncomplete = () => { r.result.close(); res(); };
        };
      }), [TODAY, entries, settings, key, saved]);
      await page.reload(); await page.waitForSelector('#describe');
      sent = [];
    };
    const closed = () => page.waitForSelector('#sheet', { state: 'hidden', timeout: 5000 }).then(() => true, () => false);
    const noon = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 12, 0).getTime();
    const entry = (id, items, o) => ({ id, t: noon, type: 'meal', meal: 'lunch', title: 'Lunch', desc: '', caption: '', items, src: 'manual', exact: true, reviewed: true, ...o });
    const food = (name, kcal, o) => ({ name, portion: '1 serving', kind: 'food', ml: 0, mult: 1, kcal, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium: 0,
      caffeine: 0, ...o });
    const manual = async (fields, { drink, amt, alc, abv } = {}) => {
      await page.click('#describe');
      if (await page.locator('#ds-manual').count()) await page.click('#ds-manual');
      await page.waitForSelector('#mn-name');
      for (const [k, v] of Object.entries(fields)) await page.fill(`#mn-${k}`, v);
      if (drink){ await page.click('#mn-drink'); await page.fill('#mn-amt', amt); }
      if (alc){ await page.click('#mn-alc'); await page.fill('#mn-abv', abv); }
      await page.click('#mn-add');
    };

    // ---------------------------------------------------------------- 1. plain water
    console.log('Plain water typed in Add food logs and counts like the Water buttons');
    await boot();
    await manual({ name: 'Water' }, { drink: true, amt: '1.5 L' });
    ok(await closed(), 'Water, drink ticked, 1.5 L is added');
    let es = await dbEntries();
    ok(es.length === 1 && es[0].type === 'water' && es[0].items[0].kind === 'water' && es[0].items[0].ml === 1500,
      `stored as a water entry with a water item of 1,500 ml (got ${es[0] && es[0].type}/${es[0] && es[0].items[0].kind}/${es[0] && es[0].items[0].ml})`);
    let facts = await page.locator('.facts').innerText();
    ok(!/from other drinks/.test(facts), 'Fuel Facts has no "from other drinks" line');
    ok(/Drinks\s*None/.test(facts) && /No food logged yet/.test(facts), 'Fuel Facts counts no drink and no food entry');
    ok(await page.locator('#undoWater').count() === 1, 'it shows in the Water group with Remove last, like a Water button');

    console.log('A water drink from an older version counts as plain water');
    await boot({ entries: [entry('ow', [{ name: 'Water', portion: '51 oz', kind: 'drink', dtype: 'water', ml: 1500, mult: 1, kcal: 0 }], { type: 'drink',
      meal: undefined })], settings: { countDrinks: false } });
    facts = await page.locator('.facts').innerText();
    ok(!/from other drinks/.test(facts) && /Drinks\s*None/.test(facts) && /No food logged yet/.test(facts), 'no "from other drinks", no drink, no food entry');
    ok(/51 oz of/.test(facts), `all of it counts toward water, even with drinks not counted (${(facts.match(/Water[^\n]*\n?[^\n]*/) || [''])[0]})`);
    es = await dbEntries();
    ok(es[0].type === 'drink' && es[0].items[0].kind === 'drink', 'the stored entry is not rewritten');

    console.log('Water read by Claude (a description, a label) is water; "water" with calories stays a drink');
    await boot();
    replies = [meal('Water', [item({ name: 'Glass of water', portion: '8 oz', kind: 'drink', drink_type: 'water', ml: 240 })])];
    let r = await page.evaluate(() => window.__t.readMeal({ text: 'a glass of water' }));
    ok(r.items[0].kind === 'water' && r.items[0].dtype === 'water' && r.items[0].kcal === 0, `a described glass of water is a water item (got ${r.items[0].kind})`);
    replies = [label(item({ name: 'Spring water', portion: '500 ml', kind: 'drink', drink_type: 'water', ml: 500, sodium_mg: 5 }))];
    r = await page.evaluate(png => window.__t.readLabel({ blob: new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: 'image/png' }) }), PNG.toString('base64'));
    ok(r.item.kind === 'water' && r.item.ml === 500, `a label of water is a water item (got ${r.item.kind})`);
    replies = [meal('Coconut water', [item({ name: 'Coconut water', portion: '11 oz', kind: 'water', drink_type: 'water', ml: 330, kcal: 60, carbs: 15, sugar: 12 })])];
    r = await page.evaluate(() => window.__t.readMeal({ text: 'coconut water' }));
    ok(r.items[0].kind === 'drink' && r.items[0].kcal === 60, `"water" with calories keeps them as a drink (got ${r.items[0].kind}, ${r.items[0].kcal} cal)`);

    // ---------------------------------------------------------------- 2. never exact past a question
    console.log('An entry logged past a "tap again" question is never exact');
    const cases = [
      ['alcohol with no calories', { name: 'IPA' }, { drink: true, amt: '16 oz', alc: true, abv: '7' }],
      ['calories that don\'t match the macros', { name: 'Bar', kcal: '100', protein: '30', carbs: '30', fat: '10' }],
      ['over the warn limit', { name: 'Feast', kcal: '6000' }],
      ['a fraction in Calories', { name: 'Toast', kcal: '1/2' }],
    ];
    for (const [what, fields, opts] of cases){
      await boot();
      await manual(fields, opts);
      const err = await page.locator('#sh-err').innerText().catch(() => '');
      ok(await page.locator('#mn-add').isVisible() && /Tap Add again/.test(err), `${what}: the first Add asks ("${err.slice(0, 70)}…")`);
      await page.click('#mn-add');
      ok(await closed(), `${what}: the second Add logs it`);
      es = await dbEntries();
      ok(es.length === 1 && es[0].exact === false, `${what}: not exact (got ${es[0] && es[0].exact})`);
      ok(!(await page.locator(`#e-${es[0] && es[0].id} .tag.exact`).count()), `${what}: no exact tag on the row`);
    }
    await boot();
    await manual({ name: 'Bar', kcal: '250', protein: '10', carbs: '30', fat: '10' });
    ok(await closed(), 'control: numbers that add up log on the first Add');
    es = await dbEntries();
    ok(es[0] && es[0].exact === true, 'control: typed numbers with no question are exact');

    console.log('One tap, Recent, Copy and Add it again past the question are not exact');
    const bigMeal = { id: 'sv1', title: 'Feast', type: 'meal', desc: '', exact: true, items: [food('Feast', 6000)] };
    await boot({ saved: [bigMeal] });
    const tap = page.locator('[data-act="addSaved"][data-id="sv1"]');
    await tap.click(); await page.waitForTimeout(150);
    ok((await dbEntries()).length === 0, 'One tap: the first tap only asks');
    await tap.click(); await page.waitForTimeout(400);
    es = await dbEntries();
    ok(es.length === 1 && es[0].exact === false, `One tap: the second tap logs it, not exact (got ${es[0] && es[0].exact})`);
    await boot({ entries: [entry('big', [food('Feast', 6000)])] });
    await page.click('#e-big'); await page.click('#copyAgain'); await page.waitForTimeout(150);
    await page.click('#copyAgain'); await closed(); await page.waitForTimeout(300);
    es = await dbEntries();
    const copy = es.find(e => e.id !== 'big');
    ok(copy && copy.exact === false && es.find(e => e.id === 'big').exact === true, 'Add it again past the question: the copy is not exact, the original keeps exact');

    console.log('The editor and the label sheet past their question are not exact');
    await boot({ entries: [entry('ed', [food('Rice', 600)])] });
    await page.click('#e-ed'); await page.click('#m-0-o'); await page.fill('#mo-0', '12'); await page.click('#mo-use-0');
    await page.click('#saveEdit');
    ok(/Save again/.test(await page.locator('#ed-big').innerText().catch(() => '')), 'editor: 12 × asks first');
    await page.click('#saveEdit'); await closed(); await page.waitForTimeout(300);
    es = await dbEntries();
    ok(es[0].exact === false && es[0].items[0].mult === 12, `editor: saved past the question, not exact (got ${es[0].exact})`);
    await boot();
    await page.evaluate(() => window.__t.openSheet({ kind: 'label', date: window.__t.S.date, name: 'Granola', serving: '1 cup', perContainer: 10, servings: 1,
      custom: '', meal: 'snack', item: { name: 'Granola', portion: '1 cup', kind: 'food', ml: 0, mult: 1, kcal: 400, protein: 10, carbs: 60, fat: 14, exact: true } }));
    await page.fill('#lb-custom', '15'); await page.click('#saveLabel');
    ok(/Tap Add again/.test(await page.locator('#sh-err').innerText().catch(() => '')), 'label: 15 servings asks first');
    await page.click('#saveLabel'); await closed(); await page.waitForTimeout(300);
    es = await dbEntries();
    ok(es[0] && es[0].exact === false, `label: added past the question, not exact (got ${es[0] && es[0].exact})`);

    // ---------------------------------------------------------------- 3. fractions in nutrient boxes
    console.log('A fraction in a nutrient box asks first');
    await boot();
    await manual({ name: 'Toast', kcal: '80', protein: '½' });
    const ferr = await page.locator('#sh-err').innerText().catch(() => '');
    ok(/"½" in Protein logs 0\.5 g/.test(ferr), `"½" in Protein asks ("${ferr.slice(0, 80)}")`);
    ok((await dbEntries()).length === 0, 'nothing is logged on the first Add');
    await boot({ entries: [entry('fr', [food('Toast', 80)])] });
    await page.click('#e-fr'); await page.click('#ed-0'); await page.fill('#f-0-kcal', '1/2');
    await page.click('#saveEdit');
    ok(/"1\/2" in Calories logs 0\.5 cal/.test(await page.locator('#ed-big').innerText().catch(() => '')), 'editor: "1/2" in Calories asks first');
    ok((await dbEntries())[0].items[0].kcal === 80, 'editor: nothing is saved on the first tap');
    await page.click('#saveEdit'); await closed(); await page.waitForTimeout(300);
    es = await dbEntries();
    ok(es[0].items[0].kcal === 0.5 && es[0].exact === false, 'editor: the second tap saves 0.5 cal, not exact');
    await boot();
    await manual({ name: 'Water' }, { drink: true, amt: '1/2 L' });
    ok(await closed(), 'control: "1/2 L" in a drink amount is still taken at once');

    // ---------------------------------------------------------------- 4. photo with no key
    console.log('The photo sheet says up front that a photo waits for a key');
    await boot({ key: false });
    await page.setInputFiles('#lib', { name: 'meal.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#ph-add');
    const nokey = await page.locator('#ph-nokey').innerText().catch(() => '');
    ok(/saved now and read once you add your key/.test(nokey), `no key: the sheet says so before Add ("${nokey}")`);
    await boot();
    await page.setInputFiles('#lib', { name: 'meal.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#ph-add');
    ok(await page.locator('#ph-nokey').count() === 0, 'with a key there is no such line');

    // ---------------------------------------------------------------- 5. energy self-check
    console.log('Claude-read items are checked: calories against 4·P + 4·C + 9·F + 7·alcohol');
    await boot();
    const checks = [
      ['off by far', item({ name: 'Mystery bar', kcal: 500, protein: 10, carbs: 10, fat: 5 }), true],
      ['banana', item({ name: 'Banana', kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, fiber: 3.1 }), false],
      ['beer (alcohol)', item({ name: 'Beer', kind: 'drink', drink_type: 'beer', ml: 355, alcohol: true, std_drinks: 1, kcal: 150, protein: 1.6, carbs: 13 }), false],
      ['wine (alcohol)', item({ name: 'Wine', kind: 'drink', drink_type: 'wine', ml: 150, alcohol: true, std_drinks: 1, kcal: 125, carbs: 4 }), false],
      ['high-fiber, sugar-alcohol ice cream', item({ name: 'Light ice cream', kcal: 280, protein: 20, carbs: 56, fat: 8, fiber: 12 }), false],
      ['black coffee', item({ name: 'Coffee', kind: 'drink', drink_type: 'coffee', ml: 355, kcal: 5, protein: 0.3, caffeine_mg: 140 }), false],
      ['diet soda', item({ name: 'Diet Coke', kind: 'drink', drink_type: 'diet_soda', ml: 355, caffeine_mg: 46 }), false],
      ['water', item({ name: 'Water', kind: 'water', drink_type: 'water', ml: 500 }), false],
      ['zero item', item({ name: 'Gum' }), false],
      ['macros but no calories', item({ name: 'Chicken', kcal: 0, protein: 40, fat: 5 }), true],
    ];
    replies = [meal('Mixed', checks.map(c => c[1]))];
    r = await page.evaluate(() => window.__t.readMeal({ text: 'several things' }));
    checks.forEach(([what, , want], k) => ok(!!r.items[k].kcalCheck === want, `${what}: ${want ? 'flagged' : 'not flagged'}`));
    ok(r.items[0].kcal === 500 && r.items[0].protein === 10, 'the flagged numbers are kept as Claude gave them');

    console.log('A flagged description shows in the review sheet and on the row, and is never exact');
    replies = [meal('Mystery bar', [checks[0][1]])];
    await page.click('#describe'); await page.fill('#ds-text', 'a mystery bar'); await page.click('#ds-read');
    await page.waitForSelector('#saveEdit');
    ok(/Calories and macros don't add up — check the numbers\./.test(await page.locator('#ic-0').innerText().catch(() => '')), 'the review sheet flags the item');
    await page.click('#saveEdit'); await closed(); await page.waitForTimeout(300);
    es = await dbEntries();
    ok(es[0].items[0].kcalCheck === true && es[0].items[0].kcal === 500 && !es[0].exact, 'stored with the flag, numbers kept, not exact');
    const rowT = await page.locator(`#e-${es[0].id}`).innerText();
    ok(/numbers off/i.test(rowT), `the row shows "numbers off" (${rowT.replace(/\s+/g, ' ')})`);
    await page.click(`#e-${es[0].id}`); await page.click('#ed-0'); await page.fill('#f-0-kcal', '125');
    ok(await page.locator('#ic-0').count() === 0, 'fixing the calories by hand clears the flag');
    await page.click('#sh-close');

    console.log('A label whose numbers don\'t add up is not exact (live and queued)');
    const badLabel = label(item({ name: 'Protein chips', portion: '1 bag (32 g)', kcal: 140, protein: 15, carbs: 30, fat: 12 }));
    replies = [badLabel];
    await page.setInputFiles('#labelcam', { name: 'label.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForSelector('#saveLabel');
    ok(/check the label/.test(await page.locator('#lb-chk').innerText().catch(() => '')), 'the label sheet flags it');
    await page.click('#saveLabel'); await closed(); await page.waitForTimeout(300);
    es = await dbEntries();
    ok(es.length === 2 && es[1].exact === false && es[1].items[0].exact === false && es[1].items[0].kcal === 140,
      `live label: added as not exact, numbers kept (${JSON.stringify(es.map(e => [e.title, e.exact, e.items[0] && e.items[0].exact]))})`);
    await boot({ settings: { quick: true } });
    await page.evaluate(() => { window.__t.S.apiKey = ''; });
    await page.setInputFiles('#labelcam', { name: 'label.png', mimeType: 'image/png', buffer: PNG });
    await page.waitForTimeout(300);
    await page.evaluate(() => { window.__t.S.apiKey = 'sk-test'; window.dispatchEvent(new Event('online')); });
    await page.waitForFunction(() => !window.__t.S.queue.length, null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(300);
    es = await dbEntries();
    ok(es[0] && !es[0].status && es[0].exact === false && es[0].items[0].kcalCheck === true, `queued label: read as not exact with the flag (got ${es[0] && es[0].exact})`);
    await page.click(`#e-${es[0].id}`);
    ok(/check the label/.test(await page.locator('#ic-0').innerText().catch(() => '')), 'queued label: the review sheet says to check the label');
    await page.click('#sh-close');

    console.log('Restore keeps a good flag and drops a junk one');
    await boot();
    const backup = { kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries: [
      entry('rk1', [food('Bar', 500, { protein: 10, carbs: 10, fat: 5, kcalCheck: true })], { exact: false, src: 'photo' }),
      entry('rk2', [food('Bar', 500, { protein: 10, carbs: 10, fat: 5, kcalCheck: 'yes' })], { exact: false, src: 'photo' })] }] };
    await page.setInputFiles('#restorefile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
    await page.waitForTimeout(800);
    es = await dbEntries();
    const rk1 = es.find(e => e.id === 'rk1'), rk2 = es.find(e => e.id === 'rk2');
    ok(rk1 && rk1.items[0].kcalCheck === true, 'a restored true flag is kept');
    ok(rk2 && !('kcalCheck' in rk2.items[0]), 'a restored junk flag is dropped');

    // ---------------------------------------------------------------- 6. one clarifying question
    console.log('A vague description gets one question with tap-able answers');
    await boot();
    const ASKR = meal('Sandwich', [], { ask: { question: 'What kind of sandwich?', options: ['Turkey and cheese', 'PB&J', '12-inch sub'] } });
    const EST = meal('Turkey sandwich', [item({ name: 'Turkey and cheese sandwich', kcal: 450, protein: 28, carbs: 40, fat: 19 })]);
    replies = [ASKR, EST];
    await page.click('#describe'); await page.fill('#ds-text', 'a sandwich'); await page.click('#ds-read');
    await page.waitForSelector('#ds-opt-0');
    ok(!!schemaOf(sent[0]).properties.ask && !(schemaOf(sent[0]).required || []).includes('ask'), 'the live read offers an optional "ask" in its schema');
    ok(/One question/.test(await page.locator('#sheet-title').innerText()), 'the sheet asks one question');
    ok(await page.evaluate(() => document.activeElement && document.activeElement.id) === 'ds-opt-0', 'focus is on the first answer');
    const grp = await page.evaluate(() => { const g = document.querySelector('[role="group"][aria-labelledby="ds-q"]'), q = document.getElementById('ds-q');
      return { inside: !!g && g.contains(document.getElementById('ds-opt-2')), q: q && q.textContent }; });
    ok(grp.inside && grp.q === 'What kind of sandwich?', 'the answers are a group named by the question');
    ok(await page.locator('#ds-guess').count() === 1, 'a "Just estimate" button is there');
    await page.keyboard.press('Enter');
    await page.waitForSelector('#saveEdit');
    ok(sent.length === 2 && /a sandwich\nWhat kind of sandwich\? Turkey and cheese/.test(textOf(sent[1])), 'Enter on an answer re-reads with the answer added');
    ok(!schemaOf(sent[1]).properties.ask, 'the re-read cannot ask again');

    console.log('"Just estimate", and never a second question');
    await boot();
    replies = [ASKR, EST];
    await page.click('#describe'); await page.fill('#ds-text', 'a sandwich'); await page.click('#ds-read');
    await page.waitForSelector('#ds-guess'); await page.click('#ds-guess'); await page.waitForSelector('#saveEdit');
    ok(/best estimate/.test(textOf(sent[1])) && !schemaOf(sent[1]).properties.ask && !/Turkey/.test(textOf(sent[1])), '"Just estimate" reads once more, asking for an estimate');
    await boot();
    replies = [ASKR, ASKR];
    await page.click('#describe'); await page.fill('#ds-text', 'a sandwich'); await page.click('#ds-read');
    await page.waitForSelector('#ds-opt-1'); await page.click('#ds-opt-1');
    await page.waitForSelector('#ds-read', { timeout: 5000 }).catch(() => {});
    ok(await page.locator('#ds-opt-0').count() === 0, 'an answer that still comes back as a question is not asked again');
    await page.click('#ds-read'); await page.waitForTimeout(500);
    ok(sent.length === 3 && !schemaOf(sent[2]).properties.ask, 'reading it again for the same entry cannot ask');

    console.log('Clear descriptions, photos, labels and queued reads never ask');
    await boot();
    replies = [meal('Banana', [item({ name: 'Banana', portion: '1 medium', kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, fiber: 3.1 })],
      { ask: { question: 'What size?', options: ['Small', 'Large'] } })];
    await page.click('#describe'); await page.fill('#ds-text', '1 medium banana'); await page.click('#ds-read');
    await page.waitForSelector('#saveEdit');
    ok(await page.locator('#ds-opt-0').count() === 0, 'a reply with numbers goes straight to the review, even if it also asks');
    replies = [ASKR];
    r = await page.evaluate(async png => { const b = new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: 'image/png' });
      return window.__t.readMeal({ blob: b, mayAsk: true }); }, PNG.toString('base64'));
    ok(!r.ask && !schemaOf(sent[sent.length - 1]).properties.ask, 'a photo read never offers or takes a question');
    replies = [badLabel];
    await page.evaluate(png => window.__t.readLabel({ blob: new Blob([Uint8Array.from(atob(png), c => c.charCodeAt(0))], { type: 'image/png' }) }), PNG.toString('base64'));
    ok(!schemaOf(sent[sent.length - 1]).properties.ask, 'a label read never offers a question');
    await boot({ settings: { quick: true } });
    replies = [EST];
    await page.context().setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.click('#describe'); await page.fill('#ds-text', 'a sandwich'); await page.click('#ds-read'); await closed();
    await page.context().setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => !window.__t.S.queue.length, null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(300);
    es = await dbEntries();
    ok(sent.length === 1 && !schemaOf(sent[0]).properties.ask && es[0] && es[0].items.length === 1, 'a description that waited offline is read without a question');

    ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  } catch (err){ failed++; console.log('  FAIL test crashed: ' + (err && err.stack || err)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
