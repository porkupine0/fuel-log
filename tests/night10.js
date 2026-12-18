// Descriptions read while you wait with Quick snap on (so a vague one gets its question; offline they still wait in the log), fractions
// refused in Settings' daily targets, one name per thing ("Quick add" is only Quick add calories; the Not saved banner is one labelled
// region), saving an entry or the targets unchanged storing nothing new, and the README and docs/behavior.md agreeing with the code (the
// calorie self-check's words, the save timeout).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/night10.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 18700 + Math.floor(Math.random() * 300);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const README = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const BEHAVIOR = fs.readFileSync(path.join(ROOT, 'docs', 'behavior.md'), 'utf8');

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Item', portion: '1 serving', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0,
  carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const meal = (title, items, extra) => ({ title, description: '', items, confidence: 'medium', note: '', ...extra });
const ASKR = meal('Sandwich', [], { ask: { question: 'What kind of sandwich?', options: ['Turkey and cheese', 'PB&J'] } });
const EST = meal('Turkey sandwich', [item({ name: 'Turkey and cheese sandwich', kcal: 450, protein: 28, carbs: 40, fat: 19 })]);

(async () => {
  console.log('The README and docs/behavior.md say what the code does');
  const kcalText = (SRC.match(/const kcalText = [^`]*`([^$]*)\$\{label \? 'the label' : 'the numbers'\}\.`/) || [])[1];
  ok(!!kcalText && README.includes(`"${kcalText}the numbers"`) && BEHAVIOR.includes(`"${kcalText}the numbers"`),
    `the self-check message is quoted as the app writes it ("${kcalText}the numbers")`);
  ok(!/offers the sum; anything it adjusted/.test(README), 'the README no longer says the self-check offers or adjusts Claude\'s numbers');
  ok(/numbers off/.test(README) && /tag fail">numbers off</.test(SRC), 'the README names the "numbers off" tag the row shows');
  const saveS = +((SRC.match(/const SAVE_MS = (\d+);/) || [])[1]) / 1000;
  ok(saveS > 0 && new RegExp(`no answer from storage for ${saveS} seconds`).test(BEHAVIOR), `behavior.md gives the save timeout the code uses (${saveS} s)`);
  ok((README.match(/Not saved on this phone/g) || []).length === 1 && !/unsaved-change banner/i.test(README), 'the README describes one Not saved banner, once');
  ok((README.match(/\bQuick add\b(?! calories)/g) || []).length === 0, 'in the README "Quick add" only ever means Quick add calories');
  ok(!/aria-label="Quick add"/.test(SRC), 'in the app, the One tap and Recent section is not called "Quick add"');

  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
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
    const schemaOf = b => (b && b.output_config && b.output_config.format && b.output_config.format.schema) || {};
    const entries = () => page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const g = r.result.transaction('days').objectStore('days').getAll(); g.onsuccess = () => { r.result.close(); res(g.result.flatMap(d => d.entries)); }; }; }));
    const kvGet = k => page.evaluate(k => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const g = r.result.transaction('kv').objectStore('kv').get(k); g.onsuccess = () => { r.result.close(); res(g.result); }; }; }), k);
    const boot = async settings => {
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(s => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
        const t = r.result.transaction(['days', 'kv', 'queue'], 'readwrite'); ['days', 'kv', 'queue'].forEach(n => t.objectStore(n).clear());
        t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put(s, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }), settings);
      await page.reload(); await page.waitForSelector('#describe');
      sent = [];
    };
    const closed = () => page.waitForSelector('#sheet', { state: 'hidden', timeout: 5000 }).then(() => true, () => false);

    console.log('Quick snap on: a typed description is read while you wait, so a vague one gets its question');
    await boot({ quick: true, askPhoto: true });
    replies = [ASKR, EST];
    await page.click('#describe'); await page.fill('#ds-text', 'a sandwich');
    ok(/Read it/.test(await page.textContent('#ds-read')), 'online with a key, the button says "Read it", not "Add it"');
    await page.click('#ds-read');
    ok(await page.waitForSelector('#ds-opt-0', { timeout: 5000 }).then(() => true, () => false), 'the vague description gets one question');
    ok(sent.length === 1 && !!schemaOf(sent[0]).properties.ask, 'the read offered Claude the question');
    ok((await entries()).length === 0, 'nothing is in the log until it is answered and checked');
    await page.click('#ds-opt-0'); await page.waitForSelector('#saveEdit'); await page.click('#saveEdit'); await closed(); await page.waitForTimeout(300);
    let es = await entries();
    ok(es.length === 1 && es[0].items[0].kcal === 450 && !es[0].status, 'answered and saved: one entry with the estimate');
    const sw = await page.evaluate(() => { document.querySelector('#tab-settings').click(); const el = document.getElementById('sw-quick');
      const d = el && (el.closest('.swrow, label, .fld') || el.parentElement); return d ? d.textContent : ''; });
    ok(/Descriptions you type are read while you wait/.test(sw), 'the Quick snap switch says descriptions are read while you wait');

    console.log('Offline, the description still goes in the log at once and is read later');
    await boot({ quick: true, askPhoto: true });
    replies = [EST];
    await ctx.setOffline(true); await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.click('#describe'); await page.fill('#ds-text', 'a sandwich');
    ok(/Add it/.test(await page.textContent('#ds-read')), 'offline, the button says "Add it"');
    await page.click('#ds-read'); await closed(); await page.waitForTimeout(300);
    es = await entries();
    ok(es.length === 1 && es[0].status === 'pending' && sent.length === 0, 'it waits in the log, unread');
    await ctx.setOffline(false); await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForFunction(() => !document.querySelector('.entry.pending'), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(300);
    es = await entries();
    ok(es.length === 1 && !es[0].status && es[0].items[0].kcal === 450 && sent.length === 1 && !schemaOf(sent[0]).properties.ask,
      'back online it is read in the background, without a question');

    console.log('Settings: a fraction in a daily target is refused, not rounded');
    await boot({ quick: false, protein: 150, kcal: 2200 });
    await page.click('#tab-settings'); await page.waitForSelector('#t-protein');
    await page.fill('#t-protein', '1/2'); await page.click('#saveTargets'); await page.waitForTimeout(300);
    ok(/Protein is a daily total: type a whole number, like 150\./.test(await page.textContent('#tErr')), `it says why (${(await page.textContent('#tErr')).trim()})`);
    ok((await kvGet('settings')).protein === 150, 'the saved protein target is unchanged');
    await page.fill('#t-protein', '½'); await page.fill('#t-kcal', '2 1/2'); await page.click('#saveTargets'); await page.waitForTimeout(300);
    ok(/Calories is a daily total/.test(await page.textContent('#tErr')) && (await kvGet('settings')).kcal === 2200, 'Calories too, and ½ is a fraction as well');
    await page.fill('#t-kcal', '2,000'); await page.fill('#t-protein', '140'); await page.click('#saveTargets'); await page.waitForTimeout(300);
    const st = await kvGet('settings');
    ok(st.kcal === 2000 && st.protein === 140, `whole numbers still save (${st.kcal}, ${st.protein})`);

    console.log('Saving without changes stores nothing new');
    await boot({ quick: false, kcal: 2200, waterMl: 2000, unit: 'oz' });
    const p2 = n => String(n).padStart(2, '0'), d0 = new Date(), day = `${d0.getFullYear()}-${p2(d0.getMonth() + 1)}-${p2(d0.getDate())}`;
    const bar = { id: 'n10', t: new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 8, 5).getTime(), type: 'meal', meal: 'breakfast', title: 'Bar', src: 'label',
      exact: true, reviewed: true, items: [{ name: 'Bar', portion: '1 bar', kind: 'food', ml: 0, mult: 1.5, kcal: 190.5, protein: 20.5, carbs: 22.3, fat: 7.25, exact: true }] };
    await page.evaluate(([day, e]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const t = r.result.transaction('days', 'readwrite'); t.objectStore('days').put({ date: day, entries: [e] }, day); t.oncomplete = () => { r.result.close(); res(); }; }; }), [day, bar]);
    await page.reload(); await page.waitForSelector('#e-n10');
    await page.click('#e-n10'); await page.waitForSelector('#saveEdit'); await page.click('#saveEdit'); await closed(); await page.waitForTimeout(300);
    es = await entries();
    ok(es.length === 1 && JSON.stringify(es[0]) === JSON.stringify(bar), `an entry opened and saved unchanged is stored exactly as it was (${JSON.stringify(es[0]).slice(-60)})`);
    await page.click('#tab-settings'); await page.waitForSelector('#t-water');
    ok(await page.inputValue('#t-water') === '68', 'a 2,000 ml goal shows as 68 oz');
    await page.click('#saveTargets'); await page.waitForTimeout(300);
    ok((await kvGet('settings')).waterMl === 2000, `Save targets with the water box untouched keeps 2,000 ml (${(await kvGet('settings')).waterMl})`);
    await page.fill('#t-water', '70'); await page.click('#saveTargets'); await page.waitForTimeout(300);
    ok((await kvGet('settings')).waterMl === 2070, `a changed water box still saves (70 oz = ${(await kvGet('settings')).waterMl} ml)`);

    console.log('One name per thing on Today');
    await page.click('#tab-today'); await page.waitForSelector('#quickCal');
    const named = await page.evaluate(() => [...document.querySelectorAll('[aria-label], button, h2, h3')].map(el => el.getAttribute('aria-label') || el.textContent.trim())
      .filter(t => /^quick add/i.test(t)));
    ok(named.length === 1 && named[0] === 'Quick add calories', `only the Quick add calories button is called "Quick add" (${JSON.stringify(named)})`);
    ok(await page.evaluate(() => { const s = document.getElementById('unsavedSlot'); return s.getAttribute('role') === 'region' && !!s.getAttribute('aria-label'); }),
      'the Not saved banner has its own labelled region');

    ok(!errors.length, `no page errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    await ctx.close();
  } catch (err){ failed++; console.log('  FAIL test crashed: ' + (err && err.stack || err)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
