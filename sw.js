/*
 * Groovy Operations — service worker.
 * Cache-first for the precached app shell (HTML/CSS/JS + icons), network-first
 * for everything else (any other GET). The jsPDF/SheetJS/JsBarcode libraries
 * and the Firebase SDK files are vendored under /assets/vendor and
 * precached like every other asset. Firebase/Firestore/RTDB/Auth
 * and Cloudinary calls are never intercepted — they pass straight to the
 * network so live data and uploads always behave normally, online or not.
 *
 * Bump CACHE_VERSION on every deploy that changes a precached file; the
 * activate handler deletes every cache from a prior version.
 */
const CACHE_VERSION = 'v606';
const STATIC_CACHE = `groovy-ops-static-${CACHE_VERSION}`;
const RUNTIME_CACHE = `groovy-ops-runtime-${CACHE_VERSION}`;
// Deliberately NOT version-scoped: a Cloudinary delivery URL is immutable
// (a new upload gets a new URL), so these survive deploys. Version-scoping
// it would re-download every photo on a board on every release.
const IMAGE_CACHE = 'groovy-ops-images';
const CURRENT_CACHES = [STATIC_CACHE, RUNTIME_CACHE, IMAGE_CACHE];
const IMAGE_CACHE_MAX = 300;

// Every HTML/CSS/JS file served to the browser, plus the manifest + icons.
// (Server-only code — netlify/functions, netlify/lib, attendance-sync — is
// never fetched by a page, so it has no place in a client precache list.)
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/store.html',
  '/color-backfill.html',
  '/pantone-importer.html',
  '/manifest.json',
  '/css/main.css',
  '/css/workbench.css',
  '/assets/data/pantone-tcx.json',
  '/js/diagnostics.js',
  '/js/env.js',
  '/js/hrm-db.js',
  '/js/shared.js',
  '/js/print-engine.js',
  '/js/auth.js',
  '/js/actas.js',
  '/js/pos.js',
  '/js/po-print.js',
  '/js/por-core.js',
  '/js/po-registry.js',
  '/js/embellishments.js',
  '/js/hrm.js',
  '/js/hrm-shifts.js',
  '/js/hrm-overtime.js',
  '/js/hrm-corrections.js',
  '/js/hrm-leave.js',
  '/js/hrm-exit.js',
  '/js/staff-directory.js',
  '/js/hrm-cleanup.js',
  '/js/payroll-history.js',
  '/js/payroll-core.js',
  '/js/payroll-individual.js',
  '/js/payslip-screen.js',
  '/js/payroll-policy.js',
  '/js/piece-core.js',
  '/js/purchases-core.js',
  '/js/purchases.js',
  '/js/policy-engine-c.js',
  '/js/piece-rates.js',
  '/js/loans-policy.js',
  '/js/trims.js',
  '/js/store-stock-core.js',
  '/js/store.js',
  '/js/store-accounts.js',
  '/js/gatepass.js',
  '/js/gp-core.js',
  '/js/gp-parties.js',
  '/js/gp-load.js',
  '/js/gp-edit.js',
  '/js/gp-nav.js',
  '/js/gp-reports.js',
  '/js/gp-extras.js',
  '/js/vendor-pass.js',
  '/js/scan-box.js',
  '/js/fabric.js',
  '/js/piece-weekly.js',
  '/js/production.js',
  '/js/si-cache.js',
  '/js/shopify.js',
  '/js/fulfillment.js',
  '/js/warehouse-sales.js',
  '/js/notes.js',
  '/js/boards.js',
  '/js/profile.js',
  // Vendored libraries (see assets/vendor/README.md). These are the reason
  // PDF/Excel export now works offline: from a CDN they were cross-origin
  // and network-first, so with no signal they simply never arrived.
  '/assets/vendor/jspdf-2.5.1.umd.min.js',
  '/assets/vendor/xlsx-0.18.5.full.min.js',
  '/assets/vendor/jsbarcode-3.11.6.all.min.js',
  '/assets/vendor/qrcode-generator-2.0.4.js',
  // The Firebase SDK modules index.html imports; the last three import the first by a relative address.
  '/assets/vendor/firebase-app-10.12.2.js',
  '/assets/vendor/firebase-firestore-10.12.2.js',
  '/assets/vendor/firebase-auth-10.12.2.js',
  '/assets/vendor/firebase-database-10.12.2.js',
  '/assets/vendor/firebase-messaging-10.12.2.js',
  // The Board (session 2, P1): the date picker and the icon sprite.
  '/assets/vendor/flatpickr-4.6.13.min.js',
  '/assets/vendor/flatpickr-4.6.13.min.css',
  '/assets/vendor/lucide-sprite-1.48.0.svg',
  '/js/activity.js',
  '/js/theboard.js',
  '/js/marketing.js',
  '/js/ma-core.js',
  '/js/master-accounts.js',
  '/js/prod-backup.js',
  '/js/ph-core.js',
  '/js/po-flow.js',
  '/js/ph-data.js',
  '/js/ph-write.js',
  '/js/po-track.js',
  '/js/po-marks.js',
  '/js/por-screens.js',
  '/js/ph-issue.js',
  '/js/ph-qc-write.js',
  '/js/ph-i18n.js',
  '/js/ph-ui.js',
  '/js/ph-mod-health.js',
  '/js/ph-mod-cutting.js',
  '/js/ph-mod-monitor.js',
  '/js/ph-mod-reports.js',
  '/js/ph-mod-admin.js',
  '/js/ph-mod-instructions.js',
  '/js/ph-mod-marks.js',
  '/js/po-entry.js',
  '/js/po-sheet.js',
  '/js/po-flow-create.js',
  '/js/ph-mod-classic.js',
  '/js/qc-shared.js',
  '/js/qc-confirms.js',
  '/js/qc-dept.js',
  '/js/qc-live.js',
  '/js/qc-write.js',
  '/js/qc-datacheck.js',
  '/js/order-lookup.js',
  '/js/hub-media.js',
  '/js/hub-push.js',
  '/js/hub-data.js',
  '/js/hub-orders-data.js',
  '/js/hub.js',
  '/js/parcel-stage.js',
  '/js/bridge.js',
  '/js/pdv2-roles.js',
  '/js/pdv2-partner.js',
  '/js/pdv2-ui.js',
  '/js/pdv2-overview.js',
  '/js/pdv2-parcels.js',
  '/js/pdv2-money.js',
  '/js/pdv2-restock.js',
  '/js/pdv2-ledger.js',
  '/js/pdv2-costs.js',
  '/js/pdv2-intake.js',
  '/js/project-denim.js',
  '/js/pdv2-chat.js',
  '/js/warehouse-returns.js',
  '/js/product-library.js',
  '/js/product-library-edit.js',
  '/js/product-library-new.js',
  '/js/product-library-trims.js',
  '/js/product-library-load.js',
  '/js/product-library-fill.js',
  '/js/stock-calc.js',
  '/js/stock-plan-data.js',
  '/js/stock-plan.js',
  '/js/stock-money-calc.js',
  '/js/stock-money.js',
  '/js/gvd-core.js',
  '/js/gvd-io.js',
  '/js/po-work-core.js',
  '/js/po-new.js',
  '/js/po-outside.js',
  '/js/po-suggest.js',
  '/js/kit-mount.js',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/assets/icons/icon-maskable-v3-512.png',
  '/assets/icons/apple-touch-icon-180.png',
  '/assets/auth-tile-192.png',
  '/assets/groovy-loader.webp',
  '/assets/fonts/inter-latin-wght-normal-5.3.2.woff2'
];

