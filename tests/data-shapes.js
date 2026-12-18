// Property test for entry shapes: every shape the app saves (meal, photo meal, drink, water, label, Supper Board, a quick snap that
// couldn't be read, one-tap meals) with each optional field in FIELDS left out, singly and in pairs. Each variant is loaded through a
// restore and through a stored day on reload, then put through the app's own buttons: open and Save with no change, Copy to today,
// Add it again, Save as a one-tap meal and tap it, move to yesterday, Delete and Undo. The stored entry may differ from the file only
// in fields the load step fills in (with the default below, or for type, t, dtype and src any valid value), every step keeps it and
// its totals as loaded, and a reload at the end finds what was left. Also: restored and stored items log at most the caps in
// LIMITS.item (a number × its multiplier), and every item the app's screens can make comes through unchanged. The clock and time zone
// are pinned and the cap values come from a fixed seed. Claude is mocked (nothing leaves the test).
// A new optional field: add it to FIELDS (with its default) and to the shapes that carry it.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/data-shapes.js
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 15500 + Math.floor(Math.random() * 300);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'Asia/Tokyo', NOW = Date.parse('2026-12-18T13:00:00+09:00');
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const clone = o => JSON.parse(JSON.stringify(o));
const same = (a, b) => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
};
// day keys counted back from 2026-12-16 (Tokyo has no daylight saving time)
const dayKey = back => new Date(Date.UTC(2026, 11, 16 - back)).toISOString().slice(0, 10);
const prevKey = k => new Date(Date.parse(k + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
const TODAY = '2026-12-18';

// ------------------------------------------------------------------ the optional fields, each with the one value a missing one means
// entry: the default on an entry; item: the default on an item (given the item and its entry). No default: the load step fills it in
// (type from the items, t as noon of the day) or it stays missing (dtype, src), and either is fine.
const FIELDS = [
  { f: 'kind', item: (it, e) => e.type === 'drink' || e.type === 'water' ? e.type : 'food' },
  { f: 'mult', item: () => 1 },
  { f: 'type' },
  { f: 'meal', entry: e => e.type === 'meal' ? 'snack' : undefined },
  { f: 't' },
  { f: 'portion', item: () => '' },
  { f: 'ml', item: () => 0 },
  { f: 'exact', entry: () => false, item: () => false },
  { f: 'est', item: () => [] },
  { f: 'kcalCheck', item: () => false },
  { f: 'kcalOnly', item: () => false },
  { f: 'alcohol', item: () => false },
  { f: 'std', item: () => 0 },
  { f: 'caffeine', item: () => 0 },
  { f: 'dtype' },
  { f: 'src' },
  { f: 'desc', entry: () => '' },
  { f: 'caption', entry: () => '' },
  { f: 'note', entry: () => '' },
  { f: 'confidence' }
];
const NUTR = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine'];

// ------------------------------------------------------------------ the shapes, as the app saves them
const food = (name, kcal, extra) => ({ name, portion: '1 serving', kind: 'food', ml: 0, alcohol: false, std: 0, caffeine: 0, kcal, protein: 12.5, carbs: 30,
  fat: 8, fiber: 3, sugar: 4, sodium: 410, mult: 1, ...extra });
const beer = () => ({ name: 'Beer', portion: '12 oz', kind: 'drink', dtype: 'beer', ml: 355, alcohol: true, std: 1, kcal: 150, protein: 0, carbs: 13, fat: 0,
  fiber: 0, sugar: 0, sodium: 0, caffeine: 0, mult: 2 });
const SHAPES = {
  meal: { type: 'meal', meal: 'lunch', title: 'Chicken wrap', desc: '', caption: '', items: [food('Chicken wrap', 520, { mult: 1.5 })], src: 'manual',
    exact: true, reviewed: true },
  photo: { type: 'meal', meal: 'dinner', title: 'Salmon and rice', desc: 'Grilled salmon with rice', caption: 'half the rice', items: [food('Salmon', 365,
    { portion: '6 oz', kcalCheck: true }), food('Rice', 205, { mult: 0.5 }), { ...food('Latte', 190), kind: 'drink', ml: 355, dtype: 'milk', caffeine: 150 }], src: 'photo',
    exact: false, reviewed: true, confidence: 'high', note: 'Looks like a 6 oz fillet.' },
  drink: { type: 'drink', title: 'Beer', desc: '', caption: '', items: [beer()], src: 'quick', exact: false, reviewed: true },
  water: { type: 'water', title: 'Water', items: [{ name: 'Water', portion: '8 oz', kind: 'water', dtype: 'water', ml: 237, kcal: 0, mult: 1 }], src: 'quick',
    exact: true, reviewed: true },
  label: { type: 'meal', meal: 'breakfast', title: 'Granola', desc: '45 g per serving', caption: '', items: [food('Granola', 212.5, { exact: true, est: ['fiber'],
    mult: 2.5, mine: true })], src: 'label', exact: true, reviewed: true, confidence: 'medium', note: 'Not on the label, estimated: fiber.' },
  supper: { type: 'meal', meal: 'dinner', title: 'Chili', desc: '', caption: '', items: [{ ...food('Chili', 12160 / 12), mult: 12 }], src: 'supperboard',
    sbId: 'sb-chili', exact: false, reviewed: true },
  quick: { type: 'meal', meal: 'dinner', title: 'Pad thai', desc: '', caption: '', items: [food('Pad thai', 1250, { protein: 0, carbs: 0, fat: 0, fiber: 0,
    sugar: 0, sodium: 0, kcalOnly: true })], src: 'manual', exact: false, reviewed: true },
  snap: { type: 'meal', meal: 'lunch', title: 'Photo', desc: '', caption: 'with fries', src: 'photo', status: 'failed', error: "Claude couldn't read it.",
    items: [] }
};
const SAVED = {
  savedMeal: { title: 'Oatmeal bowl', type: 'meal', desc: '', exact: false, items: [food('Oats', 300, { mult: 2 }), food('Banana', 105)] },
  savedDrink: { title: 'Two beers', type: 'drink', desc: '', exact: false, items: [beer()] }
};

// every way to leave out one or two of the fields a shape carries (on the entry or any of its items)
const has = (o, f) => f in o || (Array.isArray(o.items) && o.items.some(it => f in it));
function drops(o){
  const fs = FIELDS.map(F => F.f).filter(f => has(o, f)), out = [];
  for (let i = 0; i < fs.length; i++){ out.push([fs[i]]); for (let j = i + 1; j < fs.length; j++) out.push([fs[i], fs[j]]); }
  return out;
}
function without(o, fs){
  const c = clone(o);
  for (const f of fs){ delete c[f]; if (Array.isArray(c.items)) for (const it of c.items) delete it[f]; }
  return c;
}

// ------------------------------------------------------------------ comparing: a missing field counts as its default
const strip = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
function canon(e){
  const o = strip(e);
  for (const F of FIELDS) if (F.entry && o[F.f] === undefined){ const v = F.entry(o); if (v !== undefined) o[F.f] = v; }
  if (Array.isArray(o.items)) o.items = o.items.map(it => {
    const c = strip(it);
    for (const F of FIELDS) if (F.item && c[F.f] === undefined){ const v = F.item(c, o); if (v !== undefined) c[F.f] = v; }
    return c;
  });
  return o;
}
// the fields where a and b differ (items as items[i].field), leaving out the ones in skip
function diff(a, b, skip = []){
  const A = canon(a), B = canon(b), out = [];
  for (const k of new Set([...Object.keys(A), ...Object.keys(B)])){
    if (skip.includes(k)) continue;
    if (k !== 'items'){ if (!same(A[k], B[k])) out.push(k); continue; }
    const ia = A.items || [], ib = B.items || [];
    if (ia.length !== ib.length){ out.push('items.length'); continue; }
    ia.forEach((it, i) => { for (const f of new Set([...Object.keys(it), ...Object.keys(ib[i])])) if (!same(it[f], ib[i][f])) out.push(`items[${i}].${f}`); });
  }
  return out;
}
// what the load step changed, beyond filling in a left-out field that has no default (a left-out type is compared as loaded)
const NOFILL = FIELDS.filter(F => !F.entry && !F.item).map(F => F.f);
const loadDiff = (L, raw, fs) => diff(L, fs.includes('type') ? { ...raw, type: L.type } : raw)
  .filter(k => !fs.some(f => NOFILL.includes(f) && (k === f || k.endsWith('.' + f))));
const sameItems = (a, b) => diff({ type: a.type, items: a.items }, { type: b.type, items: b.items });

// ------------------------------------------------------------------ steps run in the page, through the app's buttons
// returns what the entry was after each step, with the app's own totals
async function entrySteps({ id, day, yday, today }){
  const T = window.__t, S = T.S, snap = x => x == null ? x : JSON.parse(JSON.stringify(x)), out = { problems: [] };
  const q = s => document.querySelector(s);
  const show = d => { T.closeSheet(); S.date = d; T.render(); };
  const ids = d => new Set(((S.days.get(d) || {}).entries || []).map(e => e.id));
  const open = (eid, d) => {
    show(d);
    const b = [...document.querySelectorAll('[data-act="open"]')].find(x => x.dataset.id === eid);
    if (!b) throw new Error(`not shown on ${d}`);
    b.click();
  };
  const tap = s => { const b = q(s); if (!b) throw new Error('no ' + s + ' button'); b.click(); };
  // a tap that adds an entry to day d (tapped twice when the app asks first about a big amount)
  const adds = (d, s) => {
    const before = ids(d); tap(s);
    let n = [...ids(d)].filter(x => !before.has(x));
    if (!n.length && q(s)){ tap(s); n = [...ids(d)].filter(x => !before.has(x)); }
    if (n.length !== 1) throw new Error(`${s} added ${n.length} entries`);
    return T.findEntry(n[0]).e;
  };
  const rec = (name, f) => { const x = T.findEntry(f); out[name] = x && { e: snap(x.e), date: x.date, tot: T.sumItems(x.e.items) }; };
  const step = async (name, fn) => { try { await fn(); } catch (err){ out.problems.push(`${name}: ${err.message}`); } };
  rec('loaded', id);
  if (!out.loaded){ out.problems.push('not loaded'); return out; }
  if (out.loaded.e.status){
    await step('remove and undo', () => {
      open(id, day); if (!q('#removeFailed')) throw new Error('did not open'); tap('#removeFailed'); tap('#removeFailed');
      if (T.findEntry(id)) throw new Error('not removed'); tap('#toast-undo'); rec('undone', id);
    });
    T.closeSheet(); await T.saved(); return out;
  }
  if (out.loaded.e.type === 'water'){
    await step('remove last and undo', () => {
      show(day); const b = q('#undoWater'); if (!b || b.dataset.id !== id) throw new Error('not the last water');
      b.click(); if (T.findEntry(id)) throw new Error('not removed'); tap('#toast-undo'); rec('undone', id);
    });
    await T.saved(); return out;
  }
  await step('save with no change', () => { open(id, day); tap('#saveEdit'); rec('edited', id); });
  await step('copy to today', () => {
    open(id, day); const c = adds(today, '#copyToday'); rec('copy', c.id);
    open(c.id, today); const a = adds(today, '#copyAgain'); rec('again', a.id);
    T.removeEntry(c.id); T.removeEntry(a.id);
  });
  await step('save for one tap', () => {
    open(id, day); tap('#keepEntry'); const m = S.saved.find(x => x.from === id);
    if (!m) throw new Error('no one-tap meal'); out.kept = snap(m);
    show(today); const e = adds(today, `[data-act="addSaved"][data-id="${CSS.escape(m.id)}"]`); rec('oneTap', e.id);
    T.removeEntry(e.id); S.saved = S.saved.filter(x => x !== m); T.saveKV('saved', S.saved);
  });
  await step('move to yesterday', () => {
    open(id, day); const inp = q('#ed-date'); inp.value = yday; inp.dispatchEvent(new Event('input', { bubbles: true }));
    tap('#saveEdit'); rec('moved', id);
  });
  await step('delete and undo', () => {
    open(id, yday); tap('#delEntry'); tap('#delEntry');
    if (T.findEntry(id)) throw new Error('not deleted'); tap('#toast-undo'); rec('undone', id);
  });
  T.closeSheet(); await T.saved();
  return out;
}
async function savedSteps({ sid, today }){
  const T = window.__t, S = T.S, snap = x => x == null ? x : JSON.parse(JSON.stringify(x)), out = { problems: [] };
  const m = S.saved.find(x => x.id === sid); if (!m){ out.problems.push('not loaded'); return out; }
  out.loaded = snap(m); out.loadedTot = T.sumItems(m.items);
  try {
    T.closeSheet(); S.date = today; T.render();
    const sel = `[data-act="addSaved"][data-id="${CSS.escape(sid)}"]`, have = new Set(S.days.get(today) ? S.days.get(today).entries.map(e => e.id) : []);
    const b = () => document.querySelector(sel);
    if (!b()) throw new Error('no one-tap button'); b().click();
    let n = (S.days.get(today) || { entries: [] }).entries.filter(e => !have.has(e.id));
    if (!n.length && b()){ b().click(); n = (S.days.get(today) || { entries: [] }).entries.filter(e => !have.has(e.id)); }
    if (n.length !== 1) throw new Error(`the tap added ${n.length} entries`);
    const e = n[0]; out.tapped = { e: snap(e), tot: T.sumItems(e.items) };
    const o = [...document.querySelectorAll('[data-act="open"]')].find(x => x.dataset.id === e.id); o.click();
    document.querySelector('#saveEdit').click();
    const f = T.findEntry(e.id); out.edited = { e: snap(f.e), tot: T.sumItems(f.e.items) };
    T.removeEntry(e.id);
  } catch (err){ out.problems.push(err.message); }
  await T.saved();
  return out;
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++){ try { if ((await fetch(URL0)).ok) break; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
    browser = await chromium.launch();
    const hooked = hook('Object.assign(window, { __t: { S, render, restoreText, findEntry, removeEntry, sumItems, closeSheet, saveKV, eff, ' +
      'saved: () => lastSave } });\n');
    const newPage = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', timezoneId: TZ });
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.clock.install({ time: NOW });
      await page.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await page.route('https://api.anthropic.com/**', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
      await page.goto(URL0); await page.waitForSelector('#describe');
      return { ctx, page, errors };
    };
    const reload = async page => { await page.reload(); await page.waitForSelector('#describe'); await page.waitForTimeout(150); };
    const restore = (page, file) => page.evaluate(async t => { await window.__t.restoreText(t); await window.__t.saved(); }, JSON.stringify(file));
    // stores days and one-tap meals as they are, the way an older version may have left them, then opens the app again
    const store = async (page, days, saved) => {
      await page.evaluate(([days, saved]) => new Promise((res, rej) => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
        const t = r.result.transaction(['days', 'kv'], 'readwrite');
        for (const d of days) t.objectStore('days').put(d, d.date);
        if (saved) t.objectStore('kv').put(saved, 'saved');
        t.oncomplete = () => { r.result.close(); res(); }; t.onerror = () => rej(t.error); }; }), [days, saved]);
      await reload(page);
    };
    const stored = page => page.evaluate(() => { const o = {}; for (const [k, d] of window.__t.S.days) for (const e of d.entries) o[e.id] = { date: k, e }; return o; });
    const totals = (page, list) => page.evaluate(l => l.map(e => window.__t.sumItems(e.items || [])), list);

    // ------------------------------------------------------------ entries with fields left out
    // each path runs in SHARDS pages side by side, each with every SHARDS-th variant
    const SHARDS = 2, runs = [];
    for (const via of ['restore', 'load']) for (let shard = 0; shard < SHARDS; shard++) runs.push(async () => {
      const { ctx, page, errors } = await newPage();
      let vars = [];
      for (const [shape, base] of Object.entries(SHAPES)){
        if (via === 'restore' && base.status) continue; // an unread snap is never in a backup
        for (const fs of drops(base)){
          const n = vars.length, day = dayKey(2 * n), id = `${shape}-${n}`;
          vars.push({ shape, fs, id, day, raw: without({ id, t: Date.parse(`${day}T12:30:00+09:00`), ...base }, fs) });
        }
      }
      vars = vars.filter((v, i) => i % SHARDS === shard);
      const days = vars.map(v => ({ date: v.day, entries: [clone(v.raw)] }));
      if (via === 'restore') await restore(page, { kind: 'fuel-log-backup', version: 1, days });
      else await store(page, days);
      const rawTot = await totals(page, vars.map(v => v.raw));
      const bad = { load: [], steps: [], kept: [] };
      const say = (list, v, msg) => list.push(`${v.shape} without ${v.fs.join('+')}: ${msg}`);
      for (const [i, v] of vars.entries()){
        const r = await page.evaluate(entrySteps, { id: v.id, day: v.day, yday: prevKey(v.day), today: TODAY });
        v.r = r;
        for (const p of r.problems) say(bad.steps, v, p);
        if (!r.loaded) continue;
        const L = r.loaded.e;
        // the load step: unchanged but for missing fields it fills in
        const d = loadDiff(L, v.raw, v.fs);
        if (d.length) say(bad.load, v, `loaded with ${d.map(k => `${k} ${JSON.stringify(k.includes('.') ? null : L[k])}`).join(', ')}`);
        if (r.loaded.date !== v.day) say(bad.load, v, `loaded on ${r.loaded.date}`);
        if (!['meal', 'drink', 'water'].includes(L.type)) say(bad.load, v, `type ${JSON.stringify(L.type)}`);
        if (!(typeof L.t === 'number' && L.t > 0)) say(bad.load, v, `t ${JSON.stringify(L.t)}`);
        for (const k of NUTR) if (Math.abs(r.loaded.tot[k] - rawTot[i][k]) > 1e-9) say(bad.load, v, `${k} total ${rawTot[i][k]} → ${r.loaded.tot[k]}`);
        const tot = (name, x) => { if (x && !same(x.tot, r.loaded.tot)) say(bad.steps, v, `${name}: totals ${JSON.stringify(r.loaded.tot)} → ${JSON.stringify(x.tot)}`); };
        const chk = (name, x, skip) => { if (!x) return; const dd = diff(x.e, L, skip); if (dd.length) say(bad.steps, v, `${name} changed ${dd.join(', ')}`); tot(name, x); };
        const copy = (name, x, of) => {
          if (!x) return; const dd = sameItems(x.e, of);
          if (dd.length || x.e.type !== of.type || x.e.title !== of.title) say(bad.steps, v, `${name}: ${x.e.type} ${dd.join(', ')}`);
          tot(name, x);
        };
        if (L.status || L.type === 'water'){ if (r.undone && !same(r.undone.e, L)) say(bad.steps, v, 'remove and undo changed it'); }
        else {
          chk('save with no change', r.edited, ['reviewed']);
          if (r.edited && r.edited.date !== v.day) say(bad.steps, v, `save with no change moved it to ${r.edited.date}`);
          copy('copy to today', r.copy, L);
          if (r.copy) copy('add it again', r.again, r.copy.e);
          if (r.again && r.again.e.meal !== r.copy.e.meal) say(bad.steps, v, `add it again: meal ${r.copy.e.meal} → ${r.again.e.meal}`);
          if (r.kept){ const dd = sameItems(r.kept, L); if (dd.length || r.kept.type !== L.type) say(bad.steps, v, `one-tap meal: ${r.kept.type} ${dd.join(', ')}`); }
          copy('one tap', r.oneTap, L);
          chk('move to yesterday', r.moved, ['reviewed', 't']);
          if (r.moved && r.moved.date !== prevKey(v.day)) say(bad.steps, v, `moved to ${r.moved.date}`);
          if (r.undone && !(same(r.undone.e, r.moved && r.moved.e) && r.undone.date === prevKey(v.day))) say(bad.steps, v, 'delete and undo changed it');
        }
      }
      await reload(page);
      const after = await stored(page);
      for (const v of vars){ const end = v.r && (v.r.undone || v.r.loaded); if (end && !(after[v.id] && same(after[v.id].e, end.e))) say(bad.kept, v, 'not as left after a reload'); }
      const extra = Object.keys(after).filter(k => !vars.some(v => v.id === k)).length;
      await ctx.close();
      return { via, n: vars.length, ...bad, extra, errors };
    });
    const done = await Promise.all(runs.map(f => f()));
    const show = l => l.length ? `: ${l.length} problems, like ${l.slice(0, process.env.FUELLOG_SHAPES_ALL ? 1e4 : 6).join(' | ')}` : '';
    for (const via of ['restore', 'load']){
      const rs = done.filter(r => r.via === via), all = k => rs.flatMap(r => r[k]), n = rs.reduce((a, r) => a + r.n, 0), extra = rs.reduce((a, r) => a + r.extra, 0);
      ok(!all('load').length, `${via}: ${n} entries, each with one or two fields left out, load with only missing fields filled in${show(all('load'))}`);
      ok(!all('steps').length, `${via}: each opens, saves with no change, copies, repeats, saves for one tap, moves and undoes a delete (water: Remove ` +
        `last and Undo) with its fields and totals kept${show(all('steps'))}`);
      ok(!all('kept').length && !extra, `${via}: after a reload every entry is as the steps left it, and nothing else is in the log${show(all('kept'))}` +
        `${extra ? ` (${extra} extra)` : ''}`);
      ok(!all('errors').length, `${via}: no script errors${all('errors').length ? ': ' + all('errors').slice(0, 3).join(' | ') : ''}`);
    }

    // ------------------------------------------------------------ one-tap meals with fields left out
    for (const res of await Promise.all(['restore', 'load'].map(async via => {
      const out = [], ok = (c, m) => out.push([c, m]);
      const { ctx, page, errors } = await newPage();
      const vars = [];
      for (const [shape, base] of Object.entries(SAVED)) for (const fs of drops(base)) vars.push({ shape, fs, raw: without({ id: `${shape}-${vars.length}`, ...base }, fs) });
      const bad = [];
      const say = (v, msg) => bad.push(`${v.shape} without ${v.fs.join('+')}: ${msg}`);
      for (let at = 0; at < vars.length; at += 40){
        const chunk = vars.slice(at, at + 40);
        if (via === 'restore') await restore(page, { kind: 'fuel-log-backup', version: 1, days: [], saved: chunk.map(v => v.raw) });
        else await store(page, [], chunk.map(v => v.raw));
        const rawTot = await totals(page, chunk.map(v => v.raw));
        for (const [i, v] of chunk.entries()){
          const r = await page.evaluate(savedSteps, { sid: v.raw.id, today: TODAY });
          for (const p of r.problems) say(v, p);
          if (!r.loaded) continue;
          const L = r.loaded, d = loadDiff(L, v.raw, v.fs);
          if (d.length) say(v, `loaded with ${d.join(', ')}`);
          for (const k of NUTR) if (Math.abs(r.loadedTot[k] - rawTot[i][k]) > 1e-9) say(v, `${k} total ${rawTot[i][k]} → ${r.loadedTot[k]}`);
          for (const [name, x] of [['tap', r.tapped], ['save with no change', r.edited]]){
            if (!x) continue;
            const dd = sameItems(x.e, L);
            if (dd.length || x.e.type !== L.type) say(v, `${name}: ${L.type} → ${x.e.type} ${dd.join(', ')}`);
            if (!same(x.tot, r.loadedTot)) say(v, `${name}: totals changed`);
          }
        }
        await page.evaluate(() => { const T = window.__t; T.S.saved = []; return T.saveKV('saved', []); });
      }
      ok(!bad.length, `${via}: ${vars.length} one-tap meals with one or two fields left out load as they were, tap in and save with their items, type and ` +
        `totals kept${bad.length ? `: ${bad.length} problems, like ${bad.slice(0, 6).join(' | ')}` : ''}`);
      ok(!errors.length, `${via} one-tap: no script errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
      await ctx.close();
      return out;
    }))) for (const [c, m] of res) ok(c, m);

    // ------------------------------------------------------------ logged amounts are capped; what the screens make is unchanged
    {
      let s = 20261218 >>> 0;
      const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
      const MAX = { kcal: 150000, protein: 50000, carbs: 50000, fat: 50000, fiber: 5000, sugar: 50000, sodium: 200000, caffeine: 20000, ml: 50000, std: 500 };
      const huge = [];
      for (let i = 0; i < 60; i++){
        const it = food(`Big ${i}`, 0);
        for (const k of Object.keys(MAX)) it[k] = rnd() < 0.5 ? Math.round(rnd() * MAX[k] * 100) / 100 : MAX[k] * Math.pow(10, rnd() * 9);
        it.mult = rnd() < 0.3 ? 1 : Math.pow(10, rnd() * 9);
        huge.push(it);
      }
      huge.push({ ...food('Reviewer', 1e12), mult: 1e9 }, { ...food('Strings', 0), kcal: '1e12', mult: '1e9' });
      // the largest the editor, a one-tap copy or Supper Board can log: at the caps, or a multiplier of up to 1,000 within them
      const app = [{ ...food('Max', 150000), mult: 1 }, { ...food('Many', 150, { sodium: 200 }), mult: 1000 }, { ...food('Salty', 10, { sodium: 200 }), mult: 1000 },
        { ...food('Chili', 12160 / 12), mult: 12 }, { ...beer(), mult: 140 }, { ...food('Small', 220.5), mult: 0.125 }, { ...food('Shots', 100, { std: 0.5, sodium: 0 }), mult: 1000 }];
      const day = '2026-12-12', ent = (items, n) => ({ id: `cap-${n}`, t: Date.parse(`${day}T0${n % 10}:00:00+09:00`), type: 'meal', meal: 'snack', title: `Cap ${n}`,
        desc: '', caption: '', src: 'manual', exact: false, reviewed: true, items });
      const entries = [...huge.map((it, n) => ent([it], n)), ent(app.map(clone), 99)];
      const savedBig = [{ id: 'big-saved', title: 'Big one-tap', type: 'meal', desc: '', exact: false, items: huge.slice(0, 5).map(clone) },
        { id: 'app-saved', title: 'App one-tap', type: 'meal', desc: '', exact: false, items: app.map(clone) }];
      for (const res of await Promise.all(['restore', 'load'].map(async via => {
        const out = [], ok = (c, m) => out.push([c, m]);
        const { ctx, page, errors } = await newPage();
        if (via === 'restore') await restore(page, { kind: 'fuel-log-backup', version: 1, days: [{ date: day, entries: clone(entries) }], saved: clone(savedBig) });
        else await store(page, [{ date: day, entries: clone(entries) }], clone(savedBig));
        const res = await page.evaluate(() => {
          const T = window.__t, d = T.S.days.get('2026-12-12');
          return { items: d ? d.entries.flatMap(e => e.items) : [], app: d && d.entries.find(e => e.id === 'cap-99'), saved: T.S.saved,
            logged: (d ? d.entries.flatMap(e => e.items) : []).concat(T.S.saved.flatMap(m => m.items)).map(it => T.eff(it)) };
        });
        const over = [];
        res.logged.forEach((x, i) => { for (const k of Object.keys(MAX)) if (!(x[k] <= MAX[k])) over.push(`item ${i} logs ${x[k]} ${k}`); });
        ok(res.items.length === entries.reduce((a, e) => a + e.items.length, 0) && !over.length,
          `${via}: every item logs at most the caps (${res.logged.length} items)${over.length ? ': ' + over.slice(0, 4).join(' | ') : ''}`);
        const rev = res.items.find(it => it.name === 'Reviewer');
        ok(rev && rev.kcal * rev.mult <= 150000 && rev.mult >= 1, `${via}: {kcal 1e12, mult 1e9} logs ${rev && rev.kcal * rev.mult} cal (at most 150,000)`);
        ok(res.app && same(res.app.items, app) && same(res.saved.find(m => m.id === 'app-saved'), savedBig[1]),
          `${via}: items at the largest amounts the app's screens can log come through unchanged`);
        await reload(page);
        const again = await page.evaluate(() => JSON.stringify([...window.__t.S.days.get('2026-12-12').entries, ...window.__t.S.saved]));
        await reload(page);
        ok(again === await page.evaluate(() => JSON.stringify([...window.__t.S.days.get('2026-12-12').entries, ...window.__t.S.saved])),
          `${via}: the capped amounts are saved: opening the app again changes nothing`);
        if (via === 'restore'){
          await page.click('#tab-history'); await page.waitForTimeout(150);
          const txt = await page.locator('body').innerText();
          const big = (txt.match(/\d{1,3}(,\d{3})+/g) || []).map(x => +x.replace(/,/g, '')).filter(x => x > 1e7);
          ok(!big.length, `History shows no day in the tens of millions (${big.slice(0, 3).join(', ') || 'none'})`);
        }
        ok(!errors.length, `${via} caps: no script errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await ctx.close();
        return out;
      }))) for (const [c, m] of res) ok(c, m);
    }
  } catch (e){ ok(false, String(e && e.stack)); }
  finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll data shape checks passed');
  process.exit(failed ? 1 : 0);
})();
