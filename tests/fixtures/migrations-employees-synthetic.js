/* Synthetic employee fixture for the tools/migrations tests. NOT a test. Every name, number and id is INVENTED by a
   seeded generator: no real person, CNIC, phone, salary or bank account is in here, and none was copied from the live
   project. It only copies the SHAPE seen on 17 Dec 2026: 596 `employees` docs = 39 active people + 557 inactive
   duplicates of them (about 14 to 15 extra copies each), duplicates carrying the same username / CNIC / machine id with
   spelling, spacing and number-format drift.

   makeBase()      -> { seed, activeIds, dupIdsByPerson, people }   596 employee docs + a little history
   addEdgeCases(s) -> adds named ambiguous cases to a base seed; returns their ids
   SENTINELS       -> invented sensitive values the report tests grep for (they must never appear in any report) */
'use strict';
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const A = ['Ba', 'Ke', 'Zu', 'Mi', 'Ra', 'To', 'Na', 'Vi', 'Lo', 'Sa', 'Qu', 'He', 'Ju', 'Wo'];
const B = ['rin', 'dal', 'mek', 'tos', 'vane', 'lor', 'pith', 'zan', 'quel', 'moth'];
const DEPTS = ['Stitching', 'Cutting', 'Quality Check', 'Fulfilment', 'Printing', 'Store Room'];
const DESIGS = ['Operator', 'Incharge', 'Packer', 'Loader', 'Assistant'];
const SENTINELS = { salaryBase: 7770000, bankPrefix: 'FAKEBANK', cnicPrefix: '9' };

function makeBase() {
  const r = rng(20261217);
  const alnum = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const used = new Set();
  const newId = () => { let id; do { id = ''; for (let i = 0; i < 20; i++) id += alnum[Math.floor(r() * alnum.length)]; } while (used.has(id)); used.add(id); return id; };
  const seed = {}, activeIds = [], dupIdsByPerson = {}, people = [];
  const N = 39, DUPS = 557;
  for (let p = 0; p < N; p++) {
    const first = A[p % A.length] + B[Math.floor(p / A.length) % B.length];
    const last = A[(p * 3 + 1) % A.length] + B[(p * 7 + 2) % B.length];
    const name = first[0].toUpperCase() + first.slice(1) + ' ' + last[0].toUpperCase() + last.slice(1);
    const username = (first + p).toLowerCase();
    const cnic = SENTINELS.cnicPrefix + String(100000000000 + p * 7919).slice(0, 12);
    const phone = '0399' + String(1000000 + p * 131).slice(0, 7);
    const k40 = String(500 + p);
    const person = { p, name, username, cnic, phone, k40, dept: DEPTS[p % DEPTS.length], desig: DESIGNS(p) };
    people.push(person);
    const id = newId();
    activeIds.push(id);
    seed['employees/' + id] = {
      name, username, designation: person.desig, department: person.dept, status: 'active', joinDate: '2024-0' + (1 + (p % 9)) + '-15',
      k40UserId: k40, cnic, phone, bankAccount: SENTINELS.bankPrefix + String(p).padStart(6, '0'), basicSalary: SENTINELS.salaryBase + p,
      paygrade: 'P' + (1 + (p % 4)), updatedAt: 1760000000000 + p * 1000, createdAt: 1700000000000, advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0
    };
    dupIdsByPerson[id] = [];
    seed['payslips/ps-' + id + '-1'] = { employeeId: id, month: '2026-10', status: 'paid', net: 1000 + p };
    if (p % 5 === 0) seed['loans/ln-' + id] = { employeeId: id, amount: 5000, status: 'active' };
  }
  // 557 inactive duplicates, spread: 14 each, +1 for the first 11 people
  for (let p = 0; p < N; p++) {
    const person = people[p], count = 14 + (p < DUPS - 14 * N ? 1 : 0);
    for (let d = 0; d < count; d++) {
      const id = newId();
      const e = { name: person.name, username: person.username, designation: person.desig, department: person.dept, status: 'inactive', createdAt: 1690000000000 + d * 1000,
        bankAccount: d % 3 === 0 ? '' : SENTINELS.bankPrefix + String(p).padStart(6, '0'), basicSalary: SENTINELS.salaryBase + p - 1, deactivatedReason: 'duplicate cleanup' };
      if (d % 4 === 0) e.name = '  ' + person.name.toUpperCase().replace(' ', '   ') + '.';   // spacing, case and punctuation drift
      if (d % 9 === 0) { e.username = ''; e.cnic = person.cnic.slice(0, 5) + '-' + person.cnic.slice(5, 12) + '-' + person.cnic.slice(12); } // linked by CNIC (dashed form)
      if (d % 3 === 0) e.k40UserId = ' ' + person.k40 + ' ';
      if (d % 5 === 0) e.phone = '+92 399 ' + person.phone.slice(4);
      if (d % 6 === 0) e.joinDate = '2023-12-01';
      seed['employees/' + id] = e;
      dupIdsByPerson[activeIds[p]].push(id);
      if (d === 2 && p % 7 === 0) seed['payslips/ps-' + id + '-old'] = { employeeId: id, month: '2025-12', status: 'paid', net: 900 + p };
    }
  }
  return { seed, activeIds, dupIdsByPerson, people };
}
function DESIGNS(p) { return DESIGS[p % DESIGS.length]; }

