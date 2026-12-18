/* signup-admin owner check: bearer header, and passkey tokens with no email. */
'use strict';
const { suite } = require('./harness');
const srv = require('../netlify/lib/signup-server.js');

module.exports = async function () {
  const s = suite('signup-owner');
  const mk = (claims, user) => ({ auth: () => ({
    verifyIdToken: async t => { if (t !== 'good') throw new Error('bad'); return claims; },
    getUser: async () => { if (!user) throw new Error('nouser'); return user; } }) });
  s.ok('password owner token passes', !!(await srv.verifyOwner(mk({ email: 'Ammar@groovy.op', uid: 'u1' }), 'good')));
  s.ok('passkey token without email resolves to owner via uid', !!(await srv.verifyOwner(mk({ uid: 'u1' }, { email: 'ammar@groovy.op' }), 'good')));
  s.ok('passkey token of a non-owner is refused', !(await srv.verifyOwner(mk({ uid: 'u2' }, { email: 'mustafa@groovy.op' }), 'good')));
  s.ok('lookup failure is refused', !(await srv.verifyOwner(mk({ uid: 'u3' }, null), 'good')));
  s.ok('act-as token is refused', !(await srv.verifyOwner(mk({ email: 'ammar@groovy.op', uid: 'u1', actAs: 'x' }), 'good')));
  s.ok('bad token is refused', !(await srv.verifyOwner(mk({ email: 'ammar@groovy.op' }), 'nope')));
  return s;
};
