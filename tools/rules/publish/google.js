'use strict';
/* Google auth + Firebase Rules REST client for the rules publisher. Plain node 20 (global fetch, crypto), no npm
   dependencies. The two base URLs can be pointed at a local mock (tools/rules/publish/test/mock-rules-api.js). */
const crypto = require('crypto');

const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

/* Service-account key JSON -> short-lived access token (RFC 7523 JWT bearer grant, RS256). */
async function accessToken(saJson, opts) {
  let sa;
  try { sa = typeof saJson === 'string' ? JSON.parse(saJson) : saJson; } catch (e) { throw new Error('the service-account secret is not valid JSON (paste the whole key file)'); }
  if (!sa || !sa.client_email || !sa.private_key) throw new Error('the service-account secret has no client_email / private_key');
  const tokenUrl = (opts && opts.tokenUrl) || 'https://oauth2.googleapis.com/token';
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 600 }));
  const sig = b64u(crypto.createSign('RSA-SHA256').update(head + '.' + claim).sign(sa.private_key));
  const r = await fetch(tokenUrl, { method: 'POST', headers: { connection: 'close', 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=' + encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer') + '&assertion=' + head + '.' + claim + '.' + sig });
  const text = await r.text();
  let j = null; try { j = JSON.parse(text); } catch (e) { /* below */ }
  if (!r.ok || !j || !j.access_token) throw new Error('Google refused the service-account key (HTTP ' + r.status + '): ' + text.slice(0, 300));
  return { token: j.access_token, email: sa.client_email, projectId: sa.project_id || null };
}

class ApiError extends Error {
  constructor(step, status, body) { super(step + ' failed: HTTP ' + status + ' ' + String(body).slice(0, 500)); this.step = step; this.status = status; this.body = body; }
}

function rulesClient(token, project, opts) {
  /* connection: close = a new connection for every call. Computing a squeezed text blocks node for half a minute; the server has dropped an idle
     connection by then, node has not noticed, and the next call on it would die with "fetch failed". */
  const base = ((opts && opts.apiBase) || 'https://firebaserules.googleapis.com').replace(/\/+$/, '') + '/v1/';
  async function call(step, method, path, body) {
    const r = await fetch(base + path, { method, headers: Object.assign({ authorization: 'Bearer ' + token, connection: 'close' }, opts && opts.userProject ? { 'x-goog-user-project': opts.userProject } : {}, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    if (!r.ok) throw new ApiError(step, r.status, text);
    try { return text ? JSON.parse(text) : {}; } catch (e) { throw new ApiError(step, r.status, 'not JSON: ' + text.slice(0, 200)); }
  }
  const P = 'projects/' + project;
  /* The default database's release is cloud.firestore; a named database's is cloud.firestore/database/<id> (the name the
     Firebase CLI uses for `firebase deploy --only firestore:<id>`; hypothesis, unverified against Google until the first
     publish to a named database: the first run is a preview/fetch that would show a 404 or a 403 here). Rulesets themselves
     are project-wide objects: only the release is per database. */
  const database = (opts && opts.database) || '(default)';
  const REL = P + '/releases/cloud.firestore' + (database === '(default)' ? '' : '/database/' + database);
  return {
    database,
    releaseName: REL,
    getRelease: () => call('get release', 'GET', REL),
    getRuleset: name => call('get ruleset', 'GET', name),
    /* Compile only, nothing stored (what the CLI does before a deploy). Needs firebaserules.rulesets.test. */
    /* The only call that is repeated when the network fails (no answer at all): it changes nothing. A call that writes is never repeated. */
    test: async content => {
      for (let n = 1; ; n++) {
        try { return await call('compile test', 'POST', P + ':test', { source: { files: [{ name: 'firestore.rules', content }] } }); }
        catch (e) { if (e instanceof ApiError || n >= 3) throw e; await new Promise(r => setTimeout(r, 500 * n)); }
      }
    },
    createRuleset: content => call('create ruleset', 'POST', P + '/rulesets', { source: { files: [{ name: 'firestore.rules', content }] } }),
    /* A named database that has never had rules has no release yet: the FIRST publish creates it (only used then). */
    createRelease: rulesetName => call('create release', 'POST', P + '/releases', { name: REL, rulesetName }),
    /* Same body as firebase-tools' updateRelease. PATCH only: never creates a release. */
    patchRelease: rulesetName => call('update release', 'PATCH', REL, { release: { name: REL, rulesetName } }),
    deleteRuleset: name => call('delete ruleset', 'DELETE', name),
    /* Names and creation times (no content) of the rulesets created after an instant. Needs firebaserules.rulesets.list. */
    listRulesets: sinceIso => call('list rulesets', 'GET', P + '/rulesets?pageSize=50&filter=' + encodeURIComponent('create_time > date("' + String(sinceIso).replace(/[^0-9A-Za-z:.+-]/g, '') + '")')),
  };
}

/* The live Firestore ruleset: {rulesetName, updateTime, content}. A multi-file ruleset is refused (never seen here).
   allowMissing (named databases only): a database with no release yet is {rulesetName: null, content: '', missing: true},
   so the first publish can be a snapshot built on the empty text. The default database always has a release. */
async function fetchLive(api, allowMissing) {
  let rel;
  try { rel = await api.getRelease(); }
  catch (e) { if (allowMissing && e instanceof ApiError && e.status === 404) return { rulesetName: null, updateTime: null, content: '', fileName: null, missing: true }; throw e; }
  if (!rel.rulesetName) throw new Error('the release names no ruleset');
  const rs = await api.getRuleset(rel.rulesetName);
  const files = (rs.source && rs.source.files) || [];
  if (files.length !== 1) throw new Error('the live ruleset has ' + files.length + ' files; this tool handles exactly one');
  return { rulesetName: rel.rulesetName, updateTime: rel.updateTime || rel.createTime || null, content: files[0].content, fileName: files[0].name };
}

module.exports = { accessToken, rulesClient, fetchLive, ApiError };
