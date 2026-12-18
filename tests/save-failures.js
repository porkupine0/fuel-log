// Every write path with storage that fails (a put or delete throws QuotaExceededError) and storage that hangs (a write that never finishes):
// the change is never left looking saved (the last toast is the warning and the Not saved banner is up), nothing already stored changes, and
// after Try again the log on screen is what a reload shows. Also two saves of the same day or saved value in flight when the first fails
// (then the second): neither change is lost, and the banner stays until both are stored.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/save-failures.js     (Claude is mocked; nothing leaves the machine)
// FUELLOG_CASE=Undo runs only the write paths whose name has that text in it.
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 18500 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const HOOK = 'Object.assign(window, { __t: { S, render, closeSheet, findEntry, todayKey, shiftKey, saveKV, saveDay, queueSupperBoard, unsavedCount } });\n';

// storage that fails or hangs on demand: window.__mode = 'fail' | 'hang' | null; __seq lists what the next puts do (true: throw)
const INIT = `(() => {
  window.__mode = null; window.__seq = [];
  const spin = s => { const go = () => { try { s.count().onsuccess = go; } catch (e){} }; go(); };
  for (const m of ['put', 'delete']){
    const orig = IDBObjectStore.prototype[m];
    IDBObjectStore.prototype[m] = function (...a){
      if (m === 'put' && window.__seq.length && window.__seq.shift()) throw new DOMException('Quota exceeded', 'QuotaExceededError');
      if (window.__mode === 'fail') throw new DOMException('Quota exceeded', 'QuotaExceededError');
      if (window.__mode === 'hang'){ spin(this); return {}; }
      return orig.apply(this, a);
    };
  }
  window.__toasts = [];
  addEventListener('DOMContentLoaded', () => {
    const t = document.getElementById('toast');
    new MutationObserver(() => { if (!t.hidden && t.textContent) window.__toasts.push(t.firstElementChild ? t.firstElementChild.textContent : t.textContent); })
      .observe(t, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
  });
})();`;

const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (days, h, m) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + days); d.setHours(h, m || 0, 0, 0); return d.getTime(); };
const item = o => ({ name: 'Item', portion: '1', kind: 'food', ml: 0, mult: 1, kcal: 100, protein: 1, carbs: 1, fat: 1, fiber: 0, sugar: 0, sodium: 0, caffeine: 0,
  alcohol: false, std: 0, ...o });
function baseline(today, yday){
  const T1 = { id: 't1', t: at(0, 8), type: 'meal', meal: 'breakfast', title: 'Oatmeal', items: [item({ name: 'Oatmeal', kcal: 300 })], reviewed: true, exact: true };
  const W1 = { id: 'w1', t: at(0, 9), type: 'water', title: 'Water', items: [item({ name: 'Water', kind: 'water', dtype: 'water', ml: 250, kcal: 0, protein: 0, carbs: 0,
    fat: 0 })], src: 'quick', exact: true, reviewed: true };
  const P1 = { id: 'p1', t: at(0, 10), type: 'meal', meal: 'breakfast', title: 'Photo', desc: '', caption: 'eggs', src: 'photo', status: 'failed',
    error: "Your API key didn't work. Check it in Settings.", qid: 'q1', items: [] };
  const Y1 = { id: 'y1', t: at(-1, 12, 30), type: 'meal', meal: 'lunch', title: 'Burrito', items: [item({ name: 'Burrito', kcal: 700 })], reviewed: true, exact: true };
  return {
    days: { [today]: { date: today, entries: [T1, W1, P1] }, [yday]: { date: yday, entries: [Y1] } },
    kv: {
      secret: 'sk-test',
      settings: { quick: false, askPhoto: false },
      meta: { homeTipDone: true, targetsTipDone: true, persistAsked: true, moveDone: true, settingsSaved: true },
      saved: [{ id: 'm1', title: 'Protein shake', type: 'drink', desc: '', exact: true, items: [item({ name: 'Protein shake', kind: 'drink', dtype: 'other', ml: 300,
        kcal: 160 })] }],
      foods: { 'greek yogurt|1 cup': { name: 'Greek yogurt', portion: '1 cup', kcal: 130, protein: 22, carbs: 9, fat: 0, updated: 1 } },
      sbImported: ['sb-old'],
    },
    queue: [{ id: 'q1', entryId: 'p1', kind: 'photo', mode: 'meal', text: '', caption: 'eggs', date: today, t: at(0, 10), meal: 'breakfast', error: { kind: 'auth' } }],
  };
}

