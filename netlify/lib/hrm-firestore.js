/* The HRM database handle for admin-SDK functions (second-database plan, /Users/ammarshah/groovy-project-files/hrm/second-db/PLAN.md).

   hrmFirestore(admin)  ->  the Firestore that holds the HRM collections:
     · default (HRM_DB unset or '1') : the named database 'hrm-db'  (getFirestore(app, 'hrm-db'))
     · env HRM_DB === '0' (KILL SWITCH) : the default database, by the SAME call the functions made before (admin.firestore()).
   So with the kill switch set a function behaves exactly as it did before cutover.

   Use it ONLY for the collections in HRM_COLLECTIONS. hrm_notifications, user_profiles, user_accounts, signup_requests and every other
   collection stay on the default handle. A batch or transaction belongs to ONE database: never mix a default doc and an HRM doc in one.
   Callers pass the firebase-admin module/app they already hold (the one with .firestore()), so tests that swap the module keep working. */
'use strict';

const HRM_DB_ID = 'hrm-db';

// The collections that live in the HRM database when the flag is on (22 existing + 3 new). One list, shared with the tests.
const HRM_COLLECTIONS = Object.freeze([
  'employees', 'payslips', 'payroll_runs', 'hrm_policies', 'hrm_policy_public', 'hrm_public', 'leave_adjustments',
  'hrm_discounts', 'increment_logs', 'staff_directory', 'employee_purchases', 'pay_rates', 'piece_paid',
  'advance_requests', 'loans', 'policy_change_log', 'attendance_excuses', 'overtime_approvals',
  'attendance_corrections', 'leave_requests', 'employee_exits', 'attendance_requests',
  'purchase_prices', 'loan_requests', 'loan_limits'
]);

// Default ON (no Netlify env access at cutover). Kill switch: env HRM_DB='0' sends everything back to the default database.
const HRM_DB_DEFAULT_ON = true;
const hrmDbOn = (env) => !(env && env.HRM_DB === '0') && (HRM_DB_DEFAULT_ON || !!(env && env.HRM_DB === '1'));

function hrmFirestore(admin, opts) {
  const o = opts || {};
  const env = o.env || process.env;
  if (!hrmDbOn(env)) return admin.firestore();
  const getFirestore = o.getFirestore || require('firebase-admin/firestore').getFirestore;
  const app = typeof admin.app === 'function' ? admin.app() : admin;
  return getFirestore(app, HRM_DB_ID);
}

module.exports = { hrmFirestore, hrmDbOn, HRM_COLLECTIONS, HRM_DB_ID };
