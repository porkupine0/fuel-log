// Content-Security-Policy: the meta policy is first in <head>, tight, and names every host the code loads from; every flow runs
// with no violation (Claude reads, photos, the Firebase inbox, CSV and backup downloads, fonts, the service worker); and a deliberate
// violation is caught: the app logs it and shows a toast once per directive, and tests/_cspguard.js (which fails any test file on a
// violation) collects it. The page's one inline script is allowed by its sha256 hash, not 'unsafe-inline': tools/csp-hash.js --check passes on
// index.html and fails on a copy whose script changed, and the browser refuses a script whose hash is stale. Claude and Firebase are mocked.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/csp.js
const { chromium } = require('playwright');
const guard = require('./_cspguard');
const { spawn, spawnSync } = require('child_process');
const os = require('os');
const cspHash = require('../tools/csp-hash');
const { hook } = require('./_hook');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = +process.env.FUELLOG_TEST_PORT || 14700 + Math.floor(Math.random() * 300); // run-all.js gives each file its own
const URL0 = `http://127.0.0.1:${PORT}/index.html`;
const FBMOCK = fs.readFileSync(path.join(__dirname, 'fbmock.js'), 'utf8');
const SRC = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let failed = 0;
const ok = (cond, msg) => { if (cond) console.log('  ok   ' + msg); else { failed++; console.log('  FAIL ' + msg); } };
const item = o => ({ name: 'Item', portion: '1', kind: 'food', drink_type: 'none', ml: 0, alcohol: false, std_drinks: 0, caffeine_mg: 0, kcal: 0, protein: 0, carbs: 0,
  fat: 0, fiber: 0, sugar: 0, sodium_mg: 0, ...o });
const MEAL = { title: 'Chicken bowl', description: 'x', confidence: 'medium', note: '', items: [item({ name: 'Chicken', portion: '1 bowl', kcal: 450, protein: 40 })] };
const CLAUDE_REPLY = JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', model: 'x', stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify(MEAL) }], usage: { input_tokens: 1, output_tokens: 1 } });

