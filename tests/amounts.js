// Regression test for typed amounts ("1/2", "1 1/2", "½", "1,5") and the Supper Board protein add-on calories.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/amounts.js
// Needs Playwright with Chromium and python3 (serves the folder). Exits 1 if anything fails.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = 9100 + Math.floor(Math.random() * 400);
const URL = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;

// the sample payload from docs/fuel-log-handoff.md: 608 cal, 38 g protein per serving, 14 g protein add-on
const SAMPLE = { v: 1, id: '', sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name: 'Skirt Steak', recipeId: 'r-skirt', servingsEaten: 1.5,
  recipeServings: 4, perServing: { kcal: 608, protein: 38, carbs: 6, fat: 49 }, ingredients: null, addOnProtein: 14 };
let nextId = 0;
const sample = () => ({ ...SAMPLE, id: `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}` });
const text = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

// the app keeps its state private, so read what it saved straight from IndexedDB
const dbRead = pg => pg.evaluate(() => new Promise((res, rej) => {
  const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
  r.onsuccess = () => {
    const db = r.result, out = { entries: [] };
    const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { out.entries = ev.target.result.flatMap(d => d.entries); };
    t.oncomplete = () => { db.close(); res(out); };
  };
}));

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const errors = [];
    // a fresh phone (new context) per area, so saved data from one part never leaks into another
    const open = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      pg.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await pg.goto(URL); await pg.waitForSelector('#sbPaste');
      return { ctx, pg };
    };
    const noSide = async (pg, label) => ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll at 390 px: ${label}`);
    const sheetGone = pg => pg.waitForSelector('#sheet', { state: 'hidden' });

    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };

    // parseAmount lives inside the app, so exercise it through the Supper Board servings box (608 cal per serving, 1 to 20 allowed)
    await section('Typed amounts are read the same way everywhere', async () => {
      const { ctx, pg } = await open();
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', text(sample())); await pg.click('#sb-read'); await pg.waitForSelector('#sb-add');
      const good = [['2', 1216], ['0.5', 304], ['.5', 304], ['1,5', 912], ['0,5', 304], ['1/2', 304], ['1 1/2', 912], ['3/4', 456], ['½', 304], ['1½', 912], ['1 ½', 912], ['¼', 152],
        ['¾', 456], [' 2 ', 1216], ['1.5 servings', 912], ['2x', 1216]];
      for (const [t, kcal] of good){
        await pg.fill('#sb-serv', t);
        const got = (await pg.textContent('#sb-tot')).replace(/,/g, '');
        ok(new RegExp(`^${kcal} cal`).test(got), `${JSON.stringify(t)} is read as ${kcal / 608} servings (${kcal} cal)`);
      }
      for (const t of ['', 'abc', '1/0', '-2', '1//2', '1/2/3', '12abc34', '1.2.3', 'Infinity', '1e5', '0', '21', '1/']){
        await pg.fill('#sb-serv', t);
        ok(await pg.isDisabled('#sb-add'), `${JSON.stringify(t)} is refused (Add is off)`);
      }
      await ctx.close();
    });

    await section('Label servings', async () => {
      const { ctx, pg } = await open();
      await pg.route('https://api.anthropic.com/**', route => {
        const per = { name: 'Granola bar', portion: '1 bar', kind: 'food', kcal: 230, protein: 5, carbs: 30, fat: 10 };
        const r = { name: 'Granola bar', serving_size: '1 bar', servings_per_container: 6, note: '', per_serving: per };
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
          content: [{ type: 'text', text: JSON.stringify(r) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
      });
      await pg.evaluate(() => new Promise(res => {
        const r = indexedDB.open('fuel-log');
        r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.oncomplete = () => { r.result.close(); res(); }; };
      }));
      await pg.reload(); await pg.waitForSelector('#sbPaste');
      const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
      const label = async () => { await pg.setInputFiles('#labelcam', { name: 'label.png', mimeType: 'image/png', buffer: PNG }); await pg.waitForSelector('#lb-custom'); };
      await label();
      await pg.fill('#lb-custom', '1/2');
      ok(/115 cal/.test(await pg.textContent('#lb-tot')), 'typing 1/2 servings shows 115 cal (not 2,760)');
      await noSide(pg, 'label sheet');
      await pg.click('#saveLabel'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      ok(e.length === 1 && e[0].items[0].mult === 0.5, 'saved with half a serving' + (e.length ? ` (mult ${e[0].items[0].mult})` : ''));
      await label();
      await pg.fill('#lb-custom', '1 1/2'); await pg.click('#saveLabel'); await sheetGone(pg); await pg.waitForTimeout(300);
      e = (await dbRead(pg)).entries;
      ok(e.length === 2 && e.some(x => x.items[0].mult === 1.5), '1 1/2 saves as 1.5 servings');
      await label();
      await pg.fill('#lb-custom', 'lots'); await pg.click('#saveLabel');
      await pg.waitForSelector('#sheet-panel .err');
      ok(/number/i.test(await pg.textContent('#sheet-panel .err')), 'unreadable servings shows an error');
      ok((await dbRead(pg)).entries.length === 2, 'and nothing is logged for it');
      await ctx.close();
    });

    await section('Supper Board servings and protein add-on', async () => {
      const { ctx, pg } = await open();
      const paste = async p => {
        await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', text(p));
        await pg.click('#sb-read'); await pg.waitForSelector('#sb-add');
      };
      await paste(sample());
      await pg.fill('#sb-serv', '1/2');
      ok(/304 cal/.test(await pg.textContent('#sb-tot')), 'servings 1/2: 304 cal (608 x 0.5), not 7,296');
      ok(!(await pg.isDisabled('#sb-add')), 'Add stays enabled for 1/2');
      await pg.fill('#sb-serv', '1 1/2');
      ok(/912 cal/.test(await pg.textContent('#sb-tot')), 'servings 1 1/2: 912 cal');
      await pg.fill('#sb-serv', '½');
      ok(/304 cal/.test(await pg.textContent('#sb-tot')), 'servings ½: 304 cal');
      await pg.fill('#sb-serv', 'abc');
      ok(await pg.isDisabled('#sb-add'), 'unreadable servings: Add is off');
      await pg.fill('#sb-serv', '1.5');
      ok(/about/i.test(await pg.textContent('label[for="sb-addon"]')), 'the add-on label says "about"');
      await pg.check('#sb-addon');
      const t = await pg.textContent('#sb-tot');
      ok(/996 cal/.test(t) && /Protein 78 g/.test(t), 'add-on on: 912 + 14 g x 4 x 1.5 = 996 cal, protein 78 g (got ' + t.replace(/\s+/g, ' ') + ')');
      await noSide(pg, 'Supper Board sheet');
      await pg.click('#sb-add'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      ok(e.length === 1 && e[0].items[0].kcal === 996 && e[0].items[0].protein === 78, 'the add-on calories are what gets saved (996 cal)' + (e.length ? ` (got ${e[0].items[0].kcal})` : ''));
      await paste(sample());
      await pg.fill('#sb-serv', '1/2'); await pg.click('#sb-add'); await sheetGone(pg); await pg.waitForTimeout(300);
      e = (await dbRead(pg)).entries;
      ok(e.length === 2 && e.some(x => x.items[0].kcal === 304), '1/2 serving is saved as 304 cal');
      await ctx.close();
    });

    await section('Manual numbers', async () => {
      const { ctx, pg } = await open();
      const manual = async () => { await pg.click('#describe'); await pg.waitForSelector('#mn-kcal'); };
      await manual();
      await noSide(pg, 'manual sheet');
      await pg.fill('#mn-name', 'Half a gel'); await pg.fill('#mn-kcal', '1/2'); await pg.fill('#mn-protein', '1,5');
      await pg.click('#mn-add'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      const got = e.length ? ` (got ${e[0].items[0].kcal}, ${e[0].items[0].protein})` : '';
      ok(e.length === 1 && e[0].items[0].kcal === 0.5 && e[0].items[0].protein === 1.5, 'Calories 1/2 saves 0.5 (not 12) and Protein 1,5 saves 1.5' + got);
      await manual();
      await pg.fill('#mn-name', 'Mystery'); await pg.fill('#mn-kcal', '2 and a bit'); await pg.click('#mn-add');
      await pg.waitForSelector('#sheet-panel .err');
      ok(/number|read/i.test(await pg.textContent('#sheet-panel .err')), 'unreadable Calories shows an error');
      ok((await dbRead(pg)).entries.length === 1, 'and nothing is logged for it');
      await ctx.close();
    });

    await section('Water, Other', async () => {
      const { ctx, pg } = await open();
      const other = async v => { await pg.click('#w-other'); await pg.waitForSelector('#wo-amt'); await pg.fill('#wo-amt', v); await pg.click('#wo-add'); };
      await other('1/2'); await sheetGone(pg); await pg.waitForTimeout(300);
      let e = (await dbRead(pg)).entries;
      ok(e.length === 1 && e[0].items[0].ml === 15, 'half an ounce is 15 ml (not 12 oz = 355 ml)' + (e.length ? ` (got ${e[0].items[0].ml})` : ''));
      await other('1 1/2'); await sheetGone(pg); await pg.waitForTimeout(300);
      e = (await dbRead(pg)).entries;
      ok(e.length === 2 && e.some(x => x.items[0].ml === 44), '1 1/2 oz is 44 ml');
      await pg.click('#w-other'); await pg.waitForSelector('#wo-amt');
      await pg.fill('#wo-amt', 'lots'); await pg.click('#wo-add');
      await pg.waitForSelector('#sheet-panel .err');
      ok((await dbRead(pg)).entries.length === 2, 'unreadable amount logs nothing');
      await ctx.close();
    });

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e){
    failed++;
    console.log('FAIL (exception) ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