// Hostnames that must always hit the live network untouched — Firebase
// (Auth/Firestore/RTDB; gstatic still serves the SDK to color-backfill.html and
// pantone-importer.html) and Cloudinary's
// UPLOAD API.
//
// Note the narrowing (Sept 2026): this used to list 'cloudinary.com', which
// covered res.cloudinary.com too, so every photo on a board was re-fetched
// from the network on every single load — measured at 11 requests for one
// board. Delivery URLs are immutable content, so they are now cached (see
// isCloudinaryAsset below). api.cloudinary.com — where uploads POST — stays
// bypassed, and the reason the original rule existed (stale auth tokens,
// half-cached writes) applies to that endpoint, not to delivered images.
const BYPASS_HOSTS = [
  'firestore.googleapis.com',
  'firebaseio.com',
  'firebaseapp.com',
  'googleapis.com',
  'google.com',
  'gstatic.com',
  'api.cloudinary.com'
];

function isBypassed(url) {
  return BYPASS_HOSTS.some(host => url.hostname === host || url.hostname.endsWith('.' + host));
}

function isCloudinaryAsset(url) {
  return url.hostname === 'res.cloudinary.com';
}

// A Master Accounts file is NEVER cached (MASTER_ACCOUNTS_PLAN.md §29).
// IMAGE_CACHE is not version-scoped, so a bill or a shared PDF put there
// would stay on the device for good. A private file is fetched through
// api.cloudinary.com, which is bypassed above; this catches the ones a
// res.cloudinary.com delivery URL names — by its delivery type
// (authenticated, private) or by its public id, since every Master
// Accounts file is ma/<64 hex> (in the public fallback that address is the
// file's only lock). Such a request is not intercepted at all: it goes
// straight to the network.
function isPrivateCloudinary(url) {
  const seg = url.pathname.split('/');
  return seg.indexOf('authenticated') >= 0 || seg.indexOf('private') >= 0 || seg.indexOf('ma') >= 0;
}

