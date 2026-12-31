# Roles, not names

Access belongs to a **role** a person holds, not to a username. Three separate things: the **person** (the employee record and its id), the
**login** (one Firebase account of one person) and the **role** (a duty, held from a date, until a date or until removed, given by someone for a
reason). Code asks "does this login hold role X" and never names anybody.

Status (step 2): the table, the records, the log and the grant function exist and are **switched off**. Nothing reads the codes yet; the old name
lists still decide everything. There is no screen for granting.

## The table: `js/roles-core.js`

The one source. id (long, stored in records), code (three letters, in the token), label, kind, who may grant it, and `grantable`. Read it there; it is
not copied here so it cannot drift. In short:

- An **Owner** (`own`) grants any role. The **Operations Manager** (`opm`) grants floor and department roles, HR Approver and the labels; never
  Owner, Operations Manager, Payroll, Accounts, content or design roles, Partner roles or the extra powers. The **QC Manager** (`qcm`) grants QC
  Checker and Packing Team.
- Nobody grants to themselves, or ends their own role, except an Owner. Only another Owner ends an Owner, and the last one stays.
- Payroll Preparer and Payroll Checker are never one person. No override.
- `kind`: `seat`, `flag` (one extra power, `x..`), `partner` (an outside login), `label`.
- **A label opens nothing and needs no login.** Bundling Worker (`bnd`) and Facilities Staff (`fac`) only say what somebody does. A label is never in a
  token, is false in every access check (`rolHas`, `rolCodes` drops it) and gives no say in the grant tool. Never put one in a check: `rolIsLabel(code)`.
- `grantable:false`: the rules still fence these logins by address. A code on another login would not carry that fence, so the tool refuses them until
  their own step.

Copies are generated: `netlify/lib/hrm-roles.mjs` (ES modules and the edge gate) and `hrm-portal/src/auth/rolesTable.ts` (the portal). After any change:
`cd hrm-portal && npm run gen:roles`, commit the result. CommonJS functions `require('../../js/roles-core.js')`, as `netlify/lib/ma-server.js` does with
`ma-core.js`. `design/policy/policy.js` keeps its own short list for loan approval (it reads the live user document, not the token);
`tests/roles-copies.test.js` ties its names to the codes.

## In the token

Claim `r`: an array of codes, beside the older `role`, `empId`, `k40`. The `role` claim keeps its old meaning. Firebase replaces the whole claim set on a
write, so a login that exists gets its roles only through `mergeRoleClaims` (`netlify/lib/roles-server-core.js`), which keeps every other key.
`tests/roles-server.test.js` fails if any code writes claims another way (a brand-new sign-up login uses `buildClaims`).

Budget: 900 bytes for all claims (Firebase refuses 1000). All codes at once (labels never go in), with the longest sign-up role, a 20-character employee id and a 6-digit
machine id, stay under 250.

**A change reaches the person when their token refreshes: up to about an hour, or at the next sign-in.** Sessions are not revoked. The grant tool itself
does not wait: it reads the caller's roles from the records.

Act-as: the session is the target's login, so it carries the target's roles, never the Owner's. The grant tool refuses it. The look-only test login is
refused too, as caller and as holder.

## Records (Firestore, default database)

`role_assignments/{id}`: `role, code, employeeId, uid, from, to, givenBy, givenByEmployeeId, reason, closing, endedAt, endedBy, endReason`. Never deleted.
`uid` is null for a label. `to` is null without an end date; a cover holds its future end date; ending a role sets it. `closing` marks a removal under way (already not held).
`role_log/{id}`: append-only, `<assignment>-grant` and `<assignment>-end` (`grant`, `removal`, `expiry`). Refusals are not logged.

Written only by the functions. `firestore.rules` names neither, so every client is refused (default deny). Do not add a match block without a decision.

## The functions

`netlify/functions/role-grant.js`, POST `{action, idToken, ...}`:

| action | fields | who |
|---|---|---|
| `list` | | anyone who may grant something; sees the roles they may grant (an Owner: all) |
| `grant` | `role` (id or code), `employeeId`, `reason`, optional `username` or `uid`, optional `to` (epoch ms) | per the table |
| `remove` | `id`, `reason` | per the table |
| `resync` | optional `uid` | Owner |

- A label is recorded on the employee alone: only `employeeId` is read, `uid` stays null, no claims are touched. Everyone else needs a login.
- The login must be the employee's: `user_accounts/{uid}.employeeId`, or for a built-in login the employee record's `username`. Disabled, missing and
  outside logins are refused.
- An end date must be in the future, at most 14 days ahead unless an Owner grants it. An Owner role has none.
- **First use.** While no Owner is recorded, the built-in owner logins count as Owner. The first Owner to record is oneself; from then on only recorded
  Owners count, so record the second Owner straight away. If every recorded Owner has lost their login, end those records by hand in the Firestore
  console (set `endedAt` to a number): the built-in owner logins count again.
- **Order of writes.** Grant: record and log, then the claims. Removal: the record is marked `closing`, the claims lose the code, then the record is
  ended and logged. Expiry: claims, then the record. A failure in between leaves less access than recorded, never more. Claims are always recomputed from
  the records and looked at again after a write, so two grants at once keep both codes.
- A 502 with `recorded:true` means the second half is still to come: `role-expiry` repairs it within 15 minutes, or `resync` does it now.

`netlify/functions/role-expiry.js` runs every 15 minutes (`netlify.toml`): ends what is past its end date, finishes half removals, makes claims equal to
records. So a cover ends at most 15 minutes plus one token refresh after its date.

**Switch: `ROLES_ENABLED`** (Netlify environment). On only when `1` or `true`; then redeploy. Unset: `role-grant` answers 503 and `role-expiry` does nothing.
Switching off later also stops expiry: codes already in tokens stay.

## First reader of the table: the `loan.approve` command

`netlify/functions/cmd-loan-approve.js` no longer reads `staff_roles` (that collection never existed live and must not be created). It calls `liveRolesOf` in `netlify/lib/roles-server.js` on EVERY request: the open `role_assignments` of the caller's uid that are active now (`isActive`: started, not ended, not closing, not past `to`), refused outright when the login is disabled, missing or not `active` in `user_accounts`. Never the token claim, never a cache. `design/policy/policy.js` `fromAssignments` maps codes to its own names (`CODE_TO_ROLE`: own=owner, hra=hr_approver, mgr=manager, str=store, qcm and qcc=qc); Operations Manager has no name there and never implies loan approval, which stays Owner and HR Approver only. The own-loan block compares the borrower's employee id with the employee ids on the caller's assignments (the `editedBy` block still compares the login name, as old loans store a name). The command stays OFF (`CMD_LOAN_APPROVE`).

## How to retire an old name list

1. The check reads "role OR old list" and the comparison shows the same result for every login.
2. Every person on the list holds the role that replaces it (`list`), and has signed in or waited an hour since.
3. In ONE change: delete the list, its half of the check, the tests that pin it, and its entry in the name guard's allow-list. Rules that tighten go out
   after the code.
4. Watch it for a week. The way back is to revert that change; the roles stay as they are.

Tests: `roles-core`, `roles-server`, `roles-copies` (`node tests/run.js roles`), `hrm-portal/tests/roles.parity.test.ts`.
