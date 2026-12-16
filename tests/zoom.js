// Regression test for 200% zoom (195 px) and 320 px phones, and for iOS Larger Text: no sideways scroll on every tab and sheet, all 4 tabs
// visible and tappable, no visible text under 12 px, big numbers inside their cards, titles not squeezed into one-letter lines,
// no px font sizes left in the CSS (so Dynamic Type reaches everything), and a 150% text size still lays out.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/zoom.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 10200 + Math.floor(Math.random() * 500); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL0); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const item = (o) => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 5, carbs: 10, fat: 2, fiber: 1, sugar: 1, sodium_mg: 50, ...o });
const MEAL = { title: 'Chicken burrito bowl with extra guacamole', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Rice and beans', kcal: 220 }), item({ name: 'Coffee', kind: 'drink', drink_type: 'coffee', ml: 250, caffeine_mg: 90, kcal: 5 })] };

// ---- run in the page ----
// Elements whose right edge is past the window (ignoring ones that scroll or clip on purpose).
const stickingOut = () => [...document.querySelectorAll('body *')].filter(e => {
  const r = e.getBoundingClientRect(); if (!r.width || r.right <= window.innerWidth + 0.5) return false;
  for (let p = e; p && p !== document.body; p = p.parentElement){ const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') if (p !== e || o !== 'visible') return false; }
  return !e.closest('[hidden]') && getComputedStyle(e).visibility !== 'hidden';
}).slice(0, 5).map(e => `${e.tagName.toLowerCase()}.${String(e.className).trim().split(/\s+/)[0]} "${(e.textContent || '').trim().slice(0, 20)}"`);

// Visible text smaller than min px (SVG text is measured as drawn, since the chart scales).
const smallText = (min) => {
  const out = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());){
    if (!n.nodeValue.trim()) continue;
    const el = n.parentElement; if (!el || el.closest('script,style,noscript,[hidden],.vh,option')) continue;
    const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    let px = parseFloat(cs.fontSize);
    const svg = el.closest('svg');
    if (svg && svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width) px *= svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
    if (px < min - 0.01) out.push(`${el.tagName.toLowerCase()}.${String(el.className.baseVal !== undefined ? el.className.baseVal : el.className).trim().split(/\s+/)[0]} ${px.toFixed(1)}px "${n.nodeValue.trim().slice(0, 16)}"`);
  }
  return [...new Set(out)].slice(0, 6);
};

// Big numbers must sit inside their card and not overflow their own box.
const bigNumbersOut = () => {
  const out = [], sel = '.cal .k, .cal .v, .facts h2, .left b, .stat .v, .ekcal, .ikcal, .tot b, .verdict b';
  for (const e of document.querySelectorAll(sel)){
    if (e.closest('[hidden]')) continue;
    const r = e.getBoundingClientRect(); if (!r.width) continue;
    const card = e.closest('.facts, .left div, .stat, .entry, .item, .tot, .verdict') || e.parentElement, c = card.getBoundingClientRect();
    if (r.left < c.left - 0.5 || r.right > c.right + 0.5 || e.scrollWidth > e.clientWidth + 1) out.push(`${e.className || e.tagName} "${e.textContent.trim().slice(0, 12)}"`);
  }
  return out;
};

// px font sizes left in the stylesheet (rem is what lets iOS Larger Text work). SVG text in the chart is the one exception.
const pxFonts = () => {
  const out = [], walk = (rules) => { for (const r of rules){ if (r.cssRules) walk(r.cssRules);
    if (r.style && !/\.chart text|^html$/.test(r.selectorText || '')){ const fs = r.style.fontSize, f = r.style.font; if (/px/.test(fs || '') || /\d(\.\d+)?px/.test(f || '')) out.push(`${r.selectorText}: ${fs || f}`); } } };
  for (const sh of document.styleSheets){ try { walk(sh.cssRules); } catch (e){} } // the Google Fonts sheet is cross-origin and unreadable
  return out;
};

