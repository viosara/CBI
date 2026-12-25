/* مديمة CBI - install shell.
   The seven game files are cached so the app opens without a network, but the page, the stylesheet
   and the script are network-first: a new push lands on her next open instead of being served from
   an old cache. The cache name carries the build hashes, so a new build throws the old cache away. */
const VERSION = '29652cdcdb97-3c9b78a3b406';
const CACHE = 'cbi-' + VERSION;
const BASE = new URL('./', self.location).pathname;
// Only the game itself is precached. The link-preview image and the home-screen icons are fetched by
// the browser when it needs them, not on her data on every install.
const CORE = ['', 'index.html', 'main.css', 'main.js'].map((f) => BASE + f);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const fresh = /\.(?:html|css|js)$/.test(url.pathname) || url.pathname === BASE;
  if (fresh) {
    // network first, cache only as a fallback, so a push is never hidden behind a stale copy
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const response = await fetch(request, { cache: 'no-store' });
        if (response && response.ok) cache.put(request, response.clone());
        return response;
      } catch {
        const hit = await cache.match(request) || await cache.match(new Request(url.origin + url.pathname)) || await cache.match(BASE + 'index.html');
        return hit || Response.error();
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  })());
});
