/* The stock page's own worker, scope /stock/. It keeps the page's three files on the device and nothing else.
 * A new BUILD (the browser looks for it on every open) is fetched whole in the background, then it replaces the old one.
 * It never touches a cache of the main app: those names start with "groovy-ops-", these with "stock-". */
'use strict';
const BUILD = '47316db6c56f'; // = SX_BUILD in app.js; tests/stock-page.test.js checks it
const CACHE = 'stock-' + BUILD;
const FILES = ['/stock/', '/stock/app.js', '/stock/fb.js'];

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const got = await Promise.all(FILES.map(async (f) => {
    const r = await fetch(f, { cache: 'reload' }), text = await r.text();
    // Netlify answers a missing file with the main app's index.html and status 200
    if (!r.ok || (f === '/stock/' ? !text.includes('data-page="groovy-stock"') : /^\s*</.test(text))) throw new Error('not the stock page: ' + f);
    return new Response(text, { headers: { 'Content-Type': f === '/stock/' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' } });
  }));
  const c = await caches.open(CACHE);
  await Promise.all(FILES.map((f, i) => c.put(f, got[i])));
  await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('stock-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || !FILES.includes(u.pathname)) return;
  e.respondWith(caches.match(u.pathname, { cacheName: CACHE }).then((r) => r || fetch(e.request))); // not caches.open(): that would make a deleted cache again
});
