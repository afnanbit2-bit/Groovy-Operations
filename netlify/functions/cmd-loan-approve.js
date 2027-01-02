// POST /.netlify/functions/cmd-loan-approve  { command:'loan.approve', requestId, expectedVersion, input:{loanId, amount, override?} }
//   Authorization: Bearer <Firebase ID token>
// The first server command for money (master plan C3). OFF unless the env var CMD_LOAN_APPROVE is exactly "live": until then every call
// answers 503 {outcome:'OFF'} and reads and writes nothing. No UI calls it. The pipeline is netlify/lib/cmd-core.js, the loan logic
// netlify/lib/cmd-loan-approve.js; the figures are judged by the portal's own hrm-portal/src/logic/loans.ts (bundled in by esbuild).
// Databases: the loan, employee, policy, audit row and request record live in the HRM database (netlify/lib/hrm-firestore.js: 'hrm-db'
// when HRM_DB=1, else the default one); the live roles (role_assignments, default database, read fresh on every call, never the token) are read outside the transaction.
'use strict';
const core = require('../lib/cmd-core.js');
const cmd = require('../lib/cmd-loan-approve.js');
const actas = require('../lib/actas-core.js');
const srv = require('../lib/ma-server.js');
const roles = require('../lib/roles-server.js');
const { fromAssignments } = require('../../design/policy/policy.js');
const { hrmFirestore, hrmDbOn } = require('../lib/hrm-firestore.js');

const STATUS = { OK: 200, INVALID: 400, NOT_ALLOWED: 403, SELF_APPROVAL: 403, NOT_FOUND: 404, CONFLICT: 409, ALREADY_DECIDED: 409, ID_REUSED: 409 };

function defaultRules() {
  const L = require('../../hrm-portal/src/logic/loans.ts');
  return { judge: L.plnJudge, approvalPatch: L.plnApprovalPatch };
}

/** deps (tests inject): { env, admin, verify(token) -> claims, rules, now() } */
async function handle(event, deps) {
  const env = deps.env || process.env;
  if (env.CMD_LOAN_APPROVE !== 'live') return srv.json(503, { ok: false, outcome: 'OFF', reason: 'loan.approve is switched off on this server.' });
  if (!event || event.httpMethod !== 'POST') return srv.json(405, { ok: false, outcome: 'INVALID', reason: 'POST only.' }, { Allow: 'POST' });
  const token = srv.bearer(event);
  if (!token) return srv.json(401, { ok: false, outcome: 'NOT_ALLOWED', reason: 'Sign in again: no sign-in token.' });
  let claims;
  try { claims = await deps.verify(token); } catch (e) { return srv.json(401, { ok: false, outcome: 'NOT_ALLOWED', reason: 'Could not verify who you are.' }); }
  if (actas.isActing(claims)) return srv.json(403, { ok: false, outcome: 'NOT_ALLOWED', reason: actas.BLOCKED_MSG });
  const rb = srv.readBody(event);
  if (rb.error) return rb.error;

  const admin = deps.admin;
  const hrmOn = hrmDbOn(env);
  const result = await core.runCommand(cmd.loanApproveCommand(deps.rules || defaultRules()), rb.body, claims.uid, {
    db: hrmFirestore(admin, { env }),
    loadUser: async (uid) => fromAssignments(await roles.liveRolesOf(admin, admin.firestore(), uid, (deps.now || Date.now)())),
    now: deps.now || Date.now,
    auditCollection: hrmOn ? 'hr_audit' : 'audit',
    requestCollection: hrmOn ? 'hr_cmd_requests' : 'cmd_requests'
  });
  return srv.json(STATUS[result.outcome] || 500, result);
}

const handler = async function (event) {
  if (process.env.CMD_LOAN_APPROVE !== 'live') return handle(event, { env: process.env }); // OFF: answers before the Admin SDK or the rules are even loaded
  const boot = srv.startAdmin('cmd-loan-approve');
  if (boot.error) return boot.error;
  try {
    return await handle(event, { admin: boot.app, verify: (t) => boot.app.auth().verifyIdToken(t, true) });
  } catch (e) {
    console.error('[cmd-loan-approve] failed closed:', (e && e.stack) || e);
    return srv.json(500, { ok: false, outcome: 'ERROR', reason: 'The command did not complete; nothing was changed. Retry with the same request id.' });
  }
};
exports._handle = handle;

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
