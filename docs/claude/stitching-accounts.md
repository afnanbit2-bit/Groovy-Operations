# Stitching > Accounts (1 Jan 2027; built on a branch, not live, its rule is a draft)

What the stitching floor earned, what was paid, what is still to pay, and the rates it comes from. Seen by the stitching login, Mustafa and the two owners; the test login looks. Nobody else sees a rate or an amount on any screen, paper or export, and the tab is not drawn for them.

- Files: `js/stitch-money.js` (`stm`, all money rules, pure), `js/stitch-book.js` (`stb`, reads and saves), `js/stitch-accounts.js` (`sta`, the tab, the part on the product page), the accounts part of `css/stitching.css`, `stitch-statement` in `js/print-engine.js`, words `sta.*` in `js/ph-i18n.js`.
- Who (`js/stitch-book.js`): `stbSees` = `phCanStitch()` or the test login; `stbPays` = the managers of Production Ops; `stbOwns` = `phIsOwner()`. No list of names.

## Data: the collection `stitch_book`
- `codes`: `{of:{CODE:<group id>}, rev}`. One document says which group an article is in, so an article cannot be in two, also when two people save at once.
- a group: `{t:'group', name, draft:{ops,by,byName,at}|null, locked:[{ops,codes,at,by,byName}], rev, byName}`. `ops`: paisa for one piece; 0 = "Not used"; absent = no rate yet; `labels` = labels after the garment dye; any other key is an operation added by name.
- `{t:'pay', day, paisa, how, note, by, byName, at}` and `{t:'adj', day, paisa (+ or -), note, open?, ...}`. Taken back = one field `back` with who, when and why. Nothing is deleted.
- Nothing of it is on a PO, and no save writes to the activity log, which others can read. The weekly backup (`netlify/functions/ma-backup.js`) has the collection.

## Rules of the money
- Whole paisa times whole pieces: nothing is rounded. What was earned is not stored, it is worked out from `pos/{id}.stitch` (`made`) and the book each time.
- Every stitched piece counts, the damaged ones too (shown beside). A `made` entry that was taken back does not.
- Which version a lot of a PO gets (`stmRateOf`): the newest one that held the article when the lot was first received. None then: the first one locked later, so old work is filled in. A later change never moves an older PO. A version that has no rate for that lot (labels "Not used", but labels were sewn) is passed over for the first later one that has.
- Only locked versions count; each holds the articles it was locked for. An article put in a group later waits for the next lock.
- No rate yet: counted apart, never as zero, and never a reason to stop anything in Stitching.
- Opening balance on a day: work and payments before that day are in it and are not counted again. One at a time.
- A week is Monday to Sunday in Pakistan time (`ppieceWeekStart`). Came in later for an earlier week: it is in the opening balance, and the page names it with its week (`late`), so a printed statement and the next one can be compared.
- opening + earned - paid + corrections = closing; the weeks add up to the same balance (`tests/stitch-money.test.js`).
- Deleting a PO takes its earnings out of the balance (not covered; correct it by hand).

## Saves
- One transaction each, judged on the fresh documents. A payment's id is made when its form is opened, so pressing twice or a lost answer saves it once. Somebody else was quicker with the same group: told who, the typed numbers stay, the saved ones stand beside them, the next press is meant.
- No internet or refused: it says "not saved"; what was typed stays on the device (`stcType`, by login), also after the page is closed.
- The book is read once, when somebody allowed opens Accounts or the rates of a product; Refresh reads it again. Refused (its rule is not live): the tab says so, Stitching works as before.

## The rule (draft, not published)
- `rules-candidates/stitch-book.edits.json`, one edit on the live text, tested by `tests/rules-emulator-stitch-book.js` with the app's own saves. Publish it before the code goes live: docs/claude/rules-publish-protocol.md.
- It checks who, the shape, `rev` going up by one, that locked versions are only added to and only by an owner, that payments and corrections are never changed but taken back once. It does not check the rates inside a version.
- Size, compiled, limit 256,000 B: live 252,009; with this 254,219. Together with the draft of the fabric suppliers 257,266: too large until the smaller text (rules diet step 3) is live; on that one this makes 226,807.

## Payroll
Two ways to pay one person for the same work are not linked: if the stitching incharge also gets a payslip with pay type `piecesimple` (lines typed by hand) or a fixed salary for it, no screen warns.

## Tests
`tests/stitch-money.test.js`, `tests/stitch-book.test.js`, `tests/stitch-accounts.test.js` (also who sees money, for every role), `tests/rules-emulator-stitch-book.js`.
