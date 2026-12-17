// The editor's item sub-line reads naturally for every size: "½ of the item" and "2 × the item" with no portion text, "1 cup × 2" with it
// (never "2× of the item" or "1 cup × 2×").
// Two open copies: a read (photo or description) waiting in one copy's queue is never dropped by the other copy when that one runs its queue
// before it has re-read the log (it comes to the front, or comes online, with a sheet open or just before its re-read).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/night7.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 15100 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route('https://api.anthropic.com/**', route => route.abort());
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', e => errors.push(String(e)));
    await page.goto(URL0); await page.waitForSelector('#describe');

    console.log('editor sub-line wording');
    const cases = [
      ['', 0.5, /^½ of the item ·/, '½, no portion'],
      ['', 2, /^2 × the item ·/, '2, no portion'],
      ['', 1.5, /^1½ × the item ·/, '1½, no portion'],
      ['', 1, /^portion not given ·/, '1, no portion'],
      ['1 cup', 2, /^1 cup × 2 ·/, '2 with portion text'],
      ['1 cup', 0.5, /^1 cup × ½ ·/, '½ with portion text'],
      ['1 cup', 1, /^1 cup ·/, '1 with portion text'],
    ];
    const date = await page.evaluate(() => {
      const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    });
    await page.evaluate(([date, cases]) => new Promise(res => {
      const t0 = new Date(date + 'T08:00:00').getTime();
      const entries = cases.map(([portion, mult], i) => ({ id: 'n7-' + i, t: t0 + i * 60000, type: 'meal', meal: 'breakfast', title: 'Bowl ' + i, desc: '',
        src: 'manual', reviewed: true, items: [{ name: 'Bowl', portion, kind: 'food', ml: 0, mult, kcal: 400, protein: 20, carbs: 40, fat: 10 }] }));
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => { const t = r.result.transaction('days', 'readwrite'); t.objectStore('days').put({ date, entries }, date); t.oncomplete = () => { r.result.close(); res(); }; };
    }), [date, cases]);
    await page.reload(); await page.waitForSelector('#describe');
    for (const [i, [, , re, what]] of cases.entries()){
      await page.click(`#e-n7-${i}`); await page.waitForSelector('#sheet:not([hidden]) .isub');
      const sub = (await page.textContent('#sheet .isub')).trim();
      ok(re.test(sub), `${what}: "${sub.slice(0, 40)}"`);
      await page.keyboard.press('Escape'); await page.waitForSelector('#sheet', { state: 'hidden' });
    }
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    await ctx.close();

    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, queueRead });\n' + src.slice(at);
    const reply = { title: 'Banana', description: '', confidence: 'high', note: '', items: [{ name: 'Banana', portion: '1 medium', kind: 'food', drink_type: 'none',
      ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 105, protein: 1.3, carbs: 27, fat: 0.4, fiber: 3, sugar: 14, sodium_mg: 1 }] };
    const okBody = JSON.stringify({ id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
      content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } });
    const busy = '{"type":"error","error":{"type":"overloaded_error","message":"busy"}}';
    const stored = (pg, id) => pg.evaluate(id => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const t = r.result.transaction(['queue', 'days']), out = {};
      t.objectStore('queue').getAll().onsuccess = e => { out.queue = e.target.result.length; };
      t.objectStore('days').getAll().onsuccess = e => { const en = e.target.result.flatMap(d => d.entries).find(x => x.id === id); out.title = en && en.title; out.status = en && en.status; };
      t.oncomplete = () => { r.result.close(); res(out); }; }; }), id);
    for (const how of ['visibilitychange', 'online']){
      console.log(`\ntwo copies: a read waiting in B, then A (with a sheet open, so it hasn't re-read) runs its queue on ${how}`);
      const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      await c2.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      const open = async api => { const pg = await c2.newPage(); pg.on('pageerror', e => errors.push(String(e)));
        await pg.route('https://api.anthropic.com/**', route => route.fulfill(api()));
        await pg.goto(URL0); await pg.waitForSelector('#describe'); return pg; };
      let calls = 0;
      const A = await open(() => (calls++, { status: 200, contentType: 'application/json', body: okBody }));
      await A.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
        t.objectStore('kv').put('sk-test', 'secret'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await A.reload(); await A.waitForSelector('#describe');
      const B = await open(() => ({ status: 529, contentType: 'application/json', body: busy })); // Claude is busy for B: its read waits for a retry
      await A.click('#describe'); await A.waitForSelector('#sheet:not([hidden])');
      const id = await B.evaluate(() => queueRead({ kind: 'text', mode: 'meal', text: 'a banana', caption: '' }));
      await B.waitForFunction(() => S.queue.length === 1 && !!S.queue[0].error, null, { timeout: 15000 });
      await A.evaluate(how => how === 'online' ? window.dispatchEvent(new Event('online')) : document.dispatchEvent(new Event('visibilitychange')), how);
      await A.waitForTimeout(500); // A's queue run (a lock, two short reads) is over well within this; old code had dropped the read by now
      const s1 = await stored(A, id);
      ok(s1.queue === 1 && s1.status === 'pending', `the waiting read is still queued while A's sheet is open (${JSON.stringify(s1)})`);
      await A.keyboard.press('Escape');
      const done = await A.waitForFunction(() => [...S.days.values()].some(d => d.entries.some(e => e.title === 'Banana' && !e.status)), null, { timeout: 10000 })
        .then(() => true, () => false);
      // the entry changes in memory before doneWith stores the day and takes the read off the stored queue, so wait for the stored state
      let s2 = await stored(A, id);
      for (let i = 0; i < 50 && done && !(s2.queue === 0 && s2.title === 'Banana' && !s2.status); i++){ await A.waitForTimeout(100); s2 = await stored(A, id); }
      ok(done && s2.queue === 0 && s2.title === 'Banana' && !s2.status, `A reads it once it has the entry (${JSON.stringify(s2)}, ${calls} call)`);
      ok(calls === 1, 'with one Claude call');
      await c2.close();
    }
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    console.log(failed ? `\n${failed} FAILED` : '\nAll checks passed');
  } catch (e){ console.log('ERROR', e); failed++; }
  finally { if (browser) await browser.close(); server.kill(); }
  process.exit(failed ? 1 : 0);
})();
