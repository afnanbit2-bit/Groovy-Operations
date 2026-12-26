/* The stock page's own worker, scope /stock/. It keeps the page's three files on the device and nothing else.
 * A new BUILD (the page looks for it on every open) is fetched whole in the background into its own cache. The page then loads itself once more
 * and gets the newest whole build, also from the old worker: Chrome holds a page load back for a second while a new worker takes over, so
 * the new worker waits until the page tells it to (2 s after the rows), or until the page is closed.
 * The js files carry their version in the address, so a page never gets the js of another build from here.
 * It never touches a cache of the main app: those names start with "groovy-ops-", these with "stock-". */
'use strict';
const BUILD = 'a88a24c207ba'; // = SX_BUILD in app.js; tests/stock-page.test.js checks it
const CACHE = 'stock-' + BUILD;
const FILES = ['/stock/app.js?v=3e90c954c0c0', '/stock/fb.js?v=c4d5e4761aeb', '/stock/']; // the page is saved last: a cache with it is whole

async function find(path) { // in the newest build that has it
  for (const k of (await caches.keys()).reverse()) if (k.startsWith('stock-')) { const r = await caches.match(path, { cacheName: k }); if (r) return r; }
  return null;
}
async function oldFb(f) { // Firebase is the same in nearly every build: take it from the last one, when the bytes are right
  const r = f.startsWith('/stock/fb.js') && await find(f), text = r && await r.text();
  if (!text) return null;
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return f.endsWith('=' + [...sum].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12)) ? text : null;
}

self.addEventListener('install', (e) => e.waitUntil((async () => {
  const got = await Promise.all(FILES.map(async (f) => {
    const old = await oldFb(f), r = old ? null : await fetch(f, { cache: 'reload' }), text = old || await r.text();
    // Netlify answers a missing file with the main app's index.html and status 200
    if ((r && !r.ok) || (f === '/stock/' ? !text.includes('data-page="groovy-stock"') : /^\s*</.test(text))) throw new Error('not the stock page: ' + f);
    return new Response(text, { headers: { 'Content-Type': f === '/stock/' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' } });
  }));
  const c = await caches.open(CACHE);
  for (let i = 0; i < FILES.length; i++) await c.put(FILES[i], got[i]);
})()));

self.addEventListener('message', (e) => { if (e.data === 'take over') self.skipWaiting(); });

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('stock-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || !['/stock/', '/stock/app.js', '/stock/fb.js'].includes(u.pathname)) return;
  e.respondWith(find(u.pathname === '/stock/' ? '/stock/' : u.pathname + u.search).then((r) => r || fetch(e.request))); // not caches.open(): that would make a deleted cache again
});
