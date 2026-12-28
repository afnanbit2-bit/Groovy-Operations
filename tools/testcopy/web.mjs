// tools/testcopy/web.mjs: serves the app from the repo root with Firebase pointed at the emulators.
// NO repo file is changed and production code paths stay identical: the switch is js/env.js's own opt-in (emulator mode, local
// hostnames only), and this server only turns it on for the page it serves by injecting one line at the top of index.html:
//   sessionStorage 'gv-env' = 'emulator'   (what ?env=emulator does); with --hrm-db also localStorage 'gv_hrm_db' = '1'
// Also: /.netlify/functions/* is proxied to the functions shim (as Netlify would), unknown paths fall back to index.html (the
// catch-all redirect in netlify.toml), /hrm/ is served from the portal build (portal.mjs) behind the same cookie gate as the edge function, and /sw.js is replaced by a
// stub that removes any service worker, so nothing is cached between runs.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, HOST, PORTS } from './lib.mjs';
import { gateDecision } from '../../netlify/lib/hrm-gate.mjs';   // the edge function's own decision, unchanged

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json', '.map': 'application/json', '.txt': 'text/plain', '.wasm': 'application/wasm' };
const NO_SW = "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const k of await caches.keys())await caches.delete(k);await self.registration.unregister();})()));";
// Not served by the test copy: private tooling and this very directory.
const HIDE = /^\/(\.git|node_modules|tools|tests|docs|plans|scratchpad|code-map)\b/;

export function startWeb({ hrmDb = false, functionsPort = PORTS.functions, quiet = false, port = PORTS.web, portalDir = null, hrmSecret = null, hrmAccess = 'all' } = {}) {
  const inject = `<script>try{sessionStorage.setItem('gv-env','emulator');${hrmDb ? "localStorage.setItem('gv_hrm_db','1');" : "localStorage.removeItem('gv_hrm_db');"}}catch(e){}</script>`;
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (code, type, body, extra) => { res.writeHead(code, Object.assign({ 'Content-Type': type, 'Cache-Control': 'no-store' }, extra)); res.end(body); };
    try {
      if (u.pathname.startsWith('/.netlify/functions/') || u.pathname.startsWith('/iclock/')) {
        if (!functionsPort) return send(503, 'application/json', JSON.stringify({ ok: false, error: 'functions are not running in this test copy' }));
        const target = u.pathname.startsWith('/iclock/') ? '/.netlify/functions/iclock' + u.pathname.slice(7) : u.pathname;
        const chunks = []; for await (const c of req) chunks.push(c);
        const r = await fetch(`http://${HOST}:${functionsPort}${target}${u.search}`, { method: req.method, headers: Object.assign(Object.fromEntries(Object.entries(req.headers).filter(([k]) => !['host', 'connection', 'content-length'].includes(k))), { 'x-forwarded-host': req.headers.host || '' }), body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks) });
        const out = Buffer.from(await r.arrayBuffer());
        const h = {}; r.headers.forEach((v, k) => { if (!['content-encoding', 'transfer-encoding', 'content-length'].includes(k)) h[k] = v; });
        res.writeHead(r.status, h); return res.end(out);
      }
      if (u.pathname === '/version.json') return send(200, 'application/json', '{"build":"testcopy","min":"0"}');   // netlify's build writes this; a fixed one here
      if (u.pathname === '/sw.js') return send(200, 'text/javascript', NO_SW);
      if (u.pathname === '/hrm') return send(301, 'text/plain', '', { Location: '/hrm/' });
      if (u.pathname.startsWith('/hrm/')) {
        // Netlify's edge function (netlify/edge-functions/hrm-gate.js) sits in front of /hrm/*: same decision function, same cookie.
        const d = await gateDecision({ url: 'http://localhost:' + port + req.url, method: req.method, get: n => req.headers[n.toLowerCase()] || null, secret: hrmSecret, access: hrmAccess, now: Math.floor(Date.now() / 1000) });
        if (d.action === 'redirect') return send(d.status, 'text/plain', '', { Location: d.location });
        if (d.action === 'json') return send(d.status, 'application/json', JSON.stringify(d.body));
        if (d.action !== 'next') return send(d.status, 'text/plain', 'Not available');
        if (!portalDir) return send(503, 'text/plain', 'The HRM portal is not built here. Run: node tools/testcopy/portal.mjs');
        let f = path.join(portalDir, decodeURIComponent(u.pathname).slice('/hrm/'.length));
        if (!f.startsWith(portalDir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) f = path.join(portalDir, 'index.html');   // the /hrm/* -> /hrm/index.html redirect
        return send(200, TYPES[path.extname(f)] || 'application/octet-stream', fs.readFileSync(f));
      }
      let rel = decodeURIComponent(u.pathname);
      if (HIDE.test(rel)) return send(404, 'text/plain', 'not served by the test copy');
      let file = path.join(REPO, rel);
      if (!file.startsWith(REPO)) return send(403, 'text/plain', 'no');
      if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
      if (!fs.existsSync(file) && !path.extname(rel)) file = path.join(REPO, 'index.html');
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, 'text/plain', 'not found');
      const ext = path.extname(file);
      if (file === path.join(REPO, 'index.html')) {
        const html = fs.readFileSync(file, 'utf8').replace('<head>', '<head>' + inject);
        return send(200, TYPES['.html'], html);
      }
      return send(200, TYPES[ext] || 'application/octet-stream', fs.readFileSync(file));
    } catch (e) { send(500, 'text/plain', 'test copy server error: ' + (e && e.message)); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      if (!quiet) console.log(`testcopy: app at http://localhost:${port}/ (emulator mode is switched on for the pages this server serves)`);
      resolve({ port, stop: () => new Promise(r => server.close(() => r())) });
    });
  });
}
