// Runs every test file in tests/ (not the helpers) one after another and exits 1 if any fails.
// Run from the repo root:  NODE_PATH=$(npm root -g) node tests/run-all.js
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const HELPERS = new Set(['run-all.js', 'fbmock.js']);
const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.js') && !HELPERS.has(f) && !f.startsWith('_')).sort();
const failed = [];
for (const f of files){
  console.log(`\n=== ${f} ===`);
  const r = spawnSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) failed.push(f);
}
console.log(`\n${files.length} test file(s) run: ${files.join(', ')}`);
console.log(failed.length ? `FAILED: ${failed.join(', ')}` : 'All test files passed');
process.exit(failed.length || !files.length ? 1 : 0);
