// ── role-expiry: an end date is real (Roles, not names: step 2) ──────────
// Scheduled every 15 minutes (netlify.toml). Ends the roles of people who have left (netlify/lib/roles-leaver.js), switches on
// what starts now, ends the assignments past their end date, finishes a removal that stopped half way, and makes each login's
// claims equal to its records (netlify/lib/roles-server.js maintain). Then the bells that did not get out. Does nothing
// unless ROLES_ENABLED=1. Netlify answers 403 to anyone who opens it by URL.
'use strict';
const srv = require('../lib/signup-server.js');
const core = require('../lib/roles-server-core.js');
const store = require('../lib/roles-server.js');
const people = require('../lib/roles-people.js');
const leaver = require('../lib/roles-leaver.js');
const { hrmFirestore } = require('../lib/hrm-firestore.js');

const handler = async function () {
  if (!core.rolesEnabled()) return srv.json(200, { ok: true, off: true });
  try {
    const admin = srv.getAdmin(), db = admin.firestore(), hdb = hrmFirestore(admin), start = Date.now();   // a scheduled run has 30 s
    // The staff records may be unreachable: the clock on the roles themselves must run all the same.
    const gone = await leaver.sweep(admin, db, hdb, start + 8000).catch(e => { console.error('[role-expiry] leavers failed', e && e.code ? e.code : 'error'); return { leavers: 0, failed: 1, left: 0 }; });
    const report = await store.maintain(admin, db, { until: start + 20000 });
    report.leavers = gone.leavers; report.failed += gone.failed; report.left += gone.left;
    if (Date.now() < start + 22000) await people.catchUp(admin, db, hdb);
    if (report.repaired || report.ended || report.attached || report.leavers || report.failed || report.left) console.log('[role-expiry]', JSON.stringify(report));
    return srv.json(report.failed ? 500 : 200, { ok: !report.failed, report });
  } catch (e) {
    console.error('[role-expiry] failed', e && e.code ? e.code : 'error');
    return srv.json(500, { ok: false });
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
