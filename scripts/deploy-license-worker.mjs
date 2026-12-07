// Deploy the POCKETROLL license Worker (the server-side half of the Pro unlock).
// usage: node scripts/deploy-license-worker.mjs --cf-token <cfat token> --payhip-secret <prod_sk_...>
//
// What it does, in order:
//   1. finds (or creates) the KV namespace "pocketroll-license" — device records + verify cache
//   2. checks the signing key: derives the PUBLIC half from the private JWK in scratch/
//      (gitignored) and refuses to deploy unless it matches the public JWK embedded in
//      licensing/license.js — the client and the server must agree on one key pair
//   3. uploads licensing/server/worker.js as script "pocketroll-license" with the KV binding
//   4. sets the two secrets (Payhip product secret + signing key) — they live in the Worker's
//      environment only, never in a committed file
//   5. verifies GET https://pocketroll35.workers.dev/health
// The Payhip secret is passed on the command line (session-only); it is never written anywhere.
import { readFile } from 'node:fs/promises';
import { createPrivateKey, createPublicKey } from 'node:crypto';

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : def; };
const token = opt('cf-token');
const payhipSecret = opt('payhip-secret');
const keyFile = opt('key-file', 'scratch/license-key.json');
if (!token || !payhipSecret) {
  console.error('usage: node scripts/deploy-license-worker.mjs --cf-token <cfat token> --payhip-secret <prod_sk_...> [--key-file scratch/license-key.json]');
  process.exit(2);
}
const SCRIPT = 'pocketroll-license';
const KV_TITLE = 'pocketroll-license';
const COMPAT_DATE = '2026-11-27';

const api = 'https://api.cloudflare.com/client/v4';
const H = { Authorization: 'bearer ' + token };
const getJSON = async (u, init) => {
  const r = await fetch(u, init);
  const j = await r.json().catch(() => null);
  if (!j || !j.success) throw new Error(`${u} -> ${r.status} ${JSON.stringify(j && j.errors)}`);
  return j.result;
};

const accounts = await getJSON(`${api}/accounts`, { headers: H });
const accountId = accounts[0].id;
console.log('account', accountId, accounts[0].name);

// 1. KV namespace
let kv = (await getJSON(`${api}/accounts/${accountId}/storage/kv/namespaces?per_page=100`, { headers: H }))
  .find(n => n.title === KV_TITLE);
if (!kv) {
  kv = await getJSON(`${api}/accounts/${accountId}/storage/kv/namespaces`, {
    method: 'POST', headers: { ...H, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: KV_TITLE }),
  });
  console.log('created KV namespace', KV_TITLE, kv.id);
} else console.log('KV namespace', KV_TITLE, kv.id);

// 2. signing key agreement: private (scratch) → public must equal the embedded client public key
const privJwk = JSON.parse(await readFile(keyFile, 'utf8'));
const pubDerived = createPrivateKey({ format: 'jwk', key: privJwk })
  && createPublicKey(createPrivateKey({ format: 'jwk', key: privJwk })).export({ format: 'jwk' });
const licenseSrc = await readFile('licensing/license.js', 'utf8');
const m = licenseSrc.match(/LICENSE_PUB_JWK = \{ kty: '([^']+)', x: '([^']+)', y: '([^']+)', crv: '([^']+)' \}/);
if (!m) throw new Error('licensing/license.js: embedded LICENSE_PUB_JWK not found — client and server cannot be checked');
const [, kty, x, y, crv] = m;
if (pubDerived.kty !== kty || pubDerived.x !== x || pubDerived.y !== y || pubDerived.crv !== crv) {
  throw new Error(`signing key mismatch: scratch key derives public x=${pubDerived.x} but license.js embeds x=${x} — regenerate one from the other before deploying`);
}
console.log('signing key OK — embedded public key matches', keyFile);

// 3. upload the script
const workerSrc = await readFile('licensing/server/worker.js', 'utf8');
const metadata = {
  main_module: 'worker.js',
  compatibility_date: COMPAT_DATE,
  bindings: [{ type: 'kv_namespace', name: 'LICENSE_KV', namespace_id: kv.id }],
};
const fd = new FormData();
fd.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }), 'metadata.json');
fd.append('worker.js', new Blob([workerSrc], { type: 'application/javascript+module' }), 'worker.js');
await getJSON(`${api}/accounts/${accountId}/workers/scripts/${SCRIPT}`, { method: 'PUT', headers: H, body: fd });
console.log('uploaded script', SCRIPT, '(', workerSrc.length, 'bytes, KV binding', kv.id, ')');

// 4. secrets — one PUT per secret (the API takes {name, type, text} per call; it upserts)
const putSecret = async (name, text) => getJSON(`${api}/accounts/${accountId}/workers/scripts/${SCRIPT}/secrets`, {
  method: 'PUT', headers: { ...H, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name, type: 'secret_text', text }),
});
await putSecret('PAYHIP_PRODUCT_SECRET', payhipSecret);
await putSecret('LICENSE_SIGNING_KEY', JSON.stringify(privJwk));
console.log('secrets set: PAYHIP_PRODUCT_SECRET, LICENSE_SIGNING_KEY');

// 5. make the script reachable on workers.dev — a separate per-script toggle
//    (POST .../scripts/<name>/subdomain {enabled:true}); without it the hostname answers 1042
await getJSON(`${api}/accounts/${accountId}/workers/scripts/${SCRIPT}/subdomain`, {
  method: 'POST', headers: { ...H, 'Content-Type': 'application/json' },
  body: JSON.stringify({ enabled: true }),
});
const sub = await getJSON(`${api}/accounts/${accountId}/workers/subdomain`, { headers: H }).catch(() => null);
const subDomain = (sub && sub.subdomain) || 'pocketroll35';
const svcUrl = `https://${SCRIPT}.${subDomain}.workers.dev`;
console.log('workers.dev enabled · service URL', svcUrl);

// 6. verify the service answers
let health = null;
for (let i = 0; i < 10; i++) {
  try {
    const r = await fetch(`${svcUrl}/health`, { headers: { 'Cache-Control': 'no-cache' } });
    health = await r.json().catch(() => null);
    if (health && health.ok) break;
  } catch {}
  await new Promise(res => setTimeout(res, 3000));
}
if (!health || !health.ok) throw new Error(`/health did not answer ok — check https://dash.cloudflare.com/?to=/:account/workers-and-pages (script ${SCRIPT})`);
console.log('health OK:', JSON.stringify(health));
console.log(`license service live: ${svcUrl} (origins allowed: pocketroll35.pages.dev + previews, huckn1900.github.io, localhost)`);
console.log('device-transfer (support) command: node scripts/license-admin.mjs --cf-token <cfat> reset --key <BUYER_KEY>  (deletes the act: record; buyer activates again)');