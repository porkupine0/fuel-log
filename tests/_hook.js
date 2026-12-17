// Builds the copy of index.html a test serves with its own code added to the end of the app's script (before the last '})();'), so the code
// can reach the app's functions: hook('Object.assign(window, { S, render });\n'). The script's sha256 in the Content-Security-Policy is
// recomputed for the copy (tools/csp-hash.js), so it runs under the same policy as the real page; _cspguard.js still fails any violation.
const fs = require('fs');
const path = require('path');
const { withHashes, check } = require('../tools/csp-hash');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

function hook(code, src = SRC){
  const at = src.lastIndexOf('})();');
  if (at < 0) throw new Error('could not find the end of the app script');
  const out = withHashes(src.slice(0, at) + code + src.slice(at));
  const problems = check(out);
  if (problems.length) throw new Error('hooked copy: ' + problems.join('; '));
  return out;
}

module.exports = { hook, SRC };
