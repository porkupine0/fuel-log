// Targets, Supper Board queue, wording: the target helper counts workouts once and never changes saved targets by itself, the Today banner's
// "Not now" keeps queued Supper Board meals, "2% milk" is a full portion but "50% of the pizza" is half, "1 / 2" amounts, one first-run card, one cost line.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/targets.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 12000 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
const sb = (id, name) => ({ v: 1, id, sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name, recipeId: 'r-1', servingsEaten: 1, recipeServings: 4,
  perServing: { kcal: 500, protein: 30, carbs: 40, fat: 20 }, ingredients: null });
const sbText = p => `Supper Board → Fuel Log: 1 serving of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const meal = (title, items) => ({ title, description: 'x', confidence: 'medium', note: '', items });
const COST_LINE = 'about 2–3¢ a photo, about 1–2¢ a description';

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, render, helperCalc, parseAmountU, PARTIAL_RE, COST, norm, saveSettings, saveMeta });\n' + src.slice(at);
    const errors = [];
    let reply = null;
    const kvPut = (page, k, v) => page.evaluate(([k, v]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => { r.result.close(); res(); }; }; }), [k, v]);
    const kvGet = (page, k) => page.evaluate(k => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }), k);
    // a fresh phone; kv = values to put in storage before the app reads them
    const open = async (kv = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      const page = await ctx.newPage();
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message',
        role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      await page.goto(URL0); await page.waitForSelector('#describe');
      if (Object.keys(kv).length){ for (const [k, v] of Object.entries(kv)) await kvPut(page, k, v); await page.reload(); await page.waitForSelector('#describe'); }
      return { ctx, page };
    };
    const settle = page => page.waitForTimeout(300);

    // ---------------------------------------------------------------- #5 workouts counted once
    console.log('Target helper with Workout day on and off');
    {
      const profile = { sex: 'male', age: 35, hUnit: 'ft', ft: 5, inch: 10, cm: 178, wUnit: 'lb', weight: 185, activity: 'moderate', goal: 'maintain' };
      const settings = { kcal: 2222, protein: 150, carbs: 222, fat: 70, helper: profile, train: { on: true, days: [], kcal: 300, carbs: 60 }, trainV: 2 };
      const { ctx, page } = await open({ settings, meta: { settingsSaved: true } });
      const bmr = 10 * (185 * 0.453592) + 6.25 * (70 * 2.54) - 5 * 35 + 5;
      const calc = on => page.evaluate(on => { S.settings.train.on = on; return helperCalc(S.settings.helper); }, on);
      const on = await calc(true), off = await calc(false);
      ok(off.tdee === Math.round(bmr * 1.55), `workout day off: the activity choice counts workouts (Moderate ×1.55 = ${off.tdee})`);
      ok(on.tdee === Math.round(bmr * 1.4), `workout day on: Moderate means outside workouts (×1.4 = ${on.tdee})`);
      ok(on.kcal === Math.round(bmr * 1.4 / 10) * 10 && on.kcal < off.kcal, `suggested calories on = ${on.kcal}, below ${off.kcal}; no workout calories inside it`);
      ok(on.kcal + 300 <= off.kcal + 60, 'helper + the 300-cal workout extra does not exceed what the old helper alone said by more than rounding noise');
      ok(await page.evaluate(() => S.settings.train.kcal) === 300, 'the +300 workout extra is untouched (added once, on workout days)');
      // the helper screen
      await page.evaluate(() => { S.settings.train.on = true; }); await page.click('#tab-settings'); await page.waitForSelector('#helper');
      await page.evaluate(() => { S.helperOpen = true; render(); });
      ok(/outside planned workouts/i.test(await page.textContent('#actNote')), 'one explaining line says activity means outside planned workouts');
      const labels = await page.$$eval('#h-activity option', o => o.map(x => x.textContent));
      ok(labels.length === 5 && !labels.some(l => /workouts? a week|per week|a week/i.test(l)), 'activity choices no longer talk about workouts per week: ' + labels.join(' | '));
      // saved targets stay put until "Use these targets"
      const before = await page.evaluate(() => [S.settings.kcal, S.settings.protein, S.settings.carbs, S.settings.fat]);
      await page.click('#sw-train'); await settle(page);
      ok(await page.evaluate(() => S.settings.train.on) === false && /include your workouts/i.test(await page.textContent('#actNote')), 'turning Workout day off changes the helper note');
      await page.selectOption('#h-activity', 'very'); await settle(page);
      await page.click('#sw-train'); await settle(page);
      ok(JSON.stringify(await page.evaluate(() => [S.settings.kcal, S.settings.protein, S.settings.carbs, S.settings.fat])) === JSON.stringify(before), 'saved targets are unchanged after toggling Workout day and the activity');
      ok((await kvGet(page, 'settings')).kcal === 2222, 'and nothing was rewritten in storage');
      const want = await page.evaluate(() => helperCalc(S.settings.helper));
      await page.click('#useHelper'); await settle(page);
      ok(await page.evaluate(() => S.settings.kcal) === want.kcal && want.kcal !== 2222, `tapping "Use these targets" sets them (${want.kcal} cal)`);
      ok((await kvGet(page, 'settings')).kcal === want.kcal, 'and saves them');
      await ctx.close();
    }

    // ---------------------------------------------------------------- #3 banner "Not now"
    console.log('Supper Board banner "Not now"');
    {
      const { ctx, page } = await open({ secret: 'sk-test', meta: { settingsSaved: true } });
      const paste = async p => { await page.click('#sbPaste'); await page.waitForSelector('#sb-text'); await page.fill('#sb-text', sbText(p)); await page.click('#sb-read'); };
      const A = sb('aaaaaaaa-0000-4000-8000-000000000001', 'Lemon Chicken'), B = sb('bbbbbbbb-0000-4000-8000-000000000002', 'Beef Stew');
      await paste(A); await page.waitForSelector('#sb-later'); await page.click('#sb-later'); await settle(page);
      await paste(B); await page.waitForSelector('#sb-later'); await page.click('#sb-later'); await settle(page);
      ok(await page.locator('#sbWaiting').count() === 1 && await page.evaluate(() => S.sbQ.length) === 2, 'two meals waiting on the Today banner');
      await page.click('#sbClearBtn'); await settle(page);
      ok(await page.locator('#sbWaiting').count() === 0, 'banner "Not now" hides the banner');
      ok(await page.evaluate(() => S.sbQ.length) === 2, 'the two meals are still queued');
      await page.click('#tab-stats'); await page.click('#tab-today'); await settle(page);
      ok(await page.locator('#sbWaiting').count() === 0, 'it stays hidden for the session');
      // pasting one that is waiting brings the banner back, and the meal can still be logged
      await paste(A); await settle(page);
      ok(await page.locator('#sbWaiting').count() === 1 || await page.locator('#sb-add').count() === 1, 'pasting a waiting meal again brings it back');
      if (await page.locator('#sbReviewBtn').count()) await page.click('#sbReviewBtn');
      else if (await page.locator('#sheet').count() && !(await page.locator('#sb-add').count())) await page.click('#sh-close');
      await page.waitForSelector('#sb-add'); await page.click('#sb-add'); await settle(page);
      const logged = await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const q = r.result.transaction('days').objectStore('days').getAll(); q.onsuccess = () => { r.result.close(); res(q.result.flatMap(d => d.entries).map(e => e.title)); }; }; }));
      ok(logged.length === 1, 'a queued meal is still loggable after "Not now": ' + logged.join(', '));
      ok(await page.evaluate(() => S.sbQ.length) === 1, 'the other meal is still waiting');
      await ctx.close();
      // a new session: the flag is gone
      const second = await open({ secret: 'sk-test', meta: { settingsSaved: true } });
      ok(await second.page.evaluate(() => !S.sbHide), 'a new session starts with the banner allowed');
      await second.ctx.close();
    }

    // ---------------------------------------------------------------- #13 percent, #8 spaces around the slash
    console.log('Portions: "2% milk" and "1 / 2"');
    {
      const { ctx, page } = await open({ secret: 'sk-test', settings: { quick: false, askPhoto: false }, meta: { settingsSaved: true } });
      const partial = t => page.evaluate(t => PARTIAL_RE.test(t), t);
      ok(!await partial('2% milk') && !await partial('4% cottage cheese') && !await partial('0% greek yogurt') && !await partial('1% milk, a cup'), '"2% milk", "4% cottage cheese", "0% greek yogurt" are not partial portions');
      ok(await partial('50% of the pizza') && await partial('ate 25 % of it') && await partial('I ate half'), '"50% of the pizza" and "half" are partial');
      const pa = t => page.evaluate(t => parseAmountU(t).n, t);
      ok(await pa('1 / 2') === 0.5 && await pa('1/2') === 0.5 && await pa('1 / 2 cup') === 0.5 && await pa('1 1 / 2') === 1.5 && await pa('3 /4 oz') === 0.75, '"1 / 2", "1 / 2 cup", "1 1 / 2", "3 /4 oz" read like the version without spaces');
      ok(Number.isNaN(await pa('1 / 0')) && Number.isNaN(await pa('1 / 2 / 3')), 'nonsense slashes are still unreadable');
      // through the describe flow: saved numbers apply to "2% milk" but not to "50% of the pizza"
      const key1 = await page.evaluate(() => norm('2% milk')), key2 = await page.evaluate(() => norm('Pizza'));
      const foods = { [key1]: { name: '2% milk', portion: '1 cup', kind: 'drink', ml: 240, kcal: 122, protein: 8, carbs: 12, fat: 5, fiber: 0, sugar: 12, sodium: 115, caffeine: 0, updated: Date.now() },
        [key2]: { name: 'Pizza', portion: '1 slice', kind: 'food', ml: 0, kcal: 300, protein: 12, carbs: 36, fat: 12, fiber: 2, sugar: 4, sodium: 640, caffeine: 0, updated: Date.now() } };
      await kvPut(page, 'foods', foods); await page.reload(); await page.waitForSelector('#describe');
      const saveLast = async () => { await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle(page);
        return page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const q = r.result.transaction('days').objectStore('days').getAll(); q.onsuccess = () => { r.result.close(); const a = q.result.flatMap(d => d.entries); res(a[a.length - 1]); }; }; })); };
      const describe = async text => { await page.click('#describe'); await page.fill('#ds-text', text); await page.click('#ds-read'); await page.waitForSelector('#saveEdit'); };
      reply = meal('Milk', [item({ name: '2% milk', portion: '1 cup', kind: 'drink', drink_type: 'other', ml: 240, kcal: 100, protein: 7, carbs: 11, fat: 4 })]);
      await describe('2% milk'); let e = await saveLast();
      ok(e.items[0].kcal === 122 && e.items[0].mine === true, '"2% milk" uses your saved 122 cal (full portion): ' + e.items[0].kcal);
      reply = meal('Pizza', [item({ name: 'Pizza', portion: '1/2 slice', kcal: 150, protein: 6, carbs: 18, fat: 6 })]);
      await describe('50% of the pizza'); e = await saveLast();
      ok(e.items[0].kcal === 150 && !e.items[0].mine, '"50% of the pizza" keeps Claude\'s halved 150 cal (not your 300)');
      await ctx.close();
    }

    // ---------------------------------------------------------------- #17 one first-run card
    console.log('First-run "Get set up" card');
    {
      let { ctx, page } = await open();
      ok(await page.locator('#setupCard').count() === 1, 'exactly one first-run card on a fresh phone');
      ok(await page.locator('#targetsTip, #keyTip').count() === 0 && await page.locator('.banner').count() === 1, 'no separate targets or key banners (one banner in all)');
      ok(/Get set up/.test(await page.textContent('#setupCard')) && await page.locator('#goTargets').count() === 1 && await page.locator('#goKey').count() === 1, 'it offers both the targets and the key');
      ok(await page.evaluate(() => { const r = document.getElementById('describe').getBoundingClientRect(); return r.bottom <= innerHeight; }), 'Snap a meal / Describe are still on the first screen at 390×844');
      ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll');
      await page.click('#setupDone'); await settle(page);
      ok(await page.locator('#setupCard').count() === 0, '"Not now" dismisses it');
      await page.reload(); await page.waitForSelector('#describe');
      ok(await page.locator('#setupCard').count() === 0, 'and it is not shown again');
      await ctx.close();
      // targets saved + key present: nothing to show
      ({ ctx, page } = await open({ secret: 'sk-test', meta: { settingsSaved: true } }));
      ok(await page.locator('#setupCard').count() === 0, 'never shown when targets are saved and a key is set');
      await ctx.close();
      // only the key missing: the card offers just the key
      ({ ctx, page } = await open({ meta: { settingsSaved: true } }));
      ok(await page.locator('#goKey').count() === 1 && await page.locator('#goTargets').count() === 0, 'with targets saved the card offers only the key');
      await ctx.close();
    }

    // ---------------------------------------------------------------- #16 one cost line, #7 key warning
    console.log('Cost line and the key warning');
    {
      const { ctx, page } = await open();
      ok(await page.evaluate(() => COST) === COST_LINE, 'the one cost line is "' + COST_LINE + '"');
      const where = [];
      where.push(['first-run card', await page.textContent('#setupCard')]);
      await page.click('#tab-settings'); await settle(page);
      where.push(['key panel', await page.textContent('#keyCard')]);
      const all = await page.textContent('#view, main, body');
      where.push(['Settings page', all]);
      for (const [n, t] of where) ok(t.includes(COST_LINE), `${n} says it`);
      const rx = /(\d[–\-]\d|\d+ to \d+)\s*(¢|cents?)/g, found = new Set((all + where[0][1]).match(rx) || []);
      const want = new Set(COST_LINE.match(rx));
      ok(found.size === want.size && [...found].every(x => want.has(x)), 'no other cost figure on screen: ' + [...found].join(', '));
      const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
      ok(readme.includes(COST_LINE), 'README says it');
      ok(!/\d\s*(to|-|–)\s*\d\s*cents/i.test(readme) && !/\d\s*cents/i.test(src) && !/\d\s*(to|-|–)\s*\d\s*cents/i.test(src), 'no "N to M cents" wording left in README or index.html');
      const costs = (readme.match(/\d[–\-]\d¢|\d¢/g) || []).join(' ') + ' ' + (src.match(/\d[–\-]\d¢|\d¢/g) || []).join(' ');
      ok(new Set(costs.trim().split(' ')).size === 2, 'only the 2–3¢ and 1–2¢ figures appear in README and index.html: ' + costs.trim());
      ok(/plain text/i.test(await page.textContent('#incKeyWarn')) && /clipboard/i.test(await page.textContent('#incKeyWarn')) && await page.locator('#incKey').count() === 1, 'a warning sits next to "Include my API key"');
      await ctx.close();
    }

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++; console.log('FAIL (exception) ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
