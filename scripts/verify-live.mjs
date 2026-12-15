/* scripts/verify-live.mjs — post-deploy verification for any POCKETROLL line.
   ---------------------------------------------------------------------------
   One command for the RELEASE-GATES Gate 3 step 2 ("re-verify live"):
     node scripts/verify-live.mjs <base-url> [expected-marker]
   Checks, in order:
     1. served app.js carries `const BUILD = '<marker>'`
     2. served sw.js carries `const CACHE = '<marker>'` and it equals the app marker
        (an installed client only swaps cache when both move together)
     3. with an optional expected marker, all three (BUILD, CACHE, argv) agree
     4. four-interface boot probe over headless Chrome on the served origin:
        data-theme / data-interface correct per param, legacy root toggles,
        #v4col visibility flips, and the control bar computes a FOUR-column grid
   The probe reuses test/page-probe.mjs (same CDP path every suite uses), so a green
   run here means the same thing as a green probe in the regression册.
   Exits non-zero on any failure. Never writes to the origin.
*/
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = (process.argv[2] || '').replace(/\/+$/, '');
const EXPECT = process.argv[3] || '';
if (!BASE) { console.error('usage: node scripts/verify-live.mjs <base-url> [expected-marker]'); process.exit(2); }

let failures = 0;
const check = (name, cond, detail) => {
  const line = cond ? `PASS ${name}` : `FAIL ${name}${detail ? ' · ' + detail : ''}`;
  if (!cond) failures++;
  console.log(line);
};

const ts = Date.now();
const grab = async (path) => {
  const res = await fetch(BASE + path + (path.includes('?') ? '&' : '?') + 'cb=' + ts);
  if (!res.ok) return null;
  return res.text();
};

const appJs = await grab('/app.js');
const swJs = await grab('/sw.js');
/* The Stage C probe once served ui/v4.css with contentType undefined (the deploy
   scripts' MIME map lacked css/webp), which made Chromium abort the stylesheet
   with a content-length mismatch and render the page unstyled; node fetch tolerated
   it. Assert the MIME and the declared length so the class cannot pass silently. */
const cssRes = await fetch(BASE + '/ui/v4.css?cb=' + ts);
const cssBody = await cssRes.text();
const cssType = (cssRes.headers.get('content-type') || '');
check('served ui/v4.css is text/css', cssType.startsWith('text/css'), cssType);
const declaredLen = cssRes.headers.get('content-length');
/* Only the truncation direction aborts Chromium (declared > delivered); a declared
   length smaller than the body still renders, so that direction is not a failure. */
check('served ui/v4.css not truncated (content-length <= body)',
  declaredLen === null || Number(declaredLen) <= cssBody.length,
  `declared ${declaredLen} vs body ${cssBody.length}`);
const appMarker = appJs && (appJs.match(/const BUILD = '([^']+)'/) || [])[1];
const swMarker = swJs && (swJs.match(/const CACHE = '([^']+)'/) || [])[1];
check('served app.js carries a BUILD marker', !!appMarker, appMarker);
check('served sw.js carries a CACHE marker', !!swMarker, swMarker);
check('BUILD == CACHE (cache-swap invariant)', appMarker === swMarker, `${appMarker} vs ${swMarker}`);
if (EXPECT) check(`marker == ${EXPECT}`, appMarker === EXPECT && swMarker === EXPECT, `${appMarker}/${swMarker}`);

const EXPR = `(async () => {
  const w = ms => new Promise(r => setTimeout(r, ms));
  await w(4500);
  const lg = document.getElementById('ifaceLegacy');
  const v4 = document.getElementById('v4col');
  const qb = document.getElementById('v4QBar');
  const cols = qb ? getComputedStyle(qb).gridTemplateColumns.split(' ').filter(s => s.endsWith('px')) : [];
  return {
    theme: document.documentElement.getAttribute('data-theme'),
    iface: document.documentElement.getAttribute('data-interface'),
    legacyOff: lg ? lg.classList.contains('off') : null,
    v4Visible: v4 ? getComputedStyle(v4).display !== 'none' : null,
    cols: cols.length,
    build: (typeof BUILD !== 'undefined' ? BUILD : null),
  };
})()`;
const exprFile = fileURLToPath(new URL('../scratch/verify-live-expr.js', import.meta.url));
writeFileSync(exprFile, EXPR, 'utf8');

const cases = [
  { q: '', theme: 'day', iface: 'day', legacyOff: true, v4Visible: true, cols: 4 },
  { q: '&legacy=1', theme: 'legacy', iface: 'legacy', legacyOff: false, v4Visible: false, cols: 0 },
  { q: '&night=1', theme: 'night', iface: 'night', legacyOff: true, v4Visible: true, cols: 4 },
  { q: '&retro=1', theme: 'retro', iface: 'retro', legacyOff: true, v4Visible: true, cols: 4 },
];
for (const c of cases) {
  let val = null;
  let why = 'no probe result';
  /* CF edge replicas can disagree for a few minutes after a deployment (observed on the
     Stage C probe: the same css URL served the tree bytes and a stale variant on
     consecutive requests), so each boot case gets one retry before it is called a failure. */
  for (let attempt = 0; attempt < 2 && !val; attempt++) {
    try {
      const out = execFileSync(process.execPath, ['test/page-probe.mjs', BASE + '/?cam=trip35&film=gold200&cb=' + ts + attempt + c.q], {
        cwd: fileURLToPath(new URL('..', import.meta.url)),
        env: { ...process.env, WAIT_MS: '7000', DSH_PROBE_EXPR_FILE: exprFile, DSH_PROBE_SHOT: '', DSH_PROBE_W: '390', DSH_PROBE_H: '844' },
        encoding: 'utf8',
        timeout: 120000,
      });
      const line = out.split('\n').map(s => s.trim()).find(s => s.startsWith('{"type":"object"'));
      if (line) val = JSON.parse(line).value;
      else why = 'unparseable: ' + out.slice(0, 160);
    } catch (e) { why = 'spawn: ' + String(e.message).slice(0, 200); }
  }
  check(`boot ${c.iface}: theme+interface+root toggle+column grid`,
    !!val && val.theme === c.theme && val.iface === c.iface && val.legacyOff === c.legacyOff && val.v4Visible === c.v4Visible && val.cols === c.cols,
    val ? JSON.stringify(val) : why);
}

console.log(failures ? `VERIFY-LIVE: ${failures} FAILURES` : 'VERIFY-LIVE: ALL GREEN');
process.exit(failures ? 1 : 0);