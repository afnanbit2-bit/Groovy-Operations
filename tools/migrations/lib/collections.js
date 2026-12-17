/* The collection lists the migration tools share. Every name below was checked against firestore.rules (a `match` block)
   and the js/hrm*.js / payroll*.js callers on 17 Dec 2026; see tools/migrations/README.md for the source lines. */
'use strict';

// What backup.js exports (only the ones that exist in the project are written; the rest are listed as "missing").
const BACKUP_COLLECTIONS = [
  // Ammar's list
  'employees', 'payslips', 'payroll_runs', 'pay_rates', 'piece_paid', 'loans', 'advance_requests', 'increment_logs',
  'hrm_policies', 'staff_directory', 'user_profiles', 'user_accounts', 'signup_requests', 'attendance_corrections',
  'leave_requests', 'employee_exits', 'overtime_approvals',
  // found in the code, holding employee-linked or payroll data
  'attendance_excuses', 'employee_purchases', 'hrm_discounts', 'policy_change_log',
  // written by these migration tools
  'employees_archive', 'employee_id_map', 'employee_private'
];

// Collections whose docs carry an `employeeId` FIELD and whose doc id does NOT embed it: --repoint may rewrite the field.
const REPOINT_FIELD_COLLECTIONS = [
  'payslips', 'loans', 'advance_requests', 'leave_requests', 'piece_paid', 'increment_logs', 'employee_purchases', 'hrm_discounts'
];
// Collections whose DOC ID is built from the employee id (rules enforce id == employeeId + '_' + date ...). Rewriting the field
// alone would break the rule for later edits, so --repoint never touches them; they are only counted and reported.
const ID_KEYED_COLLECTIONS = [
  { name: 'attendance_corrections', prefix: true }, // <employeeId>_<YYYY-MM-DD>
  { name: 'overtime_approvals', prefix: true },     // <employeeId>_<YYYY-MM-DD>
  { name: 'attendance_excuses', prefix: true },     // <employeeId>_<YYYY-MM-DD>_<kind>
  { name: 'employee_exits', prefix: false }         // <employeeId>
];

module.exports = { BACKUP_COLLECTIONS, REPOINT_FIELD_COLLECTIONS, ID_KEYED_COLLECTIONS };
