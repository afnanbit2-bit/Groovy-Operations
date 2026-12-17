/* The employee fields that move to employee_private/{employeeId}. One list, used by split-employee-private.js and quoted
   in docs/auth/split-design.md. Each group names where the field is written / read (file:line, read on 17 Dec 2026).

   salary and pay
     basicSalary            written js/hrm.js:903 (employee form), :1110 (increment); read in 11 files (see split-design.md)
     purchasingDeduction    js/hrm.js:3818 and 23 other lines; js/payroll-core.js:464..926; js/payslip-screen.js:322,634,641
     referenceIncome, referenceIncomeBasis, referenceIncomeWeeks, referenceIncomeFromSlips, referenceIncomeSetAt,
     referenceIncomeSetBy, referenceIncomeNote   piece-pay reference figure, owner-only keys: firestore.rules:810-812,
                            written js/piece-rates.js:714-715, read js/piece-rates.js:519-521,593
   identity and bank
     cnic                   js/hrm.js:680 (profile), :841 (form), :909 (save); netlify/lib/signup-core.js:155 (server, sign-up match)
     bankAccount            js/hrm.js:682, :842, :910; js/hrm-cleanup.js:167
   loans and advances (the running figures on the employee record)
     advanceBalance         written js/hrm.js:3407, :4599, :4638, :4759; read in 7 files
     loanBalance            written js/hrm.js:4967; js/loans-policy.js:294; read in 7 files
     loanMonthlyDeduction   written js/hrm.js:4967, :5005, :5020, :5092; js/loans-policy.js:294, :443; js/payroll-core.js:573..781
   NOT moved (decision, see split-design.md): phone, address, paygrade* (shown to the person and mirrored to staff_directory,
   firestore.rules:983), payType / payCycle / onPayroll, advanceClears (history list, no amount of pay), name, department. */
'use strict';
const PRIVATE_FIELDS = [
  'basicSalary', 'purchasingDeduction',
  'referenceIncome', 'referenceIncomeBasis', 'referenceIncomeWeeks', 'referenceIncomeFromSlips', 'referenceIncomeSetAt', 'referenceIncomeSetBy', 'referenceIncomeNote',
  'cnic', 'bankAccount',
  'advanceBalance', 'loanBalance', 'loanMonthlyDeduction'
];
module.exports = { PRIVATE_FIELDS };