// ------------------------------------------------------------------ the policy as written
function staticChecks(){
  console.log('The meta policy');
  const head = SRC.slice(0, SRC.indexOf('</head>'));
  const m = head.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/);
  ok(!!m, 'index.html has a Content-Security-Policy meta in <head>');
  if (!m) return {};
  const at = head.indexOf(m[0]);
  ok(head.slice(0, at).replace(/<!doctype html>|<html[^>]*>|<head>|<meta charset="utf-8">|\s/gi, '') === '', 'it comes first in <head> (only the charset before it)');
  ok(SRC.indexOf('<meta charset="utf-8">') < 1024, 'the charset is still in the first 1024 bytes');
  const P = {};
  for (const part of m[1].split(';')){
    const [name, ...vals] = part.trim().split(/\s+/);
    if (!name) continue;
    ok(!P[name], `${name} is given once`);
    P[name] = vals;
  }
  const eq = (d, want) => ok(JSON.stringify(P[d]) === JSON.stringify(want), `${d} is ${want.join(' ')}${JSON.stringify(P[d]) === JSON.stringify(want) ? '' : ' (got ' + P[d] + ')'}`);
  eq('default-src', ["'self'"]);
  eq('object-src', ["'none'"]);
  eq('base-uri', ["'none'"]);
  eq('form-action', ["'none'"]);
  eq('font-src', ["'self'"]);
  eq('worker-src', ["'self'"]);
  eq('img-src', ["'self'", 'blob:', 'data:']);
  eq('style-src', ["'self'", "'unsafe-inline'"]);
  const all = Object.values(P).flat();
  ok(!all.some(v => v === '*' || /^https?:$/.test(v) || v.includes('*')), 'no wildcard sources');
  ok(!all.some(v => /^http:/.test(v)), 'no plain-http sources');
  ok(!all.includes("'unsafe-eval'"), "no 'unsafe-eval'");
  ok(!['frame-ancestors', 'report-uri', 'sandbox'].some(d => P[d]), 'no directives a meta policy ignores');
  // every host the code loads from is allowed, and nothing else
  const fbSdk = new URL(SRC.match(/const FB_SDK = '([^']+)'/)[1]).origin;
  const authDomain = 'https://' + SRC.match(/authDomain: '([^']+)'/)[1];
  const sdk = SRC.match(/const SDK_URL = '([^']+)'/)[1];
  ok(sdk.startsWith('./'), 'the Anthropic SDK is served from the app itself');
  const scripts = cspHash.inlineScripts(SRC);
  ok(scripts.length === 1, `one inline script in the page (${scripts.length})`);
  ok(!P['script-src'].includes("'unsafe-inline'"), "script-src has no 'unsafe-inline'");
  eq('script-src', ["'self'", cspHash.hashOf(scripts[0]), fbSdk, 'https://apis.google.com']);
  const markup = SRC.replace(/<script>[\s\S]*?<\/script>/, '');
  ok(!/<[a-z][^>]*\son[a-z]+\s*=/i.test(markup) && !/javascript:/i.test(markup), 'no inline on…= handler or javascript: URL in the markup');
  const code = scripts[0];
  ok(!/\son[a-z]+=\\?["']|\son[a-z]+=[a-z_$]/i.test(code.replace(/\.on[a-z]+ ?=/g, '')), 'no on…= handler attribute in the HTML the script builds');
  ok(!/\beval\(|new Function\b|set(Timeout|Interval)\(\s*['"`]|javascript:/.test(code), 'no eval, new Function, string timer or javascript: URL in the script');
  eq('connect-src', ["'self'", 'https://api.anthropic.com', 'https://firestore.googleapis.com', 'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com']);
  eq('frame-src', [authDomain]);
  ok(/apiKey: S\.apiKey, dangerouslyAllowBrowser/.test(SRC) && !/baseURL/.test(SRC), 'the Anthropic client uses its default host, api.anthropic.com');
  return P;
}

// ------------------------------------------------------------------ tools/csp-hash.js
function hashTool(){
  console.log('The hash tool');
  const tool = path.join(ROOT, 'tools', 'csp-hash.js');
  const run = (...a) => spawnSync(process.execPath, [tool, ...a], { encoding: 'utf8' });
  const real = run('--check');
  ok(real.status === 0, `node tools/csp-hash.js --check passes on index.html${real.status ? ': ' + real.stderr.trim() : ''}`);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csp-hash-')), copy = path.join(dir, 'index.html');
  try {
    const at = SRC.indexOf('<script>') + 200;
    const stale = SRC.slice(0, at) + (SRC[at] === ' ' ? '\t' : ' ') + SRC.slice(at + 1);
    fs.writeFileSync(copy, stale);
    const bad = run('--check', copy);
    ok(bad.status === 1 && /stale Content-Security-Policy/.test(bad.stderr) && /node tools\/csp-hash\.js/.test(bad.stderr),
      'one character changed in the script: --check fails and says what to run');
    ok(fs.readFileSync(copy, 'utf8') === stale, '--check changes nothing');
    const fix = run(copy);
    const fixed = fs.readFileSync(copy, 'utf8');
    ok(fix.status === 0 && run('--check', copy).status === 0 && fixed.length === stale.length && cspHash.metaHashes(fixed)[0] !== cspHash.metaHashes(SRC)[0],
      'the tool rewrites only the hash, and the copy then passes');
    fs.writeFileSync(copy, SRC.replace(/'sha256-[^']+'/, "'unsafe-inline'"));
    ok(run('--check', copy).status === 1, "--check fails on 'unsafe-inline' in script-src");
    run(copy);
    ok(fs.readFileSync(copy, 'utf8') === SRC, "the tool turns 'unsafe-inline' back into the hash");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const hooked = hook('window.__hooked = 1;\n');
  ok(cspHash.check(hooked).length === 0 && cspHash.metaHashes(hooked)[0] !== cspHash.metaHashes(SRC)[0], 'tests/_hook.js gives a hooked copy its own hash');
}

(async () => {
  staticChecks();
  hashTool();
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  let browser;
  try {
    for (let i = 0; i < 50; i++){ try { if ((await fetch(URL0)).ok) break; } catch (e){} await new Promise(r => setTimeout(r, 100)); }
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', acceptDownloads: true });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    let claudeCalls = 0, fbHits = 0;
    await ctx.route('https://api.anthropic.com/**', r => { claudeCalls++; r.fulfill({ status: 200, contentType: 'application/json', body: CLAUDE_REPLY }); });
    await ctx.route(/gstatic\.com\/firebasejs\//, r => { fbHits++; r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: FBMOCK }); });
    const settle = () => page.waitForTimeout(300);

    console.log('Loading the app');
    await page.goto(URL0); await page.waitForSelector('#describe');
    ok(await page.locator('meta[http-equiv="Content-Security-Policy"]').count() === 1, 'the policy meta is in the page');
    await page.evaluate(() => new Promise(res => {
      const r = indexedDB.open('fuel-log');
      r.onsuccess = () => { const t = r.result.transaction('kv', 'readwrite'); t.objectStore('kv').put('sk-test', 'secret');
        t.objectStore('kv').put({ quick: false, askPhoto: false, extras: true }, 'settings'); t.oncomplete = () => { r.result.close(); res(); }; };
    }));
    await page.reload(); await page.waitForSelector('#describe');
    const fonts = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family.replace(/"/g, '')); });
    ok(fonts.some(f => /Archivo/.test(f)) && fonts.some(f => /Franklin/.test(f)), `the self-hosted fonts load (${[...new Set(fonts)].join(', ')})`);

    console.log('Claude reads (mocked) and photos');
    await page.click('#describe'); await page.fill('#ds-text', 'chicken bowl'); await page.click('#ds-read'); await page.waitForSelector('#saveEdit');
    await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle();
    ok(claudeCalls === 1, 'describe: the vendored SDK reached api.anthropic.com');
    await page.setInputFiles('#cam', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await page.waitForSelector('#saveEdit');
    await page.click('#saveEdit'); await page.waitForSelector('#sheet', { state: 'hidden' }); await settle();
    ok(claudeCalls === 2, 'photo: read through Claude');
    const imgs = await page.evaluate(async () => {
      const load = src => new Promise(res => { const i = new Image(); i.onload = () => res(i.naturalWidth > 0); i.onerror = () => res(false); i.src = src; });
      const c = document.createElement('canvas'); c.width = c.height = 2;
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      return { blob: await load(URL.createObjectURL(blob)), data: await load(c.toDataURL()) };
    });
    ok(imgs.blob && imgs.data, 'blob: and data: images show (photo previews)');

    console.log('CSV and backup downloads');
    await page.click('[data-tab="settings"]'); await settle();
    for (const [id, re] of [['#csvEntries', /fuel-log-entries-.*\.csv$/], ['#backupFile', /fuel-log-backup-.*\.json$/]]){
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click(id)]);
      ok(dl && re.test(dl.suggestedFilename()), `${id.slice(1)}: the file downloads${dl ? ' (' + dl.suggestedFilename() + ')' : ''}`);
    }

    console.log('Supper Board inbox (fake Firebase from gstatic)');
    await page.click('#ibStart'); await page.waitForSelector('#ib-email');
    await page.fill('#ib-email', 'cook@example.com'); await page.fill('#ib-pass', 'right-pass'); await page.click('#ibEmail');
    ok(await page.waitForSelector('#ibSignOut', { timeout: 5000 }).then(() => true, () => false), 'signed in by email, the inbox is on');
    ok(fbHits >= 3, 'the three Firebase modules loaded from www.gstatic.com');
    await page.evaluate(() => window.__FBM.setUser(null)); await settle();
    await page.waitForSelector('#ibStart, #ibGoogle'); if (await page.$('#ibStart')) await page.click('#ibStart'); await page.waitForSelector('#ibGoogle');
    await page.click('#ibGoogle');
    ok(await page.waitForSelector('#ibSignOut', { timeout: 5000 }).then(() => true, () => false), 'signed in with the Google popup');

    console.log('What the real Firebase SDK needs is allowed');
    const authDomain = 'https://' + SRC.match(/authDomain: '([^']+)'/)[1];
    await ctx.route('https://apis.google.com/js/api.js*', r => r.fulfill({ contentType: 'text/javascript', body: 'window.__gapiRan = true;' }));
    await ctx.route(authDomain + '/__/auth/iframe*', r => r.fulfill({ contentType: 'text/html', body: '<p>auth iframe</p>' }));
    const hosts = ['https://identitytoolkit.googleapis.com/v1/accounts:lookup', 'https://securetoken.googleapis.com/v1/token',
      'https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel'];
    for (const h of hosts) await ctx.route(h + '*', r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' }));
    const probe = await page.evaluate(async ([authDomain, hosts]) => {
      const s = document.createElement('script'); s.src = 'https://apis.google.com/js/api.js?onload=x';
      const ran = await new Promise(res => { s.onload = () => res(!!window.__gapiRan); s.onerror = () => res(false); document.head.appendChild(s); });
      const f = document.createElement('iframe'); f.src = authDomain + '/__/auth/iframe?apiKey=k';
      const framed = await new Promise(res => { f.onload = () => res(true); document.body.appendChild(f); setTimeout(() => res(false), 3000); });
      f.remove();
      const fetched = [];
      for (const h of hosts){ try { fetched.push((await fetch(h, { method: 'POST', body: '{}' })).ok); } catch (e){ fetched.push(false); } }
      return { ran, framed, fetched };
    }, [authDomain, hosts]);
    ok(probe.ran, 'the Google sign-in helper script (apis.google.com) runs');
    ok(probe.framed, 'the Firebase auth iframe (authDomain) loads');
    ok(probe.fetched.every(Boolean), `Firebase Auth and Firestore endpoints are reachable (${probe.fetched})`);
    ok(!errors.length, `no script errors${errors.length ? ': ' + errors.join(' | ') : ''}`);
    ok(!guard.violations().length, `no Content-Security-Policy violation in any flow${guard.violations().length ? ': ' + guard.violations().join(' | ') : ''}`);
    await ctx.close();

    console.log('A deliberate violation is caught');
    const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const p2 = await ctx2.newPage(), caught = guard.expect(p2), logged = [];
    p2.on('console', m => { if (m.type() === 'error') logged.push(m.text()); });
    await ctx2.route('https://example.com/**', r => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }));
    await p2.goto(URL0); await p2.waitForSelector('#describe');
    const toastText = () => p2.evaluate(() => { const t = document.querySelector('#toast'); return t && !t.hidden ? t.textContent : ''; });
    const clearToast = () => p2.evaluate(() => { const t = document.querySelector('#toast'); t.hidden = true; t.textContent = ''; });
    const img = await p2.evaluate(() => new Promise(res => {
      const i = document.createElement('img'); i.onload = () => res('loaded'); i.onerror = () => res('blocked'); i.src = 'https://example.com/x.png'; document.body.appendChild(i);
    }));
    await p2.waitForTimeout(300);
    ok(img === 'blocked', 'an image from another host is blocked');
    ok(/security policy blocked something \(img-src\)/.test(await toastText()), `a toast names the blocked directive (img-src): "${await toastText()}"`);
    ok(logged.some(t => /Content-Security-Policy blocked img-src: https:\/\/example\.com\/x\.png/.test(t)), 'the app logs it as a console error');
    await clearToast();
    await p2.evaluate(() => { const i = document.createElement('img'); i.src = 'https://example.com/y.png'; document.body.appendChild(i); });
    await p2.waitForTimeout(400);
    ok(await toastText() === '', 'a second img-src violation shows no second toast this session');
    const fetched = await p2.evaluate(() => fetch('https://example.com/data').then(() => 'sent', () => 'blocked'));
    await p2.waitForTimeout(300);
    ok(fetched === 'blocked', 'a fetch to another host is blocked');
    ok(/\(connect-src\)/.test(await toastText()), 'a different directive (connect-src) gets its own toast');
    await clearToast();
    await p2.evaluate(() => { const s = document.createElement('script'); s.src = 'https://example.com/x.js'; document.head.appendChild(s); });
    await p2.waitForTimeout(300);
    ok(/\(script-src/.test(await toastText()), 'a script from another host is blocked (script-src)');
    ok(caught.length >= 3 && caught.some(t => /img-src/.test(t)) && caught.some(t => /connect-src/.test(t)), `the test guard caught them (${caught.length})`);
    ok(!guard.violations().length, 'and kept them out of the failures, because this page expected them');
    await ctx2.close();

    console.log('A stale hash is refused');
    const ctx4 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const p4 = await ctx4.newPage(), refused = guard.expect(p4);
    const at = SRC.lastIndexOf('})();');
    await ctx4.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: SRC.slice(0, at) + 'window.__ran = 1;\n' + SRC.slice(at) }));
    await p4.goto(URL0); await p4.waitForTimeout(800);
    ok(!await p4.evaluate(() => window.__ran) && await p4.locator('#describe').count() === 0, 'a script that no longer matches the hash does not run');
    ok(refused.some(t => /script-src/.test(t)), `the browser reports it as a script-src violation (${refused.length})`);
    const before = refused.length;
    await ctx4.route('**/index.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: hook('window.__ran = 1;\n') }));
    await p4.goto(URL0); await p4.waitForSelector('#describe');
    ok(await p4.evaluate(() => window.__ran) === 1 && refused.length === before, 'the same change with its hash recomputed runs, with no violation');
    await ctx4.close();

    console.log('Service worker registration');
    const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    const p3 = await ctx3.newPage();
    await ctx3.route('https://api.anthropic.com/**', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
    await p3.goto(URL0); await p3.waitForSelector('#describe');
    const sw = await p3.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(r => !!r.active), new Promise(res => setTimeout(() => res(false), 8000))]));
    ok(sw, 'sw.js registers and activates');
    await p3.reload(); await p3.waitForSelector('#describe');
    ok(await p3.evaluate(() => !!navigator.serviceWorker.controller), 'the reloaded page is served through the service worker');
    const f3 = await p3.evaluate(async () => { await document.fonts.ready; return [...document.fonts].some(f => f.status === 'loaded'); });
    ok(f3, 'fonts load through the service worker');
    ok(!guard.violations().length, `no violation with the service worker${guard.violations().length ? ': ' + guard.violations().join(' | ') : ''}`);
    await ctx3.close();
  } catch (e){ failed++; console.log('  FAIL ' + (e && e.stack || e)); }
  finally { if (browser) await browser.close(); server.kill(); }
  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})();
