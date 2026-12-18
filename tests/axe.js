// axe-core on every tab and sheet, in light and dark, at 390 px: any violation fails. Also the Not saved banner, the backup reminder, the
// sheet for a read that failed, and the Supper Board inbox sign-in (Firebase faked by tests/fbmock.js) with an error showing.
// Needs the npm package axe-core (found next to Playwright, or installed once into the system temp folder).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/axe.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const FBMOCK = fs.readFileSync(path.join(__dirname, 'fbmock.js'), 'utf8');
const PORT = +process.env.FUELLOG_TEST_PORT || 9600 + Math.floor(Math.random() * 300);
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

let failed = 0, scans = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

function axeSource(){
  try { return fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); } catch (e){}
  const dir = path.join(os.tmpdir(), 'fuellog-axe');
  const file = path.join(dir, 'node_modules', 'axe-core', 'axe.min.js');
  if (!fs.existsSync(file)){
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('npm', ['install', '--prefix', dir, '--no-audit', '--no-fund', 'axe-core@4.10.2'], { stdio: 'ignore' });
  }
  return fs.readFileSync(file, 'utf8');
}

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL0); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const item = (o) => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 5,
  carbs: 10, fat: 3, fiber: 1, sugar: 2, sodium_mg: 50, sat_fat: 1, ...o });
const MEAL = { title: 'Test meal', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Oats' }),
  item({ name: 'Coffee', kind: 'drink', drink_type: 'coffee', ml: 240, caffeine_mg: 95 }), item({ name: 'IPA', kind: 'drink', drink_type: 'beer', ml: 355, alcohol: true, std_drinks: 1.2 })] };
const SB = { v: 1, id: 'sb-axe', sentAt: new Date().toISOString(), date: '2026-12-18', meal: 'dinner', name: 'Chili', recipeId: 'r-1', servingsEaten: 1, recipeServings: 4,
  perServing: { kcal: 500, protein: 30, carbs: 40, fat: 20 }, ingredients: null };

