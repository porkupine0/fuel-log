// A queued photo or description whose read fails for good (Claude declined, an answer in the wrong shape, a 400, a key that was revoked, a 403
// from a network filter or for the key): the placeholder says so, the photo or words stay stored, and its sheet offers Try again, Enter the
// numbers myself (the words filled in) and Remove with Undo. A read that fails and then works on Try again is logged once.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/read-failures.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 19100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0,
  fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const READ = { title: 'Two fried eggs', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Fried eggs', portion: '2 eggs', kcal: 180, protein: 12 })] };
const msg = (text, stop = 'end_turn') => JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: stop, stop_sequence: null,
  content: text == null ? [] : [{ type: 'text', text }], usage: { input_tokens: 1, output_tokens: 1 } });
const err = (status, type, message) => ({ status, contentType: 'application/json', body: JSON.stringify({ type: 'error', error: { type, message } }) });
// each way a read fails for good: what Claude's address answers, and what the placeholder must say
const KINDS = [
  { name: 'Claude declined', res: { status: 200, contentType: 'application/json', body: msg(null, 'refusal') }, says: /declined to read/ },
  { name: 'an answer in the wrong shape', res: { status: 200, contentType: 'application/json', body: msg('this is not JSON') }, says: /unexpected shape/ },
  { name: '400 bad request', res: err(400, 'invalid_request_error', 'messages.0.content: image too large'), says: /couldn't take that request\. \(messages\.0/ },
  { name: 'a revoked key (401)', res: err(401, 'authentication_error', 'invalid x-api-key'), says: /API key didn't work/ },
  { name: '403 "Access restricted by network policy"', res: { status: 403, contentType: 'text/plain', body: 'Access restricted by network policy' },
    says: /network you're on blocks Claude \(Access restricted by network policy\)/ },
  { name: '403 for the key', res: err(403, 'permission_error', 'This key is not allowed to use this model'), says: /isn't allowed to do this.*not allowed to use/ },
];

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  const body = hook('Object.assign(window, { __t: { S, todayKey } });\n');
  let api = null, calls = 0;
  const open = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'en-US' });
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    await ctx.route('https://api.anthropic.com/**', r => { calls++; r.fulfill(api || { status: 200, contentType: 'application/json', body: msg(JSON.stringify(READ)) }); });
    await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body }));
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(URL0); await page.waitForSelector('#describe');
    return { ctx, page, errors };
  };
  // the stored log replaced with one waiting read (a photo or a description), then reloaded: the app reads it on start
  const seed = async (page, kind) => {
    await page.evaluate(kind => new Promise(res => {
      const d = new Date(), pad = n => String(n).padStart(2, '0'), today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 8, 15).getTime(), text = kind === 'text' ? 'two fried eggs and toast' : '';
      const e = { id: 'p1', t, type: 'meal', meal: 'breakfast', title: kind === 'text' ? text : 'Photo', desc: '', caption: kind === 'text' ? '' : 'eggs',
        src: kind === 'text' ? 'text' : 'photo', status: 'pending', qid: 'q1', items: [] };
      const q = { id: 'q1', entryId: 'p1', kind, mode: 'meal', text, caption: e.caption, date: today, t, meal: 'breakfast', error: null,
        blob: kind === 'photo' ? new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' }) : null };
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => {
        const tx = r.result.transaction(['days', 'kv', 'queue'], 'readwrite');
        ['days', 'kv', 'queue'].forEach(n => tx.objectStore(n).clear());
        tx.objectStore('days').put({ date: today, entries: [e] }, today);
        tx.objectStore('kv').put('sk-test', 'secret');
        tx.objectStore('kv').put({ homeTipDone: true, targetsTipDone: true, persistAsked: true, moveDone: true }, 'meta');
        tx.objectStore('queue').put(q, 'q1');
        tx.oncomplete = () => { r.result.close(); res(); };
      };
    }), kind);
    await page.reload(); await page.waitForSelector('#describe');
  };
  const dump = page => page.evaluate(() => new Promise(res => {
    const r = indexedDB.open('fuel-log');
    r.onsuccess = () => {
      const t = r.result.transaction(['days', 'queue']), d = t.objectStore('days').getAll(), q = t.objectStore('queue').getAll();
      t.oncomplete = () => { r.result.close(); res({ entries: d.result.flatMap(x => x.entries), queue: q.result.map(x => ({ ...x, blob: !!x.blob })) }); };
    };
  }));
  const toastText = page => page.evaluate(() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; });
  try {
    await waitForServer();
    browser = await chromium.launch();
    const { ctx, page, errors } = await open();

    for (const k of KINDS) for (const kind of ['photo', 'text']){
      const label = `${k.name}, ${kind === 'text' ? 'a description' : 'a photo'}`;
      console.log(label);
      try {
        api = k.res;
        await seed(page, kind);
        await page.waitForSelector('#e-p1 .tag.fail', { timeout: 5000 });
        const row = await page.textContent('#e-p1');
        ok(/not read/.test(row) && k.says.test(row), `the placeholder says it wasn't read, and why ("${row.replace(/\s+/g, ' ').trim().slice(0, 110)}")`);
        let d = await dump(page);
        const e = d.entries.find(x => x.id === 'p1');
        ok(e && e.status === 'failed' && k.says.test(e.error || ''), 'stored as not read, with the reason');
        ok(d.queue.length === 1 && (kind === 'photo' ? d.queue[0].blob : d.queue[0].text === 'two fried eggs and toast') && d.queue[0].error,
          `the ${kind === 'photo' ? 'photo' : 'description'} stays stored, with what went wrong`);
        await page.click('#e-p1'); await page.waitForSelector('#failedNumbers');
        ok(await page.isVisible('#retryEntry') && await page.isVisible('#removeFailed'), 'the sheet offers Try again, Enter the numbers myself and Remove');
        if (kind === 'text') ok(/two fried eggs and toast/.test(await page.textContent('#failedText')), 'and shows the words you wrote');
        ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scroll at 390 px');

        // Remove, then Undo: both the entry and its photo or words come back
        await page.click('#removeFailed'); await page.click('#removeFailed'); await page.waitForTimeout(200);
        d = await dump(page);
        ok(!d.entries.some(x => x.id === 'p1') && !d.queue.length && /^Removed/.test(await toastText(page)), 'Remove takes it out, with Undo');
        await page.click('#toast-undo'); await page.waitForTimeout(300);
        d = await dump(page);
        ok(d.entries.some(x => x.id === 'p1' && x.status === 'failed') && d.queue.length === 1 && (kind === 'text' || d.queue[0].blob),
          'Undo puts the entry and its photo or words back');
        ok(await page.isVisible('#e-p1 .tag.fail'), 'and the placeholder still says it was not read');

        // Enter the numbers myself: the words are filled in; the placeholder goes only once the new entry is stored
        await page.click('#e-p1'); await page.click('#failedNumbers'); await page.waitForSelector('#mn-kcal');
        if (kind === 'text') ok(await page.inputValue('#mn-name') === 'two fried eggs and toast', 'Enter the numbers myself starts with your words');
        ok(/description|photo/.test(await page.textContent('#ds-swap')) && (kind === 'text') === /description/.test(await page.textContent('#ds-swap')),
          'and says what it takes the place of');
        await page.fill('#mn-name', 'Eggs and toast'); await page.fill('#mn-kcal', '320');
        await page.click('#mn-add'); await page.waitForTimeout(400);
        d = await dump(page);
        const got = d.entries.filter(x => x.title === 'Eggs and toast');
        ok(got.length === 1 && got[0].t === e.t && got[0].meal === 'breakfast' && !d.entries.some(x => x.id === 'p1') && !d.queue.length,
          'the typed entry takes its place, at the same time and meal, and the waiting read is gone');
      } catch (x){ failed++; console.log(`  FAIL ${label}: ${String(x && x.message || x).split('\n')[0]}`); }
    }

    console.log('fails, then works on Try again');
    for (const kind of ['photo', 'text']){
      api = KINDS[3].res; calls = 0;
      await seed(page, kind);
      await page.waitForSelector('#e-p1 .tag.fail', { timeout: 5000 });
      ok(calls === 1, `${kind}: one call, not retried by itself (${calls})`);
      api = null;
      await page.click('#e-p1'); await page.click('#retryEntry');
      await page.waitForFunction(() => /Two fried eggs/.test((document.querySelector('#e-p1') || {}).textContent || ''), null, { timeout: 5000 }).catch(() => {});
      const d = await dump(page);
      const e = d.entries.find(x => x.id === 'p1');
      ok(e && !e.status && e.title === 'Two fried eggs' && e.items.length === 1 && !d.queue.length, `${kind}: Try again reads it, and the waiting read is gone`);
      ok(d.entries.length === 1 && calls === 2, `${kind}: logged once (${d.entries.length} entries, ${calls} calls)`);
      ok(/Read/.test(await toastText(page)), `${kind}: and says so`);
    }
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await ctx.close();
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll read-failure checks passed');
  process.exit(failed ? 1 : 0);
})();
