// Nothing is removed before what replaces it is saved: "Describe it instead" on a photo that couldn't be read, Supper Board "Enter the
// numbers", moving an entry to another day when a save fails, restore while the log is read-only, Undo after an edit, and a photo whose
// read failed for good (a key that didn't work). Claude is mocked (nothing leaves the test).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/safety.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 12400 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}

// read-only start: every read of the days store aborts (as in tests/startup.js), set per page load through localStorage
const INJECT = `(() => {
  if (localStorage.getItem('__fail') !== 'days-always') return;
  const orig = IDBObjectStore.prototype.openCursor;
  IDBObjectStore.prototype.openCursor = function (...a){ if (this.name === 'days'){ const r = orig.apply(this, a); this.transaction.abort(); return r; } return orig.apply(this, a); };
})();`;

const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const d0 = new Date(), TODAY = key(d0), YDAY = key(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - 1));
const noon = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 12).getTime(), yNoon = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - 1, 12, 34).getTime();
const ent = (id, title, kcal, t) => ({ id, t, type: 'meal', meal: 'lunch', title, items: [{ name: title, portion: '1', kind: 'food', ml: 0, kcal, protein: 1, carbs: 1, fat: 1 }],
  reviewed: true });
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0,
  fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const READ = { title: 'Turkey sandwich', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Turkey sandwich', portion: '1', kcal: 420, protein: 25 })] };
const sbMeal = (id, name) => ({ v: 1, id, sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name, recipeId: 'r-' + id.slice(0, 4), servingsEaten: 1, recipeServings: 4,
  perServing: null, ingredients: ['1 lb chicken', '2 cups rice'] });
const sbText = p => `Supper Board → Fuel Log: 1 serving of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    if (at < 0) throw new Error('could not find the end of the app script');
    // __stubTx wraps the app's own write transaction, so a test can make one particular save fail
    const hooked = src.slice(0, at) + 'Object.assign(window, { S });\nwindow.__stubTx = f => { idbTx = f(idbTx); };\n' + src.slice(at);
    let api = 'ok';
    const newPage = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.addInitScript(INJECT);
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource|401/.test(m.text())) errors.push(m.text()); });
      await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await page.route('https://api.anthropic.com/**', route => {
        if (api === 'auth') return route.fulfill({ status: 401, contentType: 'application/json',
          body: JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }) });
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn',
          stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(READ) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
      });
      await page.goto(URL0); await page.waitForSelector('#describe');
      return { ctx, page, errors };
    };
    // replaces the stored log with these days, kv values and queued items, then reloads
    const seed = async (page, { days = {}, kv = {}, queue = [] }) => {
      await page.evaluate(([days, kv, queue]) => new Promise(res => {
        const r = indexedDB.open('fuel-log');
        r.onsuccess = () => {
          const t = r.result.transaction(['days', 'kv', 'queue'], 'readwrite');
          ['days', 'kv', 'queue'].forEach(n => t.objectStore(n).clear());
          for (const [k, v] of Object.entries(days)) t.objectStore('days').put(v, k);
          for (const [k, v] of Object.entries(kv)) t.objectStore('kv').put(v, k);
          for (const q of queue) t.objectStore('queue').put({ ...q, blob: new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' }) }, q.id);
          t.oncomplete = () => { r.result.close(); res(); };
        };
      }), [days, kv, queue]);
      await page.reload(); await page.waitForSelector('#describe');
    };
    const dump = page => page.evaluate(() => new Promise(res => {
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => {
        const out = { days: {}, queue: [] }, t = r.result.transaction(['days', 'queue']);
        const dk = t.objectStore('days').getAllKeys(), dv = t.objectStore('days').getAll(), q = t.objectStore('queue').getAll();
        t.oncomplete = () => { dk.result.forEach((k, i) => { out.days[k] = dv.result[i].entries; }); out.queue = q.result.map(x => ({ ...x, blob: !!x.blob })); r.result.close(); res(out); };
      };
    }));
    const where = (d, id) => Object.keys(d.days).filter(k => d.days[k].some(e => e.id === id));
    const find = (d, id) => { for (const k in d.days){ const e = d.days[k].find(x => x.id === id); if (e) return e; } return null; };
    const toastText = page => page.evaluate(() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; });
    const settle = (page, ms = 400) => page.waitForTimeout(ms);
    const noSide = async (page, label) => ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll: ${label}`);
    const KV = { secret: 'sk-test', settings: { quick: false, askPhoto: false }, meta: { homeTipDone: true, targetsTipDone: true, persistAsked: true, moveDone: true } };
    // a photo from yesterday whose read failed for good, with its queued photo
    const failedPhoto = { id: 'p1', t: yNoon, type: 'meal', meal: 'lunch', title: 'Photo', desc: '', caption: 'turkey sandwich', src: 'photo', status: 'failed',
      error: "Your API key didn't work. Check it in Settings.", qid: 'q1', items: [] };
    const q1 = { id: 'q1', entryId: 'p1', kind: 'photo', mode: 'meal', text: '', caption: 'turkey sandwich', date: YDAY, t: yNoon, meal: 'lunch', error: { kind: 'auth' } };
    // each part runs on its own: one that throws is counted as failed and the rest still run
    const section = async fn => { try { await fn(); } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e).toString().split('\n')[0]); } };
    const openPhoto = async page => {
      await page.click('[data-act="prevDay"]'); await page.waitForSelector('#e-p1');
      await page.click('#e-p1'); await page.waitForSelector('#describeInstead');
    };

    // ------------------------------------------------------------ "Describe it instead" keeps the photo until the description is saved
    await section(async () => {
      console.log('"Describe it instead" on a photo that could not be read');
      const { ctx, page, errors } = await newPage();
      await seed(page, { days: { [YDAY]: { date: YDAY, entries: [failedPhoto] } }, kv: KV, queue: [q1] });
      await openPhoto(page);
      await page.click('#describeInstead'); await page.waitForSelector('#ds-text'); await settle(page);
      let d = await dump(page);
      ok(find(d, 'p1') && d.queue.length === 1, 'opening the describe sheet keeps the photo entry and its queued photo');
      ok(await page.locator('#ds-swap').count() === 1, 'the sheet says the photo stays until this is added');
      ok(await page.inputValue('#ds-text') === 'turkey sandwich', 'the caption is filled in');
      await page.click('#sh-close'); await settle(page);
      d = await dump(page);
      ok(find(d, 'p1') && find(d, 'p1').status === 'failed' && d.queue.length === 1 && d.queue[0].blob, 'closing the sheet leaves the photo entry and its photo as they were');
      ok(await page.evaluate(() => !!S.days.get(S.date).entries.find(e => e.id === 'p1')), 'the photo entry still shows on its day');
      await page.keyboard.press('Escape').catch(() => {});

      // by hand: the description keeps the photo's day, time and meal; the photo goes once it's saved; Undo brings back both
      await page.click('#e-p1'); await page.waitForSelector('#describeInstead');
      await page.click('#describeInstead'); await page.waitForSelector('#ds-manual'); await page.click('#ds-manual'); await page.waitForSelector('#mn-name');
      await page.fill('#mn-name', 'Turkey sandwich'); await page.fill('#mn-kcal', '420');
      ok(/yesterday/i.test(await page.locator('#mn-add').innerText()), 'the Add button names the photo\'s day');
      await page.click('#mn-add'); await settle(page, 600);
      d = await dump(page);
      const added = (d.days[YDAY] || []).find(e => e.title === 'Turkey sandwich');
      ok(added && added.t === yNoon && added.meal === 'lunch', 'the description is on the photo\'s day, at its time, in its meal');
      ok(!find(d, 'p1') && d.queue.length === 0, 'the photo entry and its photo go once the description is saved');
      ok(/Undo/.test(await toastText(page)), 'the toast offers Undo');
      await page.click('#toast-undo'); await settle(page, 600);
      d = await dump(page);
      ok(find(d, 'p1') && where(d, 'p1')[0] === YDAY && !(d.days[YDAY] || []).some(e => e.title === 'Turkey sandwich'), 'Undo puts the photo entry back and removes the description');
      ok(d.queue.length === 1 && d.queue[0].id === 'q1' && d.queue[0].blob, 'Undo puts its photo back in the queue');
      ok(await page.evaluate(() => S.queue.length === 1 && S.queue[0].entryId === 'p1'), 'and in the queue in memory');

      // with Claude: the read description is saved in the photo's place
      await page.click('#e-p1'); await page.waitForSelector('#describeInstead');
      await page.click('#describeInstead'); await page.waitForSelector('#ds-read');
      await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      d = await dump(page);
      ok(find(d, 'p1') && d.queue.length === 1, 'while you check the reading, the photo is still kept');
      await page.click('#saveEdit'); await settle(page, 600);
      d = await dump(page);
      const read = (d.days[YDAY] || []).find(e => e.title === 'Turkey sandwich');
      ok(read && read.t === yNoon && read.meal === 'lunch' && !find(d, 'p1') && d.queue.length === 0, 'saving it replaces the photo, keeping its day, time and meal');
      await noSide(page, 'after describe instead');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    });

    // ------------------------------------------------------------ Remove and Delete: Undo brings back the photo too
    await section(async () => {
      console.log('Removing a waiting photo can be undone');
      const { ctx, page, errors } = await newPage();
      await seed(page, { days: { [YDAY]: { date: YDAY, entries: [failedPhoto] } }, kv: KV, queue: [q1] });
      await openPhoto(page);
      await page.click('#removeFailed'); await page.click('#removeFailed'); await settle(page);
      let d = await dump(page);
      ok(!find(d, 'p1') && d.queue.length === 0 && /Undo/.test(await toastText(page)), 'Remove takes it out and offers Undo');
      await page.click('#toast-undo'); await settle(page);
      d = await dump(page);
      ok(find(d, 'p1') && d.queue.length === 1 && d.queue[0].blob, 'Undo brings back the entry and its photo');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    });

    // ------------------------------------------------------------ Supper Board "Enter the numbers"
    await section(async () => {
      console.log('Supper Board "Enter the numbers" keeps the meal until it is added');
      const { ctx, page, errors } = await newPage();
      await seed(page, { kv: { ...KV, secret: '' } });
      const A = sbMeal('aaaaaaaa-0000-4000-8000-000000000001', 'Lemon Chicken'), B = sbMeal('bbbbbbbb-0000-4000-8000-000000000002', 'Beef Stew');
      await page.click('#sbPaste'); await page.waitForSelector('#sb-text'); await page.fill('#sb-text', sbText(A) + '\n' + sbText(B)); await page.click('#sb-read');
      await page.waitForSelector('#sb-man');
      ok(await page.evaluate(() => S.sheet.p.name) === 'Lemon Chicken', 'the first meal is reviewed');
      await page.click('#sb-man'); await page.waitForSelector('#mn-name');
      ok(await page.evaluate(() => S.sbQ.length) === 2, 'opening "Enter the numbers" keeps the meal waiting');
      await page.fill('#mn-kcal', '600'); await page.click('#mn-add'); await settle(page, 600);
      const d = await dump(page);
      ok((d.days[TODAY] || []).some(e => e.title === 'Lemon Chicken' && e.sbId === A.id), 'the meal is logged');
      ok(await page.evaluate(() => S.sbQ.length === 1 && S.sbQ[0].p.name === 'Beef Stew'), 'only the next meal is still waiting');
      ok(await page.evaluate(() => S.sheet && S.sheet.kind === 'sb' && S.sheet.p.name) === 'Beef Stew', 'the next waiting meal opens');
      // closing the numbers sheet with ✕ acts like "Not now"
      await page.click('#sb-man'); await page.waitForSelector('#mn-name');
      await page.click('#sh-close'); await settle(page);
      ok(await page.evaluate(() => S.sbQ.length === 1 && S.sbQ[0].p.name === 'Beef Stew'), '✕ on the numbers sheet keeps the meal');
      ok(await page.locator('#sbWaiting').count() === 1 && /Beef Stew/.test(await page.locator('#sbWaiting').innerText()), 'the Today banner offers it again');
      // and so does Esc
      await page.click('#sbReviewBtn'); await page.waitForSelector('#sb-man'); await page.click('#sb-man'); await page.waitForSelector('#mn-name');
      await page.keyboard.press('Escape'); await settle(page);
      ok(await page.evaluate(() => S.sheet === null && S.sbQ.length === 1), 'Esc on the numbers sheet keeps the meal too');
      ok(!(await dump(page)).days[TODAY].some(e => e.title === 'Beef Stew'), 'nothing was logged for it');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    });

    // ------------------------------------------------------------ moving an entry to another day when a save fails
    for (const failAt of [2, 1]) await section(async () => {
      console.log(`Moving an entry to yesterday when save #${failAt} fails`);
      const { ctx, page, errors } = await newPage();
      await seed(page, { days: { [TODAY]: { date: TODAY, entries: [ent('e1', 'Oatmeal', 300, noon), ent('e2', 'Apple', 95, noon + 60000)] } }, kv: KV });
      await page.click('#e-e1'); await page.waitForSelector('#ed-date');
      await page.evaluate(n => { let k = 0; window.__stubTx(real => (store, fn) => store === 'days' && ++k === n ? Promise.reject(new Error('disk full')) : real(store, fn)); },
        failAt);
      await page.fill('#ed-date', YDAY); await page.click('#saveEdit'); await settle(page, 600);
      await page.reload(); await page.waitForSelector('#describe');
      const d = await dump(page), w = where(d, 'e1');
      ok(w.length >= 1, `the entry survives a reload (stored on ${w.join(', ') || 'no day'})`);
      if (failAt === 1) ok(w.length === 1 && w[0] === TODAY, 'when the new day could not be stored, it stays on its old day');
      else ok(w.includes(YDAY), 'the new day was stored first');
      ok(where(d, 'e2')[0] === TODAY, 'the other entry is untouched');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    });

    // ------------------------------------------------------------ Undo after an edit
    await section(async () => {
      console.log('Undo after an edit');
      const { ctx, page, errors } = await newPage();
      await seed(page, { days: { [TODAY]: { date: TODAY, entries: [ent('e1', 'Oatmeal', 300, noon), ent('e2', 'Apple', 95, noon + 60000)] } }, kv: KV });
      await page.click('#e-e1'); await page.waitForSelector('#ed-title, #saveEdit');
      const title = await page.$('#ed-title'); if (title) await page.fill('#ed-title', 'Porridge');
      await page.fill('#ed-date', YDAY); await page.click('#saveEdit'); await settle(page);
      let d = await dump(page);
      ok(where(d, 'e1')[0] === YDAY && /Undo/.test(await toastText(page)), 'the edit is saved, with Undo');
      await page.click('#toast-undo'); await settle(page, 600);
      d = await dump(page);
      const e = find(d, 'e1');
      ok(where(d, 'e1').length === 1 && where(d, 'e1')[0] === TODAY, 'Undo puts it back on its old day');
      ok(e && e.title === 'Oatmeal' && e.t === noon, 'with its old title and time');
      // a same-day edit undone
      await page.click('#e-e2'); await page.waitForSelector('#ed-time');
      await page.fill('#ed-time', '13:30'); await page.click('#saveEdit'); await settle(page);
      ok(find(await dump(page), 'e2').t !== noon + 60000, 'a new time is saved');
      await page.click('#toast-undo'); await settle(page, 600);
      ok(find(await dump(page), 'e2').t === noon + 60000, 'Undo restores the old time');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    });

    // ------------------------------------------------------------ restore while read-only
    await section(async () => {
      console.log('Restore from a file while the log is read-only');
      const { ctx, page, errors } = await newPage();
      await seed(page, { days: { [TODAY]: { date: TODAY, entries: [ent('e1', 'Oatmeal', 300, noon)] } }, kv: KV });
      await page.evaluate(() => localStorage.setItem('__fail', 'days-always'));
      await page.reload(); await page.waitForSelector('#readOnly', { timeout: 8000 });
      const backup = { kind: 'fuel-log-backup', days: [{ date: YDAY, entries: [ent('b1', 'Pear', 100, yNoon)] }] };
      await page.setInputFiles('#restorefile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
      await settle(page);
      ok(/nothing was saved/.test(await toastText(page)) && !/Restored/.test(await toastText(page)), 'it is refused with the read-only message');
      ok(await page.evaluate(() => S.days.size) === 0, 'nothing was merged in memory');
      await page.evaluate(() => localStorage.removeItem('__fail'));
      await page.reload(); await page.waitForSelector('#describe');
      const d = await dump(page);
      ok(where(d, 'e1')[0] === TODAY && !find(d, 'b1'), 'the stored log is as it was');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    });

    // ------------------------------------------------------------ a photo read that fails for good keeps the photo
    await section(async () => {
      console.log('A photo read with a key that does not work');
      const { ctx, page, errors } = await newPage();
      await seed(page, { kv: { ...KV, settings: { quick: false, askPhoto: true } } });
      const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 32; c.getContext('2d').fillRect(0, 0, 32, 32); return c.toDataURL('image/png').split(',')[1]; });
      api = 'auth';
      await page.setInputFiles('#lib', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await page.waitForSelector('#ph-add');
      await page.click('#pm-snack'); await page.fill('#ph-time', '00:01'); await page.click('#ph-add');
      await page.waitForSelector('#retryEntry', { timeout: 15000 });
      let d = await dump(page);
      const e = (d.days[TODAY] || [])[0];
      ok(e && e.status === 'failed' && e.meal === 'snack' && d.queue.length === 1 && d.queue[0].blob, 'the photo is kept in the log, with the chosen meal');
      ok(d.queue[0] && d.queue[0].t === e.t && new Date(e.t).getHours() === 0, 'and the chosen time');
      ok(/API key/.test(await page.locator('#sheet').innerText()) && await page.locator('#ds-text').count() === 0, 'it says the key did not work, instead of dropping into Describe');
      await page.waitForTimeout(1500);
      ok((await dump(page)).queue.length === 1 && await page.evaluate(() => S.queue[0].error && S.queue[0].error.kind) === 'auth', 'it is not retried by itself');
      api = 'ok';
      await page.click('#retryEntry'); await settle(page, 1500);
      d = await dump(page);
      const r = (d.days[TODAY] || [])[0];
      ok(r && !r.status && r.title === 'Turkey sandwich' && r.meal === 'snack' && r.t === e.t && d.queue.length === 0, '"Try again now" reads it, keeping its meal and time');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    });
  } catch (e){
    failed++; console.log('  FAIL ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll safety checks passed');
  process.exit(failed ? 1 : 0);
})();
