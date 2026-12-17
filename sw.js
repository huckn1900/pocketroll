/* POCKETROLL service worker 閳?offline-capable PWA shell.
   Code/assets are NETWORK-FIRST with cache fallback: deployed code is never stale,
   offline still works (install pre-caches the shell). Icons stay cache-first.
   Test pages and query-param URLs bypass the SW entirely.
   CACHE is bumped on every deploy; app.js compares it with its own BUILD and shows a
   RELOAD notice when the shipped build is older than this cache name. */
const CACHE = 'pocketroll-v68.5'; // app.js compares BUILD with this; bump the two together when shipping a release users should reload for
const SHELL = ['./', 'index.html', 'app.js', 'ui/legacy.js', 'ui/v4.css', 'ui/retro.css', 'assets/retro-grain.webp',
  'storage/database.js', 'storage/journal.js', 'storage/current-roll.js', 'storage/archive.js', 'storage/backup.js',
  'film/roll-manager.js', 'film/development.js',
  'camera/viewfinder.js', 'camera/camera-manager.js', 'camera/capture.js', 'camera/shutter-voice.js', 'camera/self-timer.js',
  'licensing/license.js',
  'manifest.webmanifest', 'assets/brand/pocketroll-logo.png', 'assets/brand/pocketroll-icon-512.png', 'assets/brand/pocketroll-icon-192.png', 'assets/brand/pocketroll-favicon.png', 'assets/brand/pocketroll-apple-touch-icon.png', 'assets/cameras.json', 'assets/films.json', 'assets/samples/street.jpg', 'assets/fonts/roboto-condensed-700.woff2', 'assets/fonts/ibm-plex-mono-400.woff2'];
const CODE = [/\/app\.js$/, /\/sounds\.js$/, /\/(storage|film|camera|licensing)\/[a-z-]+\.js$/, /\/ui\/[a-z-]+\.(css|js)$/, /\/assets\/.*\.json$/, /\/index\.html$/, /\/sounds\.html$/, /\/$/];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  /* Only this app's own obsolete caches are swept, on any line: the v4 preview family and
     the test-line family both belong to this application on this origin. Other lines'
     caches (a worker may not delete what it does not own) are left alone; IndexedDB and
     localStorage — the user's photographs — are never touched here.
     No clients.claim(): claiming a controller mid-load is what made the first post-update
     phone load feel slow — the new worker swept the cache while the page was still fetching,
     so in-flight requests raced the sweep and fell back to network. With network-first code
     plus ?v= stylesheet links the very same load already carries fresh bytes; the new worker
     takes over cleanly on the next navigation instead of interrupting this one. */
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE &&
      (k.indexOf('pocketroll-v4') === 0 || k.indexOf('pocketroll-test') === 0)).map(k => caches.delete(k)))));
});
/* Only ok responses are cached (a 404 or a redirect must not become the offline answer),
   and a cache write that fails 閳?quota, opaque response, browser refusing it 閳?never breaks
   the request the user is waiting for. */
async function respondNetworkFirst(req){
  try {
    const res = await fetch(req);
    if (res.ok) { try { await caches.open(CACHE).put(req, res.clone()); } catch {} }
    return res;
  } catch {
    return (await caches.match(req)) || Response.error();
  }
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.pathname.includes('/test/') || u.search) return; // dev bypass
  if (CODE.some(re => re.test(u.pathname))) { e.respondWith(respondNetworkFirst(e.request)); return; }
  e.respondWith(
    caches.match(e.request).then(hit => hit || respondNetworkFirst(e.request))
  );
});
