/* test/boot-guard-check.mjs — the leader screen must never freeze silently.

   Scenario: a headless browser with NO media device. getUserMedia rejects (NotFoundError),
   exactly like a phone where the visitor denied camera or the browser has no sensor yet.
   The leader must state the blocked truth and step aside — the page opens into the app with
   the camera status line saying blocked — instead of holding "starting camera…" forever.
   This is the v68.5 regression net for the production report "stuck on starting camera".
   Also asserts no unhandled error/rejection escapes boot on this path. */
import { spawn } from 'node:child_process';
import { chromeBin, tmpProfile } from './browser.mjs';

const base = process.argv[2] || 'http://127.0.0.1:8123';
const port = 9460 + Math.floor(Math.random() * 30);
/* deliberately NO --use-fake-device flag: the sensor request must fail the way a denied
   or device-less phone fails it */
const proc = spawn(chromeBin(), ['--headless=new', '--disable-gpu', '--no-sandbox',
  `--user-data-dir=${tmpProfile('bootguard', port)}`, `--remote-debugging-port=${port}`], { stdio: 'ignore' });

async function waitPort() {
  for (let i = 0; i < 25; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); if (r.ok) return await r.json(); } catch {} await new Promise(r => setTimeout(r, 400)); }
  throw new Error('no devtools');
}

const fails = [];
const check = (ok, name, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok ? '' : '  → ' + detail)); if (!ok) fails.push(name); };

try {
  const list = await waitPort();
  const target = list.find(t => t.type === 'page') || list[0];
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result && r.result.result ? r.result.result.value : null; };
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Runtime.addBinding', { name: '__bgErr' });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__bgErrs = [];
    window.addEventListener('error', e => window.__bgErrs.push('error: ' + e.message));
    window.addEventListener('unhandledrejection', e => window.__bgErrs.push('rejection: ' + (e.reason && e.reason.message || e.reason)));` });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: `${base}/index.html` });
  await new Promise(r => setTimeout(r, 9000));
  const m = await ev(`(() => {
    const b = document.getElementById('bootScreen');
    const msg = document.getElementById('bootMsg');
    const cam = document.getElementById('camState');
    return {
      leaderGone: !!b && b.classList.contains('gone'),
      bootMsg: msg ? msg.textContent : null,
      camState: cam ? cam.textContent : null,
      shutter: !!document.getElementById('shutter'),
      errs: window.__bgErrs || ['(no hook)'],
    };
  })()`);
  check(m && m.leaderGone === true, 'leader steps aside when the sensor is denied', JSON.stringify(m));
  check(m && /blocked/i.test(m.bootMsg || ''), 'leader states the blocked truth', m && m.bootMsg);
  check(m && /blocked/i.test(m.camState || ''), 'camera status line says blocked', m && m.camState);
  check(m && m.shutter === true, 'page opens into the app anyway', m && JSON.stringify(m));
  check(m && Array.isArray(m.errs) && m.errs.length === 0, 'no unhandled error or rejection on the denied path', m && JSON.stringify(m.errs));
  ws.close();
} catch (e) {
  console.log('FAIL boot-guard crashed: ' + (e && e.message));
  fails.push('crash');
}
proc.kill();
console.log(fails.length ? 'BOOT GUARD: ' + fails.length + ' FAILED' : 'BOOT GUARD: ALL GREEN');
process.exit(fails.length ? 1 : 0);