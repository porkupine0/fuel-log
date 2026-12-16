// Injection tests: a payload in every string field of a restored entry, item, one-tap meal and remembered food (and in Claude's replies)
// must never run or add markup, in any view or sheet, and nothing may break. Claude is mocked.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/xss.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 12200 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const pad = n => String(n).padStart(2, '0');
const key = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const d0 = new Date(), TODAY = key(d0);
const at = n => new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - n, 9).getTime();
// closes any quote, attribute, textarea or title, then tries both an element handler and an svg handler
const P = `</textarea></title>"'><img src=x class=pwn onerror="window.__x=(window.__x||0)+1"><svg class=pwn onload="window.__x=(window.__x||0)+1">`;
const pi = n => P + n; // distinct payloads, so ids stay unique

const item = n => ({ name: pi('name' + n), portion: pi('portion' + n), kind: 'food', dtype: pi('dtype'), kcal: 120, protein: 3, carbs: 10, fat: 4,
  note: pi('inote'), mine: pi('mine'), extra: pi('extra') });
const evilItem = n => ({ ...item(n), kind: pi('kind'), mult: pi('mult'), kcal: pi('kcal'), ml: pi('ml'), std: pi('std'), caffeine: pi('caf') });
const entry = (n, day) => ({ id: pi('id' + n), t: at(day), type: 'meal', meal: 'lunch', title: pi('title' + n), desc: pi('desc'), caption: pi('caption'),
  note: pi('note'), confidence: pi('conf'), src: pi('src'), error: pi('error'), exact: false, reviewed: true, extra: pi('extra'),
  items: [item(n), evilItem(n)] });
const drink = n => ({ id: pi('dr' + n), t: at(0) + 3600e3, type: 'drink', title: pi('drink' + n), src: 'manual', exact: true,
  items: [{ name: pi('beer'), portion: pi('12 oz'), kind: 'drink', dtype: pi('dt'), alcohol: true, ml: 355, std: 1, kcal: 150, caffeine: 0 }] });
const saved = n => ({ id: pi('sv' + n), from: pi('from'), title: pi('saved' + n), type: 'meal', desc: pi('sdesc'), exact: false, extra: pi('x'),
  items: [item('s' + n), evilItem('s' + n)] });
const BACKUP = {
  kind: 'fuel-log-backup', version: 1, exported: P, settingsSaved: true,
  settings: { unit: P, bedtime: P, kcal: P, [P]: P, remind: { meals: { lunch: P }, [P]: P }, helper: { age: P, sex: P, activity: P }, train: { on: true, days: [P, 1] } },
  saved: [saved(1), saved(2)],
  foods: { [P]: { name: P, portion: P, kind: P, kcal: P, protein: 5, updated: 1 }, ['name1']: { name: pi('food'), portion: '1 cup', kcal: 10 } },
  sbImported: [P],
  days: [{ date: TODAY, entries: [entry(1, 0), drink(1)], train: true }, { date: key(new Date(at(1))), entries: [entry(2, 1)] }, { date: P, entries: [entry(3, 2)] }]
};
const MEAL_REPLY = { title: pi('ctitle'), description: pi('cdesc'), confidence: pi('cconf'), note: pi('cnote'), items: [{ name: pi('cname'), portion: pi('cportion'),
  kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 200, protein: 5, carbs: 20, fat: 8, fiber: 1, sugar: 2, sodium_mg: 100 }] };
