// ── signup-request: a new employee asks for an account (Dec 2026) ────────
// PUBLIC, unauthenticated POST. Body {name, machineId, cnicLast6, mobile}.
// Writes ONE pending doc to `signup_requests` (clients cannot touch that
// collection: firestore.rules denies it, this uses the Admin SDK). No Auth
// user exists afterwards. Plan: hrm/auth-plan.md 3.2 and 9.
//
// What it never does:
//   - reveal whether the person matched an employee: the reply is always the
//     same "received" (the match is stored as flags for HR, see signup-core)
//   - log or return the CNIC digits, the mobile number or the machine id
//   - answer a repeat differently (a 4th pending request for one person is
//     dropped silently, with the same reply)
// Only the per-IP limit answers differently (429), and that says nothing
// about the person.
'use strict';
const core = require('../lib/signup-core.js');
const srv = require('../lib/signup-server.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');

const HOUR = 60 * 60 * 1000;
const IP_LIMIT = 5;            // requests per IP per hour
const PENDING_LIMIT = 3;       // open requests per machine id + CNIC

const BAD = 'Please check your details and try again.';
const RECEIVED = { ok: true, status: 'received' };

const handler = async function (event) {
  if (event.httpMethod !== 'POST') return srv.json(405, { ok: false, error: 'POST only' });
  if (!srv.signupEnabled()) return srv.closed();   // the switch: off unless SIGNUP_ENABLED=1
  const body = srv.parseBody(event);
  if (!body) return srv.json(400, { ok: false, error: BAD });

  const name = core.cleanName(body.name);
  const machineId = core.cleanMachineId(body.machineId);
  const cnicLast6 = core.cleanCnicLast6(body.cnicLast6);
  const mobile = core.normalisePhone(body.mobile);
  if (!name || !machineId || !cnicLast6 || !mobile) return srv.json(400, { ok: false, error: BAD });

  try {
    const admin = srv.getAdmin();
    const db = admin.firestore();
    const hdb = hrmFirestore(admin);   // employees live here when HRM_DB=1
    const now = Date.now();
    const pep = srv.pepper();

    const ipKey = core.keyHash('ip', core.clientIp(event), pep);
    if (!(await srv.throttleHit(db, 'req-ip-' + ipKey, IP_LIMIT, HOUR, now))) {
      return srv.json(429, { ok: false, error: 'Too many requests. Please try again later.' });
    }

    // One person (machine id + CNIC) may have a few open requests, no more.
    const personKey = core.keyHash('person', machineId + ':' + cnicLast6, pep);
    const open = await db.collection('signup_requests')
      .where('personKey', '==', personKey).where('status', '==', 'pending').get();
    if (open.size >= PENDING_LIMIT) return srv.json(200, RECEIVED);   // same reply, nothing written

    // The match, kept on the server. Machine id is stored as text or as a
    // number in `employees`, so both are asked.
    const cands = new Map();
    for (const v of [machineId, Number(machineId)]) {
      const snap = await hdb.collection('employees').where('k40UserId', '==', v).get();
      snap.docs.forEach(d => cands.set(d.id, { id: d.id, data: d.data() }));
    }
    const list = Array.from(cands.values());
    const haveLogin = new Set();
    for (const c of list) {
      const a = await db.collection('user_accounts').where('employeeId', '==', c.id).get();
      if (a.size > 0) haveLogin.add(c.id);
    }
    const flags = core.matchFlags({ name, cnicLast6, mobile }, list, haveLogin);

    await db.collection('signup_requests').add({
      name, machineId, cnicLast6, mobile,          // kept for HR to verify; never logged, never returned
      status: 'pending',
      createdAt: now,
      personKey, ipKey,
      flags
    });
    return srv.json(200, RECEIVED);
  } catch (e) {
    console.error('signup-request failed', e && e.code ? e.code : 'error');
    return srv.json(500, { ok: false, error: 'Something went wrong. Please try again later.' });
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
