/* The generated copies of js/roles-core.js (hrm-portal/scripts/gen-roles.mjs) and the older role list it lives beside
   (design/policy/policy.js). The portal's own copy is run by hrm-portal/tests/roles.parity.test.ts. */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { suite, ROOT } = require('./harness');
const R = require('../js/roles-core.js');
const P = require('../design/policy/policy.js');
const J = JSON.stringify;
const load = f => import(pathToFileURL(path.join(ROOT, f)).href);

module.exports = async function () {
  const s = suite('roles-copies');
  const G = await load('hrm-portal/scripts/gen-roles.mjs');
  s.section('generated, never edited');
  for (const { file, text } of G.roleCopies()) s.ok(file + ' is what the generator makes (else: cd hrm-portal && npm run gen:roles)', fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\r\n/g, '\n') === text);
  s.eq('everything js/roles-core.js exports is in the copies', J(G.EXPORTS.slice().sort()), J(Object.keys(R).sort()));

  s.eq('and everything js/roles-give.js exports', J(G.GIVE_EXPORTS.slice().sort()), J(Object.keys(require('../js/roles-give.js')).sort()));

  s.section('the ES module copy behaves the same');
  const M = await load('netlify/lib/hrm-roles.mjs');
  s.ok('table and conflicts', J(M.ROL_TABLE) === J(R.ROL_TABLE) && J(M.ROL_CONFLICTS) === J(R.ROL_CONFLICTS) && Object.isFrozen(M.ROL_TABLE[0]));
  const codes = R.ROL_TABLE.map(x => x.code);
  s.ok('labels stay out there too', M.rolCodes({ r: ['bnd', 'fac', 'str'] }).join() === 'str' && !M.rolHas(['bnd', 'fac'], 'bnd', 'fac'));
  s.ok('who may grant what, for every pair', codes.every(a => codes.every(b => [true, false].every(self => M.rolCanGrant([a], b, { self }) === R.rolCanGrant([a], b, { self })))));

  s.section('design/policy/policy.js keeps its own list (loan approval, read from the live user document)');
  // It is NOT driven by the token codes and must not be: what each of its names means in the role table is written here, so a
  // role renamed or dropped on either side fails. null = that word has no seat of its own in the table.
  const MEANS = { owner: ['own'], manager: ['mgr'], hr_approver: ['hra'], store: ['str'], qc: ['qcm', 'qcc'], floor: null, worker: null };
  s.eq('every policy role is mapped', J(Object.keys(MEANS)), J(P.ROLES));
  s.ok('to codes that exist', Object.values(MEANS).every(v => v === null || v.every(c => R.rolByCode(c))));
  s.ok('the two that share a name are the same role', R.rolByCode('own').id === 'owner' && R.rolByCode('hra').id === 'hr_approver');
  const fromTable = {}; Object.keys(MEANS).forEach(k => (MEANS[k] || []).forEach(c => { fromTable[c] = k; }));
  s.eq('the code to name map of the live assignment reading is the same list', J(P.CODE_TO_ROLE), J(fromTable));
  s.ok('Operations Manager has no policy name (it never implies loan approval)', !('opm' in P.CODE_TO_ROLE));
  s.eq('a document that carries only role codes grants nothing there', P.resolveRole({ status: 'active', r: ['own'] }), null);
  return s;
};
