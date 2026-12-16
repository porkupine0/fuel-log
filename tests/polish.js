// UI polish regressions: "Protein" label never splits mid-word at 320 px, item lines show a volume once, Stats gridlines are round,
// and at 200% text the entry sheet's Time/Day stack (not clip) and a toast stays clear of the sheet title.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/polish.js     (Claude is mocked)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 10700 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const SHOTS = process.env.POLISH_SHOTS || '';
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const item = (o) => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 5, carbs: 10, fat: 2, fiber: 1, sugar: 1, sodium_mg: 50, ...o });
const MEAL = { title: 'Lunch', description: 'x', confidence: 'medium', note: '', items: [
  item({ name: 'Rice', portion: '1 cup', kcal: 220 }),
  item({ name: 'Milk', portion: '1 cup', kind: 'drink', drink_type: 'milk', ml: 240, kcal: 120 }),
  item({ name: 'Coffee', portion: 'large mug', kind: 'drink', drink_type: 'coffee', ml: 355, caffeine_mg: 140, kcal: 5 })] };

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    for (const [label, width, rootPx] of [['320 px', 320, null], ['200% text', 390, '34px'], ['320 px at 200% text', 320, '34px']]){
      console.log(`\n== ${label} ==`);
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
      const page = await ctx.newPage();
      const errors = []; page.on('pageerror', e => errors.push(String(e)));
      await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(MEAL) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      await page.goto(URL0); await page.waitForSelector('#describe');
      await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await page.reload(); await page.waitForSelector('#describe');
      if (rootPx) await page.addStyleTag({ content: `html{font-size:${rootPx}!important}` });
      const shot = async n => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${n}.png`) }); };
      // 1. macro labels: no word breaks mid-word (one line per word: no overflow past the cell, height of a single line)
      const lab = await page.evaluate(() => [...document.querySelectorAll('.left > div > span')].map(s => {
        const c = s.cloneNode(true); c.querySelectorAll('.vh').forEach(v => v.remove());
        const lh = parseFloat(getComputedStyle(s).lineHeight) || parseFloat(getComputedStyle(s).fontSize) * 1.3;
        return { t: c.textContent.trim(), over: s.scrollWidth > s.clientWidth + 0.5, lines: Math.round(s.getBoundingClientRect().height / lh) }; }));
      ok(lab.length >= 4, `macro labels found (${lab.map(l => l.t).join(', ')})`);
      if (width === 320) ok(lab.every(l => !l.over && l.lines === 1), 'no macro label (Protein) splits or overflows at 320 px: ' + JSON.stringify(lab.map(l => [l.t, l.over, l.lines])));
      else ok(lab.every(l => !l.over), 'no macro label overflows at 200% text');
      await shot(`today-${width}`);
      // 2. item lines show the volume once
      await page.click('#describe'); await page.fill('#ds-text', 'lunch'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      const subs = await page.evaluate(() => [...document.querySelectorAll('.isub')].map(e => e.textContent));
      const cnt = (s, re) => (s.match(re) || []).length;
      ok(subs.length === 3 && cnt(subs[1], /\b(cup|oz|ml)\b/gi) === 1, 'milk "1 cup" line shows its volume once: ' + subs[1]);
      ok(cnt(subs[2], /\b(oz|ml)\b/gi) === 1, 'a portion without a volume gets the volume added once: ' + subs[2]);
      await page.click('[data-act=mult][data-i="1"][data-v="1"]').catch(() => {}); // refreshEdit path
      const subs2 = await page.evaluate(() => [...document.querySelectorAll('.isub')].map(e => e.textContent));
      ok(cnt(subs2[1], /\b(cup|oz|ml)\b/gi) === 1, 'after changing the amount the volume is still shown once: ' + subs2[1]);
      // 3. Time and Day fully visible, stacked when they do not fit
      const f = await page.evaluate(() => ['ed-time', 'ed-date'].map(id => { const e = document.getElementById(id), r = e.getBoundingClientRect(); const p = document.querySelector('.sh-panel').getBoundingClientRect();
        return { id, left: r.left, right: r.right, top: r.top, w: r.width, clipped: e.scrollWidth > e.clientWidth + 1 || r.left < p.left - 0.5 || r.right > p.right + 0.5 }; }));
      ok(f.every(x => !x.clipped), 'Time and Day inputs are not clipped: ' + JSON.stringify(f.map(x => [x.id, Math.round(x.w), x.clipped])));
      if (rootPx) ok(f[1].top > f[0].top + 5, 'at 200% text Time and Day stack instead of sitting side by side');
      await shot(`editor-${width}`);
      // 4. a toast does not cover the sheet title
      await page.click('#ed-0'); await page.waitForSelector('#f-0-kcal');
      await page.evaluate(() => { document.querySelector('#f-0-kcal').value = 'abc'; });
      await page.click('#saveEdit'); await page.waitForSelector('#toast:not([hidden])'); await page.evaluate(() => { document.querySelector('.sh-panel').scrollTop = 0; });
      const ov = await page.evaluate(() => { const a = document.getElementById('toast').getBoundingClientRect(), b = document.getElementById('sheet-title').getBoundingClientRect();
        return { a: [a.top, a.bottom], b: [b.top, b.bottom], overlap: a.bottom > b.top && a.top < b.bottom && a.right > b.left && a.left < b.right }; });
      ok(!ov.overlap, 'toast stays clear of the sheet title ' + JSON.stringify(ov));
      const tt = await page.evaluate(() => { const t = document.getElementById('toast'), a = t.getBoundingClientRect(), x = document.getElementById('sh-close'), c = x.getBoundingClientRect(),
          sp = t.querySelector('span'), lh = parseFloat(getComputedStyle(sp).lineHeight) || parseFloat(getComputedStyle(sp).fontSize) * 1.3, cs = getComputedStyle(t);
        return { cut: sp.scrollHeight > sp.clientHeight + 1, lines: Math.round(sp.getBoundingClientRect().height / lh), radius: parseFloat(cs.borderTopLeftRadius), fs: parseFloat(getComputedStyle(document.documentElement).fontSize),
          left: a.left, right: a.right, h: a.height, w: innerWidth, xOver: a.bottom > c.top && a.top < c.bottom && a.right > c.left && a.left < c.right }; });
      ok(tt.lines >= 1 && !tt.cut, 'toast text is shown in full, with no line limit: ' + JSON.stringify(tt));
      ok(tt.lines < 2 || tt.radius <= tt.fs * 1.5, 'toast is a rounded box, not a big circle, when it has several lines: ' + JSON.stringify(tt));
      ok(!tt.xOver && tt.left >= 0 && tt.right <= tt.w, 'toast is on screen and clear of the sheet close button');
      await shot(`toast-${width}`);
      ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
      await ctx.close();
    }
    // 5. chart gridline labels are round multiples of a nice step (meals are added to Today one by one; the week chart's top bar is the day's total)
    console.log('\n== Stats chart gridlines ==');
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    let kcal = 100;
    await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
      id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify({ ...MEAL, items: [item({ name: 'Feast', kcal })] }) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
    await page.goto(URL0); await page.waitForSelector('#describe');
    await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
    await page.reload(); await page.waitForSelector('#describe');
    let total = 0;
    const NICE = [1, 2, 2.5, 5];
    const isRound = v => v === 0 || NICE.some(m => { const p = Math.pow(10, Math.floor(Math.log10(v / m))); return Math.abs(v / (m * p) - Math.round(v / (m * p))) < 1e-9 && v / p >= 1 && Number.isInteger(v / (m * p)) && (v / p) % 1 === 0 && v >= 1; }) && v % 5 === 0;
    for (const add of [37, 1213, 130, 400, 800, 1100, 950]){
      kcal = add; total += add;
      await page.click('[data-tab=today]'); await page.click('#describe'); await page.fill('#ds-text', 'x'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
      await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' });
      await page.click('[data-tab=stats]'); await page.waitForTimeout(100);
      const labels = await page.evaluate(() => [...document.querySelectorAll('.chart')][0].querySelectorAll('text').length ? [...document.querySelector('.chart').querySelectorAll('text')].map(t => t.textContent).filter(t => /^[\d,.]+k?$/.test(t)) : []);
      const vals = labels.map(l => +l.replace(/,/g, ''));
      ok(vals.length === 3 && vals[0] === 0 && vals[2] >= total && vals[1] * 2 === vals[2] && vals.every(isRound) && !labels.some(l => /k/i.test(l)),
        `day total ${total}: gridlines ${labels.join(' / ')} are round`);
      if (SHOTS && total > 2000 && total < 3000) await page.screenshot({ path: path.join(SHOTS, 'stats.png') });
    }
    await ctx.close();
  } catch (e) { failed++; console.log('  FAIL test crashed: ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