// The HRM portal (hrm-portal/, built into /hrm/) is a separate app on this origin. Its index.html must always be
// revalidated and its assets are hashed and immutable (netlify.toml), so this worker must neither serve nor store
// any of it: cache-first on /hrm/ would keep an old portal index alive after a deploy. It is not precached.
function isHrmPortal(url) {
  return url.origin === self.location.origin && (url.pathname === '/hrm' || url.pathname.startsWith('/hrm/'));
}

// The UI kit (ui-kit/, built into /kit/, loaded on demand by js/kit-mount.js): hashed files plus a manifest that must always be fresh.
// Straight to the network and never stored here; offline the kit does not load and the page shows the old screen. Not precached.
function isUiKit(url) {
  return url.origin === self.location.origin && (url.pathname === '/kit' || url.pathname.startsWith('/kit/'));
}

// The owners' stock page (stock/) has its own small worker, /stock/sw.js, and keeps its own files.
function isStockPage(url) {
  return url.origin === self.location.origin && (url.pathname === '/stock' || url.pathname.startsWith('/stock/'));
}

function isStaticAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  if (path === '/' || path.endsWith('.html')) return true;
  if (path.startsWith('/css/') || path.startsWith('/js/') || path.startsWith('/assets/')) return true;
  if (path === '/manifest.json') return true;
  return false;
}

// The page loads '/js/hrm.js?v=…'. To the browser's HTTP cache a plain '/js/hrm.js' is another file, so the first fill
// would download everything a second time. This reads the exact addresses index.html uses: path -> path?v=….
async function pageAddresses() {
  const byPath = {};
  try {
    const res = await fetch('/index.html', { cache: 'no-cache' });
    const html = res.ok ? await res.text() : '';
    for (const m of html.matchAll(/(?:src|href)="(\/(?:js|css|assets)\/[^"?#]+)(\?[^"#]*)"/g)) byPath[m[1]] = m[1] + m[2];
  } catch (err) {
    console.warn('[sw] index.html not read, plain addresses used', err);
  }
  return byPath;
}

// 'no-cache' = the server is asked about every file (If-None-Match); a file the browser already has costs a 304, never
// a stale copy. Stored under the plain path, as cacheFirst expects. A deploy landing during the fill can mix two builds,
// as it always could: its own bumped worker follows and fills its own cache.
self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const [cache, byPath] = await Promise.all([caches.open(STATIC_CACHE), pageAddresses()]);
      await Promise.all(PRECACHE_URLS.map(async url => {
        try {
          const res = await fetch(byPath[url] || url, { cache: 'no-cache' });
          if (res && res.ok) await cache.put(url, res);
        } catch (err) {
          console.warn('[sw] precache failed for', url, err);
        }
      }));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter(name => name.startsWith('groovy-ops-') && !CURRENT_CACHES.includes(name))
          .map(name => caches.delete(name))
      );
      await self.clients.claim();
    })()
  );
});

