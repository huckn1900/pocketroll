// POCKETROLL 35 — local preview server. Zero dependencies, no build step.
// usage: node server.mjs [port]   (default 8123; localhost only)
// The app is a plain static site: this exists so the service worker and the
// IndexedDB roll have a real origin instead of a file:// page.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] || 8123);
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon', '.txt': 'text/plain', '.zip': 'application/zip', '.pdf': 'application/pdf',
};
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel.endsWith('/')) rel += 'index.html';
  const p = path.normalize(path.join(root, rel));
  if (!p.startsWith(root)) { res.writeHead(403); res.end(); return; }
  try {
    const buf = await readFile(p);
    res.writeHead(200, {
      'content-type': MIME[path.extname(p).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(buf);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('404');
  }
}).listen(port, '127.0.0.1', () => console.log(`POCKETROLL 35 preview · serving ${root} on http://127.0.0.1:${port}`));