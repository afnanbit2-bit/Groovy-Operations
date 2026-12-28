// Doctype registry shim (plan section 17). Translates a Frappe-style doctype name to OUR existing collection and field names, and
// carries the per-doctype SCOPE (plan section 24). NO data is migrated and no stored field is renamed: this table is the only place
// the two vocabularies meet.
//
// scope = the widest read a WORKER session may make through this doctype:
//   own  - only the person's own documents (by employee doc id, or by an equality on the owner field)
//   team - only documents of people in an explicit id list (needs a hierarchy; none exists yet, so no Phase 1 doctype uses it)
//   all  - the collection may be listed (the rules already let every signed-in user read it)
// Owner and manager sessions may always list (the rules allow them); a worker never issues a broad query because Firestore rejects a
// broad query that the rules cannot prove safe, and it fails the whole call (vue-portal-plan.md section 24).
//
// Every collection and field below was read from the repo, cited per line.

export type Scope = 'own' | 'team' | 'all'

export interface FieldMap {
  /** Portal (Frappe) field name -> stored Firestore field name. */
  [portalField: string]: string
}

export interface DoctypeDef {
  /** Frappe-style doctype name, the registry key. */
  doctype: string
  collection: string
  scope: Scope
  fields: FieldMap
  /**
   * How a worker's OWN documents are found:
   *  - { kind: 'docId', fallbackField }: the doc id is the person's empId (claim). With no claim, query `fallbackField` == the
   *    session's username (js/hrm.js:70 matches `allEmployees.find(x => x.username === session.u)`).
   *  - { kind: 'field', field }: documents carrying the person's empId in `field` (payslips/leave: js/payroll-history.js:473, js/hrm-leave.js:277).
   *  - { kind: 'uid' }: the doc id is the Firebase uid (user_profiles, js/profile.js:611).
   */
  own: { kind: 'docId'; fallbackField: string } | { kind: 'field'; field: string; by?: 'empId' | 'username' } | { kind: 'uid' } | null
  /** Portal fields a signed-in person may write on their own document (everything else is refused by `ScopedStore.saveOwn`). */
  writable?: string[]
  /**
   * New documents (auto id). `keys` are the STORED field names a create may carry (a whitelist: anything else, role, salary, link
   * fields included, is refused); `ownerField` is the stored field that names the person the document is for; `ownerUsername`, when
   * set, is a second stored field that must carry that person's login name; `initial` are stored values a worker-made document must
   * start with. `staffOnly` = a worker may never create it.
   */
  create?: { keys: string[]; ownerField?: string; ownerUsername?: string; requestedBy?: string; initial?: Record<string, unknown>; staffOnly?: boolean }
  /**
   * A worker's ONE document whose id IS their employee id (loan_requests/{employeeId}): `createOwnDoc` writes it (keys whitelisted, `requestedBy` = their login name, `initial` values held) and
   * `deleteOwnDoc` removes it. Workers have no update. Staff never use these.
   */
  ownIdDoc?: { keys: string[]; requestedBy: string; initial: Record<string, unknown> }
  /** Whole-document `set` by an owner/manager (a decision builds the full document the rules judge). Workers never. */
  staffSet?: boolean
  /** Fields (stored names) an owner/manager may patch with `updateStaff` (hrm_policies/main: only the shift settings, the holidays and their stamp). */
  staffUpdate?: string[]
  /** Owner/manager may append a document with an auto id (`addStaff`): the change log. */
  staffAdd?: boolean
  /** Fields (stored names) ANYONE signed in may update on a document addressed to them (the bell's readBy). */
  selfUpdate?: string[]
  /** Owner/manager may read and write this collection's documents inside ONE transaction (`ScopedStore.transactStaff`): advances, loans, exits, employees, pay rates. */
  staffTx?: boolean
}

import { POLICY_DEFS } from '@/logic/policy'
import { SHIFT_MIRROR_KEYS } from '@/logic/shiftMirror'
/** Every key the Policy Engine cards write (js/hrm.js POLICY_DEFS), by stored name: one key per save, as `_persistPolicyChange` does. */
const POLICY_KEYS: string[] = POLICY_DEFS.map((d: { key: string }) => d.key)
const identity = (keys: string[]) => Object.fromEntries(keys.map((k) => [k, k]))

