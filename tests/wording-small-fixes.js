// Small wording and behaviour fixes: error text fits what the user did (typed description, photo, label, Fix it reply, coach question),
// negative amounts get the "above 0" message, noteText cuts late, the late-night copy label says where it goes, no inline px styles,
// a sheet error is read once (focus move or live region), History search waits ~150 ms, a day sleeper's 0-4 AM meal guess, and the
// Stats water goal line follows each day's goal.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/wording-small-fixes.js     (Claude is mocked; nothing leaves the machine)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 17500 + Math.floor(Math.random() * 400); // run-all.js gives each file its own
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
    const hooked = src.slice(0, at) + 'Object.assign(window, { __t: { S, errText, noteText, mealFor, amountIn, setErr, renderSheet, openSheet, ' +
      'makeEntry, addEntry, render, todayKey, shiftKey, NOTE_MAX } });\n' + src.slice(at);
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'America/New_York', locale: 'en-US' });
    await ctx.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    await ctx.route('https://api.anthropic.com/**', r => r.abort());
    await ctx.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    const page = await ctx.newPage();
    await page.goto(URL0); await page.waitForSelector('#describe');

    console.log('error text fits what the user did');
    const E = await page.evaluate(() => {
      const { errText } = window.__t, kinds = ['nokey', 'offline', 'auth', 'perm', 'rate', 'badreq', 'busy', 'refused', 'bad', 'api'], out = {};
      for (const c of ['photo', 'text', 'label', 'fix', 'coach']) for (const k of kinds) out[c + ':' + k] = errText({ kind: k }, c);
      return out;
    });
    ok(!/photo/i.test(E['text:refused']) && /wording/.test(E['text:refused']), 'typed description refused: ' + E['text:refused']);
    ok(/different photo/.test(E['photo:refused']), 'photo refused still says try a different photo');
    ok(/label/.test(E['label:refused']), 'label refused mentions the label: ' + E['label:refused']);
    ok(!/photo|describe it/i.test(E['fix:refused']) && /change/.test(E['fix:refused']), 'Fix it reply refused: ' + E['fix:refused']);
    ok(!/photo|describe it/i.test(E['coach:refused']), 'coach refused: ' + E['coach:refused']);
    ok(!/be read/.test(E['fix:offline']) && !/be read/.test(E['coach:offline']), 'offline on a Fix it or coach ask does not claim it will be read later');
    ok(/be read/.test(E['photo:offline']) && /be read/.test(E['text:offline']), 'offline on a queued read says it will be read');
    ok(!/photos/.test(E['text:nokey']) && !/photos/.test(E['fix:nokey']), 'no key: a description or a Fix it does not talk about photos: ' + E['text:nokey']);
    ok(Object.keys(E).every(k => E[k] && !/undefined/.test(E[k])), 'every kind in every context has text');
    ok(await page.evaluate(() => window.__t.errText({ kind: 'refused' }) === window.__t.errText({ kind: 'refused' }, 'photo')), 'no context means photo');
    const sites = src.split('\n').filter(l => /errText\(/.test(l) && !/^function errText/.test(l));
    ok(sites.every(l => /errText\([^()]*(\([^()]*\))?[^()]*,\s*(errCtx\(|rctx|'(coach|fix)')/.test(l) || /isn’t valid/.test(l)), 'every errText call passes its context: ' +
      sites.filter(l => !/errText\([^()]*(\([^()]*\))?[^()]*,\s*(errCtx\(|rctx|'(coach|fix)')/.test(l) && !/isn’t valid/.test(l)).map(l => l.trim().slice(0, 60)).join(' | '));

    console.log('negative amounts');
    const N = await page.evaluate(() => {
      const { amountIn } = window.__t, o = {};
      for (const [t, k] of [['-3', 'vol'], ['-3', 'count'], ['−1/2', 'count'], ['-5', 'g'], ['-5', 'kcal'], ['-2 cups', 'vol']]) o[t + k] = amountIn(t, k, 'oz');
      o.zero = amountIn('0', 'vol', 'oz'); o.abc = amountIn('abc', 'vol', 'oz');
      return o;
    });
    ok(Object.entries(N).filter(([k]) => /-|−/.test(k)).every(([, v]) => isNaN(v.n) && v.neg && /above 0|below 0/.test(v.err)), 'negatives are flagged and never read as a number');
    ok(!N.abc.neg && /Couldn't read/.test(N.abc.err), 'plain nonsense still says it couldn\'t read it');
    await page.click('[data-act="waterOther"]'); await page.waitForSelector('#wo-amt');
    const woMsg = async v => { await page.fill('#wo-amt', v); await page.click('#wo-add'); await page.waitForTimeout(120); return page.$eval('#wo-amt-err, .err', e => e.textContent.trim()); };
    const zero = await woMsg('0'), neg = await woMsg('-3'), neg2 = await woMsg('−2 cups');
    ok(/above 0/.test(zero) && neg === zero && neg2 === zero, `water Other: "-3" and "−2 cups" say what "0" says (${neg})`);
    await page.keyboard.press('Escape');

    console.log('noteText');
    const NT = await page.evaluate(() => {
      const { noteText, NOTE_MAX } = window.__t, early = 'Approx. ' + 'rice and chicken with a sauce '.repeat(20), late = 'x '.repeat(100) + 'Done. ' + 'tail words '.repeat(20);
      return { max: NOTE_MAX, a: noteText(early), b: noteText(late) };
    });
    ok(NT.a.endsWith('…') && NT.a.length > NT.max / 2, `an early "Approx." is not the cut (${NT.a.length} chars)`);
    ok(/Done\.$/.test(NT.b), 'a sentence end past half the limit still cuts there');

    console.log('meal guess follows the day');
    const M = await page.evaluate(() => {
      const { S, mealFor } = window.__t, two = new Date(2026, 11, 16, 2, 0), out = {};
      for (const b of ['23:00', '08:00', '05:00']){ S.settings.bedtime = b; out[b] = mealFor(two); }
      S.settings.bedtime = '23:00'; out.noon = mealFor(new Date(2026, 11, 16, 12, 0));
      return out;
    });
    ok(M['23:00'] === 'snack' && M['08:00'] !== 'snack' && M['05:00'] !== 'snack', `2 AM: night bedtime ${M['23:00']}, day sleeper ${M['08:00']} / ${M['05:00']}`);
    ok(M.noon === 'lunch', 'noon is still lunch');

    console.log('a sheet error is read once');
    const live = () => page.$eval('#sheet-live', e => e.textContent.trim());
    await page.click('[data-act="waterOther"]'); await page.waitForSelector('#wo-amt');
    await page.fill('#wo-amt', '-3'); await page.click('#wo-add'); await page.waitForTimeout(300);
    ok(await page.evaluate(() => document.activeElement.id) === 'wo-amt', 'the bad field has focus');
    ok(/aria-describedby/.test(await page.$eval('#wo-amt', e => e.outerHTML)) && await live() === '', 'focus moved: it has aria-describedby and the live region stays empty');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const { openSheet, S, setErr, renderSheet } = window.__t; openSheet({ kind: 'waterOther', amt: '', error: '' });
      setErr(S.sheet, 'Nothing to focus on.'); renderSheet(); });
    await page.waitForTimeout(300);
    ok(await live() === 'Nothing to focus on.', 'no field to focus: the live region speaks');
    await page.keyboard.press('Escape');
    const wire = src.slice(src.indexOf('function wireErrors()'), src.indexOf('function openSheet('));
    ok(/moves/.test(wire) && /if \(moves\) announce\(''\)/.test(wire) && /else if \(failed \|\| msg !== errSig\) announce\(msg\)/.test(wire), 'wireErrors picks one: focus or announce');

    console.log('no inline px styles');
    const px = src.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /style="[^"]*\d\s*px/.test(l) || /style=\\"[^"]*\d\s*px/.test(l));
    ok(px.length === 0, 'no style="…px" in index.html' + (px.length ? ' (line ' + px[0][0] + ')' : ''));
    ok(!/style="(margin|padding|align-self|font)[^"]*"/.test(src.slice(src.indexOf('function coachResult'), src.indexOf('function coachResult') + 4500)), 'coachResult has no inline layout styles');
    ok(/\.h3-skip\{[^}]*rem/.test(src) && /\.pad-a\{[^}]*em/.test(src), 'their classes are sized in em/rem');

    console.log('History search waits');
    await page.evaluate(item => { const { addEntry, makeEntry, todayKey, shiftKey } = window.__t, d = shiftKey(todayKey(), -1);
      addEntry(d, makeEntry(d, 'meal', [item], { title: 'Zqx bowl' }), true); }, it({ name: 'Zqx bowl' }));
    await page.click('#tab-history'); await page.waitForSelector('[data-q]');
    const typed = await page.evaluate(() => { const i = document.querySelector('[data-q]'); i.value = 'zqx'; i.dispatchEvent(new Event('input', { bubbles: true }));
      return document.querySelector('#results').innerHTML; });
    ok(typed === '', 'typing does not search at once');
    await page.waitForTimeout(400);
    ok(/Zqx bowl/.test(await page.$eval('#results', e => e.innerHTML)), 'it searches after a short wait');
    const cleared = await page.evaluate(() => { const i = document.querySelector('[data-q]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true }));
      return document.querySelector('#results').innerHTML; });
    ok(cleared === '', 'clearing searches at once');
    const enter = await page.evaluate(() => { const i = document.querySelector('[data-q]'); i.value = 'zqx'; i.dispatchEvent(new Event('input', { bubbles: true }));
      i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return document.querySelector('#results').innerHTML; });
    ok(/Zqx bowl/.test(enter), 'Enter searches at once');

    console.log('Stats water goal line follows each day');
    await page.evaluate(() => { const { S, todayKey, shiftKey } = window.__t, cur = JSON.parse(JSON.stringify(S.settings)), old = { ...JSON.parse(JSON.stringify(S.settings)),
      waterMl: 1500, from: shiftKey(todayKey(), -30) };
      S.settings.waterMl = 2500; S.settings.targetLog = [old, { ...cur, waterMl: 2500, from: shiftKey(todayKey(), -3) }]; S.statMode = 'week'; });
    await page.click('#tab-stats'); await page.waitForTimeout(200);
    const ys = await page.evaluate(() => [...document.querySelectorAll('.chart path.goal')].map(p => [...new Set((p.getAttribute('d').match(/ (\d+\.?\d*)/g) || []))].length));
    ok(ys.length === 1 && ys[0] > 1, 'the water chart has one stepped goal line with more than one level: ' + JSON.stringify(ys));

    console.log('late-night copy label');
    const lc = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block', timezoneId: 'America/New_York', locale: 'en-US' });
    await lc.route(/gstatic\.com\/firebasejs\//, r => r.abort());
    await lc.route('https://api.anthropic.com/**', r => r.abort());
    await lc.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hooked }));
    const lp = await lc.newPage();
    for (const [time, want] of [['2026-12-16T01:30:00', 'Copy to last night'], ['2026-12-16T09:30:00', 'Copy to today']]){
      await lp.clock.install({ time: new Date(time + '-05:00') });
      await lp.goto(URL0); await lp.waitForSelector('#describe');
      const id = await lp.evaluate(() => { const { makeEntry, addEntry, todayKey, shiftKey, render, S } = window.__t, d = shiftKey(todayKey(), -2);
        S.settings.bedtime = '23:00'; const e = makeEntry(d, 'meal', [{ name: 'Rice', portion: '1', kind: 'food', ml: 0, mult: 1, kcal: 100, protein: 1, carbs: 1, fat: 1,
          fiber: 0, sugar: 0, sodium: 0, caffeine: 0, alcohol: false, std: 0 }], { title: 'Rice' }); addEntry(d, e, true); S.date = d; render(); return e.id; });
      await lp.click('#e-' + id); await lp.waitForSelector('#copyToday');
      const label = await lp.$eval('#copyToday', e => e.textContent.trim());
      ok(label === want, `${time.slice(11, 16)}: "${label}"`);
    }
    await lc.close();
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
})();