// Cache-first: serve from cache immediately, ignoring ?v= cache-busting
// query strings; fall back to network and refresh the cache entry.
async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    if (cached) return cached;
    throw err;
  }
}

// Cache-first for delivered images, with a light cap so a photo-heavy
// board can't grow the cache without bound. Keys come back in insertion
// order, so trimming from the front drops the oldest.
async function cacheFirstImage(request) {
  if (isPrivateCloudinary(new URL(request.url))) return fetch(request);   // never stored — see isPrivateCloudinary
  const cache = await caches.open(IMAGE_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res && res.ok && res.type !== 'opaque') {
    cache.put(request, res.clone()).then(async () => {
      const keys = await cache.keys();
      if (keys.length > IMAGE_CACHE_MAX) {
        await Promise.all(keys.slice(0, keys.length - IMAGE_CACHE_MAX).map(k => cache.delete(k)));
      }
    }).catch(() => {});
  }
  return res;
}

// Network-first: try live network, fall back to the last cached copy.
async function networkFirst(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}

/* ── Share target (Sept 2026) ──────────────────────────────────────────
   manifest.json's share_target makes the installed app appear in the
   phone's Share menu. Android POSTs the shared photo / link / text here as
   multipart form data. A service worker cannot hand a File to a page
   directly, so the share is parked in its own Cache Storage bucket — one
   JSON "meta" entry plus one entry per file — and the page is sent to
   /index.html#share=<id>, where js/boards.js reads it back, asks which
   board it belongs on and files it into that board's Unsorted.

   The bucket is deliberately NOT named groovy-ops-*: the activate handler
   deletes every groovy-ops-* cache from a previous version, and a deploy
   landing between the share and the page picking it up must not eat it.
   Entries older than a day are dropped on every share, so an abandoned
   share cannot pile up. Nothing here touches Firebase or Cloudinary — the
   upload happens in the page, as the signed-in person, like any other. */
const SHARE_CACHE = 'groovy-share-inbox';
const SHARE_PATH = '/share-target';
const SHARE_TTL_MS = 24 * 60 * 60 * 1000;

