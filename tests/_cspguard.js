// Fails the test process if any page shows a Content-Security-Policy violation.
// tests/run-all.js preloads it (node -r) for every test file; a test file may also require it directly.
// It wraps playwright's chromium.launch so every context and page the test opens is watched, whatever the test's own error filters.
// A test that causes a violation on purpose calls require('./_cspguard').expect(page) to collect that page's violations instead.
const pw = require('playwright');

const G = global.__cspGuard || (global.__cspGuard = { violations: [], expected: new WeakMap(), wrapped: false });
const CSP_RE = /Content[- ]Security[- ]Policy|\[csp-guard\]/i;
// Every context also starts with its clock pinned to local midday (today's date), so the app's after-midnight defaults never depend on when the
// suite runs. FUELLOG_TEST_NOW (e.g. 2026-12-16T00:35) pins another moment; a test sets its own time with page.clock.install, which replaces this.
const PINNED = () => process.env.FUELLOG_TEST_NOW ? new Date(process.env.FUELLOG_TEST_NOW) : (d => (d.setHours(12, 0, 0, 0), d))(new Date());
const INIT = `addEventListener('securitypolicyviolation', e => console.error('[csp-guard] ' + (e.effectiveDirective || e.violatedDirective) +
  ' blocked ' + (e.blockedURI || 'inline') + ' at ' + location.href), true);`;

function watchPage(page){
  if (page.__cspWatched) return;
  page.__cspWatched = true;
  page.on('console', m => {
    if (m.type() !== 'error' || !CSP_RE.test(m.text())) return;
    const list = G.expected.get(page);
    if (list) list.push(m.text()); else G.violations.push(m.text());
  });
}
async function watchContext(ctx){
  if (ctx.__cspWatched) return ctx;
  ctx.__cspWatched = true;
  await ctx.addInitScript(INIT);
  await ctx.clock.install({ time: PINNED() });
  ctx.pages().forEach(watchPage);
  ctx.on('page', watchPage);
  return ctx;
}
function wrapBrowser(b){
  const nc = b.newContext.bind(b), np = b.newPage.bind(b);
  b.newContext = async (...a) => watchContext(await nc(...a));
  b.newPage = async (...a) => {
    const page = await np(...a);
    await watchContext(page.context());
    watchPage(page);
    return page;
  };
  return b;
}

if (!G.wrapped){
  G.wrapped = true;
  const launch = pw.chromium.launch.bind(pw.chromium);
  pw.chromium.launch = async (...a) => wrapBrowser(await launch(...a));
  process.on('exit', () => {
    if (!G.violations.length) return;
    console.error(`\nFAIL: ${G.violations.length} Content-Security-Policy violation(s):\n  ` + [...new Set(G.violations)].join('\n  '));
    process.exitCode = 1;
  });
}

module.exports = {
  expect(page){ const list = []; G.expected.set(page, list); return list; },
  violations: () => G.violations.slice(),
};
