// Serves saved files when the network can't. Tiles never change, so the saved copy comes first.
const SITE = 'gta6r-site', TILES = 'gta6r-tiles';
const SLOW = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || e.request.cache === 'reload') return;
  if (url.pathname.includes('/tiles/')) e.respondWith(tile(e.request));
  // The page is always saved as "./", so a login address is never kept
  else e.respondWith(fresh(e, e.request.mode === 'navigate' ? './' : url.origin + url.pathname));
});

// Full storage must not cost the player a page that did load
const keep = (cache, key, res) => cache.put(key, res).catch(() => {});

async function tile(request) {
  const cache = await caches.open(TILES);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) keep(cache, request, res.clone());
  return res;
}

async function fresh(e, key) {
  const cache = await caches.open(SITE);
  // GitHub Pages lets browsers keep files for 10 minutes, which could mix old and new scripts after an update
  const network = fetch(e.request.url, { cache: 'no-cache' }).then(async res => {
    if (res.ok) await keep(cache, key, res.clone());
    return res;
  });
  e.waitUntil(network.catch(() => {}));
  const hit = await cache.match(key);
  if (!hit) return network;
  const slow = new Promise(resolve => setTimeout(resolve, SLOW, hit));
  return Promise.race([network.then(res => res.ok ? res : hit, () => hit), slow]);
}
