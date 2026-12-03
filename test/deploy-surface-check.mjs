/* Deploy-surface check — static, no browser, no network.
   The bug this test exists for: deploy-cloudflare.mjs carried a hardcoded FILES
   list that drifted when v56 added storage/journal.js and camera/self-timer.js.
   Cloudflare Pages answers a missing path with index.html and HTTP 200, so the
   production app silently hung at "starting camera" while GitHub (full repo) worked.
   Invariants:
   1. every script index.html loads is declared in sw.js SHELL and exists on disk;
   2. every SHELL entry (except the '/' root) exists on disk;
   3. deploy-cloudflare.mjs derives its file list from sw.js SHELL, never a copy. */
import { readFileSync, existsSync } from 'node:fs';

const html = readFileSync('index.html', 'utf8');
const sw = readFileSync('sw.js', 'utf8');
const dep = readFileSync('scripts/deploy-cloudflare.mjs', 'utf8');

const failures = [];
const shellBlock = sw.match(/const SHELL = \[([\s\S]*?)\]/);
if (!shellBlock) { failures.push('sw.js has no SHELL array'); }
const shell = shellBlock ? [...shellBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];

const scripts = [...html.matchAll(/src="([^"]+)"/g)].map((m) => m[1]).filter((s) => s.endsWith('.js'));
for (const s of scripts) {
  const rel = s.replace(/^\.\//, '').replace(/^\//, '');
  if (!shell.includes(rel)) failures.push(`index.html loads ${rel} but sw.js SHELL does not declare it`);
  if (!existsSync(rel)) failures.push(`${rel} does not exist on disk`);
}
for (const p of shell) {
  if (p === './') continue;
  if (!existsSync(p)) failures.push(`SHELL declares ${p} but the file does not exist`);
}
if (!dep.includes('${root}/sw.js') || !dep.includes('const SHELL')) {
  failures.push('deploy-cloudflare.mjs must parse SHELL from sw.js, not carry its own list');
}
// SHELL never lists sw.js itself — the deploy script must add it explicitly,
// or /sw.js answers with index.html and every installed client keeps its old worker.
if (!dep.includes("FILES.push('sw.js')")) {
  failures.push('deploy-cloudflare.mjs must upload sw.js itself (not in SHELL)');
}

console.log(failures.length ? 'FAILURES:\n' + failures.join('\n') : `deploy surface ok · ${shell.length} shell entries · ${scripts.length} page scripts`);
process.exit(failures.length ? 1 : 0);
