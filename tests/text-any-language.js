// Text and numbers in any language: cutting text never splits an emoji, a surrogate pair or a letter from its marks (with and without
// Intl.Segmenter); History search finds emoji, Japanese, Cyrillic and Hebrew (with or without vowel points); CSV files start with a UTF-8 BOM;
// one comma rule in every amount ("1,5" is 1.5, "1,000" and "1 000" are 1000), full-width digits read as numbers.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/text-any-language.js     (Claude is mocked; nothing leaves the machine)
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
const LONE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const it = o => ({ name: 'Item', portion: '1', kind: 'food', ml: 0, mult: 1, kcal: 100, protein: 1, carbs: 1, fat: 1, fiber: 0, sugar: 0, sodium: 0,
  caffeine: 0, alcohol: false, std: 0, ...o });
const HOOK = 'Object.assign(window, { __t: { S, cleanMeal, sbName, amountIn, num, cutText: typeof cutText === "function" ? cutText : null } });\n';

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    const hooked = src.slice(0, at) + HOOK + src.slice(at);
    const open = async (noSeg) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      if (noSeg) await ctx.addInitScript(() => { Object.defineProperty(Intl, 'Segmenter', { value: undefined, configurable: true }); });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', r => r.abort());
      await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      const page = await ctx.newPage();
      await page.goto(URL0); await page.waitForSelector('#describe');
      return { ctx, page };
    };
    const idb = (page, op, arg) => page.evaluate(([op, a]) => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => {
      const db = r.result, t = db.transaction(['days', 'kv'], 'readwrite'), out = {}, d = new Date(), p = n => String(n).padStart(2, '0');
      const key = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
      if (op === 'key'){ t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false, askPhoto: false }, 'settings'); }
      if (op === 'put') t.objectStore('days').put({ date: key, entries: a }, key);
      if (op === 'get') t.objectStore('days').getAll().onsuccess = ev => { out.entries = ev.target.result.flatMap(x => x.entries); };
      t.oncomplete = () => { db.close(); res(out); }; }; }), [op, arg]);
    const putDay = (page, entries) => idb(page, 'put', entries);
    const entry = (id, title, items) => ({ id, t: Date.now() - 3600e3, type: 'meal', meal: 'snack', title, desc: '', src: 'manual', exact: true,
      reviewed: true, items });

    console.log('A real split: a described meal whose 40th character is inside an emoji');
    {
      const { ctx, page } = await open();
      await idb(page, 'key');
      await page.reload(); await page.waitForSelector('#describe');
      const text = 'a'.repeat(39) + '🍙 rice ball';
      await page.click('#describe'); await page.fill('#ds-text', text); await page.click('#ds-read');
      await page.waitForSelector('#sheet', { state: 'hidden' }); await page.waitForTimeout(400);
      const titles = (await idb(page, 'get')).entries.map(e => e.title), got = { titles }, title = titles[0] || '';
      ok(got.titles && got.titles.length === 1 && !LONE.test(title), `the saved title has no half emoji (${JSON.stringify(title.slice(-3))})`);
      ok(title === 'a'.repeat(39), `it ends before the emoji instead (${title.length} characters)`);
      const shown = await page.evaluate(() => document.querySelector('.etitle') ? document.querySelector('.etitle').textContent : '');
      ok(!LONE.test(shown) && !shown.includes('\uFFFD'), 'the Today row shows no broken character');
      await ctx.close();
    }

    for (const noSeg of [false, true]){
      console.log(noSeg ? 'Cutting text without Intl.Segmenter (older browsers)' : 'Cutting text with Intl.Segmenter');
      const { ctx, page } = await open(noSeg);
      const r = await page.evaluate(() => {
        const { cutText, cleanMeal, sbName } = window.__t, a = n => 'a'.repeat(n);
        const cases = [[a(39) + '🍙', 40], [a(36) + '👨‍👩‍👧', 40], [a(38) + 'e\u0301', 39], [a(9) + 'दि', 10], [a(9) + 'ข้', 10], [a(9) + 'שָׁ', 10],
          [a(37) + '👍🏽', 40], [a(39) + '☕️', 40], ['おにぎり', 2], ['🍙🍙', 3]];
        const cuts = cutText ? cases.map(([s, n]) => cutText(s, n)) : [];
        const m = cleanMeal({ title: a(39) + '🍜 ramen', description: a(239) + '🥢', note: 'これは一文です。'.repeat(50) + '終わり',
          items: [{ name: a(78) + '🍙y', portion: a(59) + '🍚', kcal: 100 }] }, true);
        const sb = sbName({ name: a(79) + '🍛 curry' });
        return { segOn: !!(window.Intl && Intl.Segmenter), cuts, m, sb, fits: cutText ? cutText('🍙 rice', 7) : '', cutOk: !!cutText };
      });
      ok(r.segOn === !noSeg, noSeg ? 'Intl.Segmenter is off in this page' : 'Intl.Segmenter is on in this page');
      ok(r.cutOk && r.cuts.every(c => !LONE.test(c)), `no cut leaves half a surrogate pair (${JSON.stringify(r.cuts.map(c => c.slice(-3)))})`);
      const [emoji, family, acute, deva, thai, heb, skin, vs, ja, two] = r.cuts;
      ok(emoji === 'a'.repeat(39) && acute === 'a'.repeat(38) && deva === 'a'.repeat(9) && thai === 'a'.repeat(9) && heb === 'a'.repeat(9),
        'an emoji, é (e + accent), दि, ข้ and שָׁ are kept whole or left out whole');
      ok(family === 'a'.repeat(36) && skin === 'a'.repeat(37) && vs === 'a'.repeat(39), 'a ZWJ family, a skin tone and ☕️ are not split');
      ok(ja === 'おに' && two === '🍙', `Japanese and emoji-only text cut by character (${ja}, ${two})`);
      ok(r.fits === '🍙 rice', 'text that fits is returned unchanged');
      const m = r.m;
      ok(!LONE.test(m.title) && !LONE.test(m.desc) && !LONE.test(m.items[0].name) && !LONE.test(m.items[0].portion) && !LONE.test(m.note),
        `Claude's title, description, item name, portion and note have no half emoji (${JSON.stringify([m.title.slice(-2), m.items[0].name.slice(-2)])})`);
      ok(m.title.length <= 40 && m.desc.length <= 240 && m.items[0].name.length <= 80 && m.note.length <= 301, 'and keep their length limits');
      ok(m.note.endsWith('。') && !m.note.endsWith('…'), `a long Japanese note ends at a full sentence (…${m.note.slice(-4)})`);
      ok(!LONE.test(r.sb) && r.sb === 'a'.repeat(79), `a Supper Board name cut at 80 drops the whole emoji (${r.sb.length})`);
      await ctx.close();
    }

    console.log('History search in any script');
    {
      const { ctx, page } = await open();
      await putDay(page, [entry('s1', '🍙', [it({ name: '🍙' })]), entry('s2', 'おにぎり', [it({ name: 'おにぎり' })]),
        entry('s3', 'Борщ', [it({ name: 'Борщ' })]), entry('s4', 'שָׁלוֹם salad', [it({ name: 'סָלָט' })]), entry('s5', '☕️ latte', [it({ name: 'Latte' })]),
        entry('s6', 'Café crème', [it({ name: 'Coffee' })]), entry('s7', 'ข้าวผัด', [it({ name: 'ข้าวผัด' })])]);
      await page.reload(); await page.waitForSelector('#describe');
      await page.click('[data-tab=history]'); await page.waitForSelector('input[type=search]');
      const find = async q => { await page.fill('input[type=search]', q); await page.waitForTimeout(150);
        return page.evaluate(() => [...document.querySelectorAll('#results .etitle, #results button')].map(x => x.textContent).join(' | ')); };
      const res = {};
      for (const q of ['🍙', 'ぎり', 'борщ', 'שלום', '☕', 'cafe', 'ข้าว', 'ขาว']) res[q] = await find(q);
      ok(res['🍙'].includes('🍙') && !res['🍙'].includes('おにぎり'), `"🍙" finds the 🍙 entry only (${res['🍙']})`);
      ok(res['ぎり'].includes('おにぎり'), 'part of a Japanese word finds it');
      ok(res['борщ'].includes('Борщ'), 'lower-case Cyrillic finds a capitalized title');
      ok(res['שלום'].includes('שָׁלוֹם'), 'Hebrew without vowel points finds a title written with them');
      ok(res['☕'].includes('latte'), '☕ finds ☕️ (with a variation selector)');
      ok(res.cafe.includes('Café'), '"cafe" still finds "Café"');
      ok(res['ข้าว'].includes('ข้าวผัด') && !res['ขาว'].includes('ข้าวผัด'), 'Thai tone marks still tell words apart');
      await ctx.close();
    }

    console.log('CSV files are UTF-8 with a BOM');
    {
      const { ctx, page } = await open();
      await putDay(page, [entry('c1', 'Café crème', [it({ name: '½ bagel', portion: '½' }), it({ name: 'Member’s Mark almonds', portion: '1 oz' })])]);
      await page.reload(); await page.waitForSelector('#describe');
      await page.click('#tab-settings'); await page.waitForSelector('#csvEntries');
      await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      for (const id of ['#csvEntries', '#csvDays']){
        const [dl] = await Promise.all([page.waitForEvent('download'), page.click(id)]);
        const bytes = fs.readFileSync(await dl.path()), text = bytes.toString('utf8');
        ok(bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF && text.slice(1, 5) === 'Date', `${id}: the file starts with the UTF-8 BOM, then the header`);
        if (id === '#csvEntries') ok(text.includes('Café crème') && text.includes('½ bagel') && text.includes('Member’s Mark almonds'),
          'café, ½ and Member’s Mark are written as UTF-8');
      }
      await ctx.close();
    }

    console.log('One comma rule in every amount');
    {
      const { ctx, page } = await open();
      const r = await page.evaluate(() => {
        const { amountIn, num } = window.__t, k = ['count', 'vol', 'kcal', 'g', 'mg', 'h', 'num'];
        const rows = [['1,5', 1.5], ['0,5', 0.5], ['12,75', 12.75], ['0,500', 0.5], [',5', 0.5], ['1,000', 1000], ['2,500', 2500], ['12,500.5', 12500.5],
          ['1 000', 1000], ['1 000,5', 1000.5], ['１，５', 1.5], ['１５００', 1500], ['१५', 15], ['١٫٥', 1.5]];
        const bad = [];
        for (const [t, want] of rows) for (const kind of k){ const n = amountIn(t, kind, 'ml').n; if (!(Math.abs(n - want) <= 1e-9)) bad.push(`${kind} "${t}" → ${n}`); }
        return { bad, vol: [amountIn('1,5 L', 'vol', 'ml').n, amountIn('2,500 ml', 'vol', 'oz').n, amountIn('0,5 l', 'vol', 'oz').n, amountIn('１，５ Ｌ', 'vol', 'ml').n],
          kcal: [amountIn('1,5k', 'kcal').n, amountIn('2,000 cal', 'kcal').n], refused: ['1,23,456', '1,5,5', '1.5,5'].map(t => amountIn(t, 'count').n),
          claude: [num('2,5 g'), num('1,200'), num('1,200 kcal'), num('0,5'), num(250), num('250 mg'), num('１２'), num('-3')] };
      });
      ok(!r.bad.length, `every kind of amount box reads the same: "1,5" is 1.5, "1,000" and "1 000" are 1000 (${r.bad.slice(0, 6).join('; ') || 'all match'})`);
      ok(JSON.stringify(r.vol) === '[1500,2500,500,1500]', `with units: 1,5 L, 2,500 ml, 0,5 l, １，５ Ｌ (${r.vol})`);
      ok(JSON.stringify(r.kcal) === '[1500,2000]', `calories: 1,5k and 2,000 cal (${r.kcal})`);
      ok(r.refused.every(n => isNaN(n)), 'odd groupings are refused, not guessed');
      ok(JSON.stringify(r.claude) === '[2.5,1200,1200,0.5,250,250,12,0]', `numbers Claude sends as text follow the same rule (${r.claude})`);
      for (const [v, ml] of [['1,5 L', 1500], ['1 000 ml', 1000], ['２５０ ml', 250]]){
        await page.click('#w-other'); await page.waitForSelector('#wo-amt'); await page.fill('#wo-amt', v); await page.click('#wo-add');
        await page.waitForSelector('#sheet', { state: 'hidden', timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(300);
        const got = { ml: (await idb(page, 'get')).entries.map(e => e.items[0].ml) };
        ok((got.ml || []).includes(ml), `water Other "${v}" logs ${ml} ml (${got.ml})`);
        if (await page.$('#sh-close')) await page.click('#sh-close').catch(() => {});
      }
      await ctx.close();
    }
  } catch (e){ failed++; console.log('  FAIL test crashed: ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