export const REGISTRY: Record<string, DoctypeDef> = {
  // employees: firestore.rules:831 (read: signed-in and not fulfilment today; being restricted to owner, manager and the own record).
  Employee: {
    doctype: 'Employee',
    collection: 'employees',
    scope: 'own',
    own: { kind: 'docId', fallbackField: 'username' },
    fields: {
      employee_name: 'name',
      user_id: 'username',
      designation: 'designation',
      department: 'department',
      date_of_joining: 'joinDate',
      attendance_device_id: 'k40UserId',
      shift_start: 'shiftStart',
      shift_end: 'shiftEnd',
      grade: 'paygrade',
      status: 'status',
      reports_to: 'reportsTo',
    },
  },
  // The same employees collection, with the fields attendance and the reports need under their STORED names (identity). Staff screens only: it carries
  // pay (basicSalary, advanceBalance, loanMonthlyDeduction), so the directory and every worker screen keep using `Employee` above, which has none.
  'Employee Staff': {
    doctype: 'Employee Staff',
    collection: 'employees',
    scope: 'own',
    own: { kind: 'docId', fallbackField: 'username' },
    fields: Object.fromEntries(
      [['employee_name', 'name'], ...['username', 'designation', 'department', 'paygrade', 'k40UserId', 'status', 'joinDate', 'shiftStart', 'shiftEnd', 'payType', 'basicSalary', 'advanceBalance', 'loanMonthlyDeduction', 'loanBalance', 'referenceIncome', 'reportsTo'].map((k) => [k, k])],
    ),
  },
  // user_profiles: firestore.rules:1742 (read: any signed-in user; create/update: own uid). Fields: js/profile.js:597-606.
  'User Profile': {
    doctype: 'User Profile',
    collection: 'user_profiles',
    scope: 'all',
    own: { kind: 'uid' },
    fields: {
      uid: 'uid',
      username: 'username',
      display_name: 'displayName',
      job_title: 'jobTitle',
      department: 'department',
      about: 'about',
      photo_url: 'photoUrl',
      name_color: 'nameColor',
      banner: 'banner',
      ask_me: 'askMe',
      reports_to: 'reportsTo',
      emp_id: 'empId',
    },
    // The edit drawer in the approved mock changes exactly these. Name, title and department stay HR's / the main app's.
    writable: ['about', 'photo_url', 'banner', 'ask_me'],
  },
  // user_accounts: planned by the auth thread (auth-plan.md 3.1, 18): one doc per uid, server-written, `fingerprintAllowed` boolean.
  // VERIFIED ABSENT today: no `match /user_accounts` in firestore.rules (so a read is denied) and no code reads it. The portal
  // reads it read-only and treats a denied or missing read as "unknown"; it never writes it.
  'User Account': {
    doctype: 'User Account',
    collection: 'user_accounts',
    scope: 'own',
    own: { kind: 'uid' },
    fields: { fingerprint_allowed: 'fingerprintAllowed', status: 'status', role: 'role', employee_id: 'employeeId', username: 'username', email: 'email' },
    // Phase 6: an OWNER may set `fingerprintAllowed` (the Employees form switch). Proposed rules: rules/user_accounts.rules.txt. Owner-only is checked by the store.
    staffUpdate: ['fingerprintAllowed'],
  },
  // payslips: firestore.rules:904. Owner link is `employeeId` (js/payroll-history.js:473). Fields: js/payroll-core.js:917-940 (the slip builder).
  // Read today: any signed-in user but fulfilment; the sign-up thread narrows it to owner/manager or payslip.employeeId == the empId claim.
  'Salary Slip': {
    doctype: 'Salary Slip',
    collection: 'payslips',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' },
    fields: {
      employee: 'employeeId', employee_name: 'employeeName', designation: 'designation', department: 'department', month: 'month', cycle: 'cycle',
      start_date: 'periodStart', end_date: 'periodEnd', period_label: 'periodLabel', pay_day: 'payDay', pay_type: 'payType', status: 'status',
      basic_salary: 'basicSalary', working_days: 'workingDays', present_days: 'presentDays', late_days: 'lateDays', late_absent_equivalent: 'lateAbsentEquivalent',
      absent_days: 'effectiveAbsentDays', daily_rate: 'dailyRate', absent_deduction: 'absentDeduction', gross_pay: 'grossSalary', advance_deduction: 'advanceDeduction',
      loan_deduction: 'loanDeduction', purchase_deduction: 'purchasingDeduction', other_deductions: 'otherDeductions', other_note: 'otherNote',
      total_deduction: 'totalDeductions', net_pay: 'netPayable', paid_on: 'paidOn', paid_via: 'paidVia', paid_by: 'paidBy', deduction_detail: 'deductionDetail',
      manual_adjustments: 'manualAdjustments', piece_adjustment: 'pieceAdjustment', piece_pay: 'pieceGross', overtime_pay: 'overtimePay', attendance: 'attendance',
    },
  },
  // leave_requests: js/hrm-leave.js header (document), firestore.rules:1519 (worker read = employeeUsername + '@groovy.op' == email, so the
  // worker query MUST be `where employeeUsername == <login name>`; hleaveMine does the same).
  'Leave Application': {
    doctype: 'Leave Application',
    collection: 'leave_requests',
    scope: 'own',
    own: { kind: 'field', field: 'employeeUsername', by: 'username' },
    fields: {
      employee: 'employeeId', employee_name: 'employeeName', employee_username: 'employeeUsername', leave_type: 'type', from_date: 'from', to_date: 'to',
      half_day: 'halfDay', total_leave_days: 'days', dates: 'dates', description: 'reason', status: 'status', requested_by: 'requestedBy',
      requested_by_name: 'requestedByName', on_behalf: 'onBehalf', created_at: 'createdAt', decided_by: 'decidedBy', decided_by_name: 'decidedByName',
      decided_at: 'decidedAt', note: 'note', rev: 'rev', edits: 'edits',
    },
    create: {
      keys: ['employeeId', 'employeeName', 'employeeUsername', 'type', 'from', 'to', 'halfDay', 'days', 'dates', 'reason', 'status', 'requestedBy', 'requestedByName', 'onBehalf', 'createdAt', 'decidedBy', 'decidedByName', 'decidedAt', 'note', 'rev', 'edits'],
      ownerField: 'employeeId', ownerUsername: 'employeeUsername', requestedBy: 'requestedBy',
      initial: { status: 'pending', onBehalf: false, rev: 1, decidedBy: '', decidedByName: '', decidedAt: 0, note: '' },
    },
    staffSet: true,
  },
  // leave_adjustments/{employeeId_date}: an approver reversed an auto-deducted absence (leave rules v2). One document per person and day, created once, never edited or deleted by the app.
  'Leave Adjustment': {
    doctype: 'Leave Adjustment',
    collection: 'leave_adjustments',
    scope: 'own',
    own: { kind: 'field', field: 'employeeUsername', by: 'username' },
    fields: {
      employee: 'employeeId', employee_name: 'employeeName', employee_username: 'employeeUsername', date: 'date', leave_type: 'type', days: 'days', reason: 'reason', by: 'by', by_name: 'byName', created_at: 'createdAt',
    },
    staffSet: true,
  },
  // advance_requests: js/hrm.js:4562 (advSubmitRequest builds the document). Rules today: read and write isOM() only.
  'Advance Request': {
    doctype: 'Advance Request',
    collection: 'advance_requests',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' },
    fields: {
      employee: 'employeeId', employee_name: 'employeeName', amount: 'amount', reason: 'reason', requested_by: 'requestedBy', requested_at: 'requestedAt', status: 'status',
      approved_by: 'approvedBy', approved_at: 'approvedAt', rejection_reason: 'rejectionReason', notes: 'notes', repayment_months: 'monthDeductionPlan', remaining_balance: 'remainingBalance', repaid_at: 'repaidAt',
      paid_via: 'paidVia', paid_on: 'paidOn', paid_by: 'paidBy', edited_at: 'editedAt', edited_by: 'editedBy', edited_by_name: 'editedByName',
    },
    create: {
      keys: ['id', 'employeeId', 'employeeName', 'amount', 'reason', 'requestedBy', 'requestedAt', 'status', 'approvedBy', 'approvedAt', 'rejectionReason', 'paidVia', 'paidOn', 'paidBy', 'notes', 'monthDeductionPlan', 'remainingBalance'],
      ownerField: 'employeeId', requestedBy: 'requestedBy',
      initial: { status: 'pending', approvedBy: '', approvedAt: 0, rejectionReason: '', paidVia: '', paidOn: '', paidBy: '' },
    },
    // Phase 6: the approval queue. A new request by staff is a whole document (setStaff with an auto id from addStaff); approve, reject and mark paid are single-key patches.
    staffAdd: true,
    staffUpdate: ['status', 'approvedBy', 'approvedAt', 'paidVia', 'rejectionReason', 'paidOn', 'paidBy'],
    staffTx: true,
  },
  // attendance_requests: NEW (plan 23.2, Frappe Attendance Request). No match block in firestore.rules today; every call is gated by the
  // `selfService` flag. Shape: logic/requests.ts.
  'Attendance Request': {
    doctype: 'Attendance Request',
    collection: 'attendance_requests',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' },
    fields: {
      employee: 'employeeId', employee_name: 'employeeName', employee_username: 'employeeUsername', day: 'day', reason: 'reason', fix: 'fix', time: 'time', out_time: 'outTime', note: 'note',
      status: 'status', created_at: 'createdAt', decided_by: 'decidedBy', decided_by_name: 'decidedByName', decided_at: 'decidedAt', decision_note: 'decisionNote',
    },
    create: {
      keys: ['employeeId', 'employeeName', 'employeeUsername', 'day', 'reason', 'fix', 'time', 'outTime', 'note', 'status', 'createdAt', 'decidedBy', 'decidedByName', 'decidedAt', 'decisionNote'],
      ownerField: 'employeeId', ownerUsername: 'employeeUsername',
      initial: { status: 'waiting', decidedBy: '', decidedByName: '', decidedAt: 0, decisionNote: '' },
    },
    staffSet: true,
  },
  // kiosk_requests: NEW, owner and managers only (rules proposal: rules/kiosk_requests.rules.txt). Shape: logic/kiosk.ts.
  'Kiosk Request': {
    doctype: 'Kiosk Request',
    collection: 'kiosk_requests',
    scope: 'own',
    own: null,
    fields: {
      employee: 'employeeId', employee_name: 'employeeName', machine_id: 'machineId', department: 'department', request_type: 'type', details: 'details', logged_by: 'loggedBy',
      logged_by_name: 'loggedByName', via: 'via', sent_to: 'sentTo', status: 'status', created_at: 'createdAt', seen_at: 'seenAt', done_at: 'doneAt', rev: 'rev', history: 'history',
    },
    create: {
      keys: ['employeeId', 'employeeName', 'machineId', 'department', 'type', 'details', 'loggedBy', 'loggedByName', 'via', 'sentTo', 'status', 'createdAt', 'seenAt', 'doneAt', 'rev', 'history'],
      staffOnly: true,
    },
    staffSet: true,
  },
  // announcements and announcement_reads: NEW (rules proposal: rules/announcements.rules.txt). Everyone signed in reads announcements.
  Announcement: {
    doctype: 'Announcement',
    collection: 'announcements',
    scope: 'all',
    own: null,
    fields: { title: 'title', body: 'body', audience: 'audience', pinned: 'pinned', important: 'important', posted_by: 'postedBy', posted_by_name: 'postedByName', created_at: 'createdAt', expires_on: 'expiresOn', expired: 'expired', rev: 'rev' },
    create: { keys: ['title', 'body', 'audience', 'pinned', 'important', 'postedBy', 'postedByName', 'createdAt', 'expiresOn', 'expired', 'rev'], staffOnly: true },
    staffSet: true,
  },
  'Announcement Read': {
    doctype: 'Announcement Read',
    collection: 'announcement_reads',
    scope: 'own',
    own: { kind: 'field', field: 'username', by: 'username' },
    fields: { announcement: 'announcementId', username: 'username', read_at: 'readAt' },
  },
  // hrm_notifications: js/hrm.js:4240 (_hrmNotify) and :4271 (_myHRMNotifs). Rules: any signed-in user reads and updates (firestore.rules:1681).
  Notification: {
    doctype: 'Notification',
    collection: 'hrm_notifications',
    scope: 'all',
    own: null,
    fields: { type: 'type', title: 'title', message: 'message', for_user: 'forUser', for_role: 'forRole', related_to: 'relatedTo', created_at: 'createdAt', read_by: 'readBy', priority: 'priority', action_required: 'actionRequired', action_url: 'actionUrl' },
    selfUpdate: ['readBy'],
    staffAdd: true, // the shift-timings save tells everyone (the main app's _hrmNotify)
    // a worker's own advance request tells the owners and Mustafa (the rules let any signed-in user create here); createDoc, never addStaff, so a worker can send it. The unread list starts empty.
    create: { keys: ['type', 'title', 'message', 'forUser', 'forRole', 'relatedTo', 'createdAt', 'readBy', 'priority', 'actionRequired', 'actionUrl'], initial: { readBy: [] } },
  },
  // staff_directory: firestore.rules:961 (name, department, designation, grade, active; read today owners + Mustafa + fulfilment).
  'Staff Directory': {
    doctype: 'Staff Directory',
    collection: 'staff_directory',
    scope: 'all',
    own: null,
    fields: { employee: 'employeeId', employee_name: 'name', department: 'department', designation: 'designation', grade: 'grade', active: 'active' },
    staffSet: true, // the re-grade copies each mover's new grade after its commit (js/staff-directory.js sdSync); rules: isOM + sdMirrors
  },
  // hrm_discounts/current: the staff discount ladder, mirrored for the warehouse recorder. Rules: read signedIn, write an owner only as an exact copy of the policy's ladder (getAfter), so it is written in the SAME transaction as the policy.
  'Discount Ladder': {
    doctype: 'Discount Ladder',
    collection: 'hrm_discounts',
    scope: 'all',
    own: null,
    fields: identity(['ladder', 'updatedAt', 'updatedBy']),
    staffSet: true,
    staffTx: true,
  },
  // hrm_policy_public/leave: the worker-readable copy of the leave rules (ten keys since leave rules v2) (rules: read signedIn, write an owner only, exact keys). Written by the Policy save (stores/policy.ts), read by a worker's My leave (stores/leave.ts).
  'Policy Public': {
    doctype: 'Policy Public',
    collection: 'hrm_policy_public',
    scope: 'all',
    own: null,
    fields: identity(['leaveActive', 'leaveFrom', 'leaveYearStart', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths', 'leaveHolidays', 'updatedAt']),
    staffSet: true,
  },
  // hrm_policies/main: the policy document (firestore.rules:723, read isOM() only today).
  // hrm_policies/main: the policy document (firestore.rules, read isOM(); update isOwner, i.e. afnan/ammar). Phase 3 adds the shift / late / overtime keys under
  // their STORED names (identity), so logic/shifts.ts `shiftPolicy` can read the result exactly as the main app reads its own copy of the document.
  Policy: {
    doctype: 'Policy',
    collection: 'hrm_policies',
    scope: 'all',
    own: null,
    fields: {
      leave_active: 'leaveActive', leave_from: 'leaveFrom', leave_year_start: 'leaveYearStart', leave_days_annual: 'leaveDaysAnnual', leave_days_casual: 'leaveDaysCasual', leave_days_sick: 'leaveDaysSick',
      leave_half_day_value: 'leaveHalfDayValue', leave_half_day_monthly_cap: 'leaveHalfDayMonthlyCap', leave_auto_deduct: 'leaveAutoDeduct', leave_annual_after_months: 'leaveAnnualAfterMonths', leave_approvers: 'leaveApprovers',
      shift_templates_active: 'shiftTemplatesActive', shift_templates_from: 'shiftTemplatesFrom', holidays: 'holidays',
      ...Object.fromEntries(
        [
          'leaveActive', 'leaveFrom', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveHalfDayValue', 'leaveHalfDayMonthlyCap', 'leaveAutoDeduct', 'leaveAnnualAfterMonths', 'leaveApprovers',
          'shiftTemplatesActive', 'shiftTemplatesFrom', 'shiftTemplates', 'lateCountBeforeAbsent', 'earlyLeaveCountBeforeAbsent', 'missingOutCountBeforeAbsent', 'earlyLeaveDeductFrom', 'earlyLeaveMaxMinutes',
          'defaultShiftStart', 'defaultShiftEnd', 'lateGraceMinutes', 'lateCutoffActive', 'overtimeActive', 'overtimeFrom', 'otThresholdMinutes', 'otRoundMinutes', 'otDailyCapMinutes', 'otOffDayCapMinutes',
          'otMultiplier', 'otMinGrade', 'otCountFrom', 'lunchMinutes', 'managerialExemptFromDeductions', 'workingDaysPerMonth', 'lastUpdatedBy', 'lastUpdatedAt',
        ]
          .concat(POLICY_KEYS, ['paygrades', 'loanTable', 'loanRules', 'deductionOrder', 'discountLadder', 'gratuityRule', 'autoIncrementActive', 'exitActive', 'exitNoticeDays', 'regradeLastRunAt', 'regradeLastRunBy'])
          .map((k) => [k, k]),
      ),
    },
    staffUpdate: ['shiftTemplates', 'holidays', 'lastUpdatedBy', 'lastUpdatedAt', 'gratuityRule', ...POLICY_KEYS],
    staffTx: true,
  },
  // hrm_public/holidays: a small copy of the holiday list that EVERY signed-in login may read (hrm_policies is owner/manager read). The Holidays screen writes it with the policy save (owners) and
  // backfills it when an owner opens the screen; a worker reads this instead of the policy. Rules (rules patch worker-read-rules): read signedIn(), write isOM().
  'Public Holidays': {
    doctype: 'Public Holidays',
    collection: 'hrm_public',
    scope: 'all',
    own: null,
    fields: identity(['holidays', 'updatedAt', 'updatedBy']),
    staffSet: true,
  },
  // hrm_public/shifts: the shift rules one person's own day is judged by (logic/shiftMirror.ts), readable by every signed-in login (hrm_policies is owner/manager read). Owners and managers write it with every
  // policy save that touches a shift rule and backfill it when they open the staff Attendance or the Policy screen. Rules: read signedIn(), write isOM() (the existing hrm_public block).
  'Public Shifts': {
    doctype: 'Public Shifts',
    collection: 'hrm_public',
    scope: 'all',
    own: null,
    fields: identity([...SHIFT_MIRROR_KEYS, 'updatedAt', 'updatedBy']),
    staffSet: true,
  },
  // hrm_public/birthdays: the day and month (never the year) of each active person's birthday, for the worker Home card and the Announcements auto block. Owners write it when an
  // Employee save changes the name, date of birth, department or status, and backfill it when they open Home or Announcements. Rules: read signedIn(), write isOM() (published with the holidays copy).
  'Public Birthdays': {
    doctype: 'Public Birthdays',
    collection: 'hrm_public',
    scope: 'all',
    own: null,
    fields: identity(['items', 'updatedAt', 'updatedBy']),
    staffSet: true,
  },
  // hrm_public/org: leads {department: employeeId} and seats [{id,title,department,reportsTo,office,state}] are the edited source (ids and titles only); `nodes` is the derived worker copy (logic/hierarchy.ts buildOrgCopy:
  // id, name, title, department, reportsTo, office, lead; no pay, grade, CNIC or phone). Written only by stores/org.ts (owner or manager session). Today the existing hrm_public rule applies (read signedIn, write owner or manager);
  // owner-only write plus a shape check is a later, separate rules change (rules-for-org-tree.md).
  'Public Org': {
    doctype: 'Public Org',
    collection: 'hrm_public',
    scope: 'all',
    own: null,
    fields: identity(['nodes', 'leads', 'seats', 'updatedAt', 'updatedBy']),
    staffSet: true,
  },
  // Phase 3 (all four: owner/manager read only; the portal writes them exactly as the main app does, behind the write flags in config/flags.ts).
  // attendance_corrections/{empId}_{date}: js/hrm-corrections.js. Rules: read isOM, create/update afnan/ammar/mustafa, never delete.
  'Attendance Correction': {
    doctype: 'Attendance Correction',
    collection: 'attendance_corrections',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' }, // a worker reads only their own (rules: PROPOSED, rules/worker_excuses.rules.txt); staff read the range as before
    fields: Object.fromEntries(['employeeId', 'employeeName', 'date', 'type', 'ops', 'dayStatus', 'reason', 'status', 'by', 'byName', 'at', 'edits'].map((k) => [k, k])),
    staffSet: true,
  },
  // attendance_excuses/{empId}_{date}_{kind}: js/hrm-shifts.js hshiftExcuseBuild. Rules: read QA/OM, create-only by afnan/ammar/mustafa.
  'Attendance Excuse': {
    doctype: 'Attendance Excuse',
    collection: 'attendance_excuses',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' }, // a worker reads only their own (rules: PROPOSED, rules/worker_excuses.rules.txt); staff read the range as before
    fields: Object.fromEntries(['employeeId', 'employeeName', 'date', 'kind', 'reason', 'by', 'byName', 'at'].map((k) => [k, k])),
    staffSet: true,
  },
  // shift_requests/{auto id}: NEW (rules proposal: rules/shift_requests.rules.txt). An APPROVED request changes the person's shift for its days (js/hrm-shifts.js hshiftRequestFor).
  // Created by afnan/ammar/mustafa on a person's behalf (addStaff); a decision is a patch of the five decision keys only (updateStaff). Nobody deletes.
  'Shift Request': {
    doctype: 'Shift Request',
    collection: 'shift_requests',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' },
    fields: {
      employee: 'employeeId', employee_name: 'employeeName', department: 'department', shift: 'shift', scope: 'scope', custom_start: 'customStart', custom_end: 'customEnd', custom_lunch: 'customLunch', from_date: 'fromDate', to_date: 'toDate', reason: 'reason', status: 'status',
      requested_by: 'requestedBy', requested_by_name: 'requestedByName', created_at: 'createdAt', decided_by: 'decidedBy', decided_by_name: 'decidedByName', decided_at: 'decidedAt', decision_note: 'decisionNote',
    },
    staffAdd: true,
    staffUpdate: ['status', 'decidedBy', 'decidedByName', 'decidedAt', 'decisionNote'],
  },
  // overtime_approvals/{empId}_{date}: js/hrm-overtime.js. Rules: read isOM, create/update afnan/ammar/mustafa, edits appended.
  'Overtime Approval': {
    doctype: 'Overtime Approval',
    collection: 'overtime_approvals',
    scope: 'own',
    own: null,
    fields: Object.fromEntries(['employeeId', 'employeeName', 'date', 'kind', 'computedMinutes', 'approvedMinutes', 'status', 'by', 'byName', 'at', 'edits'].map((k) => [k, k])),
    staffSet: true,
  },
  // policy_change_log: written by _persistPolicyChange. Rules: owner write.
  'Policy Change Log': {
    doctype: 'Policy Change Log',
    collection: 'policy_change_log',
    scope: 'own',
    own: null,
    fields: Object.fromEntries(['id', 'policyKey', 'oldValue', 'newValue', 'changedBy', 'changedAt', 'reason', 'affectedEmployees', 'notificationsSent', 'changes', 'trigger'].map((k) => [k, k])),
    staffAdd: true,
    staffTx: true, // the re-grade writes its log rows inside the one transaction
  },
  // Phase 5 recruitment (NEW collections, Frappe doctype names, STORED field names, owners and managers only; proposed rules: rules/recruitment.rules.txt).
  // All four are written whole by an owner/manager (`setStaff` for a change, `addStaff` for a new document); the rules check the shape and that `rev` goes up by one.
  'Job Opening': {
    doctype: 'Job Opening',
    collection: 'job_openings',
    scope: 'own',
    own: null,
    fields: Object.fromEntries(
      ['ref', 'title', 'dept', 'desig', 'reportsTo', 'location', 'employmentType', 'workplaceType', 'vacancies', 'shift', 'issueDate', 'closeDate', 'urgent', 'description', 'responsibilities', 'education', 'expMin', 'expMax', 'mustSkills', 'niceSkills', 'languages', 'machines', 'physical', 'docsNeeded', 'questions', 'salaryMin', 'salaryMax', 'payType', 'overtime', 'benefits', 'probationMonths', 'sources', 'reviewer', 'rounds', 'autoReject', 'status', 'posted', 'createdBy', 'createdByName', 'createdAt', 'updatedAt', 'rev', 'channels', 'grade', 'notes', 'neededBy'].map((k) => [k, k]),
    ),
    staffSet: true,
    staffAdd: true,
  },
  'Job Applicant': {
    doctype: 'Job Applicant',
    collection: 'job_applicants',
    scope: 'own',
    own: null,
    fields: Object.fromEntries(['ref', 'fullName', 'opening', 'stage', 'stageAt', 'source', 'phone', 'cnicLast6', 'expectedSalary', 'applied', 'docs', 'notes', 'createdBy', 'createdAt', 'updatedAt', 'rev'].map((k) => [k, k])),
    staffSet: true,
    staffAdd: true,
  },
  Interview: {
    doctype: 'Interview',
    collection: 'interviews',
    scope: 'own',
    own: null,
    fields: Object.fromEntries(['ref', 'applicant', 'opening', 'round', 'interviewer', 'mode', 'date', 'time', 'status', 'rating', 'recommendation', 'feedback', 'createdBy', 'createdAt', 'doneAt', 'rev'].map((k) => [k, k])),
    staffSet: true,
    staffAdd: true,
  },
  // onboarding_tasks/{employeeId}: one checklist per new hire (kind 'hire'); onboarding_tasks/template: the joining checklist every new one starts from (kind 'template').
  'Onboarding Task': {
    doctype: 'Onboarding Task',
    collection: 'onboarding_tasks',
    scope: 'own',
    own: null,
    fields: Object.fromEntries(['kind', 'employee', 'employeeName', 'designation', 'joined', 'items', 'startedBy', 'startedAt', 'updatedBy', 'updatedAt', 'rev'].map((k) => [k, k])),
    staffSet: true,
  },
  // settings/hrm_departments: the department names added by hand (the hiring request form, the Departments page) and each department's default shift (shifts, custom), one shared document. Live rules: settings read any signed-in user, write isOwner (the same
  // people who post jobs), no shape check, so no rules change. The portal reads and writes this one document only.
  'Department List': {
    doctype: 'Department List',
    collection: 'settings',
    scope: 'all',
    own: null,
    fields: identity(['names', 'shifts', 'custom', 'updatedBy', 'updatedAt']),
    staffSet: true,
  },
  // ---- Phase 6: people records and money. Stored names (identity); staff screens only. Writes go through the Phase 6 stores behind their flags (config/flags.ts). ----
  // employees (all the stored fields the Employees screens read and the form, advances, loans and exits write). A worker's own record is read through `Employee` above.
  'Employee Record': {
    doctype: 'Employee Record',
    collection: 'employees',
    scope: 'own',
    own: { kind: 'docId', fallbackField: 'username' },
    fields: identity(['id', 'name', 'username', 'designation', 'department', 'basicSalary', 'joinDate', 'k40UserId', 'shiftStart', 'shiftEnd', 'phone', 'cnic', 'bankAccount', 'status', 'address', 'notes', 'updatedAt', 'createdBy', 'createdAt', 'payCycle', 'payType', 'onPayroll', 'paygrade', 'paygradeBasis', 'paygradeFrom', 'paygradeSetAt', 'paygradeSetBy', 'loanMonthlyDeduction', 'purchasingDeduction', 'advanceBalance', 'loanBalance', 'advanceClears', 'reportsTo', 'office', 'deactivatedReason', 'deactivatedAt', 'exitDate', 'cutMasterAlias', 'dateOfBirth', 'referenceIncome', 'referenceIncomeBasis', 'referenceIncomeWeeks', 'referenceIncomeFromSlips', 'referenceIncomeSetAt', 'referenceIncomeSetBy', 'referenceIncomeNote']),
    staffAdd: true,
    staffUpdate: ['name', 'username', 'designation', 'department', 'basicSalary', 'joinDate', 'k40UserId', 'shiftStart', 'shiftEnd', 'phone', 'cnic', 'bankAccount', 'status', 'address', 'notes', 'updatedAt', 'payCycle', 'payType', 'onPayroll', 'paygrade', 'paygradeBasis', 'paygradeFrom', 'paygradeSetAt', 'paygradeSetBy', 'loanMonthlyDeduction', 'advanceBalance', 'advanceClears', 'deactivatedReason', 'deactivatedAt', 'exitDate', 'cutMasterAlias', 'dateOfBirth', 'reportsTo', 'office'],
    staffTx: true,
  },
  // increment_logs: read only here (a salary increment is recorded in the main app; rules: read isOM, write owners).
  'Increment Log': {
    doctype: 'Increment Log',
    collection: 'increment_logs',
    scope: 'own',
    own: null,
    fields: identity(['employeeId', 'employeeName', 'oldSalary', 'newSalary', 'incrementAmount', 'incrementPercent', 'paygrade', 'paygradeSuggestedPercent', 'wasOverridden', 'reason', 'approvedBy', 'approvedAt', 'effectiveFrom', 'type']),
  },
  // loans: js/hrm.js loans page + js/loans-policy.js. Rules: create owner or Mustafa (pending, or owner-active), update owner approve/reject/remove, Mustafa pause/resume/payments.
  Loan: {
    doctype: 'Loan',
    collection: 'loans',
    scope: 'own',
    own: { kind: 'field', field: 'employeeId' },
    fields: identity(['id', 'employeeId', 'employeeName', 'startMonth', 'endMonth', 'reason', 'approvedBy', 'approvedByU', 'approvedAt', 'status', 'paidVia', 'paidOn', 'remainingBalance', 'paymentHistory', 'notes', 'eligibility', 'override', 'requestedBy', 'requestedByName', 'requestedAt', 'createdVia', 'requestNote', 'termsHistory', 'calcInstallment', 'calcMonths', 'gradeAtApproval', 'principal', 'interestAmount', 'totalAmount', 'monthlyDeduction', 'totalMonths', 'basisAmount', 'basisKind', 'policySnapshot', 'rejectedBy', 'rejectedByName', 'rejectedAt', 'rejectReason', 'removedAt', 'removedBy', 'removedByName', 'removeReason', 'removedFromStatus', 'removedEmployeeEffect', 'installmentSetBy', 'installmentSetByName', 'installmentSetAt', 'installmentSuggested', 'completedAt', 'loanType', 'amount', 'installment', 'editedAt', 'editedBy', 'editedByName']),
    staffAdd: true,
    staffUpdate: ['status'],
    staffTx: true,
  },
  // loan_limits/{employeeId}: what one person may borrow (the staff ppolLoanLimits output), written by an owner or manager (on a loan or grade policy save, and filled in when staff open Loans), read by that
  // worker and staff. Shape and rules: hrm-portal/rules/loan-requests-shape.md. The doc id is the employee id, so a worker reads their own with get.
  'Loan Limit': {
    doctype: 'Loan Limit',
    collection: 'loan_limits',
    scope: 'own',
    own: { kind: 'docId', fallbackField: 'employeeId' },
    fields: identity(['employeeId', 'grade', 'ok', 'maxAmount', 'maxMonths', 'cap', 'interestPct', 'basisAmount', 'basisKind', 'updatedAt', 'updatedBy']),
    staffSet: true,
  },
  // loan_requests/{employeeId}: a worker's ONE loan request (the doc id is their employee id). The worker creates and may delete it, never update it; HR approves or rejects. Nothing a worker writes lands in `loans`.
  'Loan Request': {
    doctype: 'Loan Request',
    collection: 'loan_requests',
    scope: 'own',
    own: { kind: 'docId', fallbackField: 'requestedBy' },
    fields: identity(['id', 'employeeId', 'employeeName', 'requestNote', 'reason', 'startMonth', 'endMonth', 'paidVia', 'paidOn', 'notes', 'approvedBy', 'approvedAt', 'override', 'status', 'remainingBalance', 'paymentHistory', 'eligibility', 'requestedBy', 'requestedByName', 'requestedAt', 'createdVia',
      'calcInstallment', 'calcMonths', 'gradeAtApproval', 'principal', 'interestAmount', 'totalAmount', 'monthlyDeduction', 'totalMonths', 'basisAmount', 'basisKind', 'rejectedBy', 'rejectedAt', 'rejectReason']),
    ownIdDoc: {
      keys: ['id', 'requestNote', 'employeeId', 'employeeName', 'startMonth', 'endMonth', 'reason', 'approvedBy', 'approvedAt', 'status', 'paidVia', 'paidOn', 'remainingBalance', 'paymentHistory', 'notes', 'eligibility', 'override', 'requestedBy', 'requestedByName', 'requestedAt', 'createdVia',
        'calcInstallment', 'calcMonths', 'gradeAtApproval', 'principal', 'interestAmount', 'totalAmount', 'monthlyDeduction', 'totalMonths', 'basisAmount', 'basisKind'],
      requestedBy: 'requestedBy',
      initial: { status: 'pending', approvedBy: '', approvedAt: null, override: null, paymentHistory: [], createdVia: 'policy' },
    },
  },
  // employee_exits/{employeeId}: js/hrm-exit.js. Rules: read isOM, create/update afnan/ammar/mustafa.
  'Employee Exit': {
    doctype: 'Employee Exit',
    collection: 'employee_exits',
    scope: 'own',
    own: null,
    fields: identity(['employeeId', 'employeeName', 'employeeUsername', 'type', 'status', 'noticeGivenDate', 'lastWorkingDay', 'reason', 'noticeNote', 'checklist', 'settlement', 'voidReason', 'audit', 'rev', 'createdBy', 'createdByName', 'createdAt', 'updatedAt', 'department', 'designation', 'joinDate', 'by', 'byName']),
    staffSet: true,
    staffTx: true,
  },
  // pay_rates: js/piece-rates.js rate card. Rules: read owner and Mustafa, create owner, update only a void, never delete.
  'Pay Rate': {
    doctype: 'Pay Rate',
    collection: 'pay_rates',
    scope: 'own',
    own: null,
    fields: identity(['operation', 'articleCode', 'unit', 'ratePaisa', 'effectiveFrom', 'createdAt', 'createdBy', 'createdByName', 'note', 'status', 'voidReason', 'voidedBy', 'voidedAt']),
    staffAdd: true,
    staffTx: true,
  },
  // ---- Phase 7: payroll. Stored names (identity); staff screens only. Writes go through stores/payrollWriter.ts behind VITE_PAYROLL_WRITE (config/flags.ts). ----
  // payslips as the payroll screens and the mark-paid transaction see them: every field js/payroll-core.js writes (pcoreComputeSlip's document) plus what approving and paying add.
  // The worker's own payslips are read through `Salary Slip` above (Phase 2); this doctype is staff-only (own: null, so a worker can neither list nor get it).
  'Payslip Record': {
    doctype: 'Payslip Record',
    collection: 'payslips',
    scope: 'own',
    own: null,
    fields: identity(['absentDeduction', 'actualAbsentDays', 'advanceDeduction', 'approvedAt', 'approvedBy', 'approvedByName', 'attendance', 'basicSalary', 'checkedAt', 'checkedBy', 'checkedByName', 'checkedNet', 'createdAt', 'createdBy', 'createdVia', 'creditIds', 'cycle', 'dailyRate', 'deductionDetail', 'department', 'designation',
      'earlyAbsentEquivalent', 'earlyLeaves', 'effectiveAbsentDays', 'employeeId', 'employeeName', 'excusesUnread', 'grossSalary', 'id', 'lateAbsentEquivalent', 'lateDays', 'loanDeduction', 'loanVariable', 'manualAdjustments', 'missingOutAbsentEquivalent', 'missingOuts', 'month', 'monthlyBasic',
      'netPayable', 'notes', 'otherDeductions', 'otherNote', 'overtime', 'overtimeMinutes', 'overtimePay', 'overtimeUnread', 'paidBy', 'paidOn', 'paidVia', 'paidWithoutCheck', 'paidWithoutCheckAt', 'paidWithoutCheckBy', 'paidWithoutCheckByName', 'paidWithoutCheckReason', 'payDay', 'payType', 'paygrade', 'payrollRunId', 'periodEnd', 'periodLabel', 'periodStart', 'pieceAdjustment', 'pieceAliasKey', 'pieceAttention',
      'pieceBasis', 'pieceFlags', 'pieceGross', 'pieceLines', 'piecePassIds', 'pieceUnrated', 'presentDays', 'purchaseIds', 'purchaseRefund', 'purchasingDeduction', 'rev', 'status', 'totalDeductions', 'updatedAt', 'updatedBy', 'workingDays',
      'paidAt', 'appliedLoans', 'appliedAdvances', 'applied', 'handedOverBy', 'paidExternally', 'outside', 'run', 'totalWorkingDays']),
    staffSet: true,
    staffTx: true,
  },
  // payroll_runs: the old batch run header (js/hrm.js _payRunTotals). Read only here: the individual flow has no run document, a run is the payslips that share a payrollRunId.
  'Payroll Run': {
    doctype: 'Payroll Run',
    collection: 'payroll_runs',
    scope: 'own',
    own: null,
    fields: identity(['id', 'month', 'cycle', 'periodStart', 'periodEnd', 'periodLabel', 'payDay', 'status', 'totalEmployees', 'totalGrossSalary', 'totalDeductions', 'totalNetPayable', 'totalAdvanceCleared', 'totalLoanCleared', 'createdAt', 'createdBy', 'createdByName', 'paidAt', 'paidBy', 'notes']),
  },
  // employee_purchases: billed (or credit applied) in the mark-paid transaction by the purchases extension (js/purchases.js PBUY_TX_EXT). Rules: owner/Mustafa billing patch.
  'Employee Purchase': {
    doctype: 'Employee Purchase',
    collection: 'employee_purchases',
    scope: 'own',
    own: null,
    fields: identity(['id', 'employeeId', 'employeeName', 'grade', 'discountPct', 'variantId', 'sku', 'productTitle', 'color', 'size', 'articleName', 'qty', 'unitPrice', 'listTotal', 'discount', 'finalPrice', 'date', 'createdAt', 'enteredBy', 'enteredByName', 'status', 'billedOnPayslip', 'billedAt',
      'erpStockDone', 'stockAtEntry', 'snapshotDay', 'stockWarn', 'note', 'creditOpen', 'creditAmount', 'creditSlipId', 'creditAppliedAt', 'voidReason', 'voidedAt', 'voidedBy', 'voidedByName']),
    staffTx: true,
  },
  // piece_paid/{gpId}: one lock per gate pass paid on a piece payslip (js/payroll-individual.js PIND_PIECE_EXT). Created in the mark-paid transaction, never updated.
  'Piece Paid': {
    doctype: 'Piece Paid',
    collection: 'piece_paid',
    scope: 'own',
    own: null,
    fields: identity(['gpId', 'slipId', 'employeeId', 'qty', 'paidAt', 'by']),
    staffSet: true,
    staffTx: true,
  },
  // gatepasses: read inside the piece mark-paid transaction (the passes a piece payslip paid). Only the fields js/piece-core.js reads.
  'Gate Pass': {
    doctype: 'Gate Pass',
    collection: 'gatepasses',
    scope: 'own',
    own: null,
    fields: identity(['id', 'gpType', 'cutMaster', 'date', 'ts', 'cutQty', 'sizeBreakdown', 'articleCode', 'poId']),
    staffTx: true,
  },
  // pos: read inside the piece mark-paid transaction (a cancelled PO refuses the payment).
  'Purchase Order': {
    doctype: 'Purchase Order',
    collection: 'pos',
    scope: 'own',
    own: null,
    fields: identity(['id', 'poStatus']),
    staffTx: true,
  },
  // activity: the main app's audit row (js/shared.js logActivity). Rules: any signed-in user creates, nobody updates or deletes.
  Activity: {
    doctype: 'Activity',
    collection: 'activity',
    scope: 'own',
    own: null,
    fields: identity(['user', 'u', 'role', 'action', 'detail', 'ts', 'date']),
    staffAdd: true,
  },
}

export function doctypeDef(doctype: string): DoctypeDef {
  const d = REGISTRY[doctype]
  if (!d) throw new Error(`Unknown doctype: ${doctype}`)
  return d
}

/** Stored doc to portal (Frappe-named) object. Unmapped stored fields are dropped on purpose: a screen sees only what is registered. */
export function fromStored<T = Record<string, unknown>>(doctype: string, raw: { id: string } & Record<string, unknown>): T {
  const d = doctypeDef(doctype)
  const out: Record<string, unknown> = { name: raw.id }
  for (const [portal, stored] of Object.entries(d.fields)) if (stored in raw) out[portal] = raw[stored]
  return out as T
}

/** Portal patch to stored patch. Only registered fields; used by writes (after the `writable` check). */
export function toStored(doctype: string, patch: Record<string, unknown>): Record<string, unknown> {
  const d = doctypeDef(doctype)
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) {
    const stored = d.fields[k]
    if (!stored) throw new Error(`${doctype}: field "${k}" is not registered`)
    out[stored] = v
  }
  return out
}

export function storedField(doctype: string, portalField: string): string {
  const s = doctypeDef(doctype).fields[portalField]
  if (!s) throw new Error(`${doctype}: field "${portalField}" is not registered`)
  return s
}

/**
 * A portal-named document (what ScopedStore.list returns) back to the STORED field names, plus `_id` (the doc id). The pure logic
 * modules (leave.ts, requests.ts, kiosk.ts) work on stored names so they stay line-for-line comparable with the main app's code.
 */
export function storedRow<T = Record<string, unknown>>(doctype: string, portal: Record<string, unknown>): T {
  const d = doctypeDef(doctype)
  const out: Record<string, unknown> = { _id: portal.name }
  for (const [p, s] of Object.entries(d.fields)) if (p in portal) out[s] = portal[p]
  return out as T
}
