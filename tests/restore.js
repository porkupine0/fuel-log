// Regression tests: restore repair (entries without ids, bad items, the "couldn't be read" count), "Not now" on a pasted Supper Board meal,
// Undo on "Remove last" water, and the one-time "Set your targets" banner. Claude is mocked (nothing leaves the test).
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/restore.js
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 11400 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };

async function waitForServer(){
  for (let i = 0; i < 50; i++){
    try { const r = await fetch(URL0); if (r.ok) return; } catch (e){}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('server did not start');
}

const pad = n => String(n).padStart(2, '0');
const d0 = new Date(), TODAY = `${d0.getFullYear()}-${pad(d0.getMonth() + 1)}-${pad(d0.getDate())}`;
const noon = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate(), 12).getTime();
const item = (name, kcal) => ({ name, portion: '1', kind: 'food', kcal, protein: 1, carbs: 1, fat: 1 });
const sb = (id, name) => ({ v: 1, id, sentAt: new Date().toISOString(), date: TODAY, meal: 'dinner', name, recipeId: 'r-1', servingsEaten: 1, recipeServings: 4,
  perServing: { kcal: 500, protein: 30, carbs: 40, fat: 20 }, ingredients: null });
const sbText = p => `Supper Board → Fuel Log: 1 serving of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const src = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), at = src.lastIndexOf('})();');
    if (at < 0) throw new Error('could not find the end of the app script');
    const hooked = src.slice(0, at) + 'Object.assign(window, { S, render, restoreText, saveKV, saveMeta });\n' + src.slice(at);

    const newPage = async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
      const page = await ctx.newPage(), errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
      await page.route('**/index.html', route => route.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
      await page.route('https://api.anthropic.com/**', route => route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
      await page.goto(URL0); await page.waitForSelector('#describe');
      return { ctx, page, errors };
    };
    const toastText = page => page.evaluate(() => { const t = document.getElementById('toast'); return t && !t.hidden ? t.textContent : ''; });
    const stored = page => page.evaluate(() => new Promise(res => {
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => { const q = r.result.transaction('days').objectStore('days').getAll(); q.onsuccess = () => { r.result.close(); res(q.result.flatMap(d => d.entries)); }; };
    }));
    const noSide = async (page, label) => ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll: ${label}`);
    const settle = page => page.waitForTimeout(300);

    // ------------------------------------------------------------ #5 restore keeps entries without an id
    {
      console.log('Restore: entries without an id, bad items, unreadable entries');
      const { page, errors } = await newPage();
      const good = { id: 'keep-1', t: noon, type: 'meal', meal: 'lunch', title: 'Oatmeal', items: [item('Oatmeal', 300)] };
      const noId1 = { t: noon + 60000, type: 'meal', meal: 'lunch', title: 'Chicken rice', items: [item('Chicken rice', 650)] };
      const noId2 = { t: noon + 120000, type: 'meal', meal: 'snack', title: 'Apple', items: [item('Apple', 95)] };
      const badItems = { id: 'items-1', t: noon + 180000, type: 'meal', meal: 'snack', title: 'Mystery', items: 'oops' };
      const backup = { kind: 'fuel-log-backup', version: 1, days: [{ date: TODAY, entries: [good, noId1, noId2, badItems, null, 'text', 42] }, { date: TODAY, entries: 'nope' }] };
      const text = JSON.stringify(backup);
      ok(await page.evaluate(t => restoreText(t), text), 'the restore is accepted');
      await settle(page);
      const t1 = await toastText(page), a = await stored(page);
      ok(a.length === 4, 'all four readable entries are kept (' + a.length + ')');
      ok(a.some(e => e.id === 'keep-1' && e.title === 'Oatmeal' && e.items[0].kcal === 300), 'an entry with an id is unchanged');
      ok(a.every(e => e.id && Array.isArray(e.items)), 'every kept entry has an id and an items array');
      const m = a.find(e => e.id === 'items-1');
      ok(m && Array.isArray(m.items) && m.items.length === 0, 'non-array items become []');
      ok(/Restored 4 entries/.test(t1), 'the toast says what was restored: ' + t1);
      ok(/4 days or entries couldn't be read/.test(t1), "the toast says 4 days or entries couldn't be read (null, text, 42 and the bad day)");
      const ids1 = a.map(e => e.id).sort();
      await page.evaluate(t => restoreText(t), text); await settle(page);
      const b = await stored(page), t2 = await toastText(page);
      ok(b.length === 4 && JSON.stringify(b.map(e => e.id).sort()) === JSON.stringify(ids1), 'restoring the same backup again adds nothing');
      ok(/Nothing new/.test(t2), 'the second toast says nothing new: ' + t2);
      // the same entry without an id on a different day or time is a different entry
      const other = { kind: 'fuel-log-backup', days: [{ date: TODAY, entries: [{ t: noon + 999000, type: 'meal', title: 'Chicken rice', items: [item('Chicken rice', 650)] }] }] };
      await page.evaluate(t => restoreText(t), JSON.stringify(other)); await settle(page);
      ok((await stored(page)).length === 5, 'a different time gets its own id');
      const clean = { kind: 'fuel-log-backup', days: [{ date: TODAY, entries: [{ id: 'z9', t: noon + 5, type: 'meal', title: 'Pear', items: [item('Pear', 100)] }] }] };
      await page.evaluate(t => restoreText(t), JSON.stringify(clean)); await settle(page);
      ok(!/couldn't be read/.test(await toastText(page)), 'a clean backup does not mention unreadable entries');
      await noSide(page, 'after restore');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await page.context().close();
    }

    // ------------------------------------------------------------ an entry with neither id nor time, on a valid day
    {
      console.log('Restore: an entry with neither id nor time is kept at noon, and restoring twice adds 0');
      const { page, errors } = await newPage();
      const day = '2026-03-04', dayNoon = new Date(2026, 2, 4, 12).getTime();
      const a = { type: 'meal', meal: 'lunch', title: 'Soup', items: [item('Soup', 200)] };
      const b = { type: 'meal', meal: 'lunch', title: 'Soup', items: [item('Soup', 350)] };
      const c = { type: 'meal', meal: 'snack', title: 'Pear', items: [item('Pear', 100)] };
      const text = JSON.stringify({ kind: 'fuel-log-backup', version: 1, days: [{ date: day, entries: [a, b, c] }] });
      ok(await page.evaluate(t => restoreText(t), text), 'the restore is accepted');
      await settle(page);
      let got = (await stored(page)).filter(e => e.title === 'Soup' || e.title === 'Pear');
      ok(got.length === 3, 'all three entries are kept (' + got.length + ')');
      ok(got.every(e => e.t === dayNoon), 'each is at noon of its day');
      ok(new Set(got.map(e => e.id)).size === 3, 'two soups with different items get different ids');
      ok(!/couldn't be read/.test(await toastText(page)), "nothing is reported as unreadable: " + await toastText(page));
      await page.evaluate(t => restoreText(t), text); await settle(page);
      got = (await stored(page)).filter(e => e.title === 'Soup' || e.title === 'Pear');
      ok(got.length === 3, 'restoring the same file again adds nothing (' + got.length + ')');
      ok(/Nothing new/.test(await toastText(page)), 'and says so: ' + await toastText(page));
      const noDay = JSON.stringify({ kind: 'fuel-log-backup', version: 1, days: [{ date: 'nope', entries: [{ type: 'meal', title: 'Lost', items: [] }] }] });
      await page.evaluate(t => restoreText(t), noDay); await settle(page);
      ok(/1 day or entry couldn't be read/.test(await toastText(page)), "with no time and no valid day it still can't be placed: " + await toastText(page));
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await page.context().close();
    }

    // ------------------------------------------------------------ #4 "Not now" on a pasted meal
    {
      console.log('Supper Board paste: "Not now" keeps the meal');
      const { page, errors } = await newPage();
      const paste = async p => { await page.click('#sbPaste'); await page.waitForSelector('#sb-text'); await page.fill('#sb-text', sbText(p)); await page.click('#sb-read'); };
      const A = sb('aaaaaaaa-0000-4000-8000-000000000001', 'Lemon Chicken'), B = sb('bbbbbbbb-0000-4000-8000-000000000002', 'Beef Stew');
      await paste(A); await page.waitForSelector('#sb-later');
      await page.click('#sb-later'); await settle(page);
      ok(await page.locator('#sb-later').count() === 0, 'the review sheet closes');
      ok(await page.locator('#sbWaiting').count() === 1 && /Lemon Chicken/.test(await page.locator('#sbWaiting').innerText()), 'the Today banner offers the pasted meal again');
      ok(await page.evaluate(() => S.sbQ.length) === 1, 'it is still in the queue');
      await noSide(page, 'banner');
      await page.click('#sbReviewBtn'); await page.waitForSelector('#sb-later');
      ok(await page.evaluate(() => S.sheet && S.sheet.kind === 'sb' && S.sheet.p.name) === 'Lemon Chicken', 'Review opens it again');
      await page.click('#sh-close'); await settle(page);
      ok(await page.locator('#sbWaiting').count() === 1, 'closing the sheet with X also keeps it');
      // two meals: "Not now" on each ends with both waiting and no endless loop
      await paste(B); await page.waitForSelector('#sb-later');
      ok(await page.evaluate(() => S.sheet.p.name) === 'Beef Stew', 'a newly pasted meal is reviewed first');
      await page.click('#sb-later'); await settle(page);
      ok(await page.evaluate(() => S.sheet === null), 'after "Not now" on the newest meal only put-off meals are left, so the sheet stays closed');
      ok(await page.locator('#sb-later').count() === 0, 'with only put-off meals left the sheet stays closed');
      ok(await page.evaluate(() => S.sbQ.length) === 2, 'both meals are still waiting');
      ok(/2 meals/.test(await page.locator('#sbWaiting').innerText()), 'the banner counts both');
      // add one, the other stays
      await page.click('#sbReviewBtn'); await page.waitForSelector('#sb-add'); await page.click('#sb-add'); await settle(page);
      const e = await stored(page);
      ok(e.length === 1 && e[0].src === 'supperboard', 'adding logs the meal');
      ok(await page.evaluate(() => S.sbQ.length) === 1, 'the other meal is still waiting');
      ok(await page.locator('#sbWaiting').count() === 1, 'and still offered on Today');
      await page.click('[data-act="sbClearQ"]').catch(() => {});
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await page.context().close();
    }

    // ------------------------------------------------------------ #8 "Remove last" water has Undo
    {
      console.log('Water: "Remove last" has Undo');
      const { page, errors } = await newPage();
      await page.click('[data-act="water"]'); await settle(page);
      if (await page.locator('#toast-more').count()){ await page.click('#toast-more'); await settle(page); } // before 4 AM it went on yesterday
      const before = await stored(page);
      ok(before.length === 1 && before[0].type === 'water', 'one water entry');
      await page.click('#undoWater'); await settle(page);
      ok((await stored(page)).length === 0, 'Remove last removes it');
      ok(await page.locator('#toast-undo').count() === 1 && /Removed the last water/.test(await toastText(page)), 'the toast offers Undo');
      await page.click('#toast-undo'); await settle(page);
      const back = await stored(page);
      ok(back.length === 1 && back[0].id === before[0].id && back[0].t === before[0].t, 'Undo brings back the same water entry');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await page.context().close();
    }

    // ------------------------------------------------------------ #7 "Set your targets" banner
    {
      console.log('Set your targets banner');
      let { page, errors, ctx } = await newPage();
      ok(await page.locator('#setupCard').count() === 1, 'shown when settings were never saved');
      await noSide(page, 'targets banner');
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: path.join(process.env.SHOT_DIR || require('os').tmpdir(), 'targets-banner.png') });
      await page.click('#goTargets'); await settle(page);
      ok(await page.locator('#helper').count() === 1 && await page.evaluate(() => document.getElementById('helper').open), 'the button opens the target helper on Settings');
      await page.click('#tab-today'); await settle(page);
      ok(await page.locator('#setupCard').count() === 1, 'still there until targets are saved');
      await page.click('#tab-settings'); await page.click('#useHelper'); await settle(page);
      await page.evaluate(() => { S.apiKey = 'sk-test'; }); // the card also covers the optional key, so it is gone only when that is set too
      await page.click('#tab-today'); await settle(page);
      ok(await page.locator('#setupCard').count() === 0, 'gone once targets are saved (and a key is set)');
      await ctx.close();

      ({ page, errors, ctx } = await newPage());
      await page.click('#setupDone'); await settle(page);
      ok(await page.locator('#setupCard').count() === 0, '"Not now" dismisses it');
      await page.reload(); await page.waitForSelector('#describe');
      ok(await page.locator('#setupCard').count() === 0, 'and it stays dismissed after a reload');
      ok(!await page.evaluate(() => S.meta.settingsSaved), 'dismissing does not pretend settings were saved');
      await ctx.close();

      // someone who saved settings never sees it
      ({ page, errors, ctx } = await newPage());
      await page.evaluate(() => { S.meta.settingsSaved = true; S.settings.kcal = 2500; S.apiKey = 'sk-test';
        return Promise.all([saveMeta(), saveKV('settings', S.settings), saveKV('secret', 'sk-test')]); });
      await page.reload(); await page.waitForSelector('#describe');
      ok(await page.locator('#setupCard').count() === 0, 'never shown when settings were saved');
      ok(!errors.length, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
      await ctx.close();
    }
  } catch (e){
    failed++; console.log('  FAIL ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : '\nAll restore checks passed');
  process.exit(failed ? 1 : 0);
})();