async function shareSweep(cache, now) {
  const keys = await cache.keys();
  const dead = new Set();
  for (const req of keys) {
    const m = new URL(req.url).pathname.match(/^\/__share\/([^/]+)\/meta$/);
    if (!m) continue;
    try {
      const meta = await (await cache.match(req)).json();
      if (!(now - (meta.at || 0) < SHARE_TTL_MS)) dead.add(m[1]);
    } catch (e) { dead.add(m[1]); }
  }
  await Promise.all(keys
    .filter(req => { const m = new URL(req.url).pathname.match(/^\/__share\/([^/]+)\//); return m && dead.has(m[1]); })
    .map(req => cache.delete(req)));
}

async function handleShare(request) {
  try {
    const form = await request.formData();
    const now = Date.now();
    const id = now.toString(36) + Math.random().toString(36).slice(2, 8);
    const cache = await caches.open(SHARE_CACHE);
    await shareSweep(cache, now);
    const files = [];
    const all = form.getAll('files');
    for (let i = 0; i < all.length; i++) {
      const f = all[i];
      if (!f || typeof f === 'string' || !f.size) continue;
      const key = `/__share/${id}/f${i}`;
      await cache.put(key, new Response(f, { headers: { 'Content-Type': f.type || 'application/octet-stream' } }));
      files.push({ key, name: f.name || ('shared-' + i), type: f.type || '', size: f.size });
    }
    const str = k => { const v = form.get(k); return typeof v === 'string' ? v.slice(0, 4000) : ''; };
    const meta = { id, at: now, title: str('title'), text: str('text'), url: str('url'), files };
    await cache.put(`/__share/${id}/meta`, new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json' } }));
    return Response.redirect(`/index.html#share=${id}`, 303);
  } catch (err) {
    console.warn('[sw] share failed', err);
    return Response.redirect('/index.html#share=failed', 303);
  }
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method === 'POST' && new URL(request.url).pathname === SHARE_PATH) {
    event.respondWith(handleShare(request));
    return;
  }
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin === self.location.origin && url.pathname === '/version.json') return; // the deploy marker: always the network, never cached (js/shared.js, silent version swap)
  if (isHrmPortal(url)) return; // the HRM portal at /hrm/: straight to the network, never cached here
  if (isUiKit(url)) return; // the UI kit at /kit/: the same
  if (isStockPage(url)) return; // the stock page at /stock/: the same
  if (isBypassed(url)) return; // never intercept Firebase/Firestore/Cloudinary

  if (isCloudinaryAsset(url)) {
    if (isPrivateCloudinary(url)) return; // a Master Accounts file: straight to the network, never cached
    event.respondWith(cacheFirstImage(request));
  } else if (isStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
  } else {
    event.respondWith(networkFirst(request));
  }
});

/* ── Hub phone alerts (Dec 2026; js/hub-push.js, netlify/functions/hub-notify.js). BUILT BUT OFF: nothing subscribes to push until the app's public push key is
   filled in, so this worker never receives a push today. Firebase Cloud Messaging delivers a standard Web Push to THIS worker (the page gives its registration to
   getToken), so no firebase-messaging-sw.js and no SDK in the worker. The server sends a data-only message (a `notification` field would be shown by the browser
   itself, where we cannot choose the words): {data:{type:'hub', gid, mid, title, body}} with the body "New message in <group>". The server NEVER sends message text,
   so a locked screen shows where, not what; nothing here reads or stores a message either. Tapping it focuses an open window and tells it which group (postMessage
   {type:'hub-open', gid}), or opens /?hub=<gid>. Payload shape (data under `data`, or flat) is handled both ways; UNVERIFIED against real FCM delivery. */
function hubPushPayload(event) {
  let p = null;
  try { p = event.data ? event.data.json() : null; } catch (e) { p = null; }
  const d = p && typeof p === 'object' ? (p.data && typeof p.data === 'object' ? p.data : p) : null;
  if (!d || d.type !== 'hub') return null;
  const gid = typeof d.gid === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(d.gid) ? d.gid : '';
  const body = typeof d.body === 'string' && d.body ? d.body.slice(0, 120) : 'New message in Operations';
  return { gid, title: typeof d.title === 'string' && d.title ? d.title.slice(0, 40) : 'Hub', body };
}
self.addEventListener('push', event => {
  const n = hubPushPayload(event);
  if (!n) return;
  event.waitUntil(self.registration.showNotification(n.title, { body: n.body, tag: n.gid ? 'hub-' + n.gid : 'hub', renotify: true, icon: '/assets/icons/icon-192.png', data: { gid: n.gid } }));
});
self.addEventListener('notificationclick', event => {
  const gid = event.notification && event.notification.data && event.notification.data.gid || '';
  event.notification.close();
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find(w => 'focus' in w);
    if (win) { try { await win.focus(); } catch (e) { /* not allowed */ } win.postMessage({ type: 'hub-open', gid }); return; }
    await self.clients.openWindow(gid ? '/?hub=' + encodeURIComponent(gid) : '/');
  })());
});
