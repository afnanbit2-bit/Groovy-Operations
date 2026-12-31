# tools/rules/drafts: rules publish requests that are NOT asked for yet

DRAFT. Nothing in this folder is published and nothing reads it. A request starts a publish run only when its file is added under
`rules-publish-requests/` on `main`, so a draft must never be placed there before an owner says so.

| file | database | what |
|---|---|---|
| `20261231-1500utc-afnan-roles-beside-names.json` | default | roles beside names, step 3: every address check also accepts a role code |
| `20261231-1501utc-afnan-roles-beside-names-hrmdb.json` | `hrm-db` | the same for the HRM database |

For the session that publishes (the owner's session), after an owner says yes:
1. Read `docs/claude/rules-publish-protocol.md`, then the section "Roles beside names" in `docs/claude/rules-and-credentials.md`.
2. Review the edits. They only add: every address list stays as it is, and no match block is added or removed.
3. Copy the file to `rules-publish-requests/` under a NEW id (date and time of that day), one file and one push at a time. The anchors were
   taken from the readable text of live `98f43525...` (default) and from live `8ffd81cf...` (`hrm-db`). If live has moved and an anchor no
   longer matches, the run stops with `CONFLICT` and changes nothing: make the edits again on the new text.
4. **These rules must be live BEFORE the app code of step 3 is merged** (additive rules first, `docs/claude/rules-publish-protocol.md`, "Order").
5. Delete the draft from this folder once its request is on `main`.

Previewing a draft on a computer: live is shortened, so the preview needs the readable copy. `propose.js` does not pass it; call `publish.js`
with `PHASE=preview` and `READABLE_DIR` = a folder holding `live/READABLE-<live md5>.rules` of branch `rules-live-log`, as the workflow does.
