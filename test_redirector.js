#!/usr/bin/env node
/**
 * test_redirector.js — verifies the REAL index.html redirector logic.
 *
 * It does not re-implement the logic: it reads index.html, extracts the
 * inline <script>, and runs it against a stubbed window/document for a set
 * of incoming URLs. Whatever the page would do in a browser, this asserts.
 *
 * Run:  node test_redirector.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');

// Pull the inline script out of the page.
const m = html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) {
  console.error('FAIL — no inline <script> found in index.html');
  process.exit(1);
}
const script = m[1];

let fail = 0;
function check(cond, label, extra) {
  if (cond) {
    console.log('PASS — ' + label);
  } else {
    console.log('FAIL — ' + label + (extra ? '  [' + extra + ']' : ''));
    fail++;
  }
}

/** Run the page's script for one incoming URL and return where it redirects. */
function redirectFor(url) {
  const u = new URL(url);
  let dest = null;

  const manual = { href: '#' };
  const sandbox = {
    window: {
      location: {
        pathname: u.pathname,
        search: u.search,
        replace: (d) => { dest = d; },
      },
    },
    document: {
      getElementById: (id) => (id === 'manual' ? manual : null),
    },
    URLSearchParams,
    decodeURIComponent,
    console,
  };
  sandbox.globalThis = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(script, sandbox, { timeout: 5000 });

  return { dest, manualHref: manual.href };
}

const TRACKER = 'https://resolven.infinityfree.io/track.php';

// ---------------------------------------------------------------- 1. path code
let r = redirectFor('https://vercel-nine-mauve-56.vercel.app/fedc3aa8');
check(r.dest === TRACKER + '?uid=fedc3aa8',
  'Path code /fedc3aa8 -> track.php?uid=fedc3aa8', r.dest);
check(r.manualHref === r.dest,
  'Manual fallback link points at the same destination', r.manualHref);

// ------------------------------------------------------- 2. no "?uid=" in email
check(!r.dest.includes('vercel-nine-mauve-56.vercel.app'),
  'Destination leaves Vercel (goes to the PHP tracker)', r.dest);

// ------------------------------------------------------------- 3. /r/<code> alias
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/r/abc123');
check(r.dest === TRACKER + '?uid=abc123',
  'Pretty alias /r/abc123 -> track.php?uid=abc123', r.dest);

// ------------------------------------------------- 4. legacy ?uid= still works
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/?uid=legacy99');
check(r.dest === TRACKER + '?uid=legacy99',
  'Legacy /?uid=legacy99 still works', r.dest);

// ------------------------------------------------- 5. legacy ?email= preserved
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/?email=a%40b.com');
check(r.dest === TRACKER + '?email=a%40b.com',
  'Legacy /?email= is forwarded untouched', r.dest);

// -------------------------------------------------- 6. legacy ?name= preserved
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/?name=Cyber%20Tech');
check(r.dest === TRACKER + '?name=Cyber+Tech' || r.dest === TRACKER + '?name=Cyber%20Tech',
  'Legacy /?name= is forwarded untouched', r.dest);

// ------------------------------------- 7. path code + extra params, none dropped
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/fedc3aa8?utm_source=email&campaign=xmas');
check(r.dest.includes('uid=fedc3aa8'), 'Path code kept when extra params present', r.dest);
check(r.dest.includes('utm_source=email'), 'Extra param utm_source preserved', r.dest);
check(r.dest.includes('campaign=xmas'), 'Extra param campaign preserved', r.dest);

// ------------------------------------------- 8. path code wins over stale ?uid=
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/newcode?uid=oldcode');
check(r.dest === TRACKER + '?uid=newcode',
  'Path code overrides a stale ?uid=', r.dest);

// ------------------------------------------------- 9. root with no code at all
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/');
check(r.dest === TRACKER, 'Bare root with no code -> track.php (no bogus uid)', r.dest);

// ------------------------------------------------------ 10. /index.html is not a code
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/index.html');
check(r.dest === TRACKER, '/index.html is not treated as a unique code', r.dest);

// ------------------------------------------------------ 11. URL-encoded path code
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/a%2Bb');
check(r.dest === TRACKER + '?uid=a%2Bb' || r.dest === TRACKER + '?uid=a+b',
  'URL-encoded path code is decoded then re-encoded', r.dest);

// ------------------------------------------------------ 12. trailing slash on code
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/fedc3aa8/');
check(r.dest === TRACKER + '?uid=fedc3aa8',
  'Trailing slash after the code is tolerated', r.dest);

// ------------------------------------------------------ 13. deep path is ignored
r = redirectFor('https://vercel-nine-mauve-56.vercel.app/a/b/c');
check(r.dest === TRACKER, 'A deep non-code path yields no bogus uid', r.dest);

// ------------------------------------------------------ 14. no double slashes
check(!r.dest.includes('//track.php'), 'Destination has no double slash', r.dest);

console.log('');
if (fail === 0) {
  console.log('ALL REDIRECTOR TESTS PASSED');
  process.exit(0);
} else {
  console.log(fail + ' REDIRECTOR TEST(S) FAILED');
  process.exit(1);
}
