const CACHE_NAME = 'meu-hub-v49';
const CDN_CACHE = 'meu-hub-cdn-v2';
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=322',
  './calculations.js?v=47',
  './storage.js?v=47',
  './backup.js?v=47',
  './dashboard.js?v=47',
  './ponto.js?v=47',
  './financas.js?v=47',
  './documentos.js?v=47',
  './app.js?v=47',
  './manifest.json',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];
const CDN_ASSETS = [
  'https://cdn.tailwindcss.com/3.4.17',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
  'https://unpkg.com/lucide@0.460.0/dist/umd/lucide.min.js',
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'
];
const CDN_ORIGINS = [
  'https://cdn.tailwindcss.com/',
  'https://cdn.jsdelivr.net/',
  'https://unpkg.com/'
];
let lastCdnFailures = [];

self.addEventListener('message', async (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'GET_CACHE_STATUS' && event.ports && event.ports[0]) {
    const cdnCache = await caches.open(CDN_CACHE);
    const missingCdns = [];
    for (const u of CDN_ASSETS) {
      const m = await cdnCache.match(u);
      if (!m) missingCdns.push(u);
    }
    event.ports[0].postMessage({ cacheName: CACHE_NAME, failedCdns: lastCdnFailures, missingCdns });
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    Promise.all([
      caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)),
      caches.open(CDN_CACHE).then(async (cache) => {
        const results = await Promise.allSettled(CDN_ASSETS.map((u) => cache.add(u)));
        lastCdnFailures = results
          .map((r, i) => (r.status === 'rejected' ? CDN_ASSETS[i] : null))
          .filter(Boolean);
        if (lastCdnFailures.length > 0) {
          const clients = await self.clients.matchAll({ includeUncontrolled: true });
          clients.forEach((c) => c.postMessage({ type: 'CDN_CACHE_WARNING', failedCdns: lastCdnFailures }));
        }
      })
    ])
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('meu-hub-') && k !== CACHE_NAME && k !== CDN_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  if (CDN_ORIGINS.some((origin) => event.request.url.startsWith(origin))) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CDN_CACHE).then((c) => c.put(event.request, copy));
        }
        return res;
      }))
    );
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') return caches.match('./index.html');
        return Response.error();
      })
  );
});
