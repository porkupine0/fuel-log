// Property test for restore: seeded junk of every JSON type in every field a backup can carry, mixed
// with entries, one-tap meals and remembered foods made the way the app makes them. After a restore: every entry shown on any day
// opens, edits and deletes in the app; restoring the same file again adds nothing; every valid value comes back exactly; no script
// errors. Also: odd ids already on the phone are repaired on load, and the one-tap meal limit is reported. The clock and time zone
// are pinned, so the result doesn't depend on when it runs. Claude is mocked (nothing leaves the test).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/restore-props.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 14500 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const TZ = 'Asia/Tokyo', NOW = Date.parse('2026-12-10T13:00:00+09:00');
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const at = (day, hm) => Date.parse(`2026-12-${String(day).padStart(2, '0')}T${hm}:00+09:00`);
const key = day => `2026-12-${String(day).padStart(2, '0')}`;
const clone = o => JSON.parse(JSON.stringify(o));
// deep equality that ignores key order
const same = (a, b) => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
};

// ------------------------------------------------------------------ seeded generator (mulberry32)
function rng(seed){
  let s = seed >>> 0;
  const r = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { r, int: n => Math.floor(r() * n), pick: a => a[Math.floor(r() * a.length)] };
}
const OMIT = Symbol('omit');
const JUNK = [OMIT, null, true, false, 0, -1, 2.5, 1e21, -1e21, '', ' ', 'x', '12', '1e3', '<img src=x onerror="window.__xss=1">', '__proto__',
  'constructor', 'toString', [], [1, 'a'], [null], {}, { x: 1 }, { id: 'nested' }];

// ------------------------------------------------------------------ valid data, shaped as the app saves it
const NUTR = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine'];
const food = (name, kcal, extra) => ({ name, portion: '1 serving', kind: 'food', ml: 0, alcohol: false, std: 0, caffeine: 0, kcal, protein: 12.5, carbs: 30,
  fat: 8, fiber: 3, sugar: 4, sodium: 410, mult: 1, ...extra });
function validEntries(G, n){
  const out = [];
  const mk = (i, day, hm) => ({ id: `v${n}x${i}${G.int(1e6).toString(36)}`, t: at(day, hm) + G.int(59) * 1000 });
  for (let i = 0; i < 12; i++){
    const day = 1 + G.int(10), base = mk(i, day, `${String(7 + G.int(4)).padStart(2, '0')}:${String(10 + G.int(40))}`);
    const kind = i % 6;
    if (kind === 0) out.push({ day, e: { ...base, type: 'water', items: [{ name: 'Water', portion: '8 oz', kind: 'water', dtype: 'water', ml: 237, kcal: 0, mult: 1 }],
      title: 'Water', src: 'quick', exact: true, reviewed: true } });
    else if (kind === 1){ const it = { name: 'Beer', portion: '12 oz', kind: 'drink', dtype: 'beer', ml: 355, alcohol: true, std: 1 };
      for (const k of NUTR) it[k] = k === 'kcal' ? 150 : k === 'carbs' ? 13 : 0; it.mult = 1;
      out.push({ day, e: { ...base, type: 'drink', items: [it], title: 'Beer', src: 'quick', exact: false, reviewed: true } }); }
    else if (kind === 2) out.push({ day, e: { ...base, type: 'meal', items: [food('Chicken wrap', 520)], title: 'Chicken wrap', desc: '', meal: 'lunch', src: 'manual',
      exact: true, reviewed: true } });
    else if (kind === 3) out.push({ day, e: { ...base, type: 'meal', title: 'Salmon and rice', desc: 'Grilled salmon with rice', caption: 'half the rice',
      items: [food('Salmon', 365, { portion: '6 oz' }), food('Rice', 205, { mult: 0.5 }), { ...food('Latte', 190), kind: 'drink', ml: 355, dtype: 'milk', caffeine: 150 }],
      src: 'photo', exact: false, reviewed: true, confidence: 'high', note: 'Looks like a 6 oz fillet.', meal: 'dinner' } });
    else if (kind === 4) out.push({ day, e: { ...base, type: 'meal', title: 'Granola', desc: '', caption: '', items: [food('Granola', 212.5, { exact: true, est: ['fiber'], mult: 2.5,
      mine: true })], src: 'label', exact: true, reviewed: false, confidence: 'medium', note: 'Not on the label, estimated: fiber.', meal: 'breakfast' } });
    else out.push({ day, e: { ...base, type: 'meal', items: [{ ...food('Chili', 12160 / 12), mult: 12 }], title: 'Chili', meal: 'dinner', src: 'supperboard',
      sbId: `sb-${n}-${i}`, exact: false, reviewed: true } });
  }
  return out;
}
const validSaved = n => Array.from({ length: 3 }, (_, i) => ({ id: `sv${n}x${i}`, from: `v${n}x${i}`, title: `Meal ${n}.${i}`, type: 'meal', desc: '', exact: i === 1,
  items: [food(`Food ${n}.${i}`, 300 + i)] }));