// Named edge cases, all invented. Returns the ids so a test can assert each one.
function addEdgeCases(seed) {
  const ids = {};
  const put = (k, d) => { ids[k] = 'edge-' + k; seed['employees/edge-' + k] = d; };
  // 1. two ACTIVE records with the same name and username: never merged automatically
  put('twoActiveA', { name: 'Tavik Orrin', username: 'tavik', status: 'active', department: 'Cutting', designation: 'Loader', k40UserId: '901', cnic: '9000000000011', basicSalary: 7771111 });
  put('twoActiveB', { name: 'Tavik Orrin', username: 'tavik', status: 'active', department: 'Cutting', designation: 'Loader', k40UserId: '', basicSalary: 7771112 });
  put('twoActiveOld', { name: 'Tavik Orrin', username: 'tavik', status: 'inactive', department: 'Cutting' });
  // 2. same name, different machine ids and CNICs, both inactive: two different people
  put('sameNameA', { name: 'Hesk Dulrin', username: '', status: 'inactive', k40UserId: '911', cnic: '9000000000022', department: 'Stitching' });
  put('sameNameB', { name: 'Hesk Dulrin', username: '', status: 'inactive', k40UserId: '912', cnic: '9000000000033', department: 'Stitching' });
  // 3. name-only duplicate (medium confidence): inactive copy of an active person, no shared key but the name
  put('nameOnlyKeep', { name: 'Pell Marek', username: 'pellm', status: 'active', k40UserId: '921', cnic: '9000000000044' });
  put('nameOnlyDup', { name: 'pell  marek', username: 'other-login', status: 'inactive' });
  // 4. phone-only: two people sharing a household phone
  put('phoneA', { name: 'Yora Quill', username: 'yora', status: 'active', phone: '03991234567' });
  put('phoneB', { name: 'Neb Fyrn', username: 'nebf', status: 'active', phone: '+92 399 1234567' });
  // 5. no active record: pick by history, then recency
  put('noActiveOld', { name: 'Ossa Rell', username: 'ossa', status: 'inactive', updatedAt: 1000 });
  put('noActiveBusy', { name: 'Ossa Rell', username: 'ossa', status: 'inactive', updatedAt: 500 });
  seed['payslips/ps-ossa-1'] = { employeeId: 'edge-noActiveBusy', month: '2025-01', status: 'paid' };
  seed['payslips/ps-ossa-2'] = { employeeId: 'edge-noActiveBusy', month: '2025-02', status: 'paid' };
  seed['payslips/ps-ossa-3'] = { employeeId: 'edge-noActiveBusy', month: '2025-03', status: 'paid' };
  // 6. history keyed by doc id (cannot be repointed by field): attendance_corrections and employee_exits of an archived dup
  seed['attendance_corrections/edge-noActiveOld_2026-01-02'] = { employeeId: 'edge-noActiveOld', date: '2026-01-02' };
  seed['employee_exits/edge-noActiveOld'] = { employeeId: 'edge-noActiveOld', status: 'draft' };
  return ids;
}
module.exports = { makeBase, addEdgeCases, SENTINELS };