(async () => {
  const axeJs = axeSource();
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    for (const scheme of ['light', 'dark']){
      console.log(`\n== ${scheme} ==`);
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', colorScheme: scheme });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FBMOCK }));
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      let apiAuthFails = false;
      await page.route('https://api.anthropic.com/**', route => apiAuthFails ? route.fulfill({ status: 401, contentType: 'application/json',
        body: '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}' }) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(MEAL) }],
        usage: { input_tokens: 1, output_tokens: 1 } }) }));
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(() => { document.documentElement.dataset.theme = ''; });
      await page.evaluate(axeJs);
      const scan = async label => {
        await page.evaluate(() => { document.getElementById('toast').hidden = true; });
        await page.waitForTimeout(120);
        const res = await page.evaluate(() => axe.run(document, { resultTypes: ['violations'] }));
        scans++;
        const lines = res.violations.map(v => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ')}`);
        ok(!lines.length, `${scheme} ${label}: no axe violations` + (lines.length ? '\n         ' + lines.join('\n         ') : ''));
      };
      const closeSheet = async () => {
        await page.keyboard.press('Escape'); await page.waitForTimeout(100);
        if (await page.isVisible('#sh-close')) await page.click('#sh-close');
        await page.waitForSelector('#sheet', { state: 'hidden' }).catch(() => {});
      };
      const sheetOf = async (label, open, ready) => {
        try { await open(); await page.waitForSelector(ready, { timeout: 4000 }); } catch (e){
          failed++; console.log(`  FAIL ${scheme} ${label}: could not open (${String(e.message).split('\n')[0]})`); return;
        }
        await scan(label); await closeSheet();
      };

      await scan('Today, first run');
      await page.evaluate(() => { try { localStorage.clear(); } catch (e){} });
      // a key, so the app shows its read flows
      await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
        t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await page.reload(); await page.waitForSelector('#describe');
      await page.evaluate(axeJs);
      await scan('Today, empty');

      await sheetOf('describe sheet', () => page.click('#describe'), '#ds-text');
      await page.click('#describe'); await page.fill('#ds-text', 'oats and coffee'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      await scan('check sheet (editor)');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' });
      await page.click('[data-act=water]'); await page.waitForTimeout(100);
      await scan('Today with entries');

      await sheetOf('entry editor', () => page.click('#view [data-act=open]'), '#saveEdit');
      await sheetOf('drinks sheet', () => page.click('#drinksBtn'), '#sheet-panel button');
      await sheetOf('water Other sheet', () => page.click('#w-other'), '#sheet-panel input');
      await sheetOf('quick add calories sheet', () => page.click('#quickCal'), '#sheet-panel input');
      await sheetOf('Should I eat this? (fit)', () => page.click('#coachBtn'), '#co-text');
      await sheetOf('Should I eat this? (menu)', async () => { await page.click('#coachBtn'); await page.click('#cm-menu'); }, '#co-snap');
      await sheetOf('Supper Board paste sheet', () => page.click('#sbPaste'), '#sheet-panel textarea');

      await sheetOf('photo sheet', () => page.setInputFiles('#lib', { name: 'a.png', mimeType: 'image/png', buffer: PNG }), '#sheet-panel img, #sheet-panel button');
      await sheetOf('label sheet', async () => {
        await page.evaluate(() => { const d = document.getElementById('labelcam'); d.dispatchEvent(new Event('click')); });
        await page.setInputFiles('#labelcam', { name: 'l.png', mimeType: 'image/png', buffer: PNG });
      }, '#sheet-panel');
      await page.waitForTimeout(200);
      if (await page.isVisible('#sheet')) { await scan('after label photo'); await closeSheet(); }

      // a read that cannot finish: the "failed" sheet and the queue banner
      await ctx.setOffline(true);
      await page.setInputFiles('#cam', { name: 'b.png', mimeType: 'image/png', buffer: PNG }).catch(() => {});
      await page.waitForTimeout(400);
      if (await page.isVisible('#sheet')){
        await scan('photo question while offline');
        const go = await page.$('#sheet-panel [data-act=photoGo], #sheet-panel .primary');
        if (go){ await go.click(); await page.waitForTimeout(500); await scan('offline read result'); }
        await closeSheet();
      }
      await page.click('[data-tab=today]');
      await scan('Today with a waiting photo');
      await sheetOf('waiting photo sheet', () => page.click('#view [data-act=open][data-id]:last-of-type, #view [data-act=open]:last-of-type'), '#sheet-panel button');
      await ctx.setOffline(false);

      // a pasted Supper Board meal
      const today = await page.evaluate(() => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
      const sbText = `Supper Board → Fuel Log: 1 serving of Chili (dinner)\nSBFL1:${JSON.stringify({ ...SB, date: today, sentAt: new Date().toISOString() })}`;
      await sheetOf('Supper Board meal sheet', async () => { await page.click('#sbPaste'); await page.fill('#sb-text', sbText); await page.click('#sb-read'); }, '#sheet-panel .primary');
      // a read whose key didn't work: the photo is kept, and the sheet offers Try again now, Enter the numbers myself and Remove it
      apiAuthFails = true;
      await sheetOf('read failed sheet', async () => {
        await page.click('[data-tab=today]'); await page.setInputFiles('#lib', { name: 'c.png', mimeType: 'image/png', buffer: PNG });
        await page.waitForSelector('#ph-add'); await page.click('#ph-add');
      }, '#failedNumbers');
      apiAuthFails = false;
      // the phone won't store anything: the Not saved banner, above every tab
      await page.click('[data-tab=today]');
      await page.evaluate(() => { window.__put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function(){ throw new DOMException('The disk is full', 'QuotaExceededError'); }; });
      await page.click('[data-act=water]');
      ok(await page.waitForSelector('#unsaved', { timeout: 4000 }).then(() => true, () => false), `${scheme}: a failed save shows the Not saved banner`);
      await scan('Not saved banner (Today)');
      await page.click('[data-tab=settings]'); await page.waitForTimeout(100); await scan('Not saved banner (Settings)');
      await page.evaluate(() => { IDBObjectStore.prototype.put = window.__put; });
      await page.click('#retrySave'); await page.waitForSelector('#unsaved', { state: 'detached', timeout: 4000 }).catch(() => {});
      ok(!(await page.isVisible('#unsaved')), `${scheme}: Try again stores it and the banner goes`);
      // the backup reminder: 8 days logged since the last backup
      await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('days', 'readwrite');
        for (let i = 1; i <= 8; i++){ const d = new Date(Date.now() - i * 864e5), p = n => String(n).padStart(2, '0'), k = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
          t.objectStore('days').put({ date: k, entries: [{ id: 'bk' + i, t: d.getTime(), type: 'meal', meal: 'lunch', title: 'Soup', desc: '', src: 'manual', exact: true,
            reviewed: true, items: [{ name: 'Soup', portion: '', kind: 'food', ml: 0, kcal: 200, protein: 10, carbs: 20, fat: 5, mult: 1 }] }] }, k); }
        t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await page.reload(); await page.waitForSelector('#describe'); await page.evaluate(axeJs);
      ok(await page.locator('[data-act=snoozeBackup]').count() === 1, `${scheme}: the backup reminder shows`);
      await scan('Today with the backup reminder');
      for (const tab of ['today', 'stats', 'history', 'settings']){
        await page.click(`[data-tab=${tab}]`); await page.waitForTimeout(150);
        if (tab === 'stats'){
          for (const r of await page.$$eval('[data-act=statMode]', els => els.map((e, i) => i))){
            const els = await page.$$('[data-act=statMode]'); if (!els[r]) continue;
            await els[r].click(); await page.waitForTimeout(100); await scan(`Stats range ${r + 1}`);
          }
        }
        if (tab === 'history'){
          await scan('History');
          const day = await page.$('#view [data-act=day], #view [data-act=openDay], #view [data-date]');
          if (day){ await day.click(); await page.waitForTimeout(150); await scan('History day'); await page.click('[data-tab=history]'); }
        }
        if (tab === 'settings') await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
        await scan(tab[0].toUpperCase() + tab.slice(1));
      }
      await page.click('#ibStart'); await page.waitForSelector('#ib-email');
      await page.fill('#ib-email', 'cook@example.com'); await page.fill('#ib-pass', 'wrong'); await page.click('#ibEmail');
      ok(await page.waitForSelector('#ibErr', { timeout: 4000 }).then(() => true, () => false), `${scheme}: a wrong password shows an error`);
      await scan('Supper Board inbox sign-in, with an error');
      ok(errors.length === 0, `${scheme}: no page errors` + (errors.length ? ': ' + errors[0] : ''));
      await ctx.close();
    }
    ok(scans >= 30, `${scans} pages and sheets scanned`);
  } catch (e) { failed++; console.log('  FAIL test crashed: ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
