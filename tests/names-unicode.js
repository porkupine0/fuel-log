// Names with no a–z or 0–9 (Japanese, emoji) and accented names: remembered "your numbers" apply only to the same food,
// "Saved for one tap" matches only the same title, and search finds "cafe" in "Café" / "caffè". Old remembered numbers stored under a
// stripped key ("caf cr me", "") move to their name's key on load, so each food is listed once.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/names-unicode.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 17100 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
const it = o => ({ name: 'Item', portion: '1', kind: 'food', ml: 0, mult: 1, kcal: 100, protein: 1, carbs: 1, fat: 1, fiber: 0, sugar: 0, sodium: 0,
  caffeine: 0, alcohol: false, std: 0, ...o });

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + 'Object.assign(window, { __t: { S, norm, applyMine, learnFrom, normFoods, keepAsSaved } });\n' + src.slice(at);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    const page = await ctx.newPage();
    await page.goto(URL0); await page.waitForSelector('#describe');

    const r = await page.evaluate(([a, b, c, d]) => {
      const { S, norm, applyMine, learnFrom, normFoods, keepAsSaved } = window.__t;
      S.foods = {};
      learnFrom([{ ...a, edited: true }]);
      const keys = Object.keys(S.foods);
      const miso = applyMine([b])[0], emoji = applyMine([c])[0], same = applyMine([{ ...a, kcal: 200 }])[0];
      learnFrom([{ ...c, kcal: 999, edited: true }]);
      const afterEmoji = Object.keys(S.foods).length;
      S.saved = [{ id: 's1', title: 'おにぎり', items: [] }];
      const savedOther = keepAsSaved({ id: 'e9', title: '味噌汁', items: [] }), savedSame = keepAsSaved({ id: 'e8', title: 'おにぎり', items: [] });
      S.saved = [{ id: 's2', title: '🍙', items: [] }];
      const savedEmoji = keepAsSaved({ id: 'e7', title: '🍜', items: [] });
      const old = normFoods({ 'caf cr me': { ...d, name: 'Café crème', portion: '1 cup', kcal: 120, updated: 1 }, '': { ...d, name: '親子丼', portion: '1', kcal: 650, updated: 1 } });
      return { keys, miso: [miso.kcal, !!miso.mine], emoji: [emoji.kcal, !!emoji.mine, emoji.portion], same: [same.kcal, !!same.mine], afterEmoji,
        savedOther, savedSame, savedEmoji, oldKeys: Object.keys(old).sort(), cafe: norm('Café crème'), caffe: norm('Starbucks caffè latte'),
        ascii: norm('Greek yogurt, 2% (Fage)'),
        pairs: [['दाल', 'दिल'], ['ข้าว', 'ขาว'], ['край', 'краи'], ['ёлка', 'елка']].map(([x, y]) => norm(x) !== norm(y) && !!norm(x)),
        emojiKeys: [norm('☕️'), norm('❤️')], oldCount: Object.keys(old).length };
    }, [it({ name: 'おにぎり', portion: '1個', kcal: 250, protein: 6 }), it({ name: '味噌汁', portion: '1個', kcal: 40 }),
      it({ name: '🍙', portion: '1個', kcal: 180 }), it({})]);

    ok(r.keys.length === 1 && r.keys[0] === 'おにぎり', `a Japanese name is remembered under its own key (got ${JSON.stringify(r.keys)})`);
    ok(r.miso[0] === 40 && !r.miso[1], `another Japanese food keeps its own numbers (got ${r.miso})`);
    ok(r.emoji[0] === 180 && !r.emoji[1], `an emoji-only name gets no remembered numbers (got ${r.emoji})`);
    ok(r.same[0] === 250 && r.same[1], `the same Japanese food gets its remembered numbers (got ${r.same})`);
    ok(r.afterEmoji === 1, `an emoji-only name is not remembered (it has no key to match on)`);
    ok(r.savedOther === true, 'a different non-Latin entry can still be saved for one tap');
    ok(r.savedSame === false, 'the same non-Latin title is still seen as already saved');
    ok(r.savedEmoji === true, 'an emoji-only title does not match another emoji-only title');
    ok(JSON.stringify(r.oldKeys) === JSON.stringify(['cafe creme', '親子丼']) && r.oldCount === 2,
      `foods under old stripped keys move to their name's key, each once (got ${JSON.stringify(r.oldKeys)})`);
    ok(r.pairs.every(Boolean), `different words in Devanagari, Thai and Cyrillic stay different (got ${r.pairs})`);
    ok(r.emojiKeys.every(k => k === ''), `emoji with a variation selector have no key (got ${JSON.stringify(r.emojiKeys)})`);
    ok(r.cafe === 'cafe creme' && r.caffe === 'starbucks caffe latte', `accents fold for search ("${r.cafe}", "${r.caffe}")`);
    ok(r.ascii === 'greek yogurt 2 fage', `plain English names normalize exactly as before ("${r.ascii}")`);

    // search through the screen: an entry titled "Café latte" is found by "cafe"
    await page.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const t = r.result.transaction('days', 'readwrite'); const d = new Date(), p = n => String(n).padStart(2, '0');
      const key = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      t.objectStore('days').put({ date: key, entries: [{ id: 'c1', t: Date.now() - 3600e3, type: 'meal', meal: 'snack', title: 'Café latte', desc: '', src: 'manual',
        exact: true, reviewed: true, items: [{ name: 'Café latte', portion: '12 oz', kind: 'drink', ml: 355, mult: 1, kcal: 190, protein: 13, carbs: 19, fat: 7,
          fiber: 0, sugar: 17, sodium: 170, caffeine: 150, alcohol: false, std: 0 }] }] }, key);
      t.oncomplete = () => { r.result.close(); res(); }; }; }));
    await page.reload(); await page.waitForSelector('#describe');
    await page.click('[data-tab=history]');
    const box = await page.$('input[type=search]');
    if (box){ await box.fill('cafe'); await page.waitForTimeout(400); }
    const found = box ? await page.evaluate(() => document.body.innerText.includes('Café latte')) : false;
    ok(!!box && found, 'History search "cafe" finds "Café latte"');
    await ctx.close();
  } catch (e){ failed++; console.log('  FAIL test crashed: ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
