// Every toast message is shown in full: the toast has no line clamp, grows to fit its text (scrolling only past a cap), stays clear of an open
// sheet's title and close button, stays up longer for long text, and holds while hovered or focused.
// Every literal string passed to toast( in index.html is rendered through the real toast function at 320 px and at 200% text size.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/toasts.js     (nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 12200 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const SHOTS = process.env.TOAST_SHOTS || '';

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}

// the literal text of every toast( call in the source; ${...} parts become a long sample so the strings are worst-case
function toastStrings(src){
  const out = new Set();
  let at = 0;
  while ((at = src.indexOf('toast(', at)) >= 0){
    const start = at + 6, prev = src[at - 1] || ''; at = start;
    if (/[\w$]/.test(prev)) continue;
    const q = src[start];
    if (q !== '"' && q !== "'" && q !== '`') continue;
    let i = start + 1, s = '';
    while (i < src.length && src[i] !== q){
      if (src[i] === '\\'){ s += src[i] + src[i + 1]; i += 2; continue; }
      if (q === '`' && src[i] === '$' && src[i + 1] === '{'){
        let depth = 1; i += 2;
        while (i < src.length && depth){ if (src[i] === '{') depth++; else if (src[i] === '}') depth--; i++; }
        s += 'Chicken Burrito Bowl'; continue;
      }
      s += src[i++];
    }
    let text; try { text = new Function('return ' + (q === '`' ? '`' + s + '`' : q + s + q))(); } catch (e){ continue; }
    out.add(text);
    if (/^\s*\+/.test(src.slice(i + 1, i + 6)) || /\+ unreadNote\(\)/.test(src.slice(i, i + 40))) out.add(text + ' 2 photos and 1 description still waiting to be read aren\'t in it.');
  }
  return [...out];
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, toast, openSheet, closeSheet, errText, sbMessage, amountIn, restoreText, toastMs: typeof toastMs === "function" ? toastMs : null });\n' + src.slice(at);
    const strings = toastStrings(src);
    const extra = ["It's after your 2:30 PM caffeine cutoff.", 'Added Latte. It\'s after your 2:30 PM caffeine cutoff.',
      'Added Chicken Burrito Bowl to Wednesday, Dec 10', 'That has caffeine, and it\'s after your 2:30 PM cutoff.',
      'Restored 2,555 entries across 340 new days, plus 12 one-tap meals, plus your API key. 3 entries couldn\'t be read.'];
    ok(strings.length >= 30, `found ${strings.length} literal toast( strings in the code`);
    console.log(`  (${strings.length} strings + ${extra.length} worst cases)`);

    const open = async (width, rootPx) => {
      const ctx = await browser.newContext({ viewport: { width, height: 700 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      await page.goto(URL0); await page.waitForSelector('#describe');
      if (rootPx) await page.addStyleTag({ content: `html{font-size:${rootPx}!important}` });
      return { ctx, page, errors };
    };
    // real messages the app builds at run time
    const dynamic = async page => page.evaluate(() => {
      const o = [];
      for (const k of ['nokey', 'offline', 'auth', 'perm', 'rate', 'badreq', 'busy', 'refused', 'bad', 'x']) o.push(errText({ kind: k, detail: 'HTTP 400: messages.0.content: image exceeds the maximum size allowed' }));
      o.push(sbMessage({ update: 1, bad: 3, dups: 2, deleted: 2 }));
      for (const [t, k] of [['abc', 'kcal'], ['12 apples', 'g'], ['3 sl', 'count'], ['5 foo', 'vol'], ['2 kg', 'vol'], ['1.5k', 'mg'], ['xx', 'h']]) o.push(amountIn(t, k, 'oz').err || '');
      return o.filter(Boolean);
    });

    const CASES = [['320 px', 320, null], ['200% text', 390, '34px'], ['320 px at 200% text', 320, '34px']];
    for (const [label, width, rootPx] of CASES){
      console.log(`\n== ${label} ==`);
      const { ctx, page, errors } = await open(width, rootPx);
      const all = [...new Set([...strings, ...extra, ...(await dynamic(page))])];
      const check = async (msg, withUndo, sheet) => page.evaluate(([msg, withUndo, sheet]) => {
        closeSheet && S.sheet && closeSheet();
        if (sheet) openSheet({ kind: 'drinks' });
        toast(msg, withUndo ? () => {} : undefined);
        const t = document.getElementById('toast'), sp = t.querySelector('span'), r = t.getBoundingClientRect(), vh = innerHeight, vw = innerWidth;
        const out = { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right),
          vh, vw, cut: sp.scrollHeight > sp.clientHeight + 1, scrolls: getComputedStyle(sp).overflowY === 'auto' || getComputedStyle(sp).overflowY === 'scroll',
          clamp: getComputedStyle(sp).webkitLineClamp, hasUndo: !!document.getElementById('toast-undo'), overlap: [] };
        if (sheet){
          for (const id of ['sheet-title', 'sh-close']){
            const e = document.getElementById(id); if (!e) { out.overlap.push(id + ' missing'); continue; }
            const b = e.getBoundingClientRect();
            if (b.width && b.bottom > 0 && b.top < vh && r.bottom > b.top && r.top < b.bottom && r.right > b.left && r.left < b.right) out.overlap.push(id);
          }
        }
        return out;
      }, [msg, withUndo, sheet]);
      const bad = [];
      let n = 0;
      for (const msg of all){
        for (const [withUndo, sheet] of [[false, false], [true, true]]){
          const r = await check(msg, withUndo, sheet); n++;
          const why = [];
          if (r.clamp && r.clamp !== 'none') why.push('line-clamp ' + r.clamp);
          if (r.cut && !r.scrolls) why.push('text cut off without a scrollbar');
          if (r.cut && r.h < r.vh * 0.4) why.push('text cut off although the toast is only ' + r.h + ' px tall');
          if (r.left < 0 || r.right > r.vw + 0.5 || r.top < 0 || r.bottom > r.vh + 0.5) why.push('toast off screen');
          if (r.overlap.length) why.push('covers ' + r.overlap.join(', '));
          if (why.length) bad.push(`"${msg.slice(0, 50)}…" (${sheet ? 'sheet open, ' : ''}${why.join('; ')}) ${JSON.stringify([r.top, r.bottom, r.h])}`);
        }
      }
      ok(bad.length === 0, `${n} toast renderings: every message fully visible (or scrolling inside the cap), on screen, clear of the sheet title and ✕` + (bad.length ? '\n    ' + bad.slice(0, 8).join('\n    ') : ''));
      // the worst case, with a screenshot to look at
      const worst = 'Added Latte. It\'s after your 2:30 PM caffeine cutoff. Restored 2,555 entries across 340 new days, plus 12 one-tap meals.';
      const r = await check(worst, true, true);
      ok((!r.cut || r.scrolls && r.h >= r.vh * 0.4) && !r.overlap.length, 'a very long warning with Undo over an open sheet: whole, or scrolling at the cap, and clear of title and ✕ ' + JSON.stringify([r.top, r.bottom]));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/toast-${width}-${rootPx || '100'}.png` });
      await page.evaluate(() => { closeSheet(); });
      const r2 = await check("Added Latte. It's after your 2:30 PM caffeine cutoff.", true, false);
      ok(!r2.cut && r2.clamp === 'none' || !r2.clamp, 'the caffeine cutoff warning shows whole with no sheet open ' + JSON.stringify([r2.h]));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/toast-warn-${width}-${rootPx || '100'}.png` });
      ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
      await ctx.close();
    }

    console.log('\n== How long a toast stays ==');
    {
      const { ctx, page } = await open(390, null);
      const ms = await page.evaluate(() => window.toastMs ? [toastMs('Saved', false), toastMs('Added Latte', true), toastMs("Added Latte. It's after your 2:30 PM caffeine cutoff.", false),
        toastMs('Restored 2,555 entries across 340 new days, plus 12 one-tap meals, plus your API key. 3 entries couldn\'t be read.', false)] : null);
      ok(ms && ms[0] >= 3000 && ms[0] <= 4000, 'a short message stays about 3 seconds: ' + (ms && ms[0]));
      ok(ms && ms[2] > ms[0] && ms[3] > ms[2], 'longer text stays longer: ' + JSON.stringify(ms));
      ok(ms && ms[1] >= 6000, 'an Undo toast stays at least 6 seconds: ' + (ms && ms[1]));
      ok(ms && ms[3] <= 20000, 'but never more than 20 seconds');
      await ctx.close();
    }

    console.log('\n== Holds while hovered or focused ==');
    {
      const { ctx, page } = await open(390, null);
      await page.evaluate(() => toast('Saved'));
      await page.hover('#toast');
      await page.clock.runFor(4200);
      ok(await page.isVisible('#toast'), 'a toast under the pointer is still up after 4 seconds');
      await page.mouse.move(5, 5);
      await page.clock.runFor(3500);
      ok(!(await page.isVisible('#toast')), 'it goes away shortly after the pointer leaves');
      await page.evaluate(() => toast('Deleted Chicken burrito bowl', () => {}));
      await page.focus('#toast-undo');
      await page.clock.runFor(6800);
      ok(await page.isVisible('#toast'), 'an Undo toast whose button has focus is still up after 6.8 seconds');
      await page.evaluate(() => document.activeElement.blur());
      await page.clock.runFor(3800);
      ok(!(await page.isVisible('#toast')), 'and goes away after focus moves off');
      await ctx.close();
    }
  } catch (e){
    failed++; console.log('  FAIL (exception) ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
