// Downloads everything the app needs to work without a signal. sw.js serves the saved copies.
export const FILES = [
  './', 'app.css', 'app.js', 'core.js', 'store.js', 'sync.js', 'config.js', 'offline.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'vendor/leaflet/leaflet.css', 'vendor/leaflet/leaflet.js', 'vendor/supabase.js', 'data/catalog.json', 'tiles.json',
];

export async function saveAll(catalog, onProgress) {
  const [site, tiles] = await Promise.all([caches.open('gta6r-site'), caches.open('gta6r-tiles')]);
  const res = await fetch('tiles.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('tiles.json');
  const have = new Set((await tiles.keys()).map(r => r.url));
  const missing = (await res.json()).filter(t => !have.has(new URL(t, location.href).href));
  const jobs = [
    // "reload" also tells sw.js to stay out of the way, so an old saved copy can't pass for a fresh one
    ...FILES.concat(catalog.categories.map(c => `data/routes/${c.id}.json`)).map(f => [site, f, { cache: 'reload' }]),
    ...missing.map(t => [tiles, t, {}]),
  ];
  const fresh = []; // saved together at the end, because old routes don't fit a new catalog
  const total = jobs.length;
  let done = 0, failed = false;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (jobs.length) {
      const [cache, file, options] = jobs.shift();
      try {
        const r = await download(file, options);
        if (cache === site) fresh.push([file, r]);
        else await cache.put(file, r);
      } catch (e) {
        failed = true;
        jobs.length = 0; // stop the other downloads too; finished files are kept
        throw e;
      }
      if (!failed) onProgress(++done, total); // a late download must not hide the failure
    }
  }));
  await Promise.all(fresh.map(([file, r]) => site.put(file, r)));
}

async function download(file, options) {
  for (let wait = 500; ; wait *= 3) {
    try {
      const r = await fetch(file, { ...options, signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(`${file}: ${r.status}`);
      return new Response(await r.blob(), { headers: r.headers });
    } catch (e) {
      if (wait > 5000) throw e;
      await new Promise(resolve => setTimeout(resolve, wait));
    }
  }
}