const ADVICE_REPLY = { ...MEAL_REPLY, verdict: pi('verdict'), headline: pi('headline'), advice: pi('advice'), suggested_multiplier: 1, suggested_portion: pi('sp') };

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++){ try { if ((await fetch(URL0)).ok) break; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), end = src.lastIndexOf('})();');
    const hooked = src.slice(0, end) + 'Object.assign(window, { S, render, renderSheet, restoreText, saveKV, saveDay });\n' + src.slice(end);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e).split('\n')[0]));
    page.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
    let reply = MEAL_REPLY;
    await page.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    await page.route('https://api.anthropic.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1',
      type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }],
      usage: { input_tokens: 1, output_tokens: 1 } }) }));
    await page.goto(URL0); await page.waitForSelector('#describe');
    const settle = () => page.waitForTimeout(250);
    const clean = async label => {
      const r = await page.evaluate(() => { const o = { x: window.__x, pwn: document.querySelectorAll('.pwn, img[src="x"]').length,
        where: [...document.querySelectorAll('.pwn, img[src="x"]')].map(e => (e.parentElement || e).className).slice(0, 3).join(',') }; delete window.__x; return o; });
      ok(r.x === undefined && r.pwn === 0, `${label}: nothing injected or run${r.x || r.pwn ? ` (ran ${r.x || 0}, elements ${r.pwn} in ${r.where})` : ''}`);
    };
    const click = async (sel, label) => {
      try { await page.click(sel, { timeout: 3000 }); await settle(); return true; } catch (e){ ok(false, `${label}: could not tap ${sel}`); return false; }
    };
    const closeSheet = async () => { if (await page.locator('#sh-close').count()){ await page.click('#sh-close'); await settle(); } };

    // ---------------------------------------------------- the original check: confidence 
    {
      const bk = { kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries: [{ id: 'xc', t: Date.now(), type: 'meal', meal: 'dinner',
        title: 'Soup', note: 'n', exact: false, confidence: P, items: [{ name: 'soup', kind: 'food', kcal: 100 }] }] }] };
      await page.evaluate(t => restoreText(t), JSON.stringify(bk)); await settle();
      const stored = await page.evaluate(() => { for (const d of S.days.values()) for (const e of d.entries) if (e.id === 'xc') return e.confidence; });
      ok(stored === 'medium', 'restore replaces an unknown confidence with medium');
      await page.evaluate(v => { for (const d of S.days.values()) for (const e of d.entries) if (e.id === 'xc') e.confidence = v; }, P);
      await click('#e-xc', 'confidence'); await clean('entry sheet with a bad confidence'); await closeSheet();
    }

    // ---------------------------------------------------- every field, restored
    await page.evaluate(t => restoreText(t), JSON.stringify(BACKUP)); await settle();
    ok(await page.evaluate(() => [...S.days.values()].reduce((n, d) => n + d.entries.length, 0)) >= 5, 'the payload backup restored');
    await clean('Today after restore');
    const visitAll = async phase => {
      await page.evaluate(() => { S.tab = 'today'; render(); }); await settle();
      await clean(`${phase}: Today`);
      // every entry on today and the editor for each item
      const ids = await page.evaluate(() => [...document.querySelectorAll('.entry[data-id]')].map(b => b.id));
      ok(ids.length >= 2, `${phase}: entries listed on Today (${ids.length})`);
      for (const id of ids){
        await page.evaluate(i => document.getElementById(i).click(), id); await settle();
        const n = await page.locator('[data-act="editItem"]').count();
        for (let i = 0; i < n; i++){ await page.click(`#ed-${i}`); await settle(); await page.click(`#ed-${i}`); await settle(); }
        await clean(`${phase}: entry sheet ${ids.indexOf(id) + 1} and its item editors`); await closeSheet();
      }
      // one-tap meals and recent foods: tapping one adds an entry
      for (const sel of ['.chip[data-act="addSaved"]', '.chip[data-act="addRecent"]']){
        if (await page.locator(sel).count()){ await page.locator(sel).first().click(); await settle(); await clean(`${phase}: tap ${sel}`); }
        else ok(false, `${phase}: ${sel} shown`);
      }
      for (const [btn, label] of [['#drinksBtn', 'drinks sheet'], ['#describe', 'describe sheet'], ['#coachBtn', 'coach sheet'], ['#w-other', 'water sheet']]){
        if (await click(btn, label)){ await clean(`${phase}: ${label}`); await closeSheet(); }
      }
      for (const m of ['day', 'week', 'month']){ await page.click('#tab-stats'); await settle(); await click(`#sm-${m}`, 'stats'); await clean(`${phase}: Stats ${m}`); }
      await page.click('#tab-history'); await settle(); await clean(`${phase}: History`);
      const day = page.locator('[data-act="openDay"]').first();
      if (await day.count()){ await day.click(); await settle(); await clean(`${phase}: a History day`); await page.click('#tab-history'); await settle(); }
      if (await page.locator('#q').count()){
        await page.fill('#q', 'pwn'); await settle(); await page.fill('#q', 'onerror'); await settle(); await clean(`${phase}: History search`);
        const hit = page.locator('[data-act="openFound"]').first();
        if (await hit.count()){ await hit.click(); await settle(); await clean(`${phase}: a search hit`); await closeSheet(); }
      }
      await page.click('#tab-settings'); await settle(); await clean(`${phase}: Settings`);
      ok(await page.locator('[data-act="dropSaved"]').count() >= 2 && await page.locator('[data-act="dropFood"]').count() >= 1,
        `${phase}: Settings lists the one-tap meals and remembered foods`);
      await page.click('#tab-today'); await settle();
    };
    await visitAll('restored');

    // ---------------------------------------------------- the same, with raw values that restore would have fixed (data from some other path)
    await page.evaluate(p => {
      for (const d of S.days.values()) for (const e of d.entries){
        Object.assign(e, { type: e.type === 'drink' ? 'drink' : 'meal', meal: p, confidence: p, src: p });
        for (const it of e.items) Object.assign(it, { kind: it.kind === 'drink' ? 'drink' : p, mult: p, dtype: p, portion: p });
      }
      for (const m of S.saved){ m.type = p; for (const it of m.items) Object.assign(it, { kind: p, mult: p }); }
      for (const f of Object.values(S.foods)) Object.assign(f, { kind: p, portion: p, kcal: p });
      S.settings.unit = p;
    }, P);
    await visitAll('raw');
    await page.evaluate(() => { S.settings.unit = 'oz'; render(); }); await settle();

    // ---------------------------------------------------- Claude's replies: describe, then "Should I eat this?"
    await page.evaluate(() => { S.apiKey = 'sk-ant-test'; render(); }); await settle();
    reply = MEAL_REPLY;
    if (await click('#describe', 'describe')){
      await page.fill('#ds-text', 'a sandwich'); await click('#ds-read', 'read'); await page.waitForTimeout(800);
      await clean('describe reply in the editor');
      const n = await page.locator('[data-act="editItem"]').count();
      for (let i = 0; i < n; i++){ await page.click(`#ed-${i}`); await settle(); }
      await clean('describe reply, item editor open'); await closeSheet();
    }
    reply = ADVICE_REPLY;
    if (await click('#coachBtn', 'coach')){
      await page.fill('#co-text', 'a donut'); await click('#coachGo', 'check'); await page.waitForTimeout(800);
      ok(await page.locator('#coachVerdict').count() === 1, 'coach verdict shown');
      const vc = await page.evaluate(() => document.getElementById('coachVerdict').className);
      ok(['verdict yes', 'verdict adjust', 'verdict no'].includes(vc), `an unknown verdict becomes a known class (got ${vc})`);
      await clean('coach reply'); await closeSheet();
    }
    ok(!errors.length, `no script errors or dialogs${errors.length ? ': ' + [...new Set(errors)].slice(0, 5).join(' | ') : ''}`);
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
