/* The loan.approve command, the parts that need no database: the Netlify function's gate (off by default, method, token, act-as),
   the input and version helpers, the canonical request hash. The pipeline against a real database is tests/cmd-loan-approve-emulator.js
   (needs the Firestore emulator, run by hand). Invented data only. */
'use strict';
const { suite } = require('./harness');
// CI installs no firebase-admin for this suite (ma-server.js requires it at load): stub it while the function loads; nothing here calls it.
const Module = require('module');
const origLoad = Module._load;
Module._load = function (req) { return req === 'firebase-admin' ? {} : origLoad.apply(this, arguments); };
const fn = require('../netlify/functions/cmd-loan-approve.js');
Module._load = origLoad;
const { hashOf, canon, REQUEST_ID_RE } = require('../netlify/lib/cmd-core.js');
const { validateInput, loanVersion } = require('../netlify/lib/cmd-loan-approve.js');

module.exports = async function () {
  const s = suite('cmd-loan-approve');
  const post = (extra) => Object.assign({ httpMethod: 'POST', headers: { authorization: 'Bearer tok' }, body: '{}' }, extra || {});
  const body = (r) => JSON.parse(r.body);
  const live = { CMD_LOAN_APPROVE: 'live' };
  const never = () => { throw new Error('must not be reached'); };

  // off by default
  for (const env of [{}, { CMD_LOAN_APPROVE: '' }, { CMD_LOAN_APPROVE: '1' }, { CMD_LOAN_APPROVE: 'LIVE' }, { CMD_LOAN_APPROVE: 'true' }]) {
    const r = await fn._handle(post(), { env, verify: never, admin: null });
    s.ok('off unless exactly "live": ' + JSON.stringify(env), r.statusCode === 503 && body(r).outcome === 'OFF');
  }
  const off = await fn.handler(post());
  s.ok('the real handler answers OFF before it needs any credentials (this process has no flag)', off.statusCode === 503 && body(off).outcome === 'OFF');

  // when live: the gate in front of the pipeline
  s.eq('GET is refused', (await fn._handle({ httpMethod: 'GET', headers: {} }, { env: live, verify: never })).statusCode, 405);
  s.eq('no bearer token is 401', (await fn._handle(post({ headers: {} }), { env: live, verify: never })).statusCode, 401);
  s.eq('a token that does not verify is 401', (await fn._handle(post(), { env: live, verify: async () => { throw new Error('bad'); } })).statusCode, 401);
  const acting = await fn._handle(post(), { env: live, verify: async () => ({ uid: 'u1', actAs: 'x', actAsExp: Date.now() + 1000, actId: 'e1' }) });
  s.ok('an act-as token is refused (a money command is never run on behalf of someone else)', acting.statusCode === 403 && body(acting).outcome === 'NOT_ALLOWED');
  const junk = await fn._handle(post({ body: '[1]' }), { env: live, verify: async () => ({ uid: 'u1' }) });
  s.eq('a body that is not an object is 400', junk.statusCode, 400);

  // helpers
  s.eq('canon sorts keys', canon({ b: 1, a: { d: 2, c: [3, { z: 1, y: 2 }] } }), '{"a":{"c":[3,{"y":2,"z":1}],"d":2},"b":1}');
  s.eq('the request hash ignores key order', hashOf({ a: 1, b: 2 }), hashOf({ b: 2, a: 1 }));
  s.ok('and changes with the amount', hashOf({ input: { amount: 1 } }) !== hashOf({ input: { amount: 2 } }));
  s.ok('request ids: 8 to 64 safe characters', REQUEST_ID_RE.test('abcd1234') && !REQUEST_ID_RE.test('short') && !REQUEST_ID_RE.test('has space 1234') && !REQUEST_ID_RE.test('a/b/c/d/e/f/g'));
  s.eq('input: ok', validateInput({ loanId: 'l1', amount: 100 }), null);
  s.ok('input: a path in the loan id is refused', !!validateInput({ loanId: 'a/b', amount: 100 }));
  s.ok('input: a fractional, zero, negative or string amount is refused', [1.5, 0, -5, '100', null].every((a) => !!validateInput({ loanId: 'l1', amount: a })));
  s.ok('input: an override over 300 characters is refused', !!validateInput({ loanId: 'l1', amount: 1, override: 'x'.repeat(301) }));
  const l = { status: 'pending', principal: 1, calcMonths: 2, calcInstallment: 3, totalAmount: 4, requestedAt: 5 };
  s.eq('loanVersion is stable', loanVersion(l), loanVersion(Object.assign({}, l)));
  s.ok('loanVersion moves when the figures, the status or an edit move', ['principal', 'status', 'calcInstallment', 'editedAt'].every((k) => loanVersion(Object.assign({}, l, { [k]: 99 })) !== loanVersion(l)));
  return s;
};
