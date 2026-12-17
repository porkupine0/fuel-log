// Items with no kind (older or hand-made backups) count as food: opening such a meal and saving it without a change keeps it a meal, in its
// meal, with the meal chips shown; a one-tap meal of such items stays a meal.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/kindless-items.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const { hook } = require('./_hook');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 17500 + Math.floor(Math.random() * 400);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hook('Object.assign(window, { __t: { S, typeOf, normSaved } });\n') }));
    const page = await ctx.newPage();
    await page.goto(URL0); await page.waitForSelector('#describe');

    const u = await page.evaluate(() => {
      const { typeOf, normSaved } = window.__t, pasta = { name: 'Pasta', portion: '1 plate', kcal: 440, protein: 14, carbs: 70, fat: 10 };
      const saved = normSaved({ id: 'k1', title: 'Pasta', items: [pasta] });
      return { meal: typeOf([pasta]), mixed: typeOf([pasta, { ...pasta, kind: 'drink' }]), drink: typeOf([{ ...pasta, kind: 'drink' }]),
        water: typeOf([{ ...pasta, kind: 'water' }]), saved: saved && saved.type };
    });
    ok(u.meal === 'meal', `items with no kind make a meal (got ${u.meal})`);
    ok(u.mixed === 'meal' && u.drink === 'drink' && u.water === 'water', `drinks and water are unchanged (${u.mixed}, ${u.drink}, ${u.water})`);
    ok(u.saved === 'meal', `a one-tap meal of kind-less items stays a meal (got ${u.saved})`);

    await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const t = r.result.transaction('days', 'readwrite'); const d = new Date(), p = n => String(n).padStart(2, '0');
      const key = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      t.objectStore('days').put({ date: key, entries: [{ id: 'kl1', t: Date.now() - 3600e3, type: 'meal', meal: 'lunch', title: 'Pasta', desc: '', src: 'manual',
        exact: true, reviewed: true, items: [{ name: 'Pasta', portion: '1 plate', mult: 1, kcal: 440, protein: 14, carbs: 70, fat: 10, fiber: 0, sugar: 0,
          sodium: 0, caffeine: 0, alcohol: false, std: 0 }] }] }, key);
      t.oncomplete = () => { r.result.close(); res(); }; }; }));
    await page.reload(); await page.waitForSelector('#describe');
    await page.click('#e-kl1'); await page.waitForSelector('#saveEdit');
    ok(await page.locator('[aria-label="Which meal"]').count() === 1, 'the edit sheet shows the meal chips');
    await page.click('#saveEdit'); await page.waitForTimeout(300);
    await page.reload(); await page.waitForSelector('#describe');
    const e = await page.evaluate(() => { for (const d of window.__t.S.days.values()) for (const x of d.entries) if (x && x.id === 'kl1') return x;
      return null; });
    ok(e && e.type === 'meal' && e.meal === 'lunch', `saved with no change it is still a lunch meal (got ${e && e.type}/${e && e.meal})`);
    await ctx.close();
  } catch (err){ failed++; console.log('  FAIL test crashed: ' + (err && err.stack || err)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
