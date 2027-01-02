# Handoff prompt: HRM portal Loans & Advances (approve fix, manager edit, rules change)

You are picking up work in the Groovy Operations repo. Read `CLAUDE.md`, `NOTES.md` and
`docs/claude/rules-publish-protocol.md` first and obey them. Everything below was reported by a
sub agent on 21 Dec 2026; re-verify anything you rely on (fetch live rules fresh, read the files).

## Owner decisions (Ammar, 21 Dec 2026)

- Arfat gets NO Approve and NO Edit on loans or advances.
- Mustafa CAN approve pending loans (reverses the 18 Dec "loans owners-only" decision).
- Mustafa CAN edit loans and advances.
- Mustafa's loan rules should be published; the branch should go to `main`.

## What was done (branch `claude/happy-lewin-dc1568`, local, NOT pushed)

- `b044e69`
  - Bug fix: an owner's "New Advance Request" (approved on the spot) failed every time, because
    `hrm-portal/src/stores/advances.ts` `create()` did a transaction read after a write. It now reads first.
  - `hrm-portal/src/data/fakeAdapter.ts`: the test adapter now throws on a read after a staged write, like the SDK.
  - Edit button for owners and Mustafa on advances (`AdvancesStaff.vue`) and loans (`Loans.vue`),
    with `edit()` / `editKind` in `stores/advances.ts` and `stores/loans.ts`, logic in
    `logic/advances.ts` and new `logic/loanEdit.ts`. New stored fields `editedAt`, `editedBy`, `editedByName`.
  - Tests: `hrm-portal/tests/loansAdvancesEdit.test.ts`.
- `c77c387`
  - Mustafa sees and can use Approve on pending loans (`stores/loans.ts` `approve()`, `Loans.vue`).
  - Still owners only: Reject, Remove, the not-eligible override, approving on the spot without a request.
- On `origin/main`: only two `NOTES.md` commits (`9caf0d4` lock taken, `9b6d08c` lock released + refused publish noted). No code.

### What is editable

| Record | Editable | Locked |
|---|---|---|
| Advance, pending | amount, repayment plan, reason, notes | nothing |
| Advance, approved and still owing | plan for coming pay periods, reason, notes | amount |
| Loan, pending | amount, months, reason, note (still needs approval) | status, requester, employee |
| Loan, active or paused | reason, notes | all figures, payment history |
| Rejected / completed / removed | nothing (no Edit button) | everything |

No edit writes an employee record or touches a paid payslip.

## What needs to change in the Firestore rules

Nothing is published. Live ruleset md5 at the time: `9c24dd5c6b95a706da7cd5ac7b405ef3` (equal to the ledger's last row then).

Needs NO rule change (already allowed on live): every advance edit, owner loan edits, owner loan approve, Mustafa approving an advance.

Needs a rule change: Mustafa approving a loan, and Mustafa editing a loan. Both are denied on live today.

The change is to the END of `lnMustafaUpdateOk()` in the LIVE text (never the repo file). Replace:

```
|| (d.status == 'active' && n.status == 'completed' && k.hasOnly(['remainingBalance','paymentHistory','status','completedAt'])
&& n.remainingBalance == 0 && n.completedAt is int));
}
```

with:

```
|| (d.status == 'active' && n.status == 'completed' && k.hasOnly(['remainingBalance','paymentHistory','status','completedAt'])
&& n.remainingBalance == 0 && n.completedAt is int)
|| (d.status == 'pending' && n.status == 'active' && lnCalcCore(n) && n.approvedAt is int && n.approvedByU == pbuyUser()
&& n.get('requestedBy', null) == d.get('requestedBy', null) && n.get('override', null) == null)
|| (n.get('editedBy', '') == pbuyUser() && d.status == n.status
&& ((d.status in ['pending','active','paused'] && k.hasOnly(['reason','notes','requestNote','editedAt','editedBy','editedByName']))
|| (d.status == 'pending' && lnCalcCore(n) && k.hasOnly(['reason','requestNote','eligibility','calcInstallment','calcMonths','gradeAtApproval','principal','interestAmount','totalAmount','monthlyDeduction','totalMonths','basisAmount','basisKind','remainingBalance','editedAt','editedBy','editedByName'])))));
}
```

- Second alternative = Mustafa approves a pending loan (figures pass `lnCalcCore`, stamped with his login, same requester, no override).
- Third alternative = Mustafa edits a loan (text fields on pending/active/paused; figures only while pending).
- His own loan stays refused by the existing employees rule (`empSelfOk`). Arfat stays denied.
- The same text, with notes, is in `hrm-portal/rules/loans_manager_edit.rules.txt`.

### The blocker: compiled size

- Publish attempt 21 Dec 14:26Z with this change (candidate md5 `707c67398bfd10891b2da43505744102`, 144,452 B source, +719 B)
  was REFUSED at release: compiled 256,960 B, cap 256,000 B, so 960 B over.
- So about 1 KB compiled must be saved first. Options, owner's choice (not yet decided):
  1. Compact the loan rules themselves with no behaviour change (recommended; unknown whether it saves enough).
  2. Publish a smaller rule: approve + text-only edit, dropping the pending-figures edit (the long key list).
  3. Trim an unrelated rule that Ammar or Afnan names.
- A failed release attempt does not change live, but each try is a real attempt; the dry run does not catch the cap.
- Candidate, rollback copy, deploy log and test script: `/Users/ammarshah/rules-deploy-21dec/loans-mustafa/`.
- An unreleased ruleset `d7f302db-5858-49d2-b703-404c1d4a0685` was left behind by the attempt (not live).

### Rule tests already run (Rules API `:test` endpoint, live + candidate)

- Allowed: Mustafa approves a pending loan; his edits per the table; pause, resume, payroll payments as before.
- Denied: Arfat; Mustafa with an override; bad figures; stamped as someone else; reject; remove;
  creating an active loan directly; writing `loanBalance` on his own employee record; active loan figures; completed loans.
- One known consequence: Mustafa can edit and approve in a single write (follows from the approve rule).

## Remaining steps, in order

1. Get the owner's choice on how to fit under the cap; build the candidate on freshly fetched LIVE text.
2. Follow the publish protocol end to end (md5 vs ledger, soft lock, rollback copy, CLI publish, re-fetch, ledger row, repo `firestore.rules`, `NOTES.md`).
3. Only after the rules are live: merge `origin/main` into the branch, check `CACHE_VERSION` on both sides
   (no main-app file changed on the branch so far), rerun portal tests + build and the node suites, push to `main`. No PR.
4. Tell the owner; the Netlify deploy list is his to read.

## Not verified

- The original "manager approve not working" was never observed in production; no defect was found for a manager
  approving a pending advance. If it still fails after deploy, get the exact on-screen message.
- `npm run build` and the node suites were not re-run after `c77c387` (portal vitest 4,014 passed, `vue-tsc` clean).
- The Edit dialogs were not checked in a browser.
- On this Mac vitest needs `NODE_OPTIONS=--no-experimental-webstorage`.
