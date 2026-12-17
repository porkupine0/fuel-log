// Sheet errors reach a screen reader once: an error whose field takes focus is tied to it with aria-describedby (and aria-invalid on an input)
// and the live region stays quiet; an error with no field to focus is copied into the sheet's one live region (or has role=alert). A plain
// re-render says nothing again. The 200% text check at the end: the add buttons' icons grow with the text.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/announce.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 15500 + Math.floor(Math.random() * 400);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const payload = o => ({ v: 1, id: '00000000-0000-4000-8000-000000000001', sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name: 'Lasagna',
  recipeId: 'r-1', servingsEaten: 1, recipeServings: 8, perServing: { kcal: 608, protein: 38, carbs: 6, fat: 49 }, ingredients: ['pasta', 'beef'], ...o });
const sbText = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, render, openSheet, renderSheet });\n' + src.slice(at);
    const errors = [];
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.goto(URL0); await pg.waitForSelector('#describe');
      await pg.evaluate(() => {
        window.__said = [];
        new MutationObserver(() => { const t = document.querySelector('#sheet-live'); if (t && t.textContent) window.__said.push(t.textContent); })
          .observe(document.querySelector('#sheet-live'), { childList: true, characterData: true, subtree: true });
      });
      return { ctx, pg };
    };
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const settle = pg => pg.waitForTimeout(220);
    // after an action failed: each visible .err is in the live region (or has role=alert) and tied to the field; focus is on the field
    const check = async (pg, field, label) => {
      await settle(pg);
      const r = await pg.evaluate(field => {
        const live = document.querySelector('#sheet-live'), panel = document.querySelector('#sheet-panel');
        const errs = [...panel.querySelectorAll('.err')].filter(p => p.offsetParent !== null);
        const f = document.getElementById(field);
        return {
          n: errs.length,
          texts: errs.map(p => p.textContent.trim()),
          spoken: errs.every(p => p.getAttribute('role') === 'alert' || (live && panel.contains(live) && /alert|polite|assertive/.test(
            (live.getAttribute('role') || '') + (live.getAttribute('aria-live') || '')) && live.textContent.includes(p.textContent.trim())) ||
            (!!f && document.activeElement === f && (f.getAttribute('aria-describedby') || '').split(/\s+/).includes(p.id) && live.textContent.trim() === '')),
          linked: !!f && errs.some(p => p.id && (f.getAttribute('aria-describedby') || '').split(/\s+/).includes(p.id)),
          invalid: !f || !/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName) || f.getAttribute('aria-invalid') === 'true',
          focus: document.activeElement && document.activeElement.id
        };
      }, field);
      ok(r.n >= 1, `${label}: an error shows (${r.texts.join(' | ').slice(0, 70)})`);
      ok(r.spoken, `${label}: the error is read once: the focused field points to it, or the live region or role=alert has it`);
      ok(r.linked, `${label}: #${field} has aria-describedby pointing at the error`);
      ok(r.invalid, `${label}: #${field} is aria-invalid`);
      ok(r.focus === field, `${label}: focus is on #${field} (is ${r.focus})`);
    };
    const click = async (pg, sel) => { await pg.click(sel); await settle(pg); };
    const openFood = async pg => { await pg.click('#describe'); await pg.waitForSelector('#mn-name'); };

    await section('Add food (typed numbers): every check names its field', async () => {
      const { ctx, pg } = await open();
      await openFood(pg);
      await click(pg, '#mn-add'); await check(pg, 'mn-name', 'no name');
      await pg.fill('#mn-name', 'Toast'); await pg.fill('#mn-kcal', 'abc'); await click(pg, '#mn-add'); await check(pg, 'mn-kcal', 'unreadable calories');
      await pg.fill('#mn-kcal', ''); await click(pg, '#mn-add'); await check(pg, 'mn-kcal', 'no numbers at all');
      await pg.fill('#mn-kcal', '9999999'); await click(pg, '#mn-add'); await check(pg, 'mn-kcal', 'calories over the max');
      await pg.fill('#mn-kcal', '200'); await pg.check('#mn-drink'); await pg.waitForSelector('#mn-amt');
      await click(pg, '#mn-add'); await check(pg, 'mn-amt', 'a drink with no amount');
      await pg.fill('#mn-amt', '12 oz'); await pg.check('#mn-alc'); await pg.waitForSelector('#mn-abv');
      await click(pg, '#mn-add'); await check(pg, 'mn-abv', 'alcohol with no strength');
      await pg.fill('#mn-abv', '5'); await pg.fill('#mn-kcal', '10'); await click(pg, '#mn-add'); await check(pg, 'mn-add', 'a number worth a second look');
      await ctx.close();
    });

    await section('Add water, Other amount', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(() => openSheet({ kind: 'waterOther', amt: '', error: '' })); await pg.waitForSelector('#wo-amt');
      await click(pg, '#wo-add'); await check(pg, 'wo-amt', 'water with no amount');
      await pg.fill('#wo-amt', 'abc'); await click(pg, '#wo-add'); await check(pg, 'wo-amt', 'water that is not a number');
      await pg.fill('#wo-amt', '99999999'); await click(pg, '#wo-add'); await check(pg, 'wo-amt', 'water over the max');
      await ctx.close();
    });

    await section('Describe it, Should I eat this?, Supper Board paste', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(() => { S.apiKey = 'sk-ant-test'; });
      await click(pg, '#describe'); await pg.waitForSelector('#ds-text'); await click(pg, '#ds-read'); await check(pg, 'ds-text', 'describe with no text');
      await pg.click('#sh-close'); await settle(pg);
      await click(pg, '#coachBtn'); await pg.waitForSelector('#coachGo'); await click(pg, '#coachGo'); await check(pg, 'co-text', 'Should I eat this? with nothing');
      await pg.click('#sh-close'); await settle(pg);
      await click(pg, '#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', 'nothing useful'); await click(pg, '#sb-read');
      await check(pg, 'sb-text', 'a paste with no Supper Board meal');
      await ctx.close();
    });

    await section('Supper Board servings, nutrition label servings', async () => {
      const { ctx, pg } = await open();
      await click(pg, '#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', sbText(payload({}))); await click(pg, '#sb-read');
      await pg.waitForSelector('#sb-serv'); await pg.fill('#sb-serv', '20'); await click(pg, '#sb-add'); await check(pg, 'sb-serv', 'Supper Board servings that log a lot');
      await pg.click('#sh-close'); await settle(pg);
      await pg.evaluate(() => openSheet({ kind: 'label', date: S.date, t: Date.now(), name: 'Granola', serving: '1 cup', perContainer: 0, servings: 1, custom: '',
        meal: 'snack', error: '', note: '', item: { name: 'Granola', portion: '1 cup', kind: 'food', ml: 0, kcal: 200, protein: 5, carbs: 30, fat: 5, mult: 1 } }));
      await pg.waitForSelector('#lb-custom'); await pg.fill('#lb-custom', 'abc'); await click(pg, '#saveLabel'); await check(pg, 'lb-custom', 'label servings that are not a number');
      await pg.fill('#lb-custom', '5000'); await click(pg, '#saveLabel'); await check(pg, 'lb-custom', 'label servings over the max');
      await ctx.close();
    });

    await section('Item editor: the Other size box, over the limit on Save', async () => {
      const { ctx, pg } = await open();
      await pg.evaluate(() => openSheet({ kind: 'edit', isNew: true, orig: [], date: S.date, date0: S.date, time: '12:00', t: Date.now(), editing: -1, multBox: -1, keep: false,
        draft: { title: 'Cottage cheese', desc: '', caption: '', meal: 'snack', note: '', src: 'manual', exact: true, confidence: 'high',
          items: [{ name: 'Cottage cheese', portion: '1 cup', kind: 'food', ml: 0, kcal: 220, protein: 25, carbs: 8, fat: 9, mult: 1 }] } }));
      await pg.waitForSelector('#m-0-o'); await click(pg, '#m-0-o'); await pg.waitForSelector('#mo-0');
      await pg.fill('#mo-0', '1000'); await click(pg, '#mo-use-0'); await check(pg, 'mo-0', 'an Other size over the max');
      await pg.fill('#mo-0', 'x'); await click(pg, '#mo-use-0'); await check(pg, 'mo-0', 'an Other size that is not a number');
      await pg.evaluate(() => { S.sheet.multBox = -1; S.sheet.multErr = ''; S.sheet.draft.items[0].mult = 1000; renderSheet(); });
      await click(pg, '#saveEdit'); await check(pg, 'saveEdit', 'Save over the max');
      await pg.evaluate(() => { S.sheet.bigMsg = ''; S.sheet.draft.items[0].mult = 1; renderSheet(); });
      await click(pg, '#ed-0'); await pg.waitForSelector('#f-0-protein'); await pg.fill('#f-0-protein', 'abc'); await pg.press('#f-0-protein', 'Tab'); await settle(pg);
      const fe = await pg.evaluate(() => { const f = document.querySelector('#f-0-protein'), e = document.querySelector('.ferr');
        return { alert: !!e && e.getAttribute('role') === 'alert', linked: !!e && !!e.id && (f.getAttribute('aria-describedby') || '').split(/\s+/).includes(e.id),
          invalid: f.getAttribute('aria-invalid') === 'true' }; });
      ok(fe.alert && fe.linked && fe.invalid, 'an unreadable number in the editor is an alert tied to its field and aria-invalid');
      await pg.fill('#f-0-protein', '12'); await pg.press('#f-0-protein', 'Tab'); await settle(pg);
      ok(await pg.evaluate(() => !document.querySelector('.ferr') && !document.querySelector('#f-0-protein').getAttribute('aria-describedby')), 'fixing it removes the error and the link');
      await ctx.close();
    });

    await section('Read once when it happens, not on every render', async () => {
      const { ctx, pg } = await open();
      await openFood(pg);
      const live0 = await pg.evaluate(() => { window.__liveEl = document.querySelector('#sheet-live'); return !!window.__liveEl; });
      ok(live0, 'the sheet has a live region');
      await click(pg, '#mn-add');
      const n1 = await pg.evaluate(() => window.__said.filter(t => /Give it a name/.test(t)).length);
      ok(n1 === 0 && await pg.evaluate(() => document.activeElement.id) === 'mn-name', 'the first failure moves focus and the live region stays quiet (' + n1 + ')');
      await click(pg, '#mn-add');
      const n2 = await pg.evaluate(() => window.__said.filter(t => /Give it a name/.test(t)).length);
      ok(n2 === 0, 'the same failure again is read through the focus move, not the live region (' + n2 + ')');
      await pg.click('#mm-lunch'); await settle(pg);
      const n3 = await pg.evaluate(() => window.__said.filter(t => /Give it a name/.test(t)).length);
      const f3 = await pg.evaluate(() => document.activeElement.id);
      ok(n3 === 0, 'a render that changes nothing about the error says nothing (' + n3 + ')');
      ok(f3 === 'mm-lunch', 'and focus stays where it was (' + f3 + ')');
      await pg.fill('#mn-name', 'Toast'); await pg.fill('#mn-kcal', '100'); await click(pg, '#mn-add'); await settle(pg);
      const same = await pg.evaluate(() => window.__liveEl === document.querySelector('#sheet-live') && document.body.contains(window.__liveEl));
      ok(same, 'the live region is the same element across renders');
      await ctx.close();
    });

    await section('Add buttons: the icons grow with the text', async () => {
      const { ctx, pg } = await open({ width: 320 });
      const sizes = async () => pg.evaluate(() => ['#snap', '#snapLabel', '#describe', '#drinksBtn', '.wbox .wl'].map(s => {
        const b = document.querySelector(s), i = b && b.querySelector('svg'), r = i && i.getBoundingClientRect();
        return { s, w: r ? Math.round(r.width * 10) / 10 : -1, font: b ? parseFloat(getComputedStyle(b).fontSize) : 0, over: b ? b.scrollWidth > b.clientWidth + 1 : false };
      }));
      const a = await sizes();
      await pg.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
      await settle(pg);
      const b = await sizes();
      for (let k = 0; k < a.length; k++){
        if (a[k].w < 0 || b[k].w < 0) continue;
        ok(b[k].w >= a[k].w * 1.8, `${a[k].s}: icon ${a[k].w}px → ${b[k].w}px at 200% text`);
        ok(!b[k].over, `${a[k].s}: the button doesn't overflow at 320 px and 200% text`);
      }
      await ctx.close();
    });

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nall passed');
  process.exit(failed ? 1 : 0);
})();
