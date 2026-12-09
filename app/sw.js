// Çevrimdışı çalışma. Her dosya içerik özetiyle (rev) önbelleğe alınır; yeni sürümde
// özeti değişmeyen dosyalar eski önbellekten kopyalanır, yalnızca değişenler indirilir.
importScripts('./sw-manifest.js');
const CACHE = 'cevre-' + self.APP_VERSION;
const DATA = 'cevre-data'; // ağ öncelikli veri dosyaları (ör. mevzuat güncellemeleri)
const NETWORK_FIRST = ['data/guncellemeler.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const olds = (await caches.keys()).filter((k) => k.startsWith('cevre-') && k !== CACHE && k !== DATA);
      const all = [['index.html', self.PRECACHE.find(([p]) => p === 'index.html')?.[1] || '0'], ...self.PRECACHE];
      await Promise.all(
        all.map(async ([path, rev]) => {
          const key = new Request(path + '?rev=' + rev);
          for (const o of olds) {
            const hit = await (await caches.open(o)).match(key);
            if (hit) return cache.put(key, hit);
          }
          const res = await fetch(key, { cache: 'no-cache' });
          if (!res.ok) throw new Error(path + ' indirilemedi');
          return cache.put(key, res);
        })
      );
    })()
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cevre-') && k !== CACHE && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

const scope = new URL(self.registration.scope);
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // dış istekler (ör. API) önbelleğe girmez
  const rel = url.pathname.startsWith(scope.pathname) ? url.pathname.slice(scope.pathname.length) : url.pathname;

  if (NETWORK_FIRST.includes(rel)) {
    e.respondWith(
      fetch(req, { cache: 'no-store' })
        .then(async (res) => {
          if (res.ok) (await caches.open(DATA)).put(rel, res.clone());
          return res;
        })
        .catch(async () => (await (await caches.open(DATA)).match(rel)) || new Response('{"items":[]}', { headers: { 'Content-Type': 'application/json' } }))
    );
    return;
  }
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      if (req.mode === 'navigate') return (await cache.match('index.html', { ignoreSearch: true })) || fetch(req);
      return fetch(req);
    })()
  );
});
