// Time of day: _cspguard.js pins every browser context's clock to local midday; set FUELLOG_TEST_NOW=2026-12-16T00:35 to run the suite at another moment.
// Runs every test file in tests/ (not the helpers) and exits 1 if any fails. Files run side by side, FUELLOG_TEST_JOBS at a time (default 3; 1 runs
// them one after another), each with its own browser and its own port (FUELLOG_TEST_PORT), and each file's output is printed in one piece when it ends.
// Every file runs with tests/_cspguard.js preloaded, so a Content-Security-Policy violation on any page fails it.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/run-all.js
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const HELPERS = new Set(['run-all.js', 'fbmock.js']);
const GUARD = path.join(__dirname, '_cspguard.js');
const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && !HELPERS.has(f) && !f.startsWith('_')).sort();
// the longest files start first, so the side-by-side run isn't left waiting on one of them at the end
const LONG = ['save-failures.js', 'restore-props.js', 'data-shapes.js', 'hunt.js', 'xss.js', 'retry.js'];
const order = [...LONG.filter(f => files.includes(f)), ...files.filter(f => !LONG.includes(f))];
const JOBS = Math.max(1, Math.min(8, parseInt(process.env.FUELLOG_TEST_JOBS, 10) || 3));
const BASE = 20000 + Math.floor(Math.random() * 20000);
const failed = [], took = new Map(), t0 = Date.now();

function runOne(f, i){
  return new Promise(res => {
    const t = Date.now(), out = [];
    const env = { ...process.env, FUELLOG_TEST_PORT: String(BASE + i) };
    const p = spawn(process.execPath, ['-r', GUARD, path.join(__dirname, f)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    p.stdout.on('data', d => out.push(d)); p.stderr.on('data', d => out.push(d));
    p.on('close', code => {
      took.set(f, Math.round((Date.now() - t) / 1000));
      process.stdout.write(`\n=== ${f} ===\n${Buffer.concat(out).toString()}`);
      if (code !== 0) failed.push(f);
      res();
    });
  });
}
(async () => {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(JOBS, files.length) }, async () => {
    while (next < order.length){ const i = next++; await runOne(order[i], i); }
  }));
  console.log(`\nTime: ${Math.round((Date.now() - t0) / 1000)} s in all, ${JOBS} at a time. ${files.map(f => `${f} ${took.get(f)} s`).join(', ')}`);
  console.log(`\n${files.length} test file(s) run: ${files.join(', ')}`);
  console.log(failed.length ? `FAILED: ${failed.sort().join(', ')}` : 'All test files passed');
  process.exit(failed.length || !files.length ? 1 : 0);
})();
