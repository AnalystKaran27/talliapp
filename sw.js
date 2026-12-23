// Caches the empty app so it opens offline. Entered numbers never pass through here.
const CACHE = 'tally-shell-2';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'core.js', 'scene.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tally-shell-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// Open instantly from the cache. A changed file is stored in the background as a set, so versions never mix.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});

self.addEventListener('message', e => {
  if (e.data !== 'check') return;
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const fresh = await Promise.all(SHELL.map(async u => [u, await fetch(u, { cache: 'no-cache' })]));
    if (fresh.some(([, r]) => !r.ok || r.redirected)) return;
    let changed = false;
    for (const [u, r] of fresh) {
      const old = await c.match(u);
      if (!old || (await old.clone().text()) !== (await r.clone().text())) changed = true;
    }
    if (!changed) return;
    await Promise.all(fresh.map(([u, r]) => c.put(u, r)));
    e.source?.postMessage('updated');
  })().catch(() => {}));
});
