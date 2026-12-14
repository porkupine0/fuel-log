// Smoke test for "Paste from Supper Board". Run from the repo root:  node tests/smoke.js
// Needs Playwright with Chromium (require('playwright')) and python3 (serves the folder). Screenshots go to SHOT_DIR
// (default: a temp folder, printed at the end). Exits 1 if anything fails.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = 8700 + Math.floor(Math.random() * 200);
const SHOTS = process.env.SHOT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'fuel-log-shots-'));
fs.mkdirSync(SHOTS, { recursive: true });

const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;

// the sample payload from docs/fuel-log-handoff.md
const SAMPLE = { v: 1, id: '11111111-2222-4333-8444-555555555555', sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name: '15-Minute Grilled Skirt Steak',
  recipeId: 'r-skirt', servingsEaten: 1.5, recipeServings: 4, perServing: { kcal: 608, protein: 38, carbs: 6, fat: 49 }, ingredients: null, addOnProtein: 14, somethingNew: 'ignored' };
const NONUM = { v: 1, id: '99999999-aaaa-4bbb-8ccc-dddddddddddd', sentAt: new Date().toISOString(), date: TODAY, meal: 'lunch', name: 'Grandma Lentil Soup',
  recipeId: null, servingsEaten: 2, recipeServings: 6, perServing: null, ingredients: ['1 cup lentils', '2 carrots', '1 onion'] };
