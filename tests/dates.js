// Regression test for dates and times: the day rolls over at midnight, a cleared Day/Time keeps the entry's date, restore tidies odd entries,
// entries stored under a bad day are repaired on load, late-night caffeine counts, save failures keep warning, backups mention unread photos.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/dates.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9500 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'America/New_York';
const at = s => new Date(s + '-05:00'); // a local time in New York (November/December, so EST)
const ny = t => new Date(t - 5 * 3600e3); // read with getUTC*: the New York clock time of t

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
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

// helpers bound to one page
function kit(page){
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const dbDays = () => page.evaluate(() => new Promise((res, rej) => {
    const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
    r.onsuccess = () => {
      const db = r.result, out = {}, t = db.transaction('days'), c = t.objectStore('days').openCursor();
      c.onsuccess = () => { const x = c.result; if (x){ out[x.key] = x.value; x.continue(); } };
      t.oncomplete = () => { db.close(); res(out); };
    };
  }));
  const put = (store, k, v) => page.evaluate(([store, k, v]) => new Promise(res => {
    const r = indexedDB.open('fuel-log');
    r.onsuccess = () => { const t = r.result.transaction(store, 'readwrite'); t.objectStore(store).put(v, k); t.oncomplete = () => { r.result.close(); res(); }; };
  }), [store, k, v]);
  const where = async id => { const d = await dbDays(); for (const [k, v] of Object.entries(d)){ const e = v.entries.find(x => x.id === id); if (e) return { day: k, e }; } return null; };
  const toastHas = re => page.waitForFunction(s => { const t = document.querySelector('#toast'); return t && !t.hidden && new RegExp(s).test(t.textContent); },
    re.source, { timeout: 5000 }).then(() => true, () => false);
  const dayHead = () => page.textContent('.daynav .d');
  const noSide = async label => ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll at 390 px: ${label}`);
  const noInvalid = async label => {
    for (const tab of ['today', 'history', 'stats']){
      await page.click(`[data-tab="${tab}"]`);
      if (/Invalid Date|NaN/.test(await page.evaluate(() => document.body.innerText))){ ok(false, `${label}: "Invalid Date"/NaN on ${tab}`); return; }
    }
    ok(true, `${label}: no "Invalid Date" or NaN on Today, History or Stats`);
    await page.click('[data-tab="today"]');
  };
  return { errors, dbDays, put, where, toastHas, dayHead, noSide, noInvalid };
}
async function mockClaude(page, getReply){
  await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x',
    stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(getReply()) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  const opts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', timezoneId: TZ };
  try {
    await waitForServer();
    browser = await chromium.launch();

    // ---------------------------------------------------------------- one phone, with a fake clock
    {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      const K = kit(page);
      let reply = null;
      await mockClaude(page, () => reply);
      await page.clock.install({ time: at('2026-12-15T23:58:30') });
      await page.goto(URL0); await page.waitForSelector('#describe');
      await K.put('kv', 'secret', 'sk-test'); await K.put('kv', 'settings', { quick: false });
      await page.reload(); await page.waitForSelector('#describe');

      console.log('The day rolls over at midnight while the app stays open');
      ok(/December 15/.test(await K.dayHead()), 'starts on Tuesday, December 15');
      await page.clock.fastForward('02:00');
      await page.waitForTimeout(200);
      ok(/Today/.test(await K.dayHead()) && /December 16/.test(await K.dayHead()), 'a minute after midnight, with no tap, it shows Today, December 16: ' + (await K.dayHead()).trim());
      await page.clock.setSystemTime(at('2026-12-17T00:00:10'));
      await page.click('[data-act="water"]');
      await page.waitForTimeout(300);
      let d = await K.dbDays();
      const w0 = d['2026-12-16'] && d['2026-12-16'].entries[0], hhm = t => ny(t).toISOString().slice(11, 16);
      ok(w0 && !d['2026-12-17'] && hhm(w0.t) === '23:59' && await K.toastHas(/to yesterday at 11:59 PM/),
        'water tapped at 12:00 AM (before the timer ticks) goes on yesterday at 11:59 PM, the after-midnight rule for the new day');
      ok(/December 17/.test(await K.dayHead()), 'and the screen moved to December 17');
      await page.click('#toast-more'); await page.waitForTimeout(300);
      d = await K.dbDays();
      ok(d['2026-12-17'] && d['2026-12-17'].entries.length === 1 && !(d['2026-12-16'] || { entries: [] }).entries.length, 'Today on the toast moves it to December 17');
      await page.click('#prevDay');
      await page.clock.setSystemTime(at('2026-12-18T00:00:10'));
      await page.clock.fastForward('01:05');
      await page.waitForTimeout(200);
      ok(/December 16/.test(await K.dayHead()), 'looking at an earlier day: it stays on that day at midnight');
      await page.click('#goToday');
      ok(/December 18/.test(await K.dayHead()), 'Today button goes to December 18');

      console.log('Caffeine between bedtime and 4 AM counts as after the cutoff (#9), on the night it belongs to');
      await page.clock.setSystemTime(at('2026-12-18T00:30:00'));
      await page.click('#drinksBtn'); await page.click('.drinkbtn:has-text("Coffee, black")');
      ok(await K.toastHas(/after your 2:30 PM caffeine cutoff/), 'coffee at 12:30 AM: "It\'s after your 2:30 PM caffeine cutoff"');
      ok(!/after your 2:30 PM cutoff/.test(await page.textContent('#view')), 'it went on yesterday at 11:59 PM, so the new day has no "after your cutoff"');
      await page.click('#prevDay'); await page.waitForTimeout(200);
      ok(/after your 2:30 PM cutoff/.test(await page.textContent('#view')), 'yesterday shows "Last at 11:59 PM, after your 2:30 PM cutoff"');
      await page.click('#goToday');
      await page.clock.setSystemTime(at('2026-12-18T04:10:00'));
      await page.click('#drinksBtn'); await page.click('.drinkbtn:has-text("Tea")');
      ok(await K.toastHas(/^Added Tea\s*Undo$/), 'tea at 4:10 AM: no cutoff warning');
      await page.clock.setSystemTime(at('2026-12-18T09:00:00'));
      await page.click('#drinksBtn'); await page.click('.drinkbtn:has-text("Coffee, black")');
      ok(await K.toastHas(/^Added Coffee, black\s*Undo$/), 'coffee at 9 AM: no cutoff warning');
      await page.clock.setSystemTime(at('2026-12-18T15:00:00'));
      await page.click('#drinksBtn'); await page.click('.drinkbtn:has-text("Cola")');
      ok(await K.toastHas(/after your 2:30 PM caffeine cutoff/), 'cola at 3 PM: after the cutoff, as before');

      console.log('Clearing Day or Time in the editor keeps the entry\'s date (#3)');
      const tea = Object.values(await K.dbDays()).flatMap(x => x.entries).find(e => e.title === 'Tea');
      await page.click(`#e-${tea.id}`); await page.waitForSelector('#ed-date');
      await page.fill('#ed-date', ''); await page.fill('#ed-time', '');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
      let w = await K.where(tea.id);
      const hm = t => ny(t).toISOString().slice(11, 16);
      ok(w && w.day === '2026-12-18' && hm(w.e.t) === '04:10', `cleared Day and Time: still on December 18 at 4:10 AM (day "${w && w.day}", ${w && hm(w.e.t)})`);
      ok(!('' in await K.dbDays()), 'nothing stored under an empty day');
      await page.click(`#e-${tea.id}`); await page.waitForSelector('#ed-date');
      await page.fill('#ed-date', '2026-12-17'); await page.fill('#ed-time', '');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
      w = await K.where(tea.id);
      ok(w && w.day === '2026-12-17' && ny(w.e.t).getUTCDate() === 17 && Number.isFinite(w.e.t), 'moving it to December 17 with Time cleared still works (finite time on the 17th)');
      reply = { title: 'Toast', description: 'x', confidence: 'high', note: '', items: [item({ name: 'Toast', portion: '1 slice', kcal: 80 })] };
      await page.click('#describe'); await page.fill('#ds-text', 'toast'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      await page.fill('#ed-date', ''); await page.fill('#ed-time', '');
      await K.noSide('editor with Day cleared');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
      w = Object.entries(await K.dbDays()).map(([k, v]) => ({ day: k, e: v.entries.find(e => e.title === 'Toast') })).find(x => x.e);
      ok(w && w.day === '2026-12-18' && Number.isFinite(w.e.t) && ny(w.e.t).getUTCDate() === 18, `new entry with Day and Time cleared: added to December 18 with a real time (day "${w && w.day}")`);
      // a photo with Time cleared
      await page.setInputFiles('#cam', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
      await page.waitForSelector('#ph-time'); await page.fill('#ph-time', '');
      reply = { title: 'Soup', description: 'x', confidence: 'high', note: '', items: [item({ name: 'Soup', portion: '1 bowl', kcal: 200 })] };
      await page.click('#ph-add'); await page.waitForSelector('#saveEdit');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(300);
      w = Object.entries(await K.dbDays()).map(([k, v]) => ({ day: k, e: v.entries.find(e => e.title === 'Soup') })).find(x => x.e);
      ok(w && w.day === '2026-12-18' && Number.isFinite(w.e.t), 'photo with Time cleared: on December 18 with a real time');
      await K.noInvalid('after the editor checks');
      ok(K.errors.length === 0, 'no page errors' + (K.errors.length ? ': ' + K.errors.join(' | ') : ''));
      await ctx.close();
    }

    // ---------------------------------------------------------------- restore
    {
      const ctx = await browser.newContext({ ...opts, permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await ctx.newPage();
      const K = kit(page);
      await mockClaude(page, () => ({}));
      await page.goto(URL0); await page.waitForSelector('#describe');
      const today = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
      const restore = async o => {
        await page.click('[data-tab="settings"]'); await page.click('#pasteOpen'); await page.fill('#pasteBox', JSON.stringify(o)); await page.click('#pasteRestore'); await page.waitForTimeout(400);
      };

      console.log('Real backups restore exactly as before (#6)');
      const real = [
        { id: 'o1', t: at('2026-11-03T08:10:00').getTime(), type: 'meal', meal: 'breakfast', title: 'Oatmeal', desc: 'oats', caption: '', src: 'photo', exact: false, reviewed: true,
          confidence: 'medium', note: '',
          items: [{ name: 'Oatmeal', portion: '1 cup', kind: 'food', ml: 0, kcal: 160, protein: 6, carbs: 27, fat: 3.2, fiber: 4, sugar: 1, sodium: 115, caffeine: 0, mult: 1.5, mine: true }] },
        { id: 'o2', t: at('2026-11-03T09:00:00').getTime(), type: 'water', title: 'Water', src: 'quick', exact: true, reviewed: true,
          items: [{ name: 'Water', portion: '8 oz', kind: 'water', dtype: 'water', ml: 237, kcal: 0 }] },
        { id: 'o3', t: at('2026-11-03T10:00:00').getTime(), type: 'drink', title: 'Latte', src: 'quick', exact: true, reviewed: true,
          items: [{ name: 'Latte', portion: '12 oz', kind: 'drink', dtype: 'coffee', ml: 355, alcohol: false, std: 0, kcal: 190, protein: 10, carbs: 15, fat: 10,
            fiber: 0, sugar: 15, sodium: 140, caffeine: 75 }] },
        { id: 'o4', t: at('2026-11-03T19:00:00').getTime(), type: 'meal', meal: 'dinner', title: 'Pasta', src: 'supperboard', sbId: 'sb-1', exact: false, reviewed: true, items: [] },
      ];
      await restore({ kind: 'fuel-log-backup', version: 1, days: [{ date: '2026-11-03', entries: real, train: true }] });
      let d = await K.dbDays();
      ok(d['2026-11-03'] && JSON.stringify(d['2026-11-03'].entries) === JSON.stringify(real) && d['2026-11-03'].train === true,
        'four ordinary entries (meal, water, drink, empty Supper Board meal) and the workout day come back unchanged');

      console.log('Restore tidies odd entries instead of hiding them (#6, #3)');
      const odd = { kind: 'fuel-log-backup', version: 1, days: [
        { date: '2026-11-05', entries: [
          { id: 'n1', t: at('2026-11-05T11:00:00').getTime(), type: 'meal', meal: 'brunch', title: 'Brunch', items: [item({ name: 'Eggs', kcal: 150 })] },
          { id: 'n2', type: 'snackish', title: 'No time', items: ['junk', null, 7, { name: 'Apple', kind: 'food', kcal: '95', protein: 'lots', carbs: null, mult: '2' }] },
          { id: 'n3', t: null, type: 'drink', title: 'Null time', items: [{ name: 'Tea', kind: 'drink', ml: '355', caffeine: 60, std: 'x' }] },
        ] },
        { date: '', entries: [{ id: 'n4', t: at('2026-11-06T13:15:00').getTime(), type: 'meal', meal: 'lunch', title: 'Lost lunch', items: [item({ name: 'Soup', kcal: 200 })] }] },
        { date: 'Invalid Date', entries: [{ id: 'n5', type: 'meal', meal: 'dinner', title: 'Lost dinner', items: [item({ name: 'Rice', kcal: 300 })] }] },
      ] };
      await restore(odd);
      const n1 = await K.where('n1'), n2 = await K.where('n2'), n3 = await K.where('n3'), n4 = await K.where('n4'), n5 = await K.where('n5');
      ok(n1 && n1.e.meal === 'snack' && n1.day === '2026-11-05', 'meal "brunch" becomes Snacks');
      ok(n2 && n2.e.type === 'meal' && n2.e.meal === 'snack' && Number.isFinite(n2.e.t) && ny(n2.e.t).getUTCHours() === 12 && ny(n2.e.t).getUTCDate() === 5,
        'type "snackish" with no time: a Snacks meal at 12 PM on its day');
      ok(n2 && n2.e.items.length === 1 && n2.e.items[0].kcal === 95 && n2.e.items[0].protein === 0 && n2.e.items[0].carbs === 0 && n2.e.items[0].mult === 2 && n2.e.items[0].name === 'Apple',
        'its items: "junk", null and 7 skipped; kcal "95" → 95, protein "lots" → 0, carbs null → 0, mult "2" → 2');
      ok(n3 && n3.e.type === 'drink' && Number.isFinite(n3.e.t) && n3.e.items[0].ml === 355 && n3.e.items[0].std === 0, 'null time gets noon; ml "355" → 355, std "x" → 0');
      ok(n4 && n4.day === '2026-11-06' && n4.e.t === odd.days[1].entries[0].t, 'an entry from a day with no date is restored to the day of its time (November 6)');
      ok(n5 && n5.day === today && Number.isFinite(n5.e.t), 'an entry with neither a good day nor a time is restored to today');
      await page.click('[data-tab="history"]'); await page.click('[data-act="openDay"][data-v="2026-11-05"]');
      ok(await page.$('#e-n1') && await page.$('#e-n2') && await page.$('#e-n3'), 'all three show on November 5, so they can be opened and deleted');
      await page.click('#e-n1'); await page.waitForSelector('#saveEdit'); ok(true, 'the former "brunch" entry opens in the editor'); await page.click('#sh-close');
      await K.noInvalid('after restoring odd entries');
      await K.noSide('day with restored entries');

      console.log('Backups say when photos are still waiting to be read (#13)');
      await page.click('[data-tab="today"]');
      await page.setInputFiles('#cam', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(PNG, 'base64') });
      await page.waitForSelector('#ph-add'); await page.click('#ph-add');
      await K.toastHas(/Add your API key/);
      await page.click('[data-tab="settings"]');
      const dl = page.waitForEvent('download').catch(() => null);
      await page.click('#backupFile'); await dl;
      ok(await K.toastHas(/1 photo .*waiting to be read.*isn't in/i), 'Save a backup: says the 1 photo waiting to be read isn\'t in it');
      await page.click('#copyAll');
      ok(await K.toastHas(/1 photo .*waiting to be read.*isn't in/i), 'Copy my log: says the same');
      ok(K.errors.length === 0, 'no page errors' + (K.errors.length ? ': ' + K.errors.join(' | ') : ''));
      await ctx.close();
    }

    // ---------------------------------------------------------------- repair on load, save failures
    {
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      const K = kit(page);
      await mockClaude(page, () => ({}));
      await page.clock.install({ time: at('2026-12-15T10:00:00') });
      await page.goto(URL0); await page.waitForSelector('#describe');

      console.log('Entries under a bad day or with no time are repaired when the app opens');
      const e = (id, t, extra) => ({ id, t, type: 'meal', meal: 'lunch', title: 'T ' + id, src: 'describe', exact: false, reviewed: true,
        items: [{ name: 'Food ' + id, kind: 'food', kcal: 100 }], ...extra });
      const t1 = at('2026-12-05T12:30:00').getTime();
      await K.put('days', '', { date: '', entries: [e('r1', t1), e('r2', NaN)] });
      await K.put('days', 'Invalid Date', { date: 'Invalid Date', entries: [e('r6', undefined)] });
      await K.put('days', '2026-12-06', { date: '2026-12-06', entries: [e('r3', NaN), e('r4', undefined), e('r5', at('2026-12-06T18:00:00').getTime())], train: true });
      await K.put('days', '2026-12-05', { date: '2026-12-05', entries: [e('r0', at('2026-12-05T08:00:00').getTime())] });
      await page.reload(); await page.waitForSelector('#describe'); await page.waitForTimeout(400);
      const d = await K.dbDays();
      ok(!('' in d) && !('Invalid Date' in d), 'the bad day keys are gone from storage');
      const w = {}; for (const id of ['r0', 'r1', 'r2', 'r3', 'r4', 'r5', 'r6']) w[id] = await K.where(id);
      ok(Object.values(w).every(Boolean), 'all 7 entries are still there');
      ok(w.r1.day === '2026-12-05' && w.r1.e.t === t1 && d['2026-12-05'].entries.map(x => x.id).join() === 'r0,r1', 'r1 (good time) moved to its own day, December 5, after r0, time unchanged');
      ok(w.r2.day === '2026-12-15' && w.r6.day === '2026-12-15' && Number.isFinite(w.r2.e.t) && Number.isFinite(w.r6.e.t), 'r2 and r6 (no day, no time) moved to today with a real time');
      ok(w.r3.day === '2026-12-06' && w.r4.day === '2026-12-06' && ny(w.r3.e.t).getUTCHours() === 12 && ny(w.r4.e.t).getUTCDate() === 6, 'r3 and r4 (NaN / missing time) stay on December 6 at 12 PM');
      ok(w.r5.e.t === at('2026-12-06T18:00:00').getTime() && d['2026-12-06'].train === true, 'r5 and the workout mark on December 6 are untouched');
      ok(JSON.stringify(w.r1.e.items) === JSON.stringify(e('r1').items) && w.r1.e.title === 'T r1', 'repaired entries keep their title and items');
      await K.noInvalid('after repair');

      console.log('Save failures warn every time, at most once per 10 seconds (#12)');
      await page.evaluate(() => { IDBObjectStore.prototype.put = function(){ throw new DOMException('Quota exceeded', 'QuotaExceededError'); }; });
      await page.click('[data-act="water"]');
      ok(await K.toastHas(/Couldn't save/), 'first failed save: "Couldn\'t save on this phone"');
      await page.clock.fastForward('00:04');
      await page.click('[data-act="water"]');
      await page.waitForTimeout(400);
      ok(!/Couldn't save/.test(await page.textContent('#toast')), 'a second failure 4 s later: no repeat toast yet (rate-limited)');
      await page.clock.fastForward('00:11');
      await page.click('[data-act="water"]');
      ok(await K.toastHas(/Couldn't save/), 'another failure 15 s after the first: warns again');
      ok(K.errors.length === 0, 'no page errors' + (K.errors.length ? ': ' + K.errors.join(' | ') : ''));
      await ctx.close();
    }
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
