// Supper Board meals from an earlier plan day can go on Today, the portion text says what was eaten, the item editor says what its chips scale,
// date/time boxes stay inside their sheet or card at every phone width and text size, and a hand-typed drink counts as water.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/supper-board-days.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 11200 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const pad = n => String(n).padStart(2, '0');
const keyOf = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = new Date(process.env.FUELLOG_TEST_NOW || Date.now()), TODAY = keyOf(now), PLAN = keyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3));
const PLAN_LABEL = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
async function waitForServer(){
  for (let i = 0; i < 50; i++){ try { const r = await fetch(URL0); if (r.ok) return; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
}
let nextId = 0;
const payload = o => ({ v: 1, id: `00000000-0000-4000-8000-${String(++nextId).padStart(12, '0')}`, sentAt: new Date().toISOString(), date: PLAN, meal: 'dinner', name: 'Chili',
  recipeId: 'r-chili', servingsEaten: 0.5, recipeServings: 8, perServing: { kcal: 460, protein: 30, carbs: 40, fat: 20 }, ingredients: ['beans', 'beef'], addOnProtein: 0, ...o });
const text = p => `Supper Board → Fuel Log: ${p.servingsEaten} servings of ${p.name} (${p.meal})\nSBFL1:${JSON.stringify(p)}`;
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 100, protein: 5, carbs: 10, fat: 2, fiber: 1, sugar: 1, sodium_mg: 50, ...o });
const MEAL = { title: 'Chili', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Chili', portion: '1 bowl', kcal: 300 })] };

const dbEntries = pg => pg.evaluate(() => new Promise(res => {
  const r = indexedDB.open('fuel-log');
  r.onsuccess = () => { const db = r.result, out = []; const t = db.transaction(['days']);
    t.objectStore('days').getAll().onsuccess = ev => { ev.target.result.forEach(d => d.entries.forEach(e => out.push({ ...e, day: d.date || d.key || d.id }))); };
    t.oncomplete = () => { db.close(); res(out); }; };
}));
const putKey = pg => pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite');
  t.objectStore('kv').put('sk-test', 'secret'); t.objectStore('kv').put({ quick: false }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; }; }));

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    await waitForServer();
    browser = await chromium.launch();
    const errors = [];
    const open = async (opts = {}) => {
      const ctx = await browser.newContext({ viewport: { width: opts.width || 390, height: 844 }, serviceWorkers: 'block' });
      await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
      await ctx.route('https://api.anthropic.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: JSON.stringify(MEAL) }], usage: { input_tokens: 1, output_tokens: 1 } }) }));
      const pg = await ctx.newPage();
      pg.on('pageerror', e => errors.push(String(e)));
      await pg.goto(URL0); await pg.waitForSelector('#sbPaste');
      if (opts.key){ await putKey(pg); await pg.reload(); await pg.waitForSelector('#sbPaste'); }
      if (opts.root) await pg.addStyleTag({ content: `html{font-size:${opts.root}!important}` });
      return { ctx, pg };
    };
    const review = async (pg, p) => { await pg.click('#sbPaste'); await pg.waitForSelector('#sb-text'); await pg.fill('#sb-text', text(p)); await pg.click('#sb-read'); await pg.waitForSelector('#sb-name'); };
    const gone = pg => pg.waitForSelector('#sheet', { state: 'hidden' });
    const section = async (name, fn) => { console.log(name); try { await fn(); } catch (e){ failed++; console.log('  FAIL (exception) ' + String(e && e.message || e).split('\n')[0]); } };
    const dayOf = e => e.day || '';

    await section('A past plan day: Today and the plan day are both offered, the plan day first selected', async () => {
      const { ctx, pg } = await open();
      await review(pg, payload());
      ok(await pg.$('#sbd-today') && await pg.$('#sbd-plan'), 'two day chips');
      ok((await pg.textContent('#sbd-today')).trim() === 'Today' && (await pg.textContent('#sbd-plan')).trim() === PLAN_LABEL, `chips read "Today" and "${PLAN_LABEL}"`);
      ok(await pg.getAttribute('#sbd-plan', 'aria-pressed') === 'true' && await pg.getAttribute('#sbd-today', 'aria-pressed') === 'false', 'the plan day is selected');
      ok((await pg.textContent('#sb-daynote')).includes(PLAN_LABEL) && (await pg.textContent('#sb-add')).includes(PLAN_LABEL), 'note and Add button name the plan day');
      await pg.click('#sbd-today');
      ok(/today/.test(await pg.textContent('#sb-daynote')) && /^Add to today$/.test((await pg.textContent('#sb-add')).trim()), 'choosing Today changes the note and the button');
      await pg.click('#sbd-plan');
      ok((await pg.textContent('#sb-add')).includes(PLAN_LABEL), 'and the plan day can be chosen again');
      await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(300);
      let e = await dbEntries(pg);
      ok(e.length === 1 && dayOf(e[0]) === PLAN, 'adding with the plan day selected logs it on the plan day (' + dayOf(e[0]) + ')');
      ok(e[0] && e[0].items[0].portion === '½ serving (recipe makes 8)' && e[0].items[0].kcal === 230, 'portion reads "½ serving (recipe makes 8)", 230 cal: ' + (e[0] && e[0].items[0].portion));
      await review(pg, payload({ servingsEaten: 2, recipeServings: 4 }));
      await pg.click('#sbd-today'); await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(300);
      e = await dbEntries(pg);
      const t = e.find(x => x.items[0].portion.startsWith('2 servings'));
      ok(t && dayOf(t) === TODAY && t.items[0].portion === '2 servings (recipe makes 4)', 'Today chosen: logged on today as "2 servings (recipe makes 4)"');
      await review(pg, payload({ date: TODAY, name: 'Soup' }));
      ok(!(await pg.$('#sbd-today')), 'a meal planned for today has no day chips');
      await pg.click('#sh-close');
      await ctx.close();
    });

    await section('Today works from the manual-numbers and Claude-estimate paths too', async () => {
      let { ctx, pg } = await open();
      await review(pg, payload({ perServing: null, name: 'Stew' }));
      await pg.click('#sbd-today'); await pg.click('#sb-man'); await pg.waitForSelector('#mn-add');
      ok(/Add to today/.test(await pg.textContent('#mn-add')), 'manual sheet says "Add to today"');
      await pg.fill('#mn-kcal', '400').catch(async () => { await pg.fill('[data-m="kcal"]', '400'); });
      await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      let e = await dbEntries(pg);
      ok(e.length === 1 && dayOf(e[0]) === TODAY, 'manual numbers: logged on today (' + e.map(dayOf) + ')');
      await ctx.close();
      ({ ctx, pg } = await open({ key: true }));
      await review(pg, payload({ perServing: null, name: 'Stew' }));
      await pg.click('#sbd-today'); await pg.click('#sb-est'); await pg.waitForSelector('#saveEdit');
      ok(await pg.inputValue('#ed-date') === TODAY, 'the estimate opens on today');
      ok((await pg.textContent('#mh-0')).includes('Scales what you logged'), 'the item editor says its chips scale what was logged');
      await pg.click('#saveEdit'); await gone(pg); await pg.waitForTimeout(300);
      e = await dbEntries(pg);
      ok(e.length === 1 && dayOf(e[0]) === TODAY && e[0].src === 'supperboard', 'Claude estimate: logged on today (' + e.map(dayOf) + ')');
      await ctx.close();
      ({ ctx, pg } = await open({ key: true }));
      await review(pg, payload({ perServing: null, name: 'Stew' }));
      await pg.click('#sb-est'); await pg.waitForSelector('#saveEdit');
      ok(await pg.inputValue('#ed-date') === PLAN, 'without a choice the estimate goes to the plan day');
      await ctx.close();
    });

    await section('Date and time boxes stay inside their sheet or card (320, 390, 430 px; 200% text)', async () => {
      for (const [width, root] of [[320, null], [390, null], [430, null], [320, '34px'], [390, '34px'], [430, '34px']]){
        const { ctx, pg } = await open({ width, root, key: true });
        const lab = `${width} px${root ? ' at 200% text' : ''}`;
        const fit = () => pg.evaluate(() => [...document.querySelectorAll('input[type=date],input[type=time]')].filter(i => i.offsetParent).map(i => {
          const r = i.getBoundingClientRect(), box = (i.closest('.sh-panel') || i.closest('details') || i.closest('.card') || document.body).getBoundingClientRect();
          return { id: i.id, w: Math.round(r.width), right: Math.round(r.right), limit: Math.round(Math.min(box.right, innerWidth)), clipped: i.scrollWidth > i.clientWidth + 1, left: r.left >= box.left - 0.5 };
        }));
        const good = a => a.length > 0 && a.every(x => x.right <= x.limit + 0.5 && x.left && !x.clipped);
        await pg.click('#describe'); await pg.fill('#ds-text', 'chili'); await pg.click('#ds-read'); await pg.waitForSelector('#saveEdit');
        let f = await fit();
        ok(f.length === 2 && good(f), `entry editor Time/Day at ${lab}: ` + JSON.stringify(f.map(x => [x.id, x.w, x.right, x.limit])));
        await pg.click('#sh-close'); await pg.waitForSelector('#sheet', { state: 'hidden' });
        await pg.click('#tab-settings'); await pg.waitForSelector('#sw-caffeine');
        await pg.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
        if (!(await pg.$('#c-bed'))) await pg.click('#sw-caffeine');
        f = await fit();
        ok(f.length >= 6 && good(f), `Settings time boxes (${f.length}) at ${lab}: ` + JSON.stringify(f.filter(x => !(x.right <= x.limit + 0.5 && x.left && !x.clipped)).map(x => [x.id, x.w, x.right, x.limit, x.clipped])));
        await ctx.close();
      }
    });

    await section('Settings time boxes show their minutes at 320 px', async () => {
      const { ctx, pg } = await open({ width: 320, key: true });
      await pg.click('#tab-settings'); await pg.waitForSelector('#sw-caffeine');
      await pg.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      if (!(await pg.$('#c-bed'))) await pg.click('#sw-caffeine');
      const w = await pg.evaluate(() => ['c-bed', 'rm-breakfast', 'rm-lunch', 'rm-dinner', 'rw-from', 'rw-to'].map(id => { const e = document.getElementById(id); return [id, Math.round(e ? e.getBoundingClientRect().width : 0)]; }));
      ok(w.every(([, x]) => x >= 110), 'each is at least 110 px wide: ' + JSON.stringify(w));
      await ctx.close();
    });

    await section('Supper Board numbers that were not sent say so instead of "0"', async () => {
      const { ctx, pg } = await open();
      await review(pg, payload({ date: TODAY, perServing: { kcal: 460, protein: null, carbs: null, fat: 12 }, servingsEaten: 1, recipeServings: null }));
      const note = await pg.textContent('.sh-panel .note.num'), tot = await pg.textContent('#sb-tot');
      ok(/P not sent · C not sent · F 12/.test(note) && !/P 0\b/.test(note), 'per-serving line: ' + note.trim());
      ok(/Protein not sent/.test(tot) && /Carbs not sent/.test(tot) && /Fat 12 g/.test(tot), 'totals: ' + tot.trim());
      await pg.click('#sb-add'); await gone(pg); await pg.waitForTimeout(300);
      const e = await dbEntries(pg);
      ok(e.length === 1 && e[0].items[0].protein === 0 && e[0].items[0].carbs === 0 && e[0].items[0].fat === 12 && e[0].items[0].portion === '1 serving', 'it still logs (missing numbers count as 0)');
      await ctx.close();
    });

    await section('A hand-typed drink counts toward water', async () => {
      const { ctx, pg } = await open();
      await pg.click('#describe'); await pg.waitForSelector('#mn-name');
      await pg.fill('#mn-name', 'Lemonade'); await pg.check('#mn-drink'); await pg.waitForSelector('#mn-amt');
      await pg.click('#mn-add');
      ok(/How much/.test(await pg.textContent('.sh-panel .err')) && (await dbEntries(pg)).length === 0, 'a drink without an amount is refused');
      await pg.fill('#mn-amt', 'abc'); await pg.click('#mn-add');
      ok((await pg.textContent('.sh-panel .err')).length > 5 && (await dbEntries(pg)).length === 0, 'an unreadable amount is refused');
      await pg.fill('#mn-amt', '12 oz'); await pg.fill('#mn-kcal', '150'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      const e = await dbEntries(pg);
      ok(e.length === 1 && e[0].type === 'drink' && e[0].items[0].kind === 'drink' && Math.abs(e[0].items[0].ml - 355) <= 1 && e[0].items[0].kcal === 150, 'saved as a drink of about 355 ml, 150 cal: ' + JSON.stringify(e[0] && [e[0].type, e[0].items[0].kind, e[0].items[0].ml]));
      ok(/12 oz|355/.test(await pg.textContent('body')) && /water/i.test(await pg.textContent('.left')), 'the drink shows in today\'s water');
      await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.fill('#mn-name', 'Toast'); await pg.fill('#mn-kcal', '90'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(300);
      const f = (await dbEntries(pg)).find(x => x.title === 'Toast');
      ok(f && f.type === 'meal' && f.items[0].kind === 'food' && f.items[0].ml === 0, 'without the toggle it is still food');
      await ctx.close();
    });

    await section('CSV export: cells that start like a formula get a quote in front', async () => {
      const { ctx, pg } = await open();
      for (const name of ['=1+1', '+cmd', '@SUM(A1)', '-2+3', 'Plain toast']){
        await pg.click('#describe'); await pg.waitForSelector('#mn-name'); await pg.fill('#mn-name', name); await pg.fill('#mn-kcal', '90'); await pg.click('#mn-add'); await gone(pg); await pg.waitForTimeout(150);
      }
      await pg.click('#tab-settings'); await pg.waitForSelector('#csvEntries');
      await pg.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#csvEntries')]);
      const csv = require('fs').readFileSync(await dl.path(), 'utf8');
      const cells = csv.split('\r\n').slice(1).flatMap(l => l.split(','));
      ok(csv.includes(",'=1+1,") && csv.includes(",'+cmd,") && csv.includes(",'@SUM(A1),") && csv.includes(",'-2+3,"), 'formula-looking names are prefixed with \'');
      ok(!cells.some(c => /^[=+\-@]/.test(c)), 'no cell starts with = + - or @');
      ok(csv.includes(',Plain toast,'), 'ordinary text is untouched');
      await ctx.close();
    });

    await section('A live read that runs long offers to move to the queue', async () => {
      const { ctx, pg } = await open({ key: true });
      await ctx.unroute('https://api.anthropic.com/**');
      await ctx.route('https://api.anthropic.com/**', () => {}); // never answers
      await pg.clock.install({ time: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12) });
      await pg.click('#describe'); await pg.waitForSelector('#ds-text'); await pg.fill('#ds-text', 'two eggs and toast');
      if (await pg.$('#lm-lunch')) await pg.click('#lm-lunch');
      await pg.click('#ds-read'); await pg.waitForSelector('#rd-stop');
      await pg.clock.runFor(10000);
      ok(!(await pg.$('#rd-slow')) && !(await pg.$('#rd-bg')), 'at 10 s there is no slow-read message');
      await pg.clock.runFor(21000);
      await pg.waitForSelector('#rd-slow');
      ok(/Taking longer than usual/.test(await pg.textContent('#rd-slow')) && /keep trying in the background/.test(await pg.textContent('#rd-slow')), 'after 30 s: "Taking longer than usual … keep trying in the background"');
      ok(await pg.isVisible('#rd-bg') && /queue/i.test(await pg.textContent('#rd-bg')) && await pg.isVisible('#rd-stop'), 'it offers "Move it to the queue" and still has Stop');
      await pg.click('#rd-bg');
      await pg.waitForSelector('#sheet', { state: 'hidden' });
      await pg.clock.runFor(500);
      const q = await pg.evaluate(() => new Promise(res => { const r = indexedDB.open('fuel-log'); r.onsuccess = () => { const t = r.result.transaction('queue'); const out = [];
        t.objectStore('queue').getAll().onsuccess = ev => res(ev.target.result.map(x => ({ text: x.text, date: x.date, meal: x.meal, kind: x.kind }))); }; }));
      ok(q.length === 1 && q[0].text === 'two eggs and toast' && q[0].kind === 'text' && q[0].date === TODAY,
        'the description, day and meal are saved in the queue: ' + JSON.stringify(q));
      ok(!(await pg.$('#sheet:not([hidden])')), 'the sheet is closed and nothing else opened');
      await ctx.close();
    });

    ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors[0] : ''));
  } catch (e){
    failed++; console.log('FAIL (exception) ' + (e && e.stack || e));
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
  console.log(failed ? `\n${failed} FAILED` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
