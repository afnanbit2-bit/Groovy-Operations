#!/usr/bin/env node
/* dev/emulator/fetch-sdk.js: one-time download of the four Firebase web SDK files index.html imports from www.gstatic.com
   (CODE only, public CDN, no data sent) into dev/emulator/.cache/ (git-ignored). The isolated browser run then serves them
   from disk, so a run makes no request to gstatic at all. Run once, outside any isolated test. */
'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const V = '10.12.2';
const dir = path.join(__dirname, '.cache', 'firebasejs', V);
fs.mkdirSync(dir, { recursive: true });
const get = (url) => new Promise((res, rej) => https.get(url, r => {
  if (r.statusCode !== 200) return rej(new Error(url + ' -> ' + r.statusCode));
  const b = []; r.on('data', d => b.push(d)); r.on('end', () => res(Buffer.concat(b)));
}).on('error', rej));
(async () => {
  for (const n of ['app', 'auth', 'database', 'firestore']) {
    const f = 'firebase-' + n + '.js';
    const buf = await get('https://www.gstatic.com/firebasejs/' + V + '/' + f);
    fs.writeFileSync(path.join(dir, f), buf);
    console.log('saved', f, buf.length, 'bytes');
  }
})().catch(e => { console.error('FAILED:', e.message); process.exit(1); });
