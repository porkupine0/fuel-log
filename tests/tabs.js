// Two open copies of Fuel Log (two tabs in one browser, same origin) must never overwrite each other: each save applies only its own
// changes to a fresh read, other copies hear about it (BroadcastChannel / refocus) and refresh without disturbing an open sheet, and a
// restore finishes writing before it says so. Claude is mocked (nothing leaves the test).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/tabs.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 11800 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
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

const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    if (at < 0) throw new Error('could not find the end of the app script');
    const hooked = src.slice(0, at) +
      'Object.assign(window, { S, render, restoreText, saveKV, saveSettings, addEntry, makeEntry, removeEntry, putEntry, findEntry, sbMark, clone, ' +
      'queueRead, processQueue });\n' +
      src.slice(at);

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const errors = [];
    await ctx.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    await ctx.route('https://api.anthropic.com/**', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    const open = async () => {
      const page = await ctx.newPage();
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.goto(URL0); await page.waitForSelector('#describe');
      return page;
    };
    const A = await open(), B = await open();
    const TODAY = await A.evaluate(() => S.date);
    const ago = n => { const d = new Date(TODAY + 'T12:00:00'); d.setDate(d.getDate() - n); return keyOf(d); };

    const add = (pg, date, title, kcal) => pg.evaluate(([date, title, kcal]) => {
      const e = makeEntry(date, 'meal', [{ name: title, portion: '1', kind: 'food', kcal, protein: 1, carbs: 1, fat: 1 }], { title, meal: 'snack', src: 'manual', reviewed: true });
      addEntry(date, e, true); return e.id;
    }, [date, title, kcal]);
    const storedDay = (pg, date) => pg.evaluate(date => new Promise(res => {
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => { const q = r.result.transaction('days').objectStore('days').get(date);
        q.onsuccess = () => { r.result.close(); res(q.result ? q.result.entries.map(e => e.title) : []); }; };
    }), date);
    const storedKV = (pg, k) => pg.evaluate(k => new Promise(res => {
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { r.result.close(); res(q.result); }; };
    }), k);
    const memTitles = (pg, date) => pg.evaluate(date => { const d = S.days.get(date); return d ? d.entries.map(e => e.title) : []; }, date);
    const viewText = pg => pg.evaluate(() => document.getElementById('view').textContent);
    const settle = (ms = 500) => A.waitForTimeout(ms);
    const has = (list, ...want) => want.every(w => list.includes(w));

    // ------------------------------------------------------------ two copies adding at once
    console.log('two copies add to the same day');
    await Promise.all([add(A, TODAY, 'Eggs', 150), add(B, TODAY, 'Toast', 120)]);
    await settle();
    const s1 = await storedDay(A, TODAY);
    ok(has(s1, 'Eggs', 'Toast'), `both entries are stored (got ${JSON.stringify(s1)})`);
    ok(has(await memTitles(A, TODAY), 'Eggs', 'Toast') && has(await memTitles(B, TODAY), 'Eggs', 'Toast'), 'each copy holds both entries after the broadcast');
    ok(/Eggs/.test(await viewText(B)) && /Toast/.test(await viewText(A)), "each copy shows the other's entry on Today");
    await add(B, TODAY, 'Juice', 80); await settle();
    ok(/Juice/.test(await viewText(A)), 'a later save in one copy shows up in the other');

    // ------------------------------------------------------------ refocus re-reads
    console.log('a copy that missed the broadcast catches up when it is shown again');
    await A.evaluate(date => new Promise(res => {
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => { const t = r.result.transaction('days', 'readwrite'), s = t.objectStore('days');
        s.get(date).onsuccess = ev => { const v = ev.target.result; v.entries.push({ id: 'ext-1', t: v.entries[0].t + 1000, type: 'meal', meal: 'snack', title: 'Banana', items: [] }); s.put(v, date); };
        t.oncomplete = () => { r.result.close(); res(); }; };
    }), TODAY);
    await B.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await settle();
    ok(/Banana/.test(await viewText(B)), 'visibilitychange re-reads the log');

    // ------------------------------------------------------------ deletes hold
    console.log('a delete in one copy holds when a stale copy saves the same day');
    const D1 = ago(1);
    await add(A, D1, 'Eggs2', 150); await add(A, D1, 'Rice', 200);
    await Promise.all([A.reload(), B.reload()]); await A.waitForSelector('#describe'); await B.waitForSelector('#describe');
    ok(has(await memTitles(B, D1), 'Eggs2', 'Rice'), 'both copies start out knowing Eggs2');
    await B.evaluate(date => { S.date = date; render(); }, D1);
    const eggs2 = await A.evaluate(date => S.days.get(date).entries.find(e => e.title === 'Eggs2').id, D1);
    await B.click(`#e-${eggs2}`); await B.waitForSelector('#sheet:not([hidden])');
    await A.evaluate(id => removeEntry(id), eggs2); await settle();
    ok(await B.evaluate(() => !!S.sheet), "B's sheet stays open while A deletes");
    await add(B, D1, 'Bagel', 250); await settle();
    const s2 = await storedDay(A, D1);
    ok(!s2.includes('Eggs2') && has(s2, 'Rice', 'Bagel'), `the delete holds after the stale copy saves (got ${JSON.stringify(s2)})`);
    await B.keyboard.press('Escape'); await settle();
    ok(await B.evaluate(() => !S.sheet), 'B closed its sheet');
    const m2 = await memTitles(B, D1);
    ok(!m2.includes('Eggs2') && has(m2, 'Rice', 'Bagel'), `B refreshes after its sheet closes (got ${JSON.stringify(m2)})`);

    // ------------------------------------------------------------ an open sheet isn't disturbed
    console.log("an edit in one copy doesn't disturb the other copy's open sheet");
    const rice = await A.evaluate(date => S.days.get(date).entries.find(e => e.title === 'Rice').id, D1);
    await A.evaluate(date => { S.date = date; render(); }, D1); await settle(200);
    await B.click(`#e-${rice}`); await B.waitForSelector('#sheet:not([hidden])');
    const before = await B.evaluate(() => document.getElementById('sheet-panel').innerHTML);
    await A.evaluate(id => { const f = findEntry(id), n = clone(f.e); n.title = 'Brown rice'; putEntry(id, n, f.date); }, rice); await settle();
    ok(await B.evaluate(() => S.sheet && S.sheet.kind === 'edit'), "B's editor is still open");
    ok(await B.evaluate(() => document.getElementById('sheet-panel').innerHTML) === before, "B's editor wasn't redrawn");
    ok(!/Brown rice/.test(await viewText(B)), 'B waits for its sheet to close before refreshing');
    await B.keyboard.press('Escape'); await settle();
    ok(/Brown rice/.test(await viewText(B)), "B shows A's edit once its sheet is closed");
    ok(has(await storedDay(A, D1), 'Brown rice', 'Bagel'), 'the edit is stored');

    // ------------------------------------------------------------ settings vs entries
    console.log("a settings change in one copy doesn't wipe the other's entries or settings");
    await add(B, TODAY, 'Pasta', 400);
    await A.evaluate(() => { S.settings.kcal = 2222; saveSettings(); }); await settle();
    ok(await B.evaluate(() => S.settings.kcal) === 2222, 'B picks up the new target');
    await B.evaluate(() => { S.settings.quick = !S.settings.quick; saveSettings(); }); await settle();
    const st = await storedKV(A, 'settings');
    ok(st && st.kcal === 2222, "B's later settings save keeps A's target");
    ok(has(await storedDay(A, TODAY), 'Eggs', 'Toast', 'Pasta') && has(await memTitles(B, TODAY), 'Eggs', 'Toast', 'Pasta'), 'entries are untouched');

    // ------------------------------------------------------------ saved values merge
    console.log('one-tap meals, remembered foods and Supper Board ids from both copies are all kept');
    const meal = (id, title) => ({ id, title, type: 'meal', desc: '', exact: false, items: [{ name: title, portion: '1', kind: 'food', kcal: 100, protein: 1, carbs: 1, fat: 1 }] });
    await Promise.all([
      A.evaluate(m => { S.saved = [...S.saved, m]; saveKV('saved', S.saved); sbMark('sb-a'); S.foods.apple = { name: 'Apple', portion: '1', kind: 'food', ml: 0, kcal: 95, protein: 0, carbs: 25, fat: 0, updated: 1 }; saveKV('foods', S.foods); }, meal('sv-a', 'Oats')),
      B.evaluate(m => { S.saved = [...S.saved, m]; saveKV('saved', S.saved); sbMark('sb-b'); S.foods.pear = { name: 'Pear', portion: '1', kind: 'food', ml: 0, kcal: 100, protein: 1, carbs: 27, fat: 0, updated: 2 }; saveKV('foods', S.foods); }, meal('sv-b', 'Soup')),
    ]);
    await settle();
    const sv = (await storedKV(A, 'saved')).map(m => m.id), sbi = await storedKV(A, 'sbImported'), fd = Object.keys(await storedKV(A, 'foods'));
    ok(has(sv, 'sv-a', 'sv-b'), `both one-tap meals are stored (got ${JSON.stringify(sv)})`);
    ok(has(sbi, 'sb-a', 'sb-b'), `both Supper Board ids are stored (got ${JSON.stringify(sbi)})`);
    ok(has(fd, 'apple', 'pear'), `both remembered foods are stored (got ${JSON.stringify(fd)})`);
    ok(await B.evaluate(() => S.saved.some(m => m.id === 'sv-a') && !!S.foods.apple && S.sbImported.includes('sb-a')), 'B picks up the values A saved');
    await A.evaluate(() => { S.saved = S.saved.filter(m => m.id !== 'sv-b'); saveKV('saved', S.saved); }); await settle();
    ok(!(await storedKV(A, 'saved')).some(m => m.id === 'sv-b') && await B.evaluate(() => !S.saved.some(m => m.id === 'sv-b')), 'a removed one-tap meal stays removed');

    // ------------------------------------------------------------ Undo across a save in the other copy
    console.log('Undo in one copy after the other copy saved');
    await A.evaluate(() => { S.date = S.today; render(); });
    await A.evaluate(date => { const e = makeEntry(date, 'meal', [{ name: 'Apple', portion: '1', kind: 'food', kcal: 95, protein: 0, carbs: 25, fat: 0 }],
      { title: 'Apple', meal: 'snack', src: 'manual', reviewed: true }); addEntry(date, e); }, TODAY);
    await add(B, TODAY, 'Pear', 100); await settle();
    ok(/Pear/.test(await viewText(A)), "A shows B's Pear");
    ok(await A.isVisible('#toast-undo'), "A's Undo is still offered");
    await A.click('#toast-undo'); await settle();
    const s3 = await storedDay(A, TODAY);
    ok(!s3.includes('Apple') && has(s3, 'Pear', 'Eggs', 'Toast'), `Undo removes only Apple (got ${JSON.stringify(s3)})`);
    ok(!/Apple/.test(await viewText(B)) && /Pear/.test(await viewText(B)), 'B sees the Undo too');

    // ------------------------------------------------------------ restore finishes before it says so
    console.log('a 366-day restore, then an immediate reload, keeps every day');
    const days = [];
    for (let i = 400; i > 34; i--){ const k = ago(i), t = new Date(k + 'T09:00:00').getTime();
      days.push({ date: k, entries: [{ id: 'r' + i, t, type: 'meal', meal: 'breakfast', title: 'Porridge ' + i, items: [{ name: 'Porridge', portion: '1 bowl', kind: 'food', kcal: 300, protein: 10, carbs: 50, fat: 6 }] }] }); }
    const bk = JSON.stringify({ kind: 'fuel-log-backup', v: 1, days });
    const toasts = [];
    await A.exposeFunction('noteToast', t => toasts.push(t)).catch(() => {});
    await A.evaluate(() => { new MutationObserver(() => { const t = document.getElementById('toast'); if (!t.hidden) window.noteToast(t.textContent); })
      .observe(document.getElementById('toast'), { childList: true, subtree: true, attributes: true }); });
    await A.evaluate(t => { restoreText(t); }, bk);
    await A.waitForFunction(() => /Restored|Couldn't/.test(document.getElementById('toast').textContent), null, { timeout: 15000 });
    await A.reload(); await A.waitForSelector('#describe');
    const restored = await A.evaluate(() => [...S.days.values()].filter(d => d.entries.some(e => /^Porridge/.test(e.title))).length);
    ok(restored === 366, `all 366 restored days are there after an immediate reload (got ${restored})`);
    ok(toasts.some(t => /Restoring/.test(t)), `"Restoring…" shows while it writes (saw ${JSON.stringify(toasts.slice(0, 3))})`);
    ok(await B.evaluate(() => [...S.days.values()].filter(d => d.entries.some(e => /^Porridge/.test(e.title))).length) === 366, 'the other copy picks up the restored days');
    ok(has(await storedDay(A, TODAY), 'Pear', 'Eggs', 'Toast', 'Pasta'), "the restore didn't touch today's entries");

    // ------------------------------------------------------------ the read queue
    console.log('a description waiting to be read is read once, by one copy');
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    let calls = 0;
    await ctx2.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    await ctx2.route('https://api.anthropic.com/**', async route => {
      calls++; await new Promise(r => setTimeout(r, 2500));
      const it = { name: 'Omelette', portion: '2 eggs', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 300,
        protein: 20, carbs: 2, fat: 22, fiber: 0, sugar: 1, sodium_mg: 300 };
      const reply = { title: 'Omelette', description: 'x', confidence: 'high', note: '', items: [it] };
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x',
        stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
    });
    const open2 = async () => { const pg = await ctx2.newPage(); pg.on('pageerror', e => errors.push(String(e))); await pg.goto(URL0); await pg.waitForSelector('#describe'); return pg; };
    const P = await open2(), Q = await open2();
    await P.evaluate(() => { S.apiKey = 'sk-test'; saveKV('secret', S.apiKey); }); await P.waitForTimeout(400);
    ok(await Q.evaluate(() => S.apiKey) === 'sk-test', 'the other copy picks up the API key');
    await P.evaluate(() => { queueRead({ kind: 'text', text: 'two egg omelette', date: S.date }); });
    await Q.waitForFunction(() => S.queue.length === 1, null, { timeout: 3000 }).then(() => ok(true, 'the other copy hears about the waiting read'),
      () => ok(false, 'the other copy hears about the waiting read'));
    await Q.evaluate(() => { processQueue(); });
    await P.waitForFunction(() => [...S.days.values()].some(d => d.entries.some(e => e.title === 'Omelette' && !e.status)), null, { timeout: 10000 });
    await P.waitForTimeout(3500);
    ok(calls === 1, `Claude was asked once (asked ${calls} times)`);
    ok(await Q.evaluate(() => [...S.days.values()].some(d => d.entries.some(e => e.title === 'Omelette' && !e.status)) && !S.queue.length),
      'the other copy shows the read entry and has nothing left to read');
    await ctx2.close();

    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  } catch (e){
    failed++; console.log('  FAIL threw: ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nall tab checks passed');
  process.exit(failed ? 1 : 0);
})();
