/* The HRM database handle for admin-SDK functions (second-database plan, /Users/ammarshah/groovy-project-files/hrm/second-db/PLAN.md).

   hrmFirestore(admin)  ->  the Firestore that holds the HRM collections:
     · env HRM_DB === '1'  : the named database 'hrm-db'  (getFirestore(app, 'hrm-db'))
     · anything else       : the default database, by the SAME call the functions made before (admin.firestore()).
   So with the flag off a function behaves exactly as it did.

   Use it ONLY for the collections in HRM_COLLECTIONS. hrm_notifications, user_profiles, user_accounts, signup_requests and every other
   collection stay on the default handle. A batch or transaction belongs to ONE database: never mix a default doc and an HRM doc in one.
   Callers pass the firebase-admin module/app they already hold (the one with .firestore()), so tests that swap the module keep working. */
'use strict';

const HRM_DB_ID = 'hrm-db';

// The collections that live in the HRM database when the flag is on: the same 33 as HRMDB_COLLECTIONS (js/hrm-db.js) and
// HRM_DB_COLLECTIONS (hrm-portal/src/data/hrmDb.ts). It names every one, also those no function touches: the nightly backup
// (ma-backup.js) is built from it. tests/hrm-db-netlify.test.js fails if the three lists differ.
const HRM_COLLECTIONS = Object.freeze([
  'employees', 'payslips', 'payroll_runs', 'hrm_policies', 'hrm_policy_public', 'hrm_public', 'leave_adjustments',
  'hrm_discounts', 'increment_logs', 'staff_directory', 'employee_purchases', 'pay_rates', 'piece_paid',
  'advance_requests', 'loans', 'policy_change_log', 'attendance_excuses', 'overtime_approvals',
  'attendance_corrections', 'leave_requests', 'employee_exits', 'attendance_requests',
  'purchase_prices', 'announcements', 'announcement_reads', 'kiosk_requests', 'shift_requests', 'job_openings',
  'job_applicants', 'interviews', 'onboarding_tasks', 'loan_requests', 'loan_limits'
]);

const hrmDbOn = (env) => !!env && env.HRM_DB === '1';

function hrmFirestore(admin, opts) {
  const o = opts || {};
  const env = o.env || process.env;
  if (!hrmDbOn(env)) return admin.firestore();
  const getFirestore = o.getFirestore || require('firebase-admin/firestore').getFirestore;
  const app = typeof admin.app === 'function' ? admin.app() : admin;
  return getFirestore(app, HRM_DB_ID);
}

module.exports = { hrmFirestore, hrmDbOn, HRM_COLLECTIONS, HRM_DB_ID };
