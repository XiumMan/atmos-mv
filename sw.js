// ATMOS // MV service worker: keeps the app available offline.
// Only the two pages and the icons are fetched when it installs, so a first visit is not slowed by a burst of downloads.
// Scripts and styles are saved the first time the page itself loads them. Every request goes to the network first.
// Live data (forecasts, bulletins, tiles, data/*.json) is never cached here.
const C = 'atmos-mv-__BUILD__';
const SHELL = ['./', 'index.html', 'live.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/data/') || u.pathname.endsWith('version.json')) return;   // third-party and data: straight to the network
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match(/live\.html/.test(u.pathname) ? 'live.html' : 'index.html') : undefined))));
});
