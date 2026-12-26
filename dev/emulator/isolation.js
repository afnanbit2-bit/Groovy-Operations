'use strict';
/* dev/emulator/isolation.js: a Playwright helper that makes a browser run unable to reach anything outside this machine.
   · context.route (all URLs): every request whose host is not localhost / 127.0.0.1 / [::1] is ABORTED and RECORDED.
   · The Firebase web SDK files index.html imports from www.gstatic.com (code only) are answered from dev/emulator/.cache
     (node dev/emulator/fetch-sdk.js, once), so the page loads without any outside request. Nothing else is answered locally.
   · Second layer: Chromium's --host-resolver-rules makes every non-local name fail to resolve, even if a route were missed.
   · Service workers are blocked (their requests would bypass context.route); WebSockets are recorded too.
   report.attempts: every outside address tried, {url, host, live, how}. live = a Firebase / Google / Cloudinary / Netlify host,
   i.e. anything that could be the real system. report.liveAttempts is the list the proof test fails on. */
const fs = require('fs');
const path = require('path');
const CACHE = path.join(__dirname, '.cache', 'firebasejs', '10.12.2');
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|::1)$/;
const LIVE = /(^|\.)(googleapis\.com|gstatic\.com|google\.com|googleusercontent\.com|firebaseio\.com|firebaseapp\.com|firebase\.com|cloudfunctions\.net|run\.app|cloudinary\.com|netlify\.app|netlify\.com|postex\.pk|myshopify\.com|shopify\.com)$/i;

function requirePlaywright() {
  const tries = [process.cwd(), path.join(__dirname, '..', '..'), '/opt/node22/lib/node_modules'];
  for (const p of tries) { try { return require(require.resolve('playwright', { paths: [p] })); } catch (e) { /* next */ } }
  throw new Error('playwright is not installed (npm i -g playwright, or set NODE_PATH)');
}
function hostOf(u) { try { return new URL(u).hostname; } catch (e) { return ''; } }
function isLocal(u) { return LOCAL.test(hostOf(u)); }
function isLive(u) { return LIVE.test(hostOf(u)); }
function sdkFile(u) {
  const m = /^https:\/\/www\.gstatic\.com\/firebasejs\/10\.12\.2\/(firebase-(?:app|auth|database|firestore)\.js)$/.exec(u);
  return m && fs.existsSync(path.join(CACHE, m[1])) ? path.join(CACHE, m[1]) : null;
}

async function launch(opts) {
  opts = opts || {};
  const pw = requirePlaywright();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1']
  });
  const context = await browser.newContext({ serviceWorkers: 'block', viewport: opts.viewport || { width: 1280, height: 800 } });
  const report = { attempts: [], servedFromCache: [], get liveAttempts() { return this.attempts.filter(a => a.live); } };
  const note = (url, how) => report.attempts.some(a => a.url === url.slice(0, 200)) || report.attempts.push({ url: url.slice(0, 200), host: hostOf(url), live: isLive(url), how });
  await context.route('**/*', route => {
    const url = route.request().url();
    if (/^(data|blob|about):/.test(url) || isLocal(url)) return route.continue();
    const f = sdkFile(url);
    if (f) { report.servedFromCache.push(url.split('/').pop()); return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: fs.readFileSync(f) }); }
    note(url, 'blocked-by-route');
    return route.abort('blockedbyclient');
  });
  context.on('page', page => {
    page.on('websocket', ws => { if (!isLocal(ws.url())) note(ws.url(), 'websocket'); });
    page.on('request', r => { const u = r.url(); if (!/^(data|blob|about|chrome-extension):/.test(u) && !isLocal(u) && !sdkFile(u) ) note(u, 'seen-on-request'); });
  });
  return { pw, browser, context, report, close: () => browser.close() };
}
module.exports = { launch, isLocal, isLive, hostOf, sdkFile, LIVE };
