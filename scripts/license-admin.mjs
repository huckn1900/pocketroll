// POCKETROLL license admin — the support-side tool for the one-device rule.
// usage: node scripts/license-admin.mjs --cf-token <cfat token> reset --key <BUYER_LICENSE_KEY>
//        node scripts/license-admin.mjs --cf-token <cfat token> uncache --key <BUYER_LICENSE_KEY>
//
// reset  — deletes the device record (act:<sha256 of the key>) so the buyer can activate again
//          on a new phone / after cleared site data. The verify cache for the key is cleared
//          too, so the next activation checks the store fresh. This is the whole "device
//          transfer" procedure: buyer emails the receipt to pocketroll35@gmail.com, operator
//          runs this, buyer activates again. Nothing about the purchase itself is touched —
//          refunds stay Payhip's domain (a refunded key fails verification anyway).
// uncache — drops only the 24h verify cache (vc:<hash>), forcing a fresh Payhip check on the
//          buyer's next status call.
// Only SHA-256 hashes of the key are ever stored or deleted; the key itself is never written.
import { createHash } from 'node:crypto';

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf('--' + name); return i >= 0 ? argv[i + 1] : undefined; };
const token = opt('cf-token');
const action = argv.find(a => !a.startsWith('--') && a !== opt('cf-token') && a !== opt('key'));
const key = opt('key');
if (!token || !key || !['reset', 'uncache'].includes(action)) {
  console.error('usage: node scripts/license-admin.mjs --cf-token <cfat> reset|uncache --key <BUYER_LICENSE_KEY>');
  process.exit(2);
}
const api = 'https://api.cloudflare.com/client/v4';
const H = { Authorization: 'bearer ' + token };
const del = async (u) => {
  const r = await fetch(u, { method: 'DELETE', headers: H });
  const j = await r.json().catch(() => null);
  return { status: r.status, ok: !!(j && j.success) };
};

const accounts = await (await fetch(`${api}/accounts`, { headers: H })).json();
if (!accounts.success) throw new Error('accounts: ' + JSON.stringify(accounts.errors));
const accountId = accounts.result[0].id;
const ns = (await (await fetch(`${api}/accounts/${accountId}/storage/kv/namespaces?per_page=100`, { headers: H })).json()).result
  .find(n => n.title === 'pocketroll-license');
if (!ns) throw new Error('KV namespace pocketroll-license not found');

const hash = createHash('sha256').update(String(key).trim().toUpperCase()).digest('hex');
const keys = action === 'reset' ? [`act:${hash}`, `vc:${hash}`] : [`vc:${hash}`];
for (const k of keys) {
  const r = await del(`${api}/accounts/${accountId}/storage/kv/namespaces/${ns.id}/keys/${encodeURIComponent(k)}`);
  console.log(`${action}: ${k.slice(0, 12)}… -> HTTP ${r.status} ${r.ok ? '(deleted or already absent)' : ''}`);
}
console.log(action === 'reset'
  ? 'device record cleared · the buyer can activate again on their new device (key unchanged — Payhip still owns the purchase)'
  : 'verify cache cleared · the next status check will re-verify with Payhip');