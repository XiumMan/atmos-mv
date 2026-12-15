// ATMOS // MV service worker: lets the installed app open with no signal.
// Only the two pages and the icons are fetched when it installs, so a first visit is not slowed by a burst of downloads.
// Scripts and styles are saved the first time the page itself loads them. Every request goes to the network first,
// and a saved copy is used only when the network fails.
// Weather is never cached here: the forecasts, bulletins, radar and map tiles come from other sites (Supabase, Open-Meteo,
// NASA, ...), which this worker leaves alone, and the site's own .json files (data/, version.json, settings) go straight to the
// network too. So the app can't show an old forecast as if it were new; offline, the page says it is offline.
const C = 'atmos-mv-__BUILD__';
const SHELL = ['./', 'index.html', 'live.html', 'manifest.webmanifest', 'live.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
const FIXED_JSON = /\/(city|img)\//;   // the 3D city model and picture metadata never change between builds
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;   // other sites: straight to the network
  if (u.pathname.includes('/data/') || (u.pathname.endsWith('.json') && !FIXED_JSON.test(u.pathname))) return;   // data: never from a cache
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || (e.request.mode === 'navigate' ? caches.match(/live\.html/.test(u.pathname) ? 'live.html' : 'index.html') : undefined))));
});
