// Time of day: _cspguard.js pins every browser context's clock to local midday; set FUELLOG_TEST_NOW=2026-12-16T00:35 to run the suite at another moment.
// Runs every test file in tests/ (not the helpers) one after another and exits 1 if any fails.
// Every file runs with tests/_cspguard.js preloaded, so a Content-Security-Policy violation on any page fails it.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/run-all.js
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const HELPERS = new Set(['run-all.js', 'fbmock.js']);
const GUARD = path.join(__dirname, '_cspguard.js');
const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && !HELPERS.has(f) && !f.startsWith('_')).sort();
const failed = [];
for (const f of files){
  console.log(`\n=== ${f} ===`);
  const r = spawnSync(process.execPath, ['-r', GUARD, path.join(__dirname, f)], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) failed.push(f);
}
console.log(`\n${files.length} test file(s) run: ${files.join(', ')}`);
console.log(failed.length ? `FAILED: ${failed.join(', ')}` : 'All test files passed');
process.exit(failed.length || !files.length ? 1 : 0);