const text = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(`http://127.0.0.1:${PORT}/index.html`); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.goto(`http://127.0.0.1:${PORT}/index.html`);
    await page.waitForSelector('#sbPaste');
    const shot = n => page.screenshot({ path: path.join(SHOTS, n + '.png') });
    // the app keeps its state private, so read what it saved straight from IndexedDB
    const dbRead = pg => pg.evaluate(() => new Promise((res, rej) => {
      const r = indexedDB.open('fuel-log'); r.onerror = () => rej(r.error);
      r.onsuccess = () => {
        const db = r.result, out = { entries: [], kv: {} };
        const t = db.transaction(['days', 'kv']);
        t.objectStore('days').getAll().onsuccess = ev => { out.entries = ev.target.result.flatMap(d => d.entries); };
        const c = t.objectStore('kv').openCursor(); c.onsuccess = () => { const x = c.result; if (x){ out.kv[x.key] = x.value; x.continue(); } };
        t.oncomplete = () => { db.close(); res(out); };
      };
    }));
    const noSideScroll = async label => ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll: ${label}`);
    // the clipboard is not readable here, so tapping the button must fall back to the paste box
    const paste = async t => {
      await page.click('#sbPaste');
      await page.waitForSelector('#sb-text');
      await page.fill('#sb-text', t);
      await page.click('#sb-read');
    };

    console.log('Today screen');
    await noSideScroll('today');
    await shot('01-today');

    console.log('Paste the contract sample');
    await paste(text(SAMPLE));
    await page.waitForSelector('#sb-add');
    await noSideScroll('review sheet');
    await shot('02-review');
    ok((await page.inputValue('#sb-name')) === SAMPLE.name, 'review shows the name');
    ok((await page.inputValue('#sb-serv')) === '1.5', 'servings prefilled with 1.5');
    ok((await page.getAttribute('#sbm-dinner', 'aria-pressed')) === 'true', 'meal preselected: dinner');
    ok(/912 cal/.test(await page.textContent('#sb-tot')), 'total is 912 cal (608 x 1.5)');
    ok(!(await page.isChecked('#sb-addon')), 'protein add-on is off by default');
    await page.check('#sb-addon');
    ok(/Protein 78 g/.test(await page.textContent('#sb-tot')), 'add-on on: protein 57 + 21 = 78 g');
    await page.uncheck('#sb-addon');
    await page.fill('#sb-serv', '2');
    ok(/1,216 cal/.test(await page.textContent('#sb-tot')), 'editing servings to 2 updates the total (1,216 cal)');
    await page.fill('#sb-serv', '1.5');
    ok(/Protein 57 g · Carbs 9 g · Fat 73.5 g/.test(await page.textContent('#sb-tot')), 'macros are 57 / 9 / 73.5');
    await page.click('#sb-add');
    await page.waitForSelector('.entry');
    const title = await page.textContent('.entry .etitle');
    ok(title.includes(SAMPLE.name), 'entry appears on Today');
    ok((await page.textContent('.entry .ekcal')).trim() === '912', 'entry shows 912 cal');
    await shot('03-added');
    await noSideScroll('today with entry');
    await page.waitForTimeout(300);
    const db1 = await dbRead(page);
    ok(db1.entries.length === 1, 'exactly one entry stored');
    const e = db1.entries[0];
    ok(e && e.src === 'supperboard' && e.sbId === SAMPLE.id && e.meal === 'dinner' && e.exact === false && e.reviewed === true, 'entry has src supperboard, sbId, meal, exact false, reviewed true');
    const it = e && e.items[0];
    ok(it && it.kcal === 912 && it.protein === 57 && it.carbs === 9 && it.fat === 73.5 && it.portion === '1½ of 4 servings' && it.kind === 'food', 'item numbers and portion "1½ of 4 servings"');
    ok(Array.isArray(db1.kv.sbImported) && db1.kv.sbImported.includes(SAMPLE.id), 'the id is saved in the kv store (sbImported)');

    console.log('Pasting the same one again');
    await paste(text(SAMPLE));
    await page.waitForSelector('#sheet-panel .err');
    ok(/Already logged/.test(await page.textContent('#sheet-panel .err')), 'second paste says "Already logged"');
    await shot('04-duplicate');
    ok((await dbRead(page)).entries.length === 1, 'still one entry');
    await page.click('#sh-close');

    console.log('Newer contract version');
    await paste(text({ ...SAMPLE, id: 'v2-id', v: 2 }));
    await page.waitForSelector('#sheet-panel .err');
    ok(/Update Fuel Log to read this/.test(await page.textContent('#sheet-panel .err')), 'v 2 says "Update Fuel Log to read this"');
    await page.fill('#sb-text', text({ ...SAMPLE, id: 'bad-1', servingsEaten: 25 }));
    await page.click('#sb-read');
    ok(/Couldn't read/.test(await page.textContent('#sheet-panel .err')), 'servingsEaten above 20 is refused');
    await page.click('#sh-close');
    ok((await dbRead(page)).entries.length === 1, 'nothing was logged by those');

    console.log('No numbers, no API key');
    ok(await page.isVisible('#keyTip') && !(await dbRead(page)).kv.secret, 'no API key set');
    await paste(text(NONUM));
    await page.waitForSelector('#sb-man');
    await noSideScroll('review sheet without numbers');
    await shot('05-nonumbers');
    ok(await page.isVisible('#sb-man') && !(await page.isVisible('#sb-est')), 'offers "Enter the numbers", no Claude estimate');
    await page.click('#sb-man');
    await page.waitForSelector('#mn-name');
    ok((await page.inputValue('#mn-name')) === NONUM.name, 'manual form opens with the name filled in');
    ok((await page.getAttribute('#mm-lunch', 'aria-pressed')) === 'true', 'manual form has the payload meal (lunch)');
    await noSideScroll('manual form');
    await shot('06-manual');
    await page.fill('#mn-kcal', '310'); await page.fill('#mn-protein', '18');
    await page.click('#mn-add');
    await page.waitForTimeout(300);
    const db2 = await dbRead(page), man = db2.entries.find(x => x.sbId === NONUM.id);
    ok(man && man.src === 'supperboard' && man.exact === false && man.items[0].kcal === 310 && man.items[0].portion === '2 of 6 servings' && man.title === NONUM.name && man.meal === 'lunch', 'the manual one is saved as a Supper Board entry (kcal 310, "2 of 6 servings", lunch)');
    ok(db2.kv.sbImported.includes(NONUM.id), 'and its id is in sbImported');
    await paste(text(NONUM));
    await page.waitForSelector('#sheet-panel .err');
    ok(/Already logged/.test(await page.textContent('#sheet-panel .err')), 'the manual one is refused as a duplicate too');
    await page.click('#sh-close');

    console.log('Two in one paste, Not now and Discard');
    const A = { ...SAMPLE, id: 'multi-a', name: 'Meal A' }, B = { ...SAMPLE, id: 'multi-b', name: 'Meal B' };
    await paste(`${text(A)}\n\n${text(B)}\n`);
    await page.waitForSelector('#sb-later');
    ok((await page.inputValue('#sb-name')) === 'Meal A' && /1 more waiting/.test(await page.textContent('#sheet-title')), 'first of two shown, "1 more waiting"');
    await page.click('#sb-later');
    await page.waitForFunction(() => document.querySelector('#sb-name') && document.querySelector('#sb-name').value === 'Meal B');
    await page.click('#sb-discard');
    await page.waitForSelector('#sheet', { state: 'hidden' });
    ok(!(await page.isVisible('#sbWaiting')), 'nothing left waiting');
    const db3 = await dbRead(page);
    ok(!db3.kv.sbImported.includes('multi-a') && !db3.kv.sbImported.includes('multi-b') && db3.entries.length === 2, 'Not now and Discard log nothing and mark nothing');

    console.log('Closing with the X leaves the rest waiting on Today');
    await paste(`${text({ ...SAMPLE, id: 'multi-c', name: 'Meal C' })}\n${text({ ...SAMPLE, id: 'multi-d', name: 'Meal D' })}`);
    await page.waitForSelector('#sb-later');
    await page.click('#sh-close');
    await page.waitForSelector('#sbWaiting');
    ok(/Meal D/.test(await page.textContent('#sbWaiting')), 'banner offers the one still waiting');
    await noSideScroll('banner');
    await shot('07-waiting');
    await page.click('#sbReviewBtn');
    await page.waitForSelector('#sb-name');
    ok((await page.inputValue('#sb-name')) === 'Meal D', 'Review opens the next one');
    await page.click('#sb-discard');
    await page.waitForSelector('#sheet', { state: 'hidden' });

    console.log('Backup and restore with a Supper Board entry');
    await page.click('[data-tab="settings"]');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#backupFile')]);
    const file = path.join(SHOTS, 'backup.json');
    await dl.saveAs(file);
    const bk = JSON.parse(fs.readFileSync(file, 'utf8')), bents = bk.days.flatMap(d => d.entries).filter(x => x.src === 'supperboard');
    ok(bents.length === 2 && bents.some(x => x.sbId === SAMPLE.id) && bk.sbImported.includes(SAMPLE.id), 'backup file has both entries with src and sbId, plus the id list');
    const oldFile = path.join(SHOTS, 'backup-old.json'), old = { ...bk }; delete old.sbImported;
    fs.writeFileSync(oldFile, JSON.stringify(old));
    for (const [label, f] of [['new backup', file], ['old backup (no sbImported)', oldFile]]){
      const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      const pg = await ctx2.newPage();
      await pg.goto(`http://127.0.0.1:${PORT}/index.html`);
      await pg.waitForSelector('#sbPaste');
      await pg.click('[data-tab="settings"]');
      await pg.setInputFiles('#restorefile', f);
      await pg.waitForFunction(() => /Restored 2 entries/.test(document.getElementById('toast').textContent));
      const r = await dbRead(pg);
      ok(r.entries.filter(x => x.src === 'supperboard' && x.sbId).length === 2, `${label}: restored, Supper Board entries intact`);
      await pg.click('[data-tab="today"]');
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text');
      await pg.fill('#sb-text', text(SAMPLE)); await pg.click('#sb-read');
      await pg.waitForSelector('#sheet-panel .err');
      ok(/Already logged/.test(await pg.textContent('#sheet-panel .err')), `${label}: the restored id is still refused as a duplicate`);
      await ctx2.close();
    }

    console.log('No numbers, with an API key (Claude is mocked)');
    {
      const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
      const pg = await ctx3.newPage();
      let sent = '';
      await pg.route('https://api.anthropic.com/**', route => {
        try { sent = JSON.stringify(JSON.parse(route.request().postData()).messages); } catch (e){}
        const meal = { title: 'Lentil soup', description: 'Soup', confidence: 'medium', note: '', items: [{ name: 'Lentil soup', portion: '2 bowls', kind: 'food', kcal: 420, protein: 24, carbs: 70, fat: 4 }] };
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
          content: [{ type: 'text', text: JSON.stringify(meal) }], usage: { input_tokens: 1, output_tokens: 1 } }) });
      });
      await pg.goto(`http://127.0.0.1:${PORT}/index.html`);
      await pg.waitForSelector('#sbPaste');
      await pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret'); t.oncomplete = () => { r.result.close(); res(); }; }; }));
      await pg.reload();
      await pg.waitForSelector('#sbPaste');
      await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text');
      await pg.fill('#sb-text', text(NONUM)); await pg.click('#sb-read');
      await pg.waitForSelector('#sb-est');
      ok(await pg.isVisible('#sb-man'), 'with a key: "Estimate with Claude" and "Enter the numbers myself"');
      await pg.click('#sb-est');
      await pg.waitForSelector('#saveEdit');
      ok(/Grandma Lentil Soup; ate 2 of 6 servings of the recipe; ingredients: 1 cup lentils, 2 carrots, 1 onion/.test(sent), 'Claude is asked about "<name>; ate 2 of 6 servings of the recipe; ingredients: ..."');
      ok((await pg.inputValue('#ed-title')) === NONUM.name, 'the check sheet keeps the Supper Board name');
      await noSideScroll('estimate check sheet');
      await pg.screenshot({ path: path.join(SHOTS, '08-estimate.png') });
      ok(!(await dbRead(pg)).entries.length, 'nothing is logged until the estimate is accepted');
      await pg.click('#saveEdit');
      await pg.waitForSelector('#sheet', { state: 'hidden' });
      await pg.waitForTimeout(300);
      const r = await dbRead(pg), x = r.entries[0];
      ok(r.entries.length === 1 && x.src === 'supperboard' && x.sbId === NONUM.id && x.meal === 'lunch' && x.title === NONUM.name && x.items[0].kcal === 420 && x.exact === false, 'accepted estimate is saved as a Supper Board entry (lunch, 420 cal)');
      ok(r.kv.sbImported.includes(NONUM.id), 'and its id is in sbImported');
      await ctx3.close();
    }

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
    console.log(`\nScreenshots: ${SHOTS}`);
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
