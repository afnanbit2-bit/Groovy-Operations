'use strict';
/* dev/emulator/isolation.js: a Playwright helper that makes a browser run unable to reach anything outside this machine.
   · context.route (all URLs): every request whose host is not localhost / 127.0.0.1 / [::1] is ABORTED and RECORDED.
   · Nothing is answered locally: the Firebase web SDK is vendored in assets/vendor/, so the page needs no outside request.
   · Second layer: Chromium's --host-resolver-rules makes every non-local name fail to resolve, even if a route were missed.
   · Service workers are blocked (their requests would bypass context.route); WebSockets are recorded too.
   report.attempts: every outside address tried, {url, host, live, how}. live = a Firebase / Google / Cloudinary / Netlify host,
   i.e. anything that could be the real system. report.liveAttempts is the list the proof test fails on. */
const fs = require('fs');
const path = require('path');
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
async function launch(opts) {
  opts = opts || {};
  const pw = requirePlaywright();
  const browser = await pw.chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1']
  });
  const context = await browser.newContext(Object.assign({ serviceWorkers: 'block', viewport: opts.viewport || { width: 1280, height: 800 } }, opts.contextOptions || {}));
  const report = { attempts: [], stubbed: [], get liveAttempts() { return this.attempts.filter(a => a.live); } };
  const note = (url, how) => report.attempts.some(a => a.url === url.slice(0, 200)) || report.attempts.push({ url: url.slice(0, 200), host: hostOf(url), live: isLive(url), how });
  // opts.stubs: [{ host, pathPrefix, contentType, body }] answered HERE, on this machine, so a test can show a picture "from" a live host (the
  // photo upload stub) without the request ever leaving it. Each answered request is listed in report.stubbed, never in attempts.
  const stubs = opts.stubs || [];
  await context.route('**/*', route => {
    const url = route.request().url();
    if (/^(data|blob|about):/.test(url) || isLocal(url)) return route.continue();
    const st = stubs.find(x => hostOf(url) === x.host && new URL(url).pathname.startsWith(x.pathPrefix || '/'));
    if (st) { report.stubbed.push(url.slice(0, 200)); return route.fulfill({ status: 200, contentType: st.contentType, body: st.body }); }
    note(url, 'blocked-by-route');
    return route.abort('blockedbyclient');
  });
  context.on('page', page => {
    page.on('websocket', ws => { if (!isLocal(ws.url())) note(ws.url(), 'websocket'); });
    page.on('request', r => { const u = r.url(); if (!/^(data|blob|about|chrome-extension):/.test(u) && !isLocal(u) && !stubs.some(x => hostOf(u) === x.host && new URL(u).pathname.startsWith(x.pathPrefix || '/'))) note(u, 'seen-on-request'); });
  });
  return { pw, browser, context, report, close: () => browser.close() };
}
module.exports = { launch, isLocal, isLive, hostOf, LIVE };
