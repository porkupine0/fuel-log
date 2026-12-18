// Regression test for touch targets and sheet accessibility: every visible control is at least 44 px, no sideways scroll,
// the page behind an open sheet is inert with focus kept inside it, and the Undo toast never covers a sheet's buttons.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/a11y.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 9600 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const MIN = 44;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL0); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const item = (o) => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 5, carbs: 10, fat: 2, fiber: 1, sugar: 1, sodium: 50, ...o });
const MEAL = { title: 'Test meal', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Oats' }), item({ name: 'Coffee', kind: 'drink', drink_type: 'coffee', ml: 250, caffeine_mg: 95 })] };

// Runs in the page: lists visible controls smaller than MIN. A checkbox/radio is measured by its label, hidden helpers are skipped.
const smallControls = (min) => {
  const out = [], seen = new Set();
  const sel = 'button, a[href], summary, select, textarea, input, [role=button], [role=switch], [tabindex]:not([tabindex="-1"]), [data-file]';
  for (const el of document.querySelectorAll(sel)){
    if (el.closest('[inert]') || el.disabled) continue;
    let t = el;
    if (el.tagName === 'INPUT' && /checkbox|radio/.test(el.type)) t = el.closest('label') || el;
    else if (el.tagName === 'INPUT' && /file|hidden/.test(el.type)) continue;
    if (el.classList.contains('vh') || seen.has(t)) continue;
    seen.add(t);
    const cs = getComputedStyle(t); if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    const r = t.getBoundingClientRect(); if (!r.width || !r.height) continue;
    if (r.height < min - 0.5 || r.width < min - 0.5) out.push(`${t.tagName.toLowerCase()}${t.id ? '#' + t.id : ''}${t.className && typeof t.className === 'string' ? '.' + t.className.trim().split(/\s+/).join('.') : ''} "${(t.innerText || t.getAttribute('aria-label') || '').trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  return out;
};

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    for (const width of [390, 320]){
      console.log(`\n== ${width} px wide ==`);
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(MEAL) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      const putKey = () => page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await page.goto(URL0); await page.waitForSelector('#describe'); await putKey(); await page.reload(); await page.waitForSelector('#describe');
      const check = async label => {
        await page.evaluate(() => { document.getElementById('toast').hidden = true; });
        const small = await page.evaluate(smallControls, MIN);
        ok(small.length === 0, `${label}: every control is ${MIN}+ px` + (small.length ? ' — too small: ' + small.join('; ') : ''));
        ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no sideways scroll`);
      };
      // a meal so Today, History and the editor have something in them
      await page.click('#describe'); await page.fill('#ds-text', 'oats and coffee'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      await check('check sheet');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' });
      for (const tab of ['today', 'stats', 'history', 'settings']){
        await page.click(`[data-tab=${tab}]`); await page.waitForTimeout(150);
        if (tab === 'settings') await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
        await check(tab);
        await page.screenshot({ path: process.env.A11Y_SHOTS ? `${process.env.A11Y_SHOTS}/${tab}-${width}.png` : undefined, fullPage: true, type: 'png' }).catch(() => {});
      }
      // tabs: plain buttons, the current one says so
      const cur = await page.evaluate(() => [...document.querySelectorAll('[data-tab]')].filter(b => b.getAttribute('aria-current') === 'page').map(b => b.dataset.tab));
      ok(cur.length === 1 && cur[0] === 'settings', 'tabs: exactly the open tab has aria-current="page"');
      ok(await page.evaluate(() => !document.querySelector('[role=tab], [role=tablist]')), 'tabs: no half-built ARIA tab roles');
      await page.click('[data-tab=today]');

      // Today's other sheets
      await page.click('#describe'); await page.waitForSelector('#ds-text');
      await check('describe sheet');
      await page.keyboard.press('Escape');
      const sbBtn = await page.$('[data-act=sbPaste]'); if (sbBtn){ await sbBtn.click(); await page.waitForTimeout(100); await check('Supper Board paste sheet'); await page.keyboard.press('Escape'); }

      // editor sheet with an entry
      await page.click('[data-tab=today]'); await page.click('#view [data-act=open]'); await page.waitForSelector('#saveEdit');
      ok(await page.isVisible('#sheet'), 'editor sheet opened');
      await check('editor sheet');

      // inert + focus
      const opener = await page.evaluate(() => document.querySelector('.wrap').hasAttribute('inert'));
      ok(opener, 'page behind the sheet is inert');
      ok(await page.evaluate(() => !document.getElementById('sheet').hasAttribute('inert') && document.getElementById('sheet').contains(document.activeElement)), 'focus starts inside the sheet');
      let escaped = 0;
      for (let i = 0; i < 40; i++){ await page.keyboard.press(i % 2 ? 'Tab' : 'Shift+Tab'); if (!(await page.evaluate(() => document.getElementById('sheet').contains(document.activeElement)))) escaped++; }
      for (let i = 0; i < 40; i++){ await page.keyboard.press('Tab'); if (!(await page.evaluate(() => document.getElementById('sheet').contains(document.activeElement)))) escaped++; }
      ok(escaped === 0, 'Tab and Shift+Tab never leave the sheet');

      // the photo and restore pickers are real buttons: tap, Enter and Space each open the file chooser
      await page.keyboard.press('Escape'); await page.waitForSelector('#sheet', { state: 'hidden' });
      for (const [sel, how] of [['#snap', 'Enter'], ['#snapLabel', 'Space'], ['#libBtn', 'click']]){
        ok(await page.evaluate(s => document.querySelector(s).tagName === 'BUTTON' && !document.querySelector(s).hasAttribute('role'), sel), `${sel} is a plain button`);
        const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null),
          how === 'click' ? page.click(sel) : (page.focus(sel).then(() => page.keyboard.press(how === 'Space' ? ' ' : how)))]);
        ok(!!fc, `${sel}: ${how} opens the file chooser`);
      }
      await page.click('[data-tab=settings]'); await page.waitForSelector('#restoreBtn');
      const [fcr] = await Promise.all([page.waitForEvent('filechooser', { timeout: 3000 }).catch(() => null), page.click('#restoreBtn')]);
      ok(!!fcr, '#restoreBtn opens the file chooser');
      await page.click('[data-tab=today]');
      await page.click('#view [data-act=open]'); await page.waitForSelector('#saveEdit');

      // Undo toast must not cover the sheet's buttons
      await page.click('#sh-close'); await page.waitForSelector('#sheet', { state: 'hidden' });
      await page.click('#describe'); await page.fill('#ds-text', 'oats'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' });
      await page.click('#view [data-act=open]'); await page.waitForSelector('#saveEdit'); // the "Added" toast (with Undo) is still showing
      ok(await page.isVisible('#toast-undo'), 'an Undo toast is showing while the editor is open');
      const overlap = await page.evaluate(() => {
        const t = document.getElementById('toast').getBoundingClientRect(), hits = [];
        for (const b of document.querySelectorAll('#sheet-panel button, #sheet-panel a, #sheet-panel input, #sheet-panel select, #sheet-panel textarea')){
          const r = b.getBoundingClientRect(); if (!r.width || !r.height) continue;
          const panel = document.getElementById('sheet-panel').getBoundingClientRect();
          if (r.bottom < panel.top || r.top > panel.bottom) continue; // scrolled out of view
          if (r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top) hits.push((b.id || b.textContent.trim().slice(0, 20)));
        }
        return hits;
      });
      ok(overlap.length === 0, 'Undo toast does not cover sheet buttons' + (overlap.length ? ': ' + overlap.join(', ') : ''));
      await page.screenshot({ path: process.env.A11Y_SHOTS ? `${process.env.A11Y_SHOTS}/editor-toast-${width}.png` : undefined, type: 'png' }).catch(() => {});
      await page.evaluate(() => { document.getElementById('toast').hidden = true; });

      // close restores focus and un-inerts
      await page.keyboard.press('Escape'); await page.waitForSelector('#sheet', { state: 'hidden' });
      ok(await page.evaluate(() => !document.querySelector('[inert]')), 'nothing is inert after the sheet closes');
      ok(await page.evaluate(() => document.activeElement && document.activeElement !== document.body), 'focus returns to the page after the sheet closes');
      ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
      await ctx.close();
    }
  } catch (e) { failed++; console.log('  FAIL test crashed: ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