const tabsState = () => {
  const vw = window.innerWidth, bad = [], btns = [...document.querySelectorAll('[data-tab]')];
  for (const b of btns){
    const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    if (!r.width || r.left < -0.5 || r.right > vw + 0.5 || r.top < 0 || !top || !(top === b || b.contains(top))) bad.push(b.dataset.tab);
  }
  return { count: btns.length, bad };
};

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    // [width, root font-size or null for the default]; 150% text is what iOS Larger Text steps give past the default
    for (const [width, rootPx] of [[195, null], [320, null], [390, '25.5px']]){
      console.log(`\n== ${width} px wide${rootPx ? `, root text ${rootPx} (150%)` : ''} ==`);
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(MEAL) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      const putKey = () => page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await page.goto(URL0); await page.waitForSelector('#describe'); await putKey(); await page.reload(); await page.waitForSelector('#describe');
      if (rootPx) await page.addStyleTag({ content: `html{font-size:${rootPx}!important}` });
      const check = async (label, opts = {}) => {
        await page.evaluate(() => { document.getElementById('toast').hidden = true; });
        ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no sideways scroll`);
        const out = await page.evaluate(stickingOut);
        ok(out.length === 0, `${label}: nothing sticks out past the window` + (out.length ? ': ' + out.join('; ') : ''));
        const small = await page.evaluate(smallText, 12);
        ok(small.length === 0, `${label}: no visible text under 12 px` + (small.length ? ': ' + small.join('; ') : ''));
        const big = await page.evaluate(bigNumbersOut);
        ok(big.length === 0, `${label}: big numbers stay inside their cards` + (big.length ? ': ' + big.join('; ') : ''));
        if (!opts.sheet){
          const t = await page.evaluate(tabsState);
          ok(t.count === 4 && t.bad.length === 0, `${label}: all 4 tabs visible and tappable` + (t.bad.length ? ': ' + t.bad.join(', ') : ''));
        }
      };
      await check('Today (empty)');
      // a meal so Today, History and the editor have something in them
      await page.click('#describe'); await page.fill('#ds-text', 'burrito bowl'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      await check('check sheet', { sheet: true });
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' });
      for (const tab of ['today', 'stats', 'history', 'settings']){
        await page.click(`[data-tab=${tab}]`); await page.waitForTimeout(150);
        ok(await page.evaluate(t => document.querySelector(`[data-tab=${t}]`).getAttribute('aria-current') === 'page', tab), `${tab} tab opens when tapped`);
        if (tab === 'settings') await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
        if (tab === 'stats'){ for (const seg of ['Week', 'Month']){ const b = page.locator('.seg button', { hasText: seg }).first(); if (await b.count()){ await b.click(); await page.waitForTimeout(100); await check(`stats (${seg})`); } } }
        await check(tab);
        if (tab === 'today'){
          const w = await page.evaluate(() => [...document.querySelectorAll('.etitle')].map(e => Math.round(e.getBoundingClientRect().width)));
          ok(w.length > 0 && w.every(x => x >= 96), `entry titles keep room to read (widths ${w.join(', ')} px)`);
          const water = await page.evaluate(() => [...document.querySelectorAll('.wbtn')].every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && b.scrollWidth <= b.clientWidth + 1; }));
          ok(water, 'water buttons wrap inside the window');
          const left = await page.evaluate(() => { const cells = [...document.querySelectorAll('.left div')], rs = cells.map(c => c.getBoundingClientRect());
            return cells.every((c, i) => c.scrollWidth <= c.clientWidth + 1 && rs.every((o, j) => i === j || o.right <= rs[i].left + 1 || o.left >= rs[i].right - 1 || o.bottom <= rs[i].top + 1 || o.top >= rs[i].bottom - 1)); });
          ok(left, '"Left today" cells do not overlap or overflow');
        }
      }
      // sheets
      await page.click('[data-tab=today]'); await page.click('#describe'); await page.waitForSelector('#ds-text');
      await check('describe sheet', { sheet: true }); await page.keyboard.press('Escape');
      await page.click('#view [data-act=open]'); await page.waitForSelector('#saveEdit');
      await check('editor sheet', { sheet: true });
      await page.keyboard.press('Escape'); await page.waitForSelector('#sheet', { state: 'hidden' });
      const px = await page.evaluate(pxFonts);
      ok(px.length === 0, 'no px font sizes left in the CSS (rem only)' + (px.length ? ': ' + px.slice(0, 4).join('; ') : ''));
      if (!rootPx){
        const sizes = await page.evaluate(() => [getComputedStyle(document.documentElement).fontSize, getComputedStyle(document.body).fontSize]);
        ok(sizes[0] === '17px' && Math.abs(parseFloat(sizes[1]) - 15) < 0.01, `at the default text size the root is 17px and the body 15px (got ${sizes.join(', ')})`);
      }
      ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
      await ctx.close();
    }
  } catch (e) { failed++; console.log('  FAIL test crashed: ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
