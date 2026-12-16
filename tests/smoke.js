// Smoke test for "Paste from Supper Board" and the Supper Board inbox (Firebase is faked by tests/fbmock.js).
// Run from the repo root:  node tests/smoke.js
// Needs Playwright with Chromium (require('playwright')) and python3 (serves the folder). Screenshots go to SHOT_DIR
// (default: a temp folder, printed at the end). Exits 1 if anything fails.
const { chromium } = require('playwright');
require('./_cspguard');
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 8700 + Math.floor(Math.random() * 200); // run-all.js gives each file its own
const FBMOCK = fs.readFileSync(path.join(__dirname, 'fbmock.js'), 'utf8');
const FB_URL = /gstatic\.com\/firebasejs\//;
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

// ---------------------------------------------------------------------------------------------
// Supper Board inbox: fuelInbox/{uid}/items, with the fake Firebase
async function inboxTests(browser, errors){
  console.log('Supper Board inbox (fake Firebase)');
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  let fbHits = 0;
  await ctx.route(FB_URL, r => { fbHits++; r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FBMOCK }); });
  const pg = await ctx.newPage();
  pg.on('pageerror', e => errors.push('inbox: ' + e));
  pg.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push('inbox: ' + m.text()); });
  const P = (id, name, extra) => ({ ...SAMPLE, id, name, sentAt: new Date().toISOString(), uid: 'u1', ...extra });
  const docs = () => pg.evaluate(() => JSON.parse(localStorage.getItem('__fbDocs') || '{}'));
  const has = async id => Object.prototype.hasOwnProperty.call(await docs(), 'fuelInbox/u1/items/' + id);
  const seed = list => pg.evaluate(list => { const d = JSON.parse(localStorage.getItem('__fbDocs') || '{}'); for (const p of list) d['fuelInbox/u1/items/' + p.id] = p; localStorage.setItem('__fbDocs', JSON.stringify(d)); }, list);
  const entries = () => pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const q = r.result.transaction('days').objectStore('days').getAll(); q.onsuccess = () => { r.result.close(); res(q.result.flatMap(d => d.entries)); }; }; }));
  const kvGet = k => pg.evaluate(k => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const q = r.result.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }), k);
  const until = async (fn, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms){ if (await fn()) return true; await pg.waitForTimeout(50); } return false; };
  const foreground = () => pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const noSide = async label => ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `no sideways scroll: ${label}`);
  const shot = (n, sel) => (sel ? pg.locator(sel) : pg).screenshot({ path: path.join(SHOTS, n + '.png') });

  await pg.goto(`http://127.0.0.1:${PORT}/index.html`);
  await pg.waitForSelector('#sbPaste');
  // a meal pasted before the inbox copy arrives
  const DUP = P('ib-dup', 'Pasted First');
  await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text');
  await pg.fill('#sb-text', text(DUP)); await pg.click('#sb-read');
  await pg.waitForSelector('#sb-add'); await pg.click('#sb-add');
  await pg.waitForSelector('#sheet', { state: 'hidden' });
  await pg.waitForTimeout(300);
  ok(fbHits === 0, 'not signed in yet: no Firebase loaded');

  const A = P('ib-a', 'Inbox Tacos'), B = P('ib-b', 'Inbox Chili'), C = P('ib-c', 'Inbox Salad');
  await seed([A, B, C]);
  await pg.click('[data-tab="settings"]');
  await pg.click('#ibStart');
  await pg.waitForSelector('#ib-email');
  ok(fbHits === 3, 'tapping Sign in loads the Firebase app, auth and firestore modules');
  await noSide('inbox sign-in form');
  await shot('10-inbox-signin', '#inboxCard');
  await pg.fill('#ib-email', 'cook@example.com'); await pg.fill('#ib-pass', 'wrong');
  await pg.click('#ibEmail');
  await pg.waitForSelector('#ibErr');
  ok(/don't match/.test(await pg.textContent('#ibErr')), 'wrong password: says the email and password don\'t match');
  ok(!(await pg.isVisible('#sheet')), 'nothing read before signing in');
  await pg.fill('#ib-pass', 'right-pass');
  await pg.press('#ib-pass', 'Enter');

  console.log('Inbox items in the review sheet: Add, Not now, Discard');
  await pg.waitForSelector('#sb-add');
  ok((await pg.inputValue('#sb-name')) === 'Inbox Tacos' && /2 more waiting/.test(await pg.textContent('#sheet-title')), 'signing in reads the inbox: first of three in the review sheet');
  ok((await kvGet('inboxOn')) === true, 'signed-in flag saved on this phone');
  await noSide('inbox review sheet');
  await pg.click('#sb-add');
  ok(await until(async () => !(await has('ib-a'))), 'Add: the inbox doc is deleted');
  ok((await entries()).some(e => e.sbId === 'ib-a' && e.src === 'supperboard'), 'and the entry is stored');
  await pg.waitForFunction(() => document.querySelector('#sb-name') && document.querySelector('#sb-name').value === 'Inbox Chili');
  await pg.click('#sb-later');
  await pg.waitForFunction(() => document.querySelector('#sb-name') && document.querySelector('#sb-name').value === 'Inbox Salad');
  await pg.click('#sb-discard');
  await pg.waitForSelector('#sheet', { state: 'hidden' });
  ok(await until(async () => !(await has('ib-c'))), 'Discard: the inbox doc is deleted');
  await pg.waitForTimeout(300);
  ok(await has('ib-b'), 'Not now: the inbox doc is kept');
  ok(!(await entries()).some(e => e.sbId === 'ib-b' || e.sbId === 'ib-c'), 'Not now and Discard log nothing');
  await noSide('settings, inbox signed in');
  await shot('11-inbox-on', '#inboxCard');
  ok(/Signed in as cook@example.com/.test(await pg.textContent('#inboxCard')) && await pg.isVisible('#ibSignOut'), 'Settings shows who is signed in, and Sign out');

  console.log('Back in the foreground');
  await pg.click('[data-tab="today"]');
  await seed([DUP]);
  await foreground();
  await pg.waitForSelector('#sbWaiting');
  ok(!(await pg.isVisible('#sheet')) && /Inbox Chili/.test(await pg.textContent('#sbWaiting')), 'the one put off waits on Today, without popping up again');
  ok(await until(async () => !(await has('ib-dup'))), 'a meal already logged by paste: its inbox copy is deleted');
  ok((await entries()).filter(e => e.sbId === 'ib-dup').length === 1, 'and it is logged only once');
  await pg.click('#sbClearBtn');

  console.log('Paste of a meal that is also in the inbox');
  const D = P('ib-d', 'Inbox Soup');
  await seed([D]);
  await pg.click('[data-tab="settings"]'); await pg.click('#ibCheck');
  await pg.waitForSelector('#sb-add');
  ok((await pg.inputValue('#sb-name')) === 'Inbox Soup', 'Check now finds the new one');
  await pg.click('#sh-close');
  await pg.click('[data-tab="today"]');
  await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text');
  await pg.fill('#sb-text', text(D)); await pg.click('#sb-read');
  // the meal put off earlier (Inbox Chili) is back in the queue behind the new inbox one, so it comes first now
  await pg.waitForSelector('#sb-name');
  ok((await pg.inputValue('#sb-name')) === 'Inbox Chili', 'the meal put off earlier is still waiting in the queue');
  await pg.click('#sb-later');
  await pg.waitForFunction(() => document.querySelector('#sb-name') && document.querySelector('#sb-name').value === 'Inbox Soup');
  ok(await has('ib-d'), 'pasting one that is also in the inbox: the review opens, inbox copy still there');
  await pg.click('#sb-add');
  ok(await until(async () => !(await has('ib-d'))), 'adding the pasted copy deletes its inbox twin');
  await foreground(); await pg.waitForTimeout(400);
  ok(!(await pg.isVisible('#sheet')) && (await entries()).filter(e => e.sbId === 'ib-d').length === 1, 'logged once, nothing offered again');

  console.log('Undo after adding an inbox meal');
  const U = P('ib-u', 'Inbox Pancakes');
  await seed([U]);
  await foreground();
  await pg.waitForFunction(() => document.querySelector('#sb-name') && document.querySelector('#sb-name').value === 'Inbox Pancakes');
  await pg.click('#sb-add');
  ok(await until(async () => !(await has('ib-u'))), 'added: deleted');
  await pg.click('#toast button');
  ok(await until(async () => await has('ib-u')), 'Undo puts the inbox doc back');
  if (await pg.isVisible('#sheet')) await pg.click('#sh-close'); // Inbox Chili, still put off, came up next
  await pg.waitForFunction(() => /Inbox Pancakes/.test((document.querySelector('#sbWaiting') || {}).textContent || ''));
  ok(true, 'and offers it again on Today');
  ok(!(await entries()).some(e => e.sbId === 'ib-u'), 'and the entry is gone');
  await pg.click('#sbClearBtn');

  console.log('Saving fails');
  const F = P('ib-f', 'Inbox Stew');
  await seed([F]);
  await pg.evaluate(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, k){ if (this.name === 'days' && window.__failDays) throw new DOMException('disk full', 'QuotaExceededError'); return put.call(this, v, k); }; window.__failDays = true; });
  await foreground();
  await pg.waitForFunction(() => document.querySelector('#sb-name') && document.querySelector('#sb-name').value === 'Inbox Stew');
  await pg.click('#sb-add');
  await pg.waitForTimeout(800);
  ok(await has('ib-f'), 'saveDay failed: the inbox doc is kept');
  await foreground();
  await pg.waitForTimeout(800);
  ok(await has('ib-f'), 'and still kept after the next foreground read (the unsaved entry is not "already logged")');
  await pg.evaluate(() => { window.__failDays = false; });

  console.log('Offline');
  const reads0 = await pg.evaluate(() => window.__FBM.reads);
  await ctx.setOffline(true);
  await foreground();
  await pg.waitForTimeout(300);
  ok((await pg.evaluate(() => window.__FBM.reads)) === reads0, 'offline: the inbox is skipped quietly');
  await ctx.setOffline(false);

  console.log('Backups and sign-in state');
  while (await pg.isVisible('#sheet')) await pg.click('#sh-close');
  await pg.click('[data-tab="settings"]');
  const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#backupFile')]);
  const file = path.join(SHOTS, 'backup-inbox.json'); await dl.saveAs(file);
  const raw = fs.readFileSync(file, 'utf8');
  ok(!/inboxOn|firebase|cook@example\.com|"u1"|apiKey|token/i.test(raw), 'backup has no sign-in flag, account, uid or Firebase tokens');

  await pg.reload(); await pg.waitForSelector('#sbPaste');
  await pg.waitForSelector('#sb-name');
  ok(['Inbox Chili', 'Inbox Pancakes', 'Inbox Stew'].includes(await pg.inputValue('#sb-name')), 'signed in before: on the next open, Firebase loads and what is still in the inbox comes up for review');
  ok(await has('ib-f'), 'the meal whose save failed is still in the inbox after reopening');
  ok(!((await kvGet('sbImported')) || []).includes('ib-f'), 'and its id was never marked as logged');
  while (await pg.isVisible('#sheet')) await pg.click('#sh-close');
  await pg.click('[data-tab="settings"]');
  ok(/Signed in as cook@example.com/.test(await pg.textContent('#inboxCard')), 'still signed in after reopening');
  await pg.click('#ibSignOut');
  await pg.waitForSelector('#ib-email');
  ok((await kvGet('inboxOn')) === false, 'Sign out clears the flag');
  const before = fbHits;
  await pg.reload(); await pg.waitForSelector('#sbPaste');
  await foreground(); await pg.waitForTimeout(400);
  ok(fbHits === before, 'signed out: Firebase is not loaded on the next open');

  console.log('Account not on the family list');
  await pg.click('[data-tab="settings"]'); await pg.click('#ibStart'); await pg.waitForSelector('#ib-email');
  await pg.evaluate(() => { window.__FBM.denied = true; });
  await pg.fill('#ib-email', 'stranger@example.com'); await pg.fill('#ib-pass', 'right-pass'); await pg.click('#ibEmail');
  await pg.waitForSelector('#ibErr');
  ok(/isn't on Supper Board's family list/.test(await pg.textContent('#ibErr')) && (await kvGet('inboxOn')) === false, 'permission denied: says so and signs out');
  await noSide('inbox error');
  await shot('12-inbox-denied', '#inboxCard');

  console.log('Google popup blocked (Home Screen app)');
  await pg.evaluate(() => { window.__FBM.denied = false; window.__FBM.popup = 'auth/popup-blocked'; });
  await pg.click('#ibGoogle');
  ok(await until(() => pg.evaluate(() => !!window.__FBM.redirected)), 'a blocked popup falls back to the full-page (redirect) sign-in');
  ok((await kvGet('inboxOn')) === true, 'and remembers to load Firebase when the app comes back from it');
  await ctx.close();

  // the Home Screen app shows a way to the full-page sign-in, in case the Google popup never comes back
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
  await ctx2.route(FB_URL, r => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FBMOCK }));
  await ctx2.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  const p2 = await ctx2.newPage();
  p2.on('pageerror', e => errors.push('standalone: ' + e));
  await p2.goto(`http://127.0.0.1:${PORT}/index.html`); await p2.waitForSelector('#sbPaste');
  await p2.click('[data-tab="settings"]'); await p2.click('#ibStart'); await p2.waitForSelector('#ibRedirect');
  ok(/always works/.test(await p2.textContent('#inboxCard')), 'Home Screen app: full-page Google link and the email-and-password note');
  ok(await p2.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll: Home Screen sign-in form');
  await p2.locator('#inboxCard').screenshot({ path: path.join(SHOTS, '13-inbox-standalone.png') });
  await p2.click('#ibRedirect');
  ok(await p2.evaluate(() => new Promise(r => setTimeout(() => r(!!window.__FBM.redirected), 300))), 'the link starts the full-page sign-in');
  await ctx2.close();
}

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    // someone who never signs in must never load Firebase
    let fbHits = 0;
    await ctx.route(FB_URL, r => { fbHits++; r.abort(); });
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
    ok(/Protein 57 g · Carbs 9 g · Fat 74 g/.test(await page.textContent('#sb-tot')), 'macros are 57 / 9 / 74');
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
    ok(it && it.kcal === 912 && it.protein === 57 && it.carbs === 9 && it.fat === 74 && it.portion === '1½ servings (recipe makes 4)' && it.kind === 'food', 'item numbers and portion "1½ servings (recipe makes 4)"');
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
    ok(await page.isVisible('#setupCard') && !(await dbRead(page)).kv.secret, 'no API key set');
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
    ok(man && man.src === 'supperboard' && man.exact === false && man.items[0].kcal === 310 && man.items[0].portion === '2 servings (recipe makes 6)' && man.title === NONUM.name && man.meal === 'lunch', 'the manual one is saved as a Supper Board entry (kcal 310, "2 servings (recipe makes 6)", lunch)');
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
    ok((await page.isVisible('#sbWaiting')) && /Meal A/.test(await page.textContent('#sbWaiting')), 'Meal A, put off with "Not now", is still offered on Today');
    await page.click('#sbReviewBtn'); await page.waitForSelector('#sb-discard'); await page.click('#sb-discard');
    await page.waitForSelector('#sheet', { state: 'hidden' });
    ok(!(await page.isVisible('#sbWaiting')), 'nothing left waiting once it is discarded');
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
    ok(await page.isVisible('#inboxCard #ibStart'), 'Settings has a Supper Board inbox section with Sign in');
    await noSideScroll('settings, inbox signed out');
    await page.locator('#inboxCard').screenshot({ path: path.join(SHOTS, '09-inbox-off.png') });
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

    await page.reload(); await page.waitForSelector('#sbPaste');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(300);
    ok(fbHits === 0, 'never signed in: no Firebase script was requested (open, Settings, foreground)');

    await inboxTests(browser, errors);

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
