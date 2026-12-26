#!/usr/bin/env node
/* dev/emulator/serve.js: a local static server for the repo on 127.0.0.1:8000, for the isolated run.
   It serves files only, from the repo root, and nothing else (no proxy, no outbound request). The app is pointed at the
   emulators by the EXISTING switch in js/env.js (?env=emulator, honoured on a local host only): open
   http://localhost:8000/?env=emulator . No production code is edited for this. The SPA fallback returns index.html.
   Usage: node dev/emulator/serve.js [port]      or  require('./serve').start(port) -> Promise<http.Server> */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json' };
function start(port) {
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent((req.url || '/').split('?')[0]);
    let f = path.normalize(path.join(ROOT, p));
    if (!f.startsWith(ROOT + path.sep) && f !== ROOT) { res.writeHead(403); return res.end('no'); }
    if (/(^|[\\/])\.git([\\/]|$)|[\\/]\.cache[\\/]/.test(f)) { res.writeHead(404); return res.end('no'); }
    let st; try { st = fs.statSync(f); } catch (e) { st = null; }
    if (st && st.isDirectory()) { f = path.join(f, 'index.html'); try { st = fs.statSync(f); } catch (e) { st = null; } }
    if (!st) { if (path.extname(p)) { res.writeHead(404); return res.end('not found'); } f = path.join(ROOT, 'index.html'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok, bad) => { srv.on('error', bad); srv.listen(port || 8000, '127.0.0.1', () => ok(srv)); });
}
module.exports = { start };
if (require.main === module) start(Number(process.argv[2]) || 8000).then(s => console.log('serving the repo on http://localhost:' + s.address().port + '/?env=emulator'));