const validFoods = n => ({ [`toast ${n}`]: { name: `Toast ${n}`, portion: '1 slice', kind: 'food', ml: 0, updated: NOW - 1000, kcal: 80, protein: 3, carbs: 15, fat: 1,
  fiber: 1, sugar: 1, sodium: 150, caffeine: 0 } });

// ------------------------------------------------------------------ junk
const ENTRY_F = ['id', 't', 'type', 'meal', 'title', 'desc', 'caption', 'note', 'items', 'src', 'sbId', 'exact', 'reviewed', 'status', 'confidence', 'qid', 'error'];
const ITEM_F = ['name', 'portion', 'kind', 'dtype', 'ml', ...NUTR, 'std', 'mult', 'alcohol', 'exact', 'est', 'mine'];
const put = (o, k, v) => { if (v === OMIT) delete o[k]; else o[k] = v; };
function junkEntry(G, src, j){
  if (G.r() < 0.08) return G.pick([null, 5, 'x', [], [1], true]);
  const e = clone(src); e.id = `j${j}`;
  for (let n = 1 + G.int(3); n--;) put(e, G.pick(ENTRY_F), G.pick(JUNK));
  if (Array.isArray(e.items)){
    if (G.r() < 0.3) e.items.push(G.pick(JUNK.filter(v => v !== OMIT)));
    for (const it of e.items) if (it && typeof it === 'object' && !Array.isArray(it)) for (let n = G.int(3); n--;) put(it, G.pick(ITEM_F), G.pick(JUNK));
  }
  return e;
}
function backup(seed){
  const G = rng(seed), valid = validEntries(G, seed), days = new Map(), D = k => { if (!days.has(k)) days.set(k, { date: k, entries: [] }); return days.get(k); };
  for (const { day, e } of valid) D(key(day)).entries.push(clone(e));
  for (let j = 0; j < 20; j++){ const v = G.pick(valid); D(key(v.day)).entries.push(junkEntry(G, v.e, `${seed}x${j}`)); }
  const list = [...days.values()];
  for (const d of list) d.entries.sort(() => G.r() - 0.5);
  // junk days: a date that isn't one, entries that aren't a list, a train flag that isn't true/false
  list.push({ date: G.pick([null, 'x', 5, '2026-13-01', '2026-02-30', {}]), entries: [junkEntry(G, valid[0].e, `${seed}d`)], train: G.pick(JUNK) });
  list.push({ date: key(3), entries: G.pick([null, 'x', 5, {}]) }, G.pick([null, 7, 'x', []]), { date: key(4), entries: [], train: true });
  const saved = [...validSaved(seed)];
  for (let i = 0; i < 4; i++){ const s = clone(G.pick(saved)); s.id = `sj${seed}x${i}`; for (let n = 1 + G.int(3); n--;) put(s, G.pick(['id', 'title', 'type', 'desc', 'caption', 'exact', 'items', 'from']), G.pick(JUNK)); saved.push(s); }
  saved.push(G.pick([null, 3, 'x', []]));
  const foods = { ...validFoods(seed), junk1: G.pick([null, 3, 'x', []]), junk2: { name: G.pick(JUNK.filter(v => v !== OMIT)), kcal: G.pick(JUNK.filter(v => v !== OMIT)) } };
  const settings = { kcal: G.pick([2200, 'x', null, -5, {}]), unit: G.pick(['oz', 'ml', 3, null]), train: G.pick([{ on: 'yes', days: 'x' }, null, 5]) };
  return { file: { kind: 'fuel-log-backup', version: 1, exported: new Date(NOW).toISOString(), settings, settingsSaved: G.pick([true, false, 'x', null]), saved, foods,
    sbImported: ['sb-a', 5, null, { x: 1 }, 'sb-b'], days: list }, valid, saved: validSaved(seed), foods: validFoods(seed) };
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++){ try { if ((await fetch(URL0)).ok) break; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), atEnd = src.lastIndexOf('})();');
    const hooked = src.slice(0, atEnd) + 'Object.assign(window, { S, render, restoreText, saveDay, findEntry, entriesOf, goodT });\n' + src.slice(atEnd);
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
    const settle = page => page.waitForTimeout(120);
    const restore = async (page, obj) => { await page.evaluate(t => restoreText(t), JSON.stringify(obj)); await settle(page); return page.locator('#toast span').textContent(); };
    const allEntries = page => page.evaluate(() => [...S.days.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).flatMap(([k, d]) => d.entries.map(e => ({ k, e }))));
    const count = async page => (await allEntries(page)).length;
    // every entry is one the app can show, open and delete, with fields of the types the app saves
    const shapeProblems = list => {
      const out = [], ids = new Set(), str = v => v == null || typeof v === 'string', bool = v => v == null || typeof v === 'boolean';
      for (const { k, e } of list){
        const p = m => out.push(`${k} ${JSON.stringify(e).slice(0, 120)}: ${m}`);
        if (!e || typeof e !== 'object' || Array.isArray(e)){ p('not an object'); continue; }
        if (typeof e.id !== 'string' || !e.id) p('id'); else if (ids.has(e.id)) p('duplicate id'); else ids.add(e.id);
        if (!['meal', 'drink', 'water'].includes(e.type)) p('type');
        if (typeof e.title !== 'string') p('title');
        for (const f of ['desc', 'caption', 'note', 'src', 'sbId']) if (!str(e[f])) p(f);
        for (const f of ['exact', 'reviewed']) if (!bool(e[f])) p(f);
        if (e.status) p('status');
        if (!Array.isArray(e.items)) { p('items'); continue; }
        for (const it of e.items){
          if (!it || typeof it !== 'object' || Array.isArray(it)){ p('item not an object'); continue; }
          if (typeof it.name !== 'string') p('item name');
          if (!str(it.portion) || !str(it.dtype)) p('item portion/dtype');
          if ('kind' in it && !['food', 'drink', 'water'].includes(it.kind)) p('item kind');
          for (const f of ['alcohol', 'exact', 'mine']) if (!bool(it[f])) p('item ' + f);
          if ('est' in it && !(Array.isArray(it.est) && it.est.every(x => typeof x === 'string'))) p('item est');
          for (const f of [...NUTR, 'ml', 'std']) if (f in it && !(typeof it[f] === 'number' && it[f] >= 0)) p('item ' + f);
          if ('mult' in it && !(typeof it.mult === 'number' && it.mult > 0)) p('item mult');
        }
      }
      return out;
    };
    // open, edit and delete every entry shown on every day, through the app's own buttons
    const uiAll = async (page, label) => {
      let problems = 0, opened = 0, water = 0;
      const days = await page.evaluate(() => [...S.days.keys()].sort());
      for (const k of days){
        await page.evaluate(k => { S.date = k; render(); }, k); await settle(page);
        for (let guard = 0; guard < 200; guard++){
          const id = await page.evaluate(() => { const b = document.querySelector('[data-act="open"]'); if (!b) return null; b.setAttribute('data-pick', '1'); return b.dataset.id; });
          if (id == null) break;
          const before = await count(page), mark = `edited ${opened}`;
          try {
            await page.click('[data-pick="1"]', { timeout: 2000 }); await page.waitForSelector('#saveEdit', { timeout: 2000 });
            await page.fill('#ed-caption', mark);
            if (await page.isDisabled('#saveEdit')){ await page.click('#addItem'); await settle(page); }
            await page.click('#saveEdit'); await settle(page);
            const f = await page.evaluate(id => { const f = findEntry(id); return f && { caption: f.e.caption, date: f.date }; }, id);
            if (!f || f.caption !== mark) throw new Error('the edit was not saved');
            if (f.date !== k) await page.evaluate(d => { S.date = d; render(); }, f.date);
            await page.evaluate(id => [...document.querySelectorAll('[data-act="open"]')].find(b => b.dataset.id === id).setAttribute('data-pick', '2'), id);
            await page.click('[data-pick="2"]', { timeout: 2000 }); await page.waitForSelector('#delEntry', { timeout: 2000 });
            await page.click('#delEntry'); await page.click('#delEntry'); await settle(page);
            if (await page.evaluate(id => !!findEntry(id), id)) throw new Error('not deleted');
            if (await count(page) !== before - 1) throw new Error(`delete removed ${before - await count(page)} entries`);
            opened++;
          } catch (e){
            problems++; console.log(`       ${label} ${k} id ${JSON.stringify(id)}: ${String(e.message).split('\n')[0]}`);
            await page.evaluate(() => { document.querySelectorAll('[data-pick]').forEach(b => b.removeAttribute('data-pick')); });
            await page.keyboard.press('Escape').catch(() => {});
            if (problems > 5) break;
            // an entry that can't be opened stays on the day: take it out so the loop goes on
            await page.evaluate(id => { for (const d of S.days.values()) { const i = d.entries.findIndex(e => String(e.id) === id); if (i >= 0){ d.entries.splice(i, 1); break; } } render(); }, id);
          }
          await page.evaluate(k => { S.date = k; render(); }, k); await settle(page);
        }
        for (let guard = 0; guard < 100; guard++){
          const id = await page.evaluate(() => { const b = document.querySelector('#undoWater'); return b ? b.dataset.id : null; });
          if (id == null) break;
          const before = await count(page);
          await page.click('#undoWater'); await settle(page);
          if (await page.evaluate(id => !!findEntry(id), id) || await count(page) !== before - 1){ problems++; console.log(`       ${label} ${k} water id ${JSON.stringify(id)} not removed`); break; }
          water++;
        }
      }
      const left = await count(page);
      ok(!problems && left === 0, `${label}: all ${opened} entries open, save an edit and delete in the app, ${water} water entries remove with Remove last` +
        `${left ? ` (${left} left over)` : ''}`);
    };

    // ------------------------------------------------------------ the reviewer's repro: ids that are an object or true
    try {
      const { ctx, page, errors } = await newPage();
      const odd = { kind: 'fuel-log-backup', version: 1, days: [{ date: key(9), entries: [
        { id: { x: 1 }, t: at(9, '08:00'), type: 'meal', meal: 'breakfast', title: 'Object id', items: [food('Eggs', 140)] },
        { id: true, t: at(9, '12:30'), type: 'meal', meal: 'lunch', title: 'True id', items: [food('Soup', 220)] }] }] };
      const t1 = await restore(page, odd);
      const list = await allEntries(page);
      ok(list.length === 2 && list.every(x => typeof x.e.id === 'string' && x.e.id), `object and true ids become text ids (${t1})`);
      const t2 = await restore(page, odd);
      ok(await count(page) === 2 && /Nothing new/.test(t2), `restoring the same file again adds nothing (${t2})`);
      await uiAll(page, 'odd ids');
      ok(!errors.length, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    } catch (e){ ok(false, 'odd ids: ' + String(e && e.message).split('\n')[0]); }

    // ------------------------------------------------------------ seeded junk backups
    for (const seed of [11, 23, 37, 41]){
      try {
        const { ctx, page, errors } = await newPage();
        const B = backup(seed);
        const t1 = await restore(page, B.file);
        const list = await allEntries(page), n1 = list.length;
        const probs = shapeProblems(list);
        ok(!probs.length, `seed ${seed}: all ${n1} restored entries have the shape the app saves${probs.length ? ': ' + probs.slice(0, 4).join(' | ') : ''}`);
        const lost = B.valid.filter(({ day, e }) => !list.some(x => x.k === key(day) && same(x.e, e)));
        ok(!lost.length, `seed ${seed}: all ${B.valid.length} valid entries come back exactly, on their day${lost.length ? ': ' + JSON.stringify(lost[0].e).slice(0, 200) : ''}`);
        const st = await page.evaluate(() => ({ saved: S.saved, foods: S.foods, sb: S.sbImported }));
        ok(B.saved.every(m => st.saved.some(x => same(x, m))) && Object.entries(B.foods).every(([k, f]) => same(st.foods[k], f)),
          `seed ${seed}: valid one-tap meals and remembered foods come back exactly`);
        ok(st.saved.every(m => typeof m.id === 'string' && m.id && typeof m.title === 'string' && Array.isArray(m.items) && (m.caption == null || typeof m.caption === 'string')
          && (m.exact == null || typeof m.exact === 'boolean')), `seed ${seed}: every one-tap meal has a text id, title, caption and an items list`);
        ok(same(st.sb, ['sb-a', 'sb-b']), `seed ${seed}: only text Supper Board ids are kept`);
        const t2 = await restore(page, B.file);
        ok(await count(page) === n1 && /Nothing new/.test(t2), `seed ${seed}: restoring the same file again adds 0 entries (${t1} / ${t2})`);
        const snap = JSON.stringify(await allEntries(page));
        await page.reload(); await page.waitForSelector('#describe'); await settle(page);
        ok(JSON.stringify(await allEntries(page)) === snap, `seed ${seed}: opening the app again changes nothing`);
        // tap one-tap meals: each makes an entry that opens
        await page.evaluate(k => { S.date = k; render(); }, key(10)); await settle(page);
        const chips = await page.locator('[data-act="addSaved"]').count();
        for (let i = 0; i < chips; i++) await page.locator('[data-act="addSaved"]').nth(i).click();
        await settle(page);
        ok((await count(page)) === n1 + chips, `seed ${seed}: all ${chips} one-tap meals add an entry`);
        await uiAll(page, `seed ${seed}`);
        for (const t of ['stats', 'history', 'settings', 'today']){ await page.click('#tab-' + t); await settle(page); }
        ok(!errors.length && !(await page.evaluate(() => window.__xss)), `seed ${seed}: no script errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
        await ctx.close();
      } catch (e){ ok(false, `seed ${seed}: ` + String(e && e.message).split('\n')[0]); }
    }

    // ------------------------------------------------------------ odd ids already on the phone are repaired when the app opens
    try {
      const { ctx, page, errors } = await newPage();
      const ent = (id, hm, title) => ({ ...(id === OMIT ? {} : { id }), t: at(8, hm), type: 'meal', meal: 'lunch', title, items: [food(title, 300)] });
      const odd = [ent({ x: 1 }, '08:00', 'A'), ent({ x: 1 }, '08:00', 'A'), ent(true, '09:00', 'B'), ent('', '10:00', 'C'), ent(null, '11:00', 'D'), ent([1], '12:00', 'E'),
        ent(OMIT, '13:00', 'F'), ent(7, '14:00', 'G'), ent(false, '15:00', 'H'), ent(0, '16:00', 'I')];
      const good = { ...ent('keep-me', '17:00', 'Kept'), desc: '', src: 'manual', exact: true, reviewed: true };
      await page.evaluate(([k, list]) => { S.days.set(k, { date: k, entries: list }); return saveDay(k); }, [key(8), [...clone(odd), clone(good)]]);
      await page.reload(); await page.waitForSelector('#describe'); await settle(page);
      const list = await allEntries(page);
      ok(list.length === 11 && !shapeProblems(list).length, `on load, every odd id becomes a unique text id and nothing is dropped (${list.map(x => x.e.id).join(', ')})`);
      ok(list.some(x => x.e.id === '7') && list.some(x => x.e.id === '0') && list.some(x => same(x.e, good)), 'number ids become text, a good entry is untouched');
      await page.reload(); await page.waitForSelector('#describe'); await settle(page);
      ok(same(await allEntries(page), list), 'the repair is saved: a second open changes nothing');
      const t = await restore(page, { kind: 'fuel-log-backup', version: 1, days: [{ date: key(8), entries: clone(odd) }] });
      ok(await count(page) === 11, `restoring the backup they came from adds nothing (${t})`);
      await uiAll(page, 'odd ids on the phone');
      ok(!errors.length, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    } catch (e){ ok(false, 'odd ids on load: ' + String(e && e.message).split('\n')[0]); }

    // ------------------------------------------------------------ #6 one-tap meals over the limit are reported
    try {
      const { ctx, page, errors } = await newPage();
      const many = Array.from({ length: 70 }, (_, i) => ({ id: `m${i}`, title: `Meal ${i}`, type: 'meal', desc: '', exact: false, items: [food(`F${i}`, 100 + i)] }));
      const t1 = await restore(page, { kind: 'fuel-log-backup', version: 1, days: [], saved: many });
      ok(/60 one-tap meals/.test(t1) && /10 one-tap meals not added \(limit 60\)/.test(t1), `70 one-tap meals: 60 added, the 10 left out are named (${t1})`);
      ok(await page.evaluate(() => S.saved.length) === 60, '60 one-tap meals kept');
      const t2 = await restore(page, { kind: 'fuel-log-backup', version: 1, days: [], saved: many });
      ok(/10 one-tap meals not added \(limit 60\)/.test(t2), `restoring again says the 10 are still not added (${t2})`);
      const t3 = await restore(page, { kind: 'fuel-log-backup', version: 1, days: [], saved: many.slice(0, 60) });
      ok(!/not added/.test(t3), `a backup with nothing over the limit says nothing about it (${t3})`);
      ok(!errors.length, 'no script errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    } catch (e){ ok(false, 'one-tap limit: ' + String(e && e.message).split('\n')[0]); }
  } catch (e){ ok(false, String(e && e.stack)); }
  finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll restore property checks passed');
  process.exit(failed ? 1 : 0);
})();
