// ── role-expiry: an end date is real (Roles, not names: step 2) ──────────
// Scheduled every 15 minutes (netlify.toml). Ends the assignments past their end date, finishes a removal that stopped
// half way, and makes each login's claims equal to its records (netlify/lib/roles-server.js maintain). Does nothing
// unless ROLES_ENABLED=1. Netlify answers 403 to anyone who opens it by URL.
'use strict';
const srv = require('../lib/signup-server.js');
const core = require('../lib/roles-server-core.js');
const store = require('../lib/roles-server.js');

const handler = async function () {
  if (!core.rolesEnabled()) return srv.json(200, { ok: true, off: true });
  try {
    const admin = srv.getAdmin();
    const report = await store.maintain(admin, admin.firestore(), { until: Date.now() + 20000 });   // a scheduled run has 30 s
    if (report.repaired || report.ended || report.failed || report.left) console.log('[role-expiry]', JSON.stringify(report));
    return srv.json(report.failed ? 500 : 200, { ok: !report.failed, report });
  } catch (e) {
    console.error('[role-expiry] failed', e && e.code ? e.code : 'error');
    return srv.json(500, { ok: false });
  }
};

const { modern } = require("../lib/fn-modern.js");
exports.default = modern(exports, handler);
