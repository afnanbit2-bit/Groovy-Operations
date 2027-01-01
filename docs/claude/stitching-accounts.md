# Stitching > Accounts (1 Jan 2027; built on a branch, not live, its rule is a draft)

What the stitching floor earned, what was paid, what is still to pay, and the rates it comes from. Seen by the stitching login, Mustafa and the two owners; the test login looks. The two owners, Mustafa and the test login find the same page under Accounts > Stitching (docs/claude/accounts.md). Nobody else sees a rate or an amount on any screen, paper or export, and the tab is not drawn for them.

- Files: `js/stitch-money.js` (`stm`, all money rules, pure), `js/stitch-book.js` (`stb`, reads and saves), `js/stitch-accounts.js` (`sta`, the tab, the part on the product page), the accounts part of `css/stitching.css`, `stitch-statement` in `js/print-engine.js`, words `sta.*` in `js/ph-i18n.js`.
- Who (`js/stitch-book.js`): `stbSees` = `phCanStitch()` or the test login; `stbPays` = the managers of Production Ops; `stbOwns` = `phIsOwner()`. No list of names.

## Data: the collection `stitch_book`
- `codes`: `{of:{CODE:[{g:<group id> or '', at}]}, open:<id of the opening balance> or '', rev}`. One document says which group an article is in, now (the last one) and before, so an article cannot be in two, also when two people save at once. It also names the one opening balance.
- a group: `{t:'group', name, draft:{ops,by,byName,at}|null, locked:[{ops,codes,at,by,byName}], rev, byName}`. `ops`: paisa for one piece; 0 = "Not used"; absent = no rate yet (`null` for an operation added by name, so its row stays); `labels` = labels after the garment dye; any other key is an operation added by name.
- `{t:'pay', day, paisa, how, note, by, byName, at}` and `{t:'adj', day, paisa (+ or -), note, open?, ...}`. Taken back = one field `back` with who, when and why. Nothing is deleted.
- Nothing of it is on a PO, and no save writes to the activity log, which others can read. The weekly backup (`netlify/functions/ma-backup.js`) has the collection.

## Rules of the money
- Whole paisa times whole pieces: nothing is rounded. What was earned is not stored, it is worked out from `pos/{id}.stitch` (`made`) and the book each time.
- Every stitched piece counts, the damaged ones too (shown beside). A `made` entry that was taken back does not.
- The moment of a lot (`_stmFrom`) is when its first receipt was WRITTEN (`at`), whatever day it is for. A receipt that was taken back is passed over only when nothing of the lot was stitched before that. So a receipt typed in for an earlier day, or taken back later, never changes a rate.
- Which version the lot gets (`stmRateOf`): the newest one, locked until that moment, of the group the article was in at that moment. None: the first one locked later that holds the article, in whatever group it is then, so old work is filled in. A version that has no rate for that lot (labels "Not used", but labels were sewn) is passed over in the same way.
- An article taken out of its group, or moved to one that is not locked: POs from before keep their rate, new ones have no rate yet. The screen (`stmStateOf`) says the same as the sums.
- Only locked versions count; each holds the articles it was locked for. An article put in a group later waits for the next lock; its row says so. No lock while an operation on the screen has no rate and is not "Not used"; it is named.
- No rate yet: counted apart, never as zero, and never a reason to stop anything in Stitching.
- Opening balance on a day: work and payments before that day are in it and are not counted again. One at a time: every entry is judged with `codes.open` read in the same transaction. Payments and corrections from before the day are listed as "Not counted".
- A week is Monday to Sunday in Pakistan time (`ppieceWeekStart`). Came in later for an earlier week: it is in the opening balance, and the page names it with its week (`late`), so a printed statement and the next one can be compared.
- Corrections have their own column on the page, on paper and in Excel, so each column adds up to its figure.
- opening + earned - paid + corrections = closing; the weeks add up to the same balance (`tests/stitch-money.test.js`).
- Deleting a PO takes its earnings out of the balance (not covered; correct it by hand).

## Saves
- One transaction each, judged on the fresh documents. A payment's id is made when its form is opened, one for each tab, so pressing twice saves it once. What was read in the transaction goes to the page, so an entry whose answer was lost is there after the next press. The same id with another amount: it says what is stored and gives the form a new id; the next press is one more entry. Somebody else was quicker with the same group: told who, the typed numbers stay, the saved ones stand beside them, the next press is meant.
- No internet or refused: it says "not saved". The connection broke on the way: it says it is not sure, look first. What was typed stays on the device (`stcType`, by login), also after the page is closed; on a device that keeps nothing, as long as the page is open.
- Amounts are shown only when the book and every new-style PO were answered by the server (`stbRead`, `stbMoney`), with "Read at". Read when Accounts or a payment form is opened, not again within two minutes unless this page knows a newer entry; Refresh always. Not read, or only the device answered: no amount, a reason, "Try again". The PO list of the other pages is not used for money.
- The rates on a product's page read the book only. Refused (its rule is not live): the tab says so, Stitching works as before.

## The rules (drafts, not published)
- `rules-candidates/stitch-entries.edits.json`: the entries of Stitching on a PO (`pos.stitch`) are written by the stitching login and the managers, one at a time, each in the own name, and older ones stay as they are. No other write to a PO is touched. `tests/rules-emulator-stitch-entries.js`; `tests/rules-emulator-poflow.js` gives the same results with and without it.
- `rules-candidates/stitch-book.edits.json`, one edit on the live text, tested by `tests/rules-emulator-stitch-book.js` with the app's own saves. Publish it before the code goes live: docs/claude/rules-publish-protocol.md.
- The second one checks who, the shape, that only an owner names the opening balance, `rev` going up by one, that locked versions are only added to and only by an owner, that payments and corrections are never changed but taken back once. It does not check the rates inside a version.
- Size, compiled, limit 256,000 B, on live 6c7a330b (1 Jan 2027, 252,009): urgent units 252,968; the book 254,385; the entries 252,478; all three 255,812, which fits with 188 B left, so nothing else fits beside them. On the smaller text (rules diet step 3, a draft) all three make 228,274. Measure again before publishing.

## Payroll
Two ways to pay one person for the same work are not linked: if the stitching incharge also gets a payslip with pay type `piecesimple` (lines typed by hand) or a fixed salary for it, no screen warns.

## Tests
`tests/stitch-money.test.js`, `tests/stitch-book.test.js`, `tests/stitch-accounts.test.js` (also who sees money, for every role), `tests/rules-emulator-stitch-book.js`, `tests/rules-emulator-stitch-entries.js`.
