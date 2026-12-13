// ATMOS // MV service worker: keeps the app shell available offline.
// Live data (forecasts, bulletins, tiles, data/*.json) always comes from the network and is never cached here.
const C = 'atmos-mv-__BUILD__';
const SHELL = ['./', 'index.html', 'live.html', 'css/live.css', 'js/live-src.js', 'js/live.js', 'js/live-music.js', 'css/app.css', 'js/imd-parse.js', 'js/01-core.js', 'js/02-map.js', 'js/03-weather.js', 'js/04-panels.js', 'js/clouds.js', 'js/05-loop-feed.js', 'js/06-history.js', 'js/07-modes.js', 'js/08-ui.js', 'js/09-replay.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/data/')) return;   // third-party and data: straight to the network
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