// ------------------------------------------------------------------ the write paths, each run in the page through the app's buttons
// prep runs with storage working; act runs with storage failing or hanging. Both get (today, yday, payload helper source).
const CASES = [
  { name: 'add water (one tap)', act: () => document.querySelector('[data-act="water"]').click() },
  { name: 'add a drink', act: async () => {
    document.querySelector('[data-act="drinks"]').click(); await new Promise(r => setTimeout(r, 50));
    document.querySelector('[data-act="addDrink"]').click();
  } },
  { name: 'add by typing the numbers', prep: () => { window.__t.S.apiKey = ''; window.__t.render(); }, act: async () => {
    document.querySelector('[data-act="describe"]').click(); await new Promise(r => setTimeout(r, 50));
    const f = (id, v) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
    f('mn-name', 'Toast'); f('mn-kcal', '150');
    document.querySelector('[data-act="addManual"]').click();
  }, keyless: true },
  { name: 'edit an entry', act: async () => {
    window.__open('t1'); const i = document.getElementById('ed-title'); i.value = 'Steel-cut oats'; i.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('saveEdit').click();
  } },
  { name: 'delete an entry', act: () => { window.__open('t1'); document.getElementById('delEntry').click(); document.getElementById('delEntry').click(); } },
  { name: 'Undo a delete', prep: () => { window.__open('t1'); document.getElementById('delEntry').click(); document.getElementById('delEntry').click(); },
    act: () => document.getElementById('toast-undo').click() },
  { name: 'Undo an add', prep: () => document.querySelector('[data-act="water"]').click(), act: () => document.getElementById('toast-undo').click() },
  { name: 'move an entry to yesterday', reverts: true, act: (today, yday) => {
    window.__open('t1'); const i = document.getElementById('ed-date'); i.value = yday; i.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('saveEdit').click();
  } },
  { name: 'copy to today', act: (today, yday) => { window.__open('y1', yday); document.getElementById('copyToday').click(); } },
  { name: 'remove the last water', act: () => document.getElementById('undoWater').click() },
  { name: 'one-tap meal', act: () => document.querySelector('[data-act="addSaved"][data-id="m1"]').click() },
  { name: 'save as a one-tap meal', act: () => { window.__open('t1'); document.getElementById('keepEntry').click(); } },
  { name: 'remove a one-tap meal', prep: () => window.__tab('settings'), act: () => {
    const b = () => document.querySelector('[data-act="dropSaved"][data-id="m1"]'); b().click(); b().click();
  } },
  { name: 'forget a remembered food', prep: () => window.__tab('settings'), act: () => {
    const b = () => document.querySelector('[data-act="dropFood"]'); b().click(); b().click();
  } },
  { name: 'settings (water unit)', prep: () => window.__tab('settings'), act: () => document.querySelector('[data-act="unit"][aria-pressed="false"]').click() },
  { name: 'workout days', prep: () => window.__tab('settings'), act: () => {
    const b = document.querySelector('[data-act="trainOn"]'); if (b) b.click();
  } },
  { name: 'targets', prep: () => window.__tab('settings'), act: () => {
    const i = document.getElementById('t-kcal'); i.value = '2345'; i.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-act="saveTargets"]').click();
  } },
  { name: 'save the API key', prep: () => window.__tab('settings'), act: () => {
    const i = document.getElementById('apikey'); i.value = 'sk-ant-new-key'; i.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-act="saveKey"]').click();
  }, keyText: true },
  { name: 'remove the API key', prep: () => window.__tab('settings'), act: () => {
    const b = () => document.querySelector('[data-act="dropKey"]'); b().click(); b().click();
  }, keyText: true },
  { name: 'restore a backup', prep: () => window.__tab('settings'), act: (today, yday) => {
    const t = window.__t;
    const o = { kind: 'fuel-log-backup', version: 1, days: [{ date: yday, entries: [{ id: 'r1', t: Date.now() - 864e5, type: 'meal', meal: 'dinner', title: 'Pasta',
      items: [{ name: 'Pasta', portion: '1 plate', kind: 'food', ml: 0, mult: 1, kcal: 600, protein: 20, carbs: 90, fat: 12 }] }] }],
      saved: [{ id: 'm2', title: 'Bagel', type: 'meal', items: [{ name: 'Bagel', portion: '1', kind: 'food', ml: 0, mult: 1, kcal: 250, protein: 9, carbs: 48, fat: 1 }] }],
      sbImported: ['sb-r'], foods: {} };
    document.querySelector('[data-act="pasteOpen"]').click();
    const box = document.getElementById('pasteBox'); box.value = JSON.stringify(o); box.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('[data-act="pasteRestore"]').click();
    return t;
  } },
  { name: 'Supper Board paste', act: async today => {
    const p = window.__sb('sb-paste1', 'Chicken and rice', today);
    window.__t.queueSupperBoard([p], 'paste'); await new Promise(r => setTimeout(r, 50));
    document.getElementById('sbAdd') ? document.getElementById('sbAdd').click() : document.querySelector('[data-act="sbAdd"]').click();
  } },
  { name: 'Supper Board inbox', act: async today => {
    const p = window.__sb('sb-inbox1', 'Beef stew', today);
    window.__t.queueSupperBoard([p], 'inbox'); await new Promise(r => setTimeout(r, 50));
    document.querySelector('[data-act="sbAdd"]').click();
  } },
  { name: 'Supper Board "Not now"', act: async today => {
    const p = window.__sb('sb-later1', 'Fish tacos', today);
    window.__t.queueSupperBoard([p], 'paste'); await new Promise(r => setTimeout(r, 50));
    document.querySelector('[data-act="sbLater"]').click();
  } },
  { name: 'queue a photo (no key)', prep: () => { window.__t.S.apiKey = ''; window.__t.render(); }, act: 'photo', keyless: true },
  { name: 'remove a photo that could not be read', act: () => {
    window.__open('p1'); document.getElementById('removeFailed').click(); document.getElementById('removeFailed').click();
  } },
  { name: 'enter the numbers for a photo that could not be read', act: async () => {
    window.__open('p1'); document.getElementById('failedNumbers').click(); await new Promise(r => setTimeout(r, 50));
    const f = (id, v) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
    f('mn-name', 'Scrambled eggs'); f('mn-kcal', '220');
    document.getElementById('mn-add').click();
  } },
  { name: 'Undo removing a photo', prep: () => {
    window.__open('p1'); document.getElementById('removeFailed').click(); document.getElementById('removeFailed').click();
  }, act: () => document.getElementById('toast-undo').click() },
];

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  const body = hook(HOOK + `window.__open = (id, d) => { closeSheet(); const f = findEntry(id); S.date = d || (f && f.date) || S.date; S.tab = 'today'; render();
  const b = [...document.querySelectorAll('[data-act="open"]')].find(x => x.dataset.id === id); if (!b) throw new Error('not shown: ' + id); b.click(); };
window.__tab = t => { closeSheet(); S.tab = t; render(); };\n`);
  const open = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', locale: 'en-US' });
    await ctx.addInitScript(INIT);
    await ctx.addInitScript(`window.__sb = ${(id, name, date) => ({ v: 1, id, sentAt: new Date().toISOString(), date, meal: 'dinner', name, recipeId: 'r-' + id,
      servingsEaten: 1, recipeServings: 4, perServing: { kcal: 520, protein: 32, carbs: 48, fat: 18 }, ingredients: ['1 lb chicken', '2 cups rice'] })};`);
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    await ctx.route('https://api.anthropic.com/**', r => r.abort());
    await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body }));
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('dialog', d => d.accept().catch(() => {}));
    await page.goto(URL0); await page.waitForSelector('#describe');
    return { ctx, page, errors };
  };
  const seed = async (page, data) => {
    await page.evaluate(d => new Promise(res => {
      window.__mode = null;
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => {
        const t = r.result.transaction(['days', 'kv', 'queue'], 'readwrite');
        ['days', 'kv', 'queue'].forEach(n => t.objectStore(n).clear());
        for (const [k, v] of Object.entries(d.days)) t.objectStore('days').put(v, k);
        for (const [k, v] of Object.entries(d.kv)) if (v !== undefined) t.objectStore('kv').put(v, k);
        for (const q of d.queue) t.objectStore('queue').put({ ...q, blob: new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' }) }, q.id);
        t.oncomplete = () => { r.result.close(); res(); };
      };
    }), data);
    await page.reload(); await page.waitForSelector('#describe');
  };
  // what is stored, with the queue's photos as true/false
  const dump = page => page.evaluate(() => new Promise(res => {
    const r = indexedDB.open('fuel-log');
    r.onsuccess = () => {
      const out = { days: {}, kv: {}, queue: {} }, t = r.result.transaction(['days', 'kv', 'queue']);
      const g = (n, f) => { const s = t.objectStore(n), k = s.getAllKeys(), v = s.getAll(); return () => k.result.forEach((x, i) => { out[n][x] = f(v.result[i]); }); };
      const a = g('days', v => v), b = g('kv', v => v), c = g('queue', v => ({ ...v, blob: !!v.blob }));
      t.oncomplete = () => { a(); b(); c(); r.result.close(); res(JSON.parse(JSON.stringify(out))); };
    };
  }));
  // what the app shows: the log, saved values and the waiting reads (meta's per-start notes left out)
  const shown = page => page.evaluate(() => {
    const S = window.__t.S, days = {};
    for (const [k, d] of S.days) if (d.entries.length || d.train != null) days[k] = { entries: d.entries, train: d.train };
    const { persisted, lastOpen, ...meta } = S.meta;
    return JSON.parse(JSON.stringify({ days, settings: S.settings, saved: S.saved, foods: S.foods, meta, sb: S.sbImported, key: S.apiKey,
      sbQ: S.sbQ.map(q => q.p.id), queue: S.queue.map(q => q.id).sort() }));
  });
  const lastToast = page => page.evaluate(() => window.__toasts[window.__toasts.length - 1] || '');
  try {
    await waitForServer();
    browser = await chromium.launch();
    const { ctx, page, errors } = await open();
    const today = await page.evaluate(() => window.__t.todayKey()), yday = await page.evaluate(() => window.__t.shiftKey(window.__t.todayKey(), -1));
    const base = baseline(today, yday);

    console.log('two saves of one key: the first fails while the second is in flight, or the second fails');
    const race = (k, firstFails) => page.evaluate(async ([k, firstFails]) => {
      const { S, saveKV, saveDay, todayKey } = window.__t, d = todayKey();
      const ch = {
        settings: n => { S.settings = { ...S.settings, [n === 1 ? 'waterMl' : 'caffeine']: n === 1 ? 2900 : 321 }; return () => saveKV('settings', S.settings); },
        meta: n => { S.meta = { ...S.meta, ['x' + n]: n }; return () => saveKV('meta', S.meta); },
        saved: n => { S.saved = [...S.saved, { ...S.saved[0], id: 'race' + n, title: 'Race ' + n }]; return () => saveKV('saved', S.saved); },
        foods: n => { S.foods = { ...S.foods, ['race|' + n]: { name: 'Race ' + n, portion: '', kcal: n, protein: 0, carbs: 0, fat: 0, updated: n } }; return () => saveKV('foods', S.foods); },
        sbImported: n => { S.sbImported = [...S.sbImported, 'race' + n]; return () => saveKV('sbImported', S.sbImported); },
        day: n => { S.days.get(d).entries.push({ ...S.days.get(d).entries[0], id: 'race' + n, t: Date.now() + n }); return () => saveDay(d); },
      }[k];
      window.__seq = firstFails ? [true] : [];
      const p1 = ch(1)();
      if (!firstFails){ await p1; window.__seq = [true]; }
      const p2 = ch(2)();
      const r = await Promise.all([p1, p2]);
      await new Promise(r => setTimeout(r, 50));
      return { r, banner: !!document.querySelector('#unsaved') };
    }, [k, firstFails]);
    const has = (st, k, n) => {
      if (k === 'settings') return n === 1 ? st.kv.settings.waterMl === 2900 : st.kv.settings.caffeine === 321;
      if (k === 'meta') return st.kv.meta['x' + n] === n;
      if (k === 'saved') return st.kv.saved.some(m => m.id === 'race' + n);
      if (k === 'foods') return !!st.kv.foods['race|' + n];
      if (k === 'sbImported') return st.kv.sbImported.includes('race' + n);
      return st.days[today].entries.some(e => e.id === 'race' + n);
    };
    for (const k of process.env.FUELLOG_CASE ? [] : ['settings', 'meta', 'saved', 'foods', 'sbImported', 'day']){
      await seed(page, base);
      const r = await race(k, true), st = await dump(page);
      ok(has(st, k, 1) && has(st, k, 2), `${k}: the second save stores the failed first change too`);
      ok(!r.banner, `${k}: both stored, so no banner`);
      await seed(page, base);
      const r2 = await race(k, false);
      ok(r2.banner, `${k}: the second save fails: the banner stays (${JSON.stringify(r2.r)})`);
      await page.click('#retrySave');
      await page.waitForFunction(() => !document.querySelector('#unsaved'), null, { timeout: 3000 }).catch(() => {});
      const st2 = await dump(page);
      ok(has(st2, k, 1) && has(st2, k, 2) && !(await page.$('#unsaved')), `${k}: Try again stores both, then the banner goes`);
    }

    for (const mode of ['fail', 'hang']){
      console.log(`every write path with storage that ${mode === 'fail' ? 'fails' : 'hangs'}`);
      for (const c of CASES.filter(c => !process.env.FUELLOG_CASE || c.name.includes(process.env.FUELLOG_CASE))){
        const label = `${mode}: ${c.name}`;
        try {
          await seed(page, c.keyless ? { ...base, kv: { ...base.kv, secret: undefined } } : base);
          if (c.prep){ await page.evaluate(`(${c.prep})(${JSON.stringify(today)}, ${JSON.stringify(yday)})`); await page.waitForTimeout(150); }
          const before = await dump(page), shownBefore = await shown(page);
          await page.evaluate(m => { window.__toasts = []; window.__mode = m; }, mode);
          if (c.act === 'photo'){
            await page.setInputFiles('#cam', { name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await page.evaluate(() => new Promise(res => {
              const cv = document.createElement('canvas'); cv.width = cv.height = 8; cv.toBlob(b => b.arrayBuffer().then(a => res([...new Uint8Array(a)])), 'image/jpeg');
            }))) });
          } else await page.evaluate(`(${c.act})(${JSON.stringify(today)}, ${JSON.stringify(yday)})`);
          await page.waitForTimeout(300);
          if (mode === 'hang'){
            ok(!(await page.$('#unsaved')), `${label}: still waiting, no banner yet`);
            await page.clock.fastForward('00:16');
            await page.waitForTimeout(300);
          }
          const t = await lastToast(page);
          ok(/Couldn't save|didn't finish/.test(t), `${label}: the last toast is the warning ("${t.slice(0, 60)}")`);
          if (c.reverts){
            await page.evaluate(() => { window.__t.closeSheet(); window.__t.render(); });
            ok(!(await page.$('#unsaved')) && JSON.stringify(await shown(page)) === JSON.stringify(shownBefore), `${label}: it goes back where it was, so no banner`);
          } else ok(await page.isVisible('#unsaved'), `${label}: the Not saved banner is up`);
          if (c.keyText) ok(!/^(Saved|Key removed)/.test(await page.evaluate(() => window.__t.S.keyStatus)), `${label}: Settings doesn't say it was saved`);
          const after = await dump(page);
          ok(JSON.stringify(after) === JSON.stringify(before), `${label}: nothing stored changed`);
          await page.evaluate(() => { window.__mode = null; window.__t.closeSheet(); window.__t.render(); });
          if (!c.reverts){
            await page.click('#retrySave');
            await page.waitForFunction(() => !document.querySelector('#unsaved'), null, { timeout: 4000 }).catch(() => {});
            ok(!(await page.$('#unsaved')), `${label}: Try again stores it and the banner goes`);
          }
          await page.waitForTimeout(100);
          const s1 = await shown(page);
          await page.reload(); await page.waitForSelector('#describe'); await page.waitForTimeout(150);
          const s2 = await shown(page);
          const same = JSON.stringify(s1) === JSON.stringify(s2);
          ok(same, `${label}: the screen matches storage after a reload`);
          const J = v => JSON.stringify(v).slice(0, 300);
          if (!same) for (const k of Object.keys(s1)) if (J(s1[k]) !== J(s2[k])) console.log(`       ${k}: ${J(s1[k])}\n    vs ${J(s2[k])}`);
        } catch (e){ failed++; console.log(`  FAIL ${label}: ${String(e && e.message || e).split('\n')[0]}`); }
      }
    }
    ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
    await ctx.close();
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll save-failure checks passed');
  process.exit(failed ? 1 : 0);
})();
