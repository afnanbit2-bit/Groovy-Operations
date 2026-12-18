# Proposed Firestore rules for `employee_private` (NOT applied)

Status: proposal only. `firestore.rules` was not edited by this work (another agent has it open, and a rules change needs
Afnan's review and a Console republish). Tested against the emulator with
`tests/rules-emulator-employee-private.js`, which splices exactly the block between the two markers below into the current
`firestore.rules` and runs 40-odd cases (instructions at the top of that file).

Two steps, in this order, because the second one would break the app if it came first.

## Step 1: add the collection (publish BEFORE the client dual-read/dual-write deploy)

Insert after the `match /employees/{doc} { ... }` block (just above `// ── Payroll ──`). It uses helpers that already exist in
the file: `signedIn`, `isFulfil`, `isOM`, `isOwner`, `isQaRead`, `empMe`, `empIsMine`, `pieceOwnerKeys`.

<!-- BEGIN employee_private rules -->
```
    // ── employee_private/{employeeId}: salary, CNIC, bank and loan figures, split out of `employees` ──
    // (docs/auth/split-design.md, tools/migrations/split-employee-private.js). Doc id = the employee doc id.
    //   read    owners and managers (isOM), and the person's OWN record: the empId claim equals the doc id (sign-up
    //           accounts), or that employee record's username is the caller's (the seven older logins). Fulfilment
    //           (Umair) stays refused. QA is NOT given isQaRead here: the harness reads employees today, but nothing
    //           needs it to read pay and bank figures. Decision for Ammar; add `isQaRead() ||` to give it back.
    //   write   owners, and managers for everyone EXCEPT themselves (same shape as empSelfOk on `employees`: Mustafa and
    //           Arfat cannot edit their own pay, bank, CNIC or balances). The referenceIncome* keys stay owner-only
    //           (the same pieceOwnerKeys the employees rule uses). Shape is fixed: private keys + migration/audit keys.
    //   delete  owners only.
    // The own check on a WRITE uses getAfter/existsAfter so a brand-new employee and its private doc can be created in
    // one batch (a plain get() sees the state BEFORE the batch and would refuse).
    function privKeys() {
      return ['basicSalary','purchasingDeduction','referenceIncome','referenceIncomeBasis','referenceIncomeWeeks',
        'referenceIncomeFromSlips','referenceIncomeSetAt','referenceIncomeSetBy','referenceIncomeNote',
        'cnic','bankAccount','advanceBalance','loanBalance','loanMonthlyDeduction'];
    }
    function privShapeOk(d) { return d.keys().hasOnly(privKeys().concat(['migration','updatedAt','updatedBy'])); }
    function privMine(id) {
      return signedIn() && !isFulfil()
        && ( request.auth.token.get('empId', '') == id
             || ( exists(/databases/$(database)/documents/employees/$(id))
                  && empIsMine(get(/databases/$(database)/documents/employees/$(id)).data) ) );
    }
    function privMineAfter(id) {
      return signedIn()
        && ( request.auth.token.get('empId', '') == id
             || ( existsAfter(/databases/$(database)/documents/employees/$(id))
                  && empIsMine(getAfter(/databases/$(database)/documents/employees/$(id)).data) ) );
    }
    match /employee_private/{id} {
      allow read:   if isOM() || privMine(id);
      allow create: if isOM() && privShapeOk(request.resource.data)
        && (isOwner() || (!privMineAfter(id) && !request.resource.data.keys().hasAny(pieceOwnerKeys())));
      allow update: if isOM() && privShapeOk(request.resource.data)
        && (isOwner() || (!privMineAfter(id) && !request.resource.data.diff(resource.data).affectedKeys().hasAny(pieceOwnerKeys())));
      allow delete: if isOwner();
    }
```
<!-- END employee_private rules -->

Nothing else changes in step 1. `employees` still accepts the private keys, so the old app keeps working untouched.

## Step 2: close the old fields (publish only AFTER remove-old, and after the client no longer writes them to `employees`)

Replace the `create` and `update` lines of `match /employees/{doc}`:

```diff
     match /employees/{doc} {
       allow read:   if isQaRead() || isOM() || empReadOwn(doc);
       allow create: if isOM()
-        && (isOwner() || (!request.resource.data.keys().hasAny(pieceOwnerKeys()) && !empIsMine(request.resource.data)));
+        && !request.resource.data.keys().hasAny(privKeys())
+        && (isOwner() || !empIsMine(request.resource.data));
       allow update: if isOM()
-        && (isOwner() || !request.resource.data.diff(resource.data).affectedKeys().hasAny(pieceOwnerKeys()))
+        && !request.resource.data.diff(resource.data).affectedKeys().hasAny(privKeys())
         && empSelfOk();
       allow delete: if isOwner();
     }
```

Effect: nobody (not even an owner) can write a private key into `employees` again, so a stale browser tab or an old
cached app cannot quietly re-create the leak. `pieceOwnerKeys()` on `employees` is no longer needed because those keys are
part of `privKeys()`. `empSelfKeys()` can drop the five private entries it lists (`basicSalary`, `bankAccount`, `cnic`,
`advanceBalance`, `loanBalance`, `loanMonthlyDeduction`, `purchasingDeduction`); leaving them is harmless.

Order matters: step 2 BEFORE the client stops writing the old fields makes every payslip payment, advance and loan write
fail with "Missing or insufficient permissions".

## Other places that must change with the rules

- `tests/hrm-fake-db.js` `hrmAllow`: add an `employee_private` row (owners and managers) when the client PR lands.
- `tools/qa-snapshot-lib.js` (masking list near line 177): decide whether `employee_private` is in the QA snapshot; if yes it must be masked like `employees`.
- `tests/invariants.test.js` already checks that every collection a `js/*.js` file queries has a `match` block; it will fail until step 1 is in `firestore.rules`, which is the intended reminder.
- Console republish: the rules file is not live until it is published from the Console (CLAUDE.md, "Firestore rules").
