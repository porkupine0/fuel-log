// Display wording and layout: Stats y-axis labels stay inside the chart at 320/390 px, the Today row shows one decimal like the entry sheet,
// the editor sub-line reads "½ of the item" with no portion, Fuel Facts is true with only water, and a drink label's omitted
// fiber/fat/protein are not marked estimated.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/display.js     (Claude is mocked)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 11000 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 5, carbs: 10, fat: 2,
  fiber: 1, sugar: 1, sodium_mg: 50, ...o });
const MEAL = { title: 'Snack', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Big bowl', portion: '', kcal: 3200, protein: 7.5, carbs: 10.4, fat: 7.5 })] };
const DRINK_LABEL = { name: 'Fizz', serving_size: '1 can (355 ml)', servings_per_container: 1, caffeine_source: 'none', note: '', estimated: ['fiber', 'fat', 'protein', 'sodium'],
  per_serving: item({ name: 'Fizz', portion: '1 can (355 ml)', kind: 'drink', drink_type: 'soda', ml: 355, kcal: 140, protein: 0, carbs: 39, fat: 0, fiber: 0, sugar: 39 }) };

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    for (const width of [320, 390]){
      console.log(`\n== ${width} px ==`);
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = []; page.on('pageerror', e => errors.push(String(e)));
      let reply = MEAL;
      await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await page.reload(); await page.waitForSelector('#describe');

      // water only: Fuel Facts must not say nothing is logged
      await page.click('[data-act=water]');
      await page.waitForFunction(() => !/Nothing logged/i.test(document.querySelector('.facts .serv').textContent), null, { timeout: 5000 }).catch(() => {});
      const serv = await page.textContent('.facts .serv');
      ok(!/Nothing logged/i.test(serv) && /no food/i.test(serv), `Fuel Facts with only water says so ("${serv}")`);

      // no portion, half: the editor sub-line
      await page.click('#describe'); await page.fill('#ds-text', 'bowl'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      await page.click('#m-0-2');
      const sub = await page.textContent('.isub');
      ok(!/portion not given/i.test(sub) && /^½ of the item/.test(sub.trim()), `editor sub-line is reworded ("${sub.trim().slice(0, 40)}")`);
      await page.click('#m-0-3');
      const sub1 = await page.textContent('.isub');
      ok(/F 7\.5/.test(sub1), `the sheet shows F 7.5 ("${sub1.trim()}")`);
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' });

      // Today row: one decimal
      const mac = await page.textContent('.emac');
      ok(/P 7\.5 · C 10\.4 · F 7\.5/.test(mac), `the Today row shows one decimal ("${mac.trim()}")`);
      const serv2 = await page.textContent('.facts .serv');
      ok(/1 entry logged plus water/.test(serv2), `Fuel Facts counts food and mentions water ("${serv2}")`);

      // Stats y-axis labels inside the svg
      await page.click('[data-tab=stats]'); await page.click('#sm-week'); await page.waitForTimeout(150);
      const lab = await page.evaluate(() => { const s = document.querySelector('.chart svg'); const vb = s.viewBox.baseVal;
        return [...s.querySelectorAll('text')].filter(t => t.getAttribute('text-anchor') === 'end').map(t => { const b = t.getBBox(); return { t: t.textContent, left: b.x - vb.x, right: b.x + b.width - vb.x - vb.width }; }); });
      ok(lab.length === 3 && lab.every(l => l.left >= 0 && l.right <= 0), 'y-axis labels sit fully inside the svg: ' + JSON.stringify(lab));
      ok(lab.some(l => /\d,\d{3}/.test(l.t)), 'the chart has a thousands label to test (' + lab.map(l => l.t).join(', ') + ')');
      if (width === 390) await page.screenshot({ path: process.env.DISPLAY_SHOT || '/tmp/display-stats.png' });

      // drink label: fiber/fat/protein left off are 0, not estimated
      reply = DRINK_LABEL;
      await page.click('[data-tab=today]');
      const png = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 64; c.getContext('2d').fillRect(0, 0, 64, 64); return c.toDataURL('image/png').split(',')[1]; });
      let sent = ''; page.on('request', r => { if (/anthropic/.test(r.url()) && r.postData()) sent = r.postData(); });
      await page.setInputFiles('#labelcam', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }); await page.waitForSelector('#saveLabel');
      ok(/drink label/i.test(sent), 'the label prompt tells Claude about drink labels');
      const est = (await page.textContent('#lb-est').catch(() => '')) || '';
      ok(/sodium/i.test(est) && !/fiber|fat|protein/i.test(est), `drink label marks only sodium as estimated ("${est.trim()}")`);
      ok(!errors.length, 'no page errors ' + errors.join('; '));
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nAll display checks passed');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
