// Regression test: a restored entry's confidence can't inject HTML (night 2 review #1). Claude is mocked.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/xss.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = 12200 + Math.floor(Math.random() * 300);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++){ try { if ((await fetch(URL0)).ok) break; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, restoreText });\n' + src.slice(at);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    await page.route('https://api.anthropic.com/**', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await page.goto(URL0); await page.waitForSelector('#describe');
    const evil = '"><img src=x onerror="window.__x=42">';
    const bk = { kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries: [{ id: 'xc', t: Date.now(), type: 'meal', meal: 'dinner',
      title: 'Soup', note: 'n', exact: false, confidence: evil, items: [{ name: 'soup', kind: 'food', kcal: 100 }] }] }] };
    await page.evaluate(t => restoreText(t), JSON.stringify(bk));
    await page.waitForTimeout(300);
    const stored = await page.evaluate(() => S.days.get(Object.keys(Object.fromEntries(S.days))[0]).entries.find(e => e.id === 'xc').confidence);
    ok(stored === 'medium', 'restore replaces an unknown confidence with medium');
    // even if a bad value got in some other way, the sheet must not render it as markup
    await page.evaluate(v => { for (const d of S.days.values()) for (const e of d.entries) if (e.id === 'xc') e.confidence = v; }, evil);
    await page.click('.entry'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => window.__x === undefined), 'opening the entry runs no injected script');
    ok(await page.evaluate(() => !document.querySelector('img[src="x"]')), 'no injected element in the page');
  } catch (e){ failed++; console.log('  FAIL ' + e.message); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
