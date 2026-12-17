// Keeps the Content-Security-Policy's script-src in index.html in step with the page's inline <script>: the policy allows that script by its
// sha256 hash instead of 'unsafe-inline', so any edit to the script needs a new hash, or the browser refuses to run it and the app is blank.
//   node tools/csp-hash.js            recompute the hash and rewrite the meta tag in index.html (only when it changed)
//   node tools/csp-hash.js --check    exit 1, changing nothing, when the hash in the meta tag is not the script's
//   node tools/csp-hash.js FILE       work on FILE instead of index.html
// No dependencies. tests/csp.js runs --check on index.html; tests/_hook.js uses withHashes() for the copies the tests serve.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const META_RE = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(">)/;
const HASH_RE = /'sha256-[A-Za-z0-9+/]+=*'/g;

// the text of every <script> without a src, exactly as the browser hashes it (UTF-8)
function inlineScripts(html){
  const out = [];
  for (const m of html.matchAll(/<script(\s[^>]*)?>([\s\S]*?)<\/script\s*>/gi)) if (!/\ssrc\s*=/i.test(m[1] || '')) out.push(m[2]);
  return out;
}
const hashOf = text => `'sha256-${crypto.createHash('sha256').update(text, 'utf8').digest('base64')}'`;
const scriptHashes = html => inlineScripts(html).map(hashOf);

function scriptSrc(html){
  const m = html.match(META_RE);
  if (!m) throw new Error('no Content-Security-Policy meta tag');
  const d = m[2].split(';').find(p => p.trim().split(/\s+/)[0] === 'script-src');
  if (!d) throw new Error('the Content-Security-Policy has no script-src');
  return d;
}
const metaHashes = html => scriptSrc(html).match(HASH_RE) || [];

// html with script-src naming exactly the current inline scripts' hashes, in place of the old hashes (or of 'unsafe-inline')
function withHashes(html){
  const old = scriptSrc(html), want = [...new Set(scriptHashes(html))].join(' ');
  let next = old.replace(HASH_RE, '\0').replace(/ 'unsafe-inline'/, ' \0');
  if (!next.includes('\0')) next = next.replace(/(script-src\s+'self')/, '$1 \0');
  if (!next.includes('\0')) next = next.replace(/(script-src)/, '$1 \0');
  next = next.replace('\0', want).replace(/\s*\0/g, '');
  return html.replace(META_RE, (all, a, content, b) => a + content.replace(old, next) + b);
}

function check(html){
  const have = metaHashes(html).sort(), want = [...new Set(scriptHashes(html))].sort();
  const problems = [];
  if (JSON.stringify(have) !== JSON.stringify(want)) problems.push(`script-src has ${have.join(' ') || 'no hash'}, the inline script needs ${want.join(' ')}`);
  if (/'unsafe-inline'/.test(scriptSrc(html))) problems.push("script-src still allows 'unsafe-inline'");
  return problems;
}

module.exports = { inlineScripts, hashOf, scriptHashes, metaHashes, withHashes, check };

if (require.main === module){
  const args = process.argv.slice(2), checking = args.includes('--check');
  const file = path.resolve(args.find(a => !a.startsWith('--')) || path.join(__dirname, '..', 'index.html'));
  const html = fs.readFileSync(file, 'utf8');
  if (checking){
    const problems = check(html);
    if (problems.length){
      console.error(`${path.basename(file)}: stale Content-Security-Policy: ${problems.join('; ')}.\nRun: node tools/csp-hash.js`);
      process.exit(1);
    }
    console.log(`${path.basename(file)}: script-src hash matches the inline script (${scriptHashes(html).join(' ')})`);
  } else {
    const next = withHashes(html);
    if (next === html) console.log(`${path.basename(file)}: hash already up to date`);
    else { fs.writeFileSync(file, next); console.log(`${path.basename(file)}: script-src now ${metaHashes(next).join(' ')}`); }
  }
}
