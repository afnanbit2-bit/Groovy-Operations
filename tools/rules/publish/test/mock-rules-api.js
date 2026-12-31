'use strict';
/* A tiny local stand-in for oauth2.googleapis.com/token and firebaserules.googleapis.com/v1, for the dry run of
   publish.js (test/e2e.test.js). State is in memory. `behaviour` switches the failure modes on. */
const http = require('http');
const crypto = require('crypto');

const SIZE_MSG = 'Total size of compiled executables must be smaller than 256000 bytes';

function start(opts) {
  const project = opts.project || 'groovy-gatepass';
  const P = 'projects/' + project;
  const st = {
    rulesets: new Map(), release: null, seq: 0, calls: [], sockets: [], at: [], writes: 0, behaviour: Object.assign({}, opts.behaviour),
    publicKey: opts.publicKey, clientEmail: opts.clientEmail, token: 'mock-token-' + crypto.randomBytes(6).toString('hex'),
  };
  const add = content => { const name = P + '/rulesets/' + String(++st.seq).padStart(4, '0') + '-' + crypto.randomBytes(4).toString('hex'); st.rulesets.set(name, { name, createTime: new Date().toISOString(), source: { files: [{ name: 'firestore.rules', content }] } }); return name; };
  const relName = P + '/releases/cloud.firestore' + (opts.database && opts.database !== '(default)' ? '/database/' + opts.database : '');
  st.release = { name: relName, rulesetName: opts.noRelease ? null : add(opts.liveContent), createTime: '2026-12-20T14:43:51.000Z', updateTime: '2026-12-20T14:43:51.000Z' };
  st.publishElsewhere = content => { st.release.rulesetName = add(content); st.release.updateTime = new Date().toISOString(); };
  st.addRuleset = add;

  const send = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json' }); res.end(b); };
  const err = (res, code, status, message) => send(res, code, { error: { code, message, status } });

  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      st.calls.push(req.method + ' ' + url); st.sockets.push(req.socket.remotePort); st.at.push(Date.now());
      const drop = (st.behaviour.drop || []).findIndex(x => (req.method + ' ' + url).endsWith(x));   // [ending, ...]: the connection dies without an answer, once per entry
      if (drop >= 0) { st.behaviour.drop.splice(drop, 1); return req.socket.destroy(); }
      if (req.method === 'POST' && url === '/token') {
        const assertion = new URLSearchParams(body).get('assertion') || '';
        const [h, c, s] = assertion.split('.');
        let ok = false, claim = {};
        try { ok = crypto.createVerify('RSA-SHA256').update(h + '.' + c).verify(st.publicKey, Buffer.from(s, 'base64url')); claim = JSON.parse(Buffer.from(c, 'base64url').toString()); } catch (e) { ok = false; }
        if (!ok || claim.iss !== st.clientEmail || claim.scope !== 'https://www.googleapis.com/auth/firebase') return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid JWT Signature.' });
        return send(res, 200, { access_token: st.token, expires_in: 600, token_type: 'Bearer' });
      }
      if (opts.userToken && req.headers.authorization === 'Bearer ' + opts.userToken) { if (req.headers['x-goog-user-project'] !== project) return err(res, 403, 'PERMISSION_DENIED', 'API has not been used in project 32555940559 before or it is disabled'); }
      else if (req.headers.authorization !== 'Bearer ' + st.token) return err(res, 401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.');
      const B = st.behaviour;
      const write = req.method !== 'GET' && !/:test$/.test(url);
      if (B.readOnly && (write || /:test$/.test(url))) return err(res, 403, 'PERMISSION_DENIED', 'The caller does not have permission');
      let json = null; try { json = body ? JSON.parse(body) : null; } catch (e) { return err(res, 400, 'INVALID_ARGUMENT', 'bad JSON'); }

      if (opts.noRelease && !st.created && req.method === 'GET' && url === '/v1/' + st.release.name) return err(res, 404, 'NOT_FOUND', 'release not found');
      if (req.method === 'POST' && url === '/v1/' + P + '/releases') {
        st.writes++;
        if (!opts.noRelease || st.created || !json || json.name !== st.release.name || !st.rulesets.has(json.rulesetName)) return err(res, 400, 'INVALID_ARGUMENT', 'bad create release');
        st.created = true; st.release.rulesetName = json.rulesetName; st.release.updateTime = new Date().toISOString(); st.released = true;
        return send(res, 200, st.release);
      }
      if (req.method === 'GET' && url === '/v1/' + st.release.name) {
        const out = Object.assign({}, st.release);
        st.getReleaseCount = (st.getReleaseCount || 0) + 1;
        if (B.concurrentPublishAt && [].concat(B.concurrentPublishAt).indexOf(st.getReleaseCount) >= 0) { st.publishElsewhere(B.concurrentContent || '// someone else\n'); return send(res, 200, st.release); }
        return send(res, 200, out);
      }
      if (req.method === 'GET' && url === '/v1/' + P + '/rulesets') {
        if (B.listDenied) return err(res, 403, 'PERMISSION_DENIED', 'The caller does not have permission');
        const f = /create_time > date\("([^"]+)"\)/.exec(new URL(req.url, 'http://x').searchParams.get('filter') || '');
        const since = f ? Date.parse(f[1]) : 0;
        return send(res, 200, { rulesets: [...st.rulesets.values()].filter(r => Date.parse(r.createTime) > since).map(r => ({ name: r.name, createTime: r.createTime })).reverse() });
      }
      if (req.method === 'GET' && url.indexOf('/v1/' + P + '/rulesets/') === 0) {
        const rs = st.rulesets.get(url.slice(4));
        if (!rs) return err(res, 404, 'NOT_FOUND', 'ruleset not found');
        if (B.corruptAfterRelease && st.released && rs.name === st.release.rulesetName) return send(res, 200, Object.assign({}, rs, { source: { files: [{ name: 'firestore.rules', content: rs.source.files[0].content + '\n' }] } }));
        return send(res, 200, rs);
      }
      if (req.method === 'POST' && url === '/v1/' + P + ':test') {
        const c = json.source.files[0].content;
        if (/SYNTAX_ERR/.test(c)) return send(res, 200, { issues: [{ sourcePosition: { fileName: 'firestore.rules', line: 7, column: 3 }, description: 'Unexpected \'SYNTAX_ERR\'.', severity: 'ERROR' }] });
        if (/WARN_ME/.test(c)) return send(res, 200, { issues: [{ sourcePosition: { line: 2, column: 1 }, description: 'Unused function: x.', severity: 'WARNING' }] });
        return send(res, 200, {});
      }
      if (req.method === 'POST' && url === '/v1/' + P + '/rulesets') {
        st.writes++;
        if (!json || !json.source || !Array.isArray(json.source.files) || json.source.files.length !== 1 || json.source.files[0].name !== 'firestore.rules') return err(res, 400, 'INVALID_ARGUMENT', 'bad ruleset body');
        if (B.sizeCapAt === 'create') return err(res, 400, 'INVALID_ARGUMENT', SIZE_MSG);
        const name = add(json.source.files[0].content);
        st.lastCreated = name;
        return send(res, 200, { name, createTime: new Date().toISOString() });
      }
      if (req.method === 'PATCH' && url === '/v1/' + st.release.name) {
        st.writes++;
        st.lastPatchBody = json;
        if (!json || !json.release || json.release.name !== st.release.name || !st.rulesets.has(json.release.rulesetName)) return err(res, 400, 'INVALID_ARGUMENT', 'bad release body');
        if (B.sizeCapAt === 'release') return err(res, 400, 'INVALID_ARGUMENT', B.sizeMessage || SIZE_MSG);
        if (B.foreignRulesetBeforePatch) add(B.foreignRulesetBeforePatch);   // a publish from a computer lands inside the window: its ruleset exists, this PATCH replaces its release
        st.release.rulesetName = json.release.rulesetName; st.release.updateTime = B.releaseTime || new Date().toISOString(); st.released = true;
        return send(res, 200, st.release);
      }
      if (req.method === 'DELETE' && url.indexOf('/v1/' + P + '/rulesets/') === 0) {
        st.writes++;
        const n = url.slice(4);
        if (n === st.release.rulesetName) return err(res, 400, 'FAILED_PRECONDITION', 'ruleset is referenced by a release');
        st.rulesets.delete(n); st.deleted = (st.deleted || []).concat(n);
        return send(res, 200, {});
      }
      return err(res, 404, 'NOT_FOUND', 'no such mock route: ' + req.method + ' ' + url);
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, state: st, base: 'http://127.0.0.1:' + server.address().port })));
}
module.exports = { start, SIZE_MSG };

/* Stand-alone: node mock-rules-api.js <live.rules> <public-key.pem> <client email> [behaviour JSON]  -> prints the base URL */
if (require.main === module) {
  const fs = require('fs');
  start({ liveContent: fs.readFileSync(process.argv[2], 'utf8'), publicKey: fs.readFileSync(process.argv[3], 'utf8'), clientEmail: process.argv[4], behaviour: JSON.parse(process.argv[5] || '{}') })
    .then(m => { console.log(m.base); });
}
