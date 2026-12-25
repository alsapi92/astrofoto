const CACHE = 'astrofoto-3';
const SHELL = ['./', 'index.html', 'app.css', 'app.js', 'core.js', 'config.js', 'spots.json',
  'manifest.webmanifest', 'vendor/leaflet.js', 'vendor/leaflet.css', 'icons/192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

// Primero la red y sin la caché de 10 minutos de GitHub Pages, para tener siempre la última versión; la copia guardada sirve sin cobertura.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data.json(); } catch { /* aviso sin datos */ }
  e.waitUntil(self.registration.showNotification(m.title ?? 'Astrofoto', {
    body: m.body ?? 'Abre la app para ver las próximas noches.', icon: 'icons/192.png', tag: m.date,
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(cs => cs[0] ? cs[0].focus() : self.clients.openWindow('./')));
});
