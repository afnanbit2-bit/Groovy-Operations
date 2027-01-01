# Accounts: the one menu entry

`js/accounts.js` (prefix `acn`), `css/accounts.css`, `tests/accounts.test.js`. One entry "Accounts" on the sidebar and under More; a bar of parts (`#acn-bar`, beside `#main-content`) over the pages of four modules, and one page of its own, Overview.

## What belongs where, and who sees it

| Part | Pages | Who (asked of the module) |
|---|---|---|
| Overview | `accounts` (All accounts), `ma-overview` (Today) | Afnan, Ammar (`maCanSee`) |
| Money | `ma-money` with `ma-holder`, `ma-in`, `ma-out` | Afnan, Ammar |
| Vendors | `vendor-accounts` | Afnan, Ammar, Mustafa (`vnaCanSee`) |
| Stitching | `stitch-accounts`: Stitching > Accounts, the same screen (docs/claude/stitching-accounts.md) | Afnan, Ammar, Mustafa (`staInAccounts`); the stitching login has it in Stitching only |
| Store | every `acct-*` page | owners, managers (Mustafa, Arfat: look only), Raees (`_canViewCash`) |
| Ledger and closing | `ma-ledger`, `ma-parties` with `ma-party`, `ma-close` | Afnan, Ammar |

The test login sees all of it, look only. Umair's "Accounts" in Courier Performance is another page and is not in here.

## How it works
- `accounts.js` decides no access. A part asks its module's function; a module that did not load is closed. The page refuses by itself as well.
- `showPage` calls `acnShow(id)` for every page: it draws the bar or takes it away, marks the menu entry and remembers the last part of this person on this device. "Accounts" opens that one, else the person's first. One part only: a title, no tabs.
- Page ids are the old ones, so links and notifications keep working.
- Browser Back: each step between parts is an entry `{acn: page id}`. Vendors keeps its own places in the same entry (`vna`, `up`). `acnShow` makes no entry when the one it stands on names the page already: that is a Back.
- Overview works nothing out: every figure comes from its module. A part not read yet says "Reading", one that failed says why with Try again, never 0. It saves nothing: bills that Vendors makes when it opens are told in words. It is behind the lock of Master Accounts (`maGate`).
- Stitching: `phsRender(host, true)` draws the one screen of Stitching with nothing but its Accounts; a PO opened there goes to Stitching. Overview asks `staNow()`.
- There is no total of all parts: a vendor payment does not name its cash or bank account, and the store drawer is a book of its own.

## Add a part
1. A line in `ACN_PARTS`: key, name, `can` (the module's own function, by `typeof`), its pages.
2. For owners' figures a block in `_ACN_BLOCKS`: `read` and `show`, from the module's functions; `show` throws what could not be read.
3. The page id in `renderPage`, `BUG_PAGE_NAMES` and the More group in `js/shared.js`. No menu code.
4. The person list in `tests/accounts.test.js`.
