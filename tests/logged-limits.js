// Limits on what an item logs (its numbers × its size): the editor's size chips and Other box, Save, typed numbers, label servings,
// One tap, Recent, Repeat and copies all refuse over a max and ask once over a warn level; the Other box takes ⅛ to 1,000; entries
// saved over a limit restore and load lowered to log the limit, then save unchanged. Property: everything the screens can save stays under every max and
// round-trips through backup → restore and reload deep-equal. A "Use N cal" estimate for a typed drink is marked estimated, not exact.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/logged-limits.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { hook } = require('./_hook');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 15100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
const dy = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - 1), YDAY = `${dy.getFullYear()}-${pad(dy.getMonth() + 1)}-${pad(dy.getDate())}`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const ITEM_MAX = { kcal: 150000, protein: 50000, carbs: 50000, fat: 50000, fiber: 5000, sugar: 50000, sodium: 200000, caffeine: 20000, ml: 50000, std: 500 };
const NUTR = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine'];
const canon = v => Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : v;
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const effOf = it => { const m = +it.mult > 0 ? +it.mult : 1, o = {}; for (const k of [...NUTR, 'ml', 'std']) o[k] = Math.max(0, +it[k] || 0) * m; return o; };
const overMax = it => { const x = effOf(it); return Object.keys(ITEM_MAX).filter(k => x[k] > ITEM_MAX[k]); };
// mulberry32
function rng(seed){
  let s = seed >>> 0;
  const r = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { r, int: n => Math.floor(r() * n), pick: a => a[Math.floor(r() * a.length)] };
}
const food = (name, kcal, extra) => ({ name, portion: '1 cup', kind: 'food', ml: 0, kcal, protein: 20, carbs: 10, fat: 5, mult: 1, ...extra });
const entry = (id, title, items, extra) => ({ id, t: Date.now() - 3600000, type: 'meal', meal: 'lunch', title, desc: '', src: 'manual', exact: true, reviewed: true, items, ...extra });

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const hooked = hook('Object.assign(window, { S, render, restoreText, backupObject, openSheet, normItem, saveSettings, eff, ' +
      'LIM: LIMITS, OL: typeof overLogged === "undefined" ? null : overLogged });\n');
    const errors = [];
    const open = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      return { ctx, pg };
    };
    const sheetOpen = pg => pg.isVisible('#sheet-panel');
    const txt = async (pg, sel) => (await pg.$(sel)) ? (await pg.textContent(sel)).trim() : '';
    const toastText = pg => pg.evaluate(() => { const t = document.querySelector('#toast'); return t && !t.hidden ? t.textContent.trim() : ''; });
    const closeSheet = async pg => { if (await sheetOpen(pg)){ await pg.click('#sh-close'); await pg.waitForTimeout(150); } };
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const backup = (entries, extra) => JSON.stringify({ kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries }], ...extra });
    const restore = async (pg, b) => { await pg.evaluate(t => restoreText(t), b); await pg.waitForTimeout(400); };
    const entries = pg => pg.evaluate(() => [...S.days.values()].flatMap(d => d.entries.map(e => JSON.parse(JSON.stringify({ ...e, day: d.date })))));
    const other = async (pg, i, v) => {
      if (!(await pg.$(`#mo-${i}`))) await pg.click(`#m-${i}-o`);
      await pg.waitForSelector(`#mo-${i}`); await pg.fill(`#mo-${i}`, v); await pg.click(`#mo-use-${i}`); await pg.waitForTimeout(100);
      return txt(pg, `#mo-err-${i}`);
    };

    await section('#1 One tap cottage cheese: Other 1000 is refused, and Save never logs 220,000 cal', async () => {
      const { ctx, pg } = await open();
      await pg.click('#addStd'); await pg.waitForSelector('#sv-stdcottage'); await pg.click('#sv-stdcottage'); await pg.waitForTimeout(300);
      const e0 = (await entries(pg)).find(e => /Cottage/.test(e.title));
      ok(e0 && e0.items[0].kcal === 220, 'One tap logs cottage cheese at 220 cal');
      await pg.click(`#e-${e0.id}`); await pg.waitForSelector('#saveEdit');
      const err = await other(pg, 0, '1000');
      ok(/220,000 cal/.test(err) && /150,000 cal/.test(err), 'Other 1000 is refused with the amount it would log: ' + err);
      await pg.click('#saveEdit'); await pg.waitForTimeout(200); await closeSheet(pg);
      const e1 = (await entries(pg)).find(e => e.id === e0.id);
      ok(e1 && effOf(e1.items[0]).kcal === 220, 'the entry still logs 220 cal: ' + (e1 && effOf(e1.items[0]).kcal));
      // the size set straight on the draft (as any path could) is still refused on Save
      await pg.click(`#e-${e0.id}`); await pg.waitForSelector('#saveEdit');
      await pg.evaluate(() => { S.sheet.draft.items[0].mult = 1000; });
      await pg.click('#saveEdit'); await pg.waitForTimeout(150);
      const big = await txt(pg, '#ed-big');
      ok(await sheetOpen(pg) && /150,000 cal/.test(big), 'Save refuses a size that logs over the max: ' + big);
      await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      ok(await sheetOpen(pg), 'a second Save is refused too');
      await closeSheet(pg);
      ok(effOf((await entries(pg)).find(e => e.id === e0.id).items[0]).kcal === 220, 'nothing over the max was stored');
      await ctx.close();
    });

    await section('#1 a "15" typed for "1.5" asks once; a size-only change counts as an edit', async () => {
      const { ctx, pg } = await open();
      await restore(pg, backup([entry('ck', 'Cottage cheese', [food('Cottage cheese', 220)])]));
      await pg.click('#e-ck'); await pg.waitForSelector('#saveEdit');
      ok(!(await other(pg, 0, '15')), 'the Other box takes 15');
      await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      const ask = await txt(pg, '#ed-big');
      ok(await sheetOpen(pg) && /That's a lot — 15 × Cottage cheese \(3,300 cal\)\? Tap Save again to keep it\./.test(ask), 'Save asks first: ' + ask);
      ok((await entries(pg)).find(e => e.id === 'ck').items[0].mult === 1, 'nothing changed yet');
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await entries(pg)).find(e => e.id === 'ck').items[0].mult === 15, 'a second Save keeps 15×');
      // a size that logs over the calorie warn level (30 × 220 = 6,600 cal) asks about the calories
      await pg.click('#e-ck'); await pg.waitForSelector('#saveEdit');
      await other(pg, 0, '30'); await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      ok(/That's a lot — 6,600 cal\?/.test(await txt(pg, '#ed-big')), 'over the calorie warn level it asks about the calories: ' + await txt(pg, '#ed-big'));
      await closeSheet(pg);
      // a new entry from the editor asks too
      await restore(pg, backup([entry('ck2', 'Rice', [food('Rice', 200)])]));
      await pg.click('#e-ck2'); await pg.waitForSelector('#saveEdit');
      await pg.click('#m-0-5'); await pg.waitForTimeout(100);
      ok(!(await txt(pg, '#ed-big')), 'the 2× chip is fine for a 200 cal item');
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await entries(pg)).find(e => e.id === 'ck2').items[0].mult === 2, '2× saves in one tap');
      await ctx.close();
    });

    await section('#1 the Other box takes ⅛ up to 1,000×, and refuses below ⅛', async () => {
      const { ctx, pg } = await open();
      await restore(pg, backup([entry('sm', 'Almonds', [food('Almonds', 160)])]));
      await pg.click('#e-sm'); await pg.waitForSelector('#saveEdit');
      for (const v of ['0.01', '0.1', '1/10']){
        const err = await other(pg, 0, v);
        ok(/At least ⅛ of the item/.test(err), `Other ${v} is refused: ${err}`);
      }
      ok(/above 0/.test(await other(pg, 0, '0')), 'Other 0 is refused');
      ok(!(await other(pg, 0, '1/8')), 'Other 1/8 is taken');
      ok((await txt(pg, '#m-0-o')) === '⅛', 'the chip reads ⅛: ' + await txt(pg, '#m-0-o'));
      ok(/^1 cup × ⅛ ·/.test(await txt(pg, '#is-0')), 'the sub-line reads "1 cup × ⅛": ' + await txt(pg, '#is-0'));
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok((await entries(pg)).find(e => e.id === 'sm').items[0].mult === 0.125, '⅛ saves');
      // the biggest size: a 100 cal item at 1,000× logs 100,000 cal, asked once
      await restore(pg, backup([entry('tiny', 'Mint', [food('Mint', 100, { protein: 0, carbs: 0, fat: 0 })])]));
      await pg.click('#e-tiny'); await pg.waitForSelector('#saveEdit');
      ok(!(await other(pg, 0, '1000')), 'Other 1000 is taken for a 100 cal item');
      ok(/1,001×|1000|1,000/.test(await other(pg, 0, '1001')), 'Other 1001 is refused: ' + await txt(pg, '#mo-err-0'));
      await closeSheet(pg);
      await ctx.close();
    });

    await section('#1 the size chips refuse a size that logs over the max', async () => {
      const { ctx, pg } = await open();
      await restore(pg, backup([entry('hv', 'Feast', [food('Feast', 100000)])]));
      await pg.click('#e-hv'); await pg.waitForSelector('#saveEdit');
      await pg.click('#m-0-5'); await pg.waitForTimeout(100);
      const msg = await txt(pg, '#ed-big');
      ok(/2 × Feast/.test(msg) && /200,000 cal/.test(msg), 'the 2× chip is refused: ' + msg);
      ok(await pg.evaluate(() => S.sheet.draft.items[0].mult) === 1, 'the size stays 1×');
      await pg.click('#m-0-4'); await pg.waitForTimeout(100);
      await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      ok(/150,000 cal/.test(await txt(pg, '#ed-big')) && await sheetOpen(pg), '1½× (150,000 cal) asks once: ' + await txt(pg, '#ed-big'));
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok((await entries(pg)).find(e => e.id === 'hv').items[0].mult === 1.5, 'then saves');
      await ctx.close();
    });

    await section('entries over a max restore and load capped at it and then save unchanged, and are never copied over a max', async () => {
      const { ctx, pg } = await open();
      const over = [entry('o1', 'Old cottage', [food('Cottage cheese', 220, { mult: 1000 })]),
        entry('o2', 'Old feast', [food('Feast', 150000, { mult: 3 }), food('Salad', 50)], { exact: false, src: 'photo' })];
      const saved = [{ id: 'svbig', title: 'Big pot', type: 'meal', desc: '', exact: false, items: [food('Pot', 150000, { mult: 2 })] },
        { id: 'svwarn', title: 'Party tray', type: 'meal', desc: '', exact: false, items: [food('Tray', 6000)] }];
      await restore(pg, backup(over, { saved }));
      const a = await entries(pg), o1 = a.find(x => x.id === 'o1'), o2 = a.find(x => x.id === 'o2'), logs = it => it.kcal * it.mult;
      ok(o1 && o1.items[0].kcal === 220 && logs(o1.items[0]) <= 150000 && logs(o1.items[0]) > 149999.99 && same({ ...o1.items[0], mult: 1000 }, over[0].items[0]),
        `restore lowers 1,000 × 220 cal to the size that logs 150,000 cal (${o1 && o1.items[0].mult} ×), nothing else changed`);
      ok(o2 && same(o2.items[0], { ...over[1].items[0], mult: 1 }) && same(o2.items[1], over[1].items[1]), 'restore lowers 3 × 150,000 cal to 1×; the salad is untouched');
      const sv = await pg.evaluate(() => S.saved.map(m => ({ id: m.id, items: m.items })));
      ok(same(sv.find(m => m.id === 'svbig').items, [{ ...saved[0].items[0], mult: 1 }]) && same(sv.find(m => m.id === 'svwarn').items, saved[1].items),
        'restore lowers a one-tap meal over the max to 1×, and keeps one at the warn level exactly');
      await pg.reload(); await pg.waitForSelector('#describe'); await pg.waitForTimeout(300);
      const b = await entries(pg);
      ok(['o1', 'o2'].every(id => same(b.find(x => x.id === id), a.find(x => x.id === id))), 'a reload changes nothing more');
      // a title-only edit saves, items untouched
      await pg.click('#e-o2'); await pg.waitForSelector('#saveEdit'); await pg.fill('#ed-title', 'Old feast, renamed');
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      const c = (await entries(pg)).find(e => e.id === 'o2');
      ok(!(await sheetOpen(pg)) && c.title === 'Old feast, renamed' && same(c.items, o2.items), 'a title-only edit saves and leaves the items as they were');
      // changing the other item still saves; changing the over-max one is refused
      await pg.click('#e-o2'); await pg.waitForSelector('#saveEdit'); await pg.click('#m-1-5'); await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await entries(pg)).find(e => e.id === 'o2').items[1].mult === 2, "resizing the other item saves");
      await pg.click('#e-o2'); await pg.waitForSelector('#saveEdit'); await pg.click('#m-0-2'); await pg.waitForTimeout(100);
      await pg.click('#saveEdit'); await pg.waitForTimeout(200);
      ok(/That's a lot — 75,000 cal\?/.test(await txt(pg, '#ed-big')), '½ of the over-max item (75,000 cal) asks once: ' + await txt(pg, '#ed-big'));
      await pg.click('#saveEdit'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await entries(pg)).find(e => e.id === 'o2').items[0].mult === 0.5, 'then saves');
      // restore and load cap every item, so items over the max are set in memory to check the guards on copies
      await pg.evaluate(() => {
        S.saved.find(m => m.id === 'svbig').items[0].mult = 2;
        for (const d of S.days.values()) for (const e of d.entries) if (e.id === 'o1') e.items[0].mult = 1000;
        S.tab = 'today'; render();
      });
      // One tap and Recent never log a copy over the max
      const n0 = (await entries(pg)).length;
      await pg.click('#sv-svbig'); await pg.waitForTimeout(200);
      ok((await entries(pg)).length === n0 && /Not added\. 2 × Pot/.test(await toastText(pg)), 'One tap over the max is refused: ' + await toastText(pg));
      await pg.click('#sv-svwarn'); await pg.waitForTimeout(200);
      ok((await entries(pg)).length === n0 && /That's a lot — 6,000 cal\? Tap it again to log it\./.test(await toastText(pg)), 'One tap over the warn level asks: ' +
        await toastText(pg));
      await pg.click('#sv-svwarn'); await pg.waitForTimeout(300);
      ok((await entries(pg)).length === n0 + 1, 'a second tap logs it');
      const rc = await pg.$('#rc-o1');
      ok(rc, 'the old entry is in Recent');
      if (rc){ await rc.click(); await pg.waitForTimeout(200); ok((await entries(pg)).length === n0 + 1, 'Recent over the max is refused: ' + await toastText(pg)); }
      await pg.click('#e-o1'); await pg.waitForSelector('#saveEdit');
      const cp = await pg.$('#copyToday') || await pg.$('#copyAgain');
      ok(cp, 'the entry offers a copy');
      if (cp){ await cp.click(); await pg.waitForTimeout(200); ok((await entries(pg)).length === n0 + 1, 'a copy over the max is refused: ' + await toastText(pg)); }
      await closeSheet(pg);
      ok(same((await entries(pg)).find(e => e.id === 'o1').items, over[0].items), 'the old entry is still exactly as it was');
      await ctx.close();
    });

    await section('Repeat yesterday and the label servings get the same check', async () => {
      const { ctx, pg } = await open();
      const y = { kind: 'fuel-log-backup', version: 1, days: [{ date: YDAY, entries: [{ ...entry('yb', 'Big lunch', [food('Big lunch', 3000, { mult: 2 })]), t: Date.now() - 86400000 }] }] };
      await restore(pg, JSON.stringify(y));
      const rp = await pg.$('#repeat-lunch');
      if (rp){
        const n0 = (await entries(pg)).length;
        await rp.click(); await pg.waitForTimeout(200);
        ok((await entries(pg)).length === n0 && /6,000 cal/.test(await toastText(pg)), 'Repeat over the warn level asks first: ' + await toastText(pg));
        await pg.click('#repeat-lunch'); await pg.waitForTimeout(300);
        ok((await entries(pg)).length === n0 + 1, 'a second tap repeats it');
      } else ok(true, 'no Repeat chip at this time of day (lunch already logged)');
      const label = kcal => pg.evaluate(([d, k]) => openSheet({ kind: 'label', date: d, t: Date.now() - 30000, name: 'Bar', serving: '1 bar', perContainer: 0, note: '',
        item: { name: 'Bar', portion: '1 bar', kind: 'food', ml: 0, kcal: k, protein: 5, carbs: 20, fat: 5, mult: 1, exact: true }, servings: 1, custom: '', meal: 'snack',
        caption: '' }), [TODAY, kcal]);
      await label(2000); await pg.waitForSelector('#lb-custom'); await pg.fill('#lb-custom', '100'); await pg.click('#saveLabel'); await pg.waitForTimeout(150);
      const e1 = await txt(pg, '#sheet-panel .err');
      ok(await sheetOpen(pg) && /200,000 cal/.test(e1), '100 servings of a 2,000 cal bar is refused: ' + e1);
      await pg.click('#saveLabel'); await pg.waitForTimeout(150);
      ok(await sheetOpen(pg), 'and stays refused on a second tap');
      await closeSheet(pg);
      await label(100); await pg.waitForSelector('#lb-custom'); await pg.fill('#lb-custom', '15'); await pg.click('#saveLabel'); await pg.waitForTimeout(150);
      ok(await sheetOpen(pg) && /That's a lot — 15 servings\?/.test(await txt(pg, '#sheet-panel .err')), '15 servings asks once: ' + await txt(pg, '#sheet-panel .err'));
      await pg.click('#saveLabel'); await pg.waitForTimeout(300);
      ok(!(await sheetOpen(pg)) && (await entries(pg)).some(e => e.title === 'Bar' && e.items[0].mult === 15), 'a second tap logs 15 servings');
      await ctx.close();
    });

    await section('#3 "Use N cal" for a typed drink is marked estimated, not exact', async () => {
      const { ctx, pg } = await open();
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      await pg.fill('#mn-name', 'Beer'); await pg.check('#mn-drink'); await pg.waitForSelector('#mn-amt'); await pg.fill('#mn-amt', '12 oz');
      await pg.check('#mn-alc'); await pg.waitForSelector('#mn-abv'); await pg.fill('#mn-abv', '5');
      await pg.click('#mn-add'); await pg.waitForSelector('#mn-use');
      const use = await txt(pg, '#mn-use');
      await pg.click('#mn-use'); await pg.waitForTimeout(300);
      const e = (await entries(pg)).find(x => x.title === 'Beer');
      ok(e && e.exact === false, `${use}: the entry isn't exact (${e && e.exact})`);
      ok(e && same(e.items[0].est, ['kcal', 'carbs']) && e.items[0].kcal > 100 && e.items[0].carbs > 0, 'its item marks calories and carbs estimated: ' + JSON.stringify(e && e.items[0].est));
      const row = await txt(pg, `#e-${e.id}`);
      ok(/estimate/.test(row) && !/exact/.test(row), 'the row shows "estimate": ' + row);
      await pg.click(`#e-${e.id}`); await pg.waitForSelector('#saveEdit');
      ok(/^Estimated: calories, carbs\.$/.test(await txt(pg, '#ie-0')), 'the editor says what was estimated: ' + await txt(pg, '#ie-0'));
      await closeSheet(pg);
      // typed numbers without Use stay exact
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      await pg.fill('#mn-name', 'Toast'); await pg.fill('#mn-kcal', '80'); await pg.click('#mn-add'); await pg.waitForTimeout(300);
      const t = (await entries(pg)).find(x => x.title === 'Toast');
      ok(t && t.exact === true && !('est' in t.items[0]), 'typed numbers stay exact with no estimated fields');
      await ctx.close();
    });

    await section('property: everything the screens save stays under every max and round-trips through backup → restore and reload', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(() => { S.settings.extras = true; S.settings.caffeine = true; saveSettings(); render(); });
      const G = rng(8008);
      // seeded edits through the item editor: 1× numbers up to each box's max, a size from the chips or the Other box, Save tapped until it
      // logs or is refused
      const seed = [];
      for (let i = 0; i < 10; i++) seed.push(entry('p' + i, 'Prop ' + i, [food('Prop ' + i, 100 + G.int(400), { fiber: 2, sugar: 3, sodium: 100, caffeine: 0 })]));
      await restore(pg, backup(seed));
      const big = k => G.pick([1, 10, 500, 5000, ITEM_MAX[k] / 1000, ITEM_MAX[k] / 10, ITEM_MAX[k] / 2, ITEM_MAX[k]]);
      for (let i = 0; i < 10; i++){
        await pg.click(`#e-p${i}`); await pg.waitForSelector('#saveEdit'); await pg.click('#ed-0'); await pg.waitForSelector('#f-0-kcal');
        for (const k of ['kcal', 'protein', 'sodium']) await pg.fill(`#f-0-${k}`, String(G.r() < 0.5 ? big(k) : 1 + G.int(300)));
        if (G.r() < 0.5) await pg.click(`#m-0-${G.int(6)}`);
        else await other(pg, 0, G.pick(['⅛', '3', '7.5', '15', '40', '250', '1000', '1/8', '2 1/2']));
        for (let t = 0; t < 3 && await sheetOpen(pg); t++){ await pg.click('#saveEdit'); await pg.waitForTimeout(150); }
        await closeSheet(pg);
      }
      // the other screens, at their biggest
      await pg.evaluate(() => openSheet({ kind: 'label', date: S.date, t: Date.now() - 30000, name: 'Max bar', serving: '1 bar', perContainer: 0, note: '',
        item: { name: 'Max bar', portion: '1 bar', kind: 'food', ml: 0, kcal: 1500, protein: 500, carbs: 500, fat: 500, mult: 1, exact: true }, servings: 1, custom: '',
        meal: 'snack', caption: '' }));
      await pg.waitForSelector('#lb-custom'); await pg.fill('#lb-custom', '100');
      for (let t = 0; t < 3 && await sheetOpen(pg); t++){ await pg.click('#saveLabel'); await pg.waitForTimeout(150); }
      await closeSheet(pg);
      const A = await pg.evaluate(() => ({ b: JSON.stringify(backupObject(false)), days: [...S.days.values()].flatMap(d => d.entries),
        normed: [...S.days.values()].flatMap(d => d.entries).map(e => e.items.map(normItem)) }));
      const mine = A.days.filter(e => /^Prop|Max bar/.test(e.title));
      ok(mine.length === 11, `${mine.length} entries the screens saved`);
      const bad = mine.filter(e => e.items.some(it => overMax(it).length)).map(e => e.title + ' ' + JSON.stringify(effOf(e.items[0])));
      ok(!bad.length, 'none logs over any max' + (bad.length ? ': ' + bad.join('; ') : ''));
      ok(mine.some(e => e.items[0].mult >= 10), 'some saved sizes are 10× or more (the warn step lets them through on a second tap)');
      ok(A.days.every((e, i) => same(e.items, A.normed[i])), "every saved item passes restore's check unchanged");
      await pg.reload(); await pg.waitForSelector('#describe'); await pg.waitForTimeout(300);
      ok(same(await pg.evaluate(() => [...S.days.values()].flatMap(d => d.entries)), A.days), 'a reload changes nothing');
      const B = await open();
      await restore(B.pg, A.b);
      const R = await B.pg.evaluate(() => [...S.days.values()].flatMap(d => d.entries));
      const byId = Object.fromEntries(R.map(e => [e.id, e]));
      const diff = A.days.filter(e => !same(e, byId[e.id])).map(e => e.title);
      ok(R.length === A.days.length && !diff.length, 'every entry restores deep-equal' + (diff.length ? ': changed ' + diff.join(', ') : ''));
      await B.ctx.close();
      // the gate itself, over many seeded items: whatever it lets through is under every max and unchanged by restore's check
      const res = await pg.evaluate(seedN => {
        let s = seedN >>> 0; const r = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        const keys = ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'sodium', 'caffeine', 'ml', 'std'], out = { n: 0, passed: 0, over: [], changed: [] };
        for (let i = 0; i < 4000; i++){
          const it = { name: 'x' + i, portion: '', kind: r() < 0.3 ? 'drink' : 'food', mult: r() < 0.3 ? [0.125, 0.25, 1 / 3, 0.5, 1, 1.5, 2][Math.floor(r() * 7)] :
            Math.max(0.125, Math.round(Math.exp(r() * Math.log(1000)) * 1000) / 1000) };
          for (const k of keys) it[k] = Math.round(r() * r() * r() * LIM.item[k].max * 10) / 10;
          out.n++;
          const o = OL(it); if (o && o.max) continue;
          out.passed++;
          const x = eff(it);
          if (keys.some(k => x[k] > LIM.item[k].max)) out.over.push(JSON.stringify(it));
          if (JSON.stringify(normItem(it)) !== JSON.stringify(it)) out.changed.push(JSON.stringify(it));
        }
        return out;
      }, 4242);
      ok(res.passed > 500 && res.passed < res.n, `the check lets ${res.passed} of ${res.n} seeded items through`);
      ok(!res.over.length, 'none it lets through logs over a max' + (res.over.length ? ': ' + res.over[0] : ''));
      ok(!res.changed.length, "none it lets through is changed by restore's check" + (res.changed.length ? ': ' + res.changed[0] : ''));
      await ctx.close();
    });

    ok(!errors.length, 'no script errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  } catch (e){
    failed++; console.log('  FAIL (exception) ' + String(e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
