// App disponibile senza rete; le zone di mappa già viste restano in memoria
const V = 'scia-3', TILES = 'scia-mappe', MAX = 1500;
const SHELL = ['./', 'app.css', 'js/app.js', 'js/geo.js', 'js/db.js', 'js/road.js', 'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/overpass.woff2', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('scia-') && x !== V && x !== TILES).map(x => caches.delete(x)))).then(() => self.clients.claim())));
let n = 0;
async function tile(r) {
  const c = await caches.open(TILES), isTile = /\.pbf|\.png/.test(r.url), hit = await c.match(r); if (hit && isTile) return hit;
  try { const x = await fetch(r); if (x.ok) { await c.put(r, x.clone()).catch(() => { }); if (++n % 100 === 0) { const k = await c.keys(); for (const o of k.filter(q => q.url.includes('.pbf')).slice(0, Math.max(0, k.length - MAX))) c.delete(o); } } return x; } catch (e) { if (hit) return hit; throw e; }
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  if (u.hostname === 'tiles.openfreemap.org') return e.respondWith(tile(e.request));
  if (u.origin === location.origin) e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(x => { if (x.ok) { const y = x.clone(); caches.open(V).then(c => c.put(e.request, y)); } return x; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(x => x || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
