---
owner: Ammar (design); both builders follow it
updated: 2026-12-28
now: Colours, status colours, type and page, table and form patterns are written down from the kit; touch size 40 or 44px is open
next: Ammar settles touch size; add Dialog, Sheet and Drawer to the kit
blocked: nothing
---

# Design: how every screen looks

One design for every screen, old and new, Ammar's and Afnan's. Marks: **Decided** (by whom, when), **Position**, **Proposed**, **Open**. Anything not marked Decided is not decided. This file holds no private data; the repository is public.

## Decided by Ammar
- Stock shadcn/ui in its default style (base-nova), used as far as possible before anything custom. (Ammar, 26 Dec)
- The Studio colours, light and dark, on every screen, factory floor included. (Ammar, 26 Dec.) Afnan agreed to Studio over slate; his yes was given through Ammar on 28 Dec, so both owners have decided it. New PO, Cutting, Gate Pass and PO Registry use Studio from now on.
- Status colours: green for cleared, red for uncleared (late, short, overdue, failed), yellow for pending or due. Always with an icon and a word, never colour alone. (Ammar, 26 Dec)
- React for the new build; the HR portal moves from Vue to React later and keeps its layout and flows. (Ammar, 26 Dec)
- Every new or redesigned screen gets a mockup that Ammar approves before it is built. (Ammar, standing)

## Open with Ammar
- Touch target: 40px in the kit's code, 44px in the kit's `SCREENS.md`. One value to be chosen.

## Open with Afnan
- Afnan's own plan file still lists slate ("Workbench") as open. That line is out of date and Afnan's Claude is asked to change it in `plans/afnan.md`.
- Whether his screens move to React one at a time, after the logic is finished, as he proposes. (Position: Afnan, 26 Dec)

## The values (Studio, from the kit's `tokens.css`)
Every colour is a CSS variable. Use the variable, never the value. Light and dark are two sets of the same names.

| Variable | Light | Dark | Use |
|---|---|---|---|
| `--background` | oklch(0.972 0 0) | oklch(0.16 0 0) | page |
| `--card` | oklch(1 0 0) | oklch(0.205 0 0) | panels, cards, table body |
| `--foreground` | oklch(0.18 0 0) | oklch(0.95 0 0) | text |
| `--muted-foreground` | oklch(0.46 0 0) | oklch(0.74 0 0) | secondary text |
| `--border` | oklch(0.88 0 0) | oklch(0.32 0 0) | lines |
| `--input` | oklch(0.6 0 0) | oklch(0.58 0 0) | input borders |
| `--primary` / `--primary-foreground` | oklch(0.2 0 0) / oklch(0.985 0 0) | oklch(0.93 0 0) / oklch(0.18 0 0) | main button |
| `--brand` / `--brand-text` | oklch(0.62 0.15 40) / oklch(0.47 0.14 38) | oklch(0.72 0.14 40) / oklch(0.78 0.12 45) | the one accent; `--brand-text` for text on a plain background |
| `--success` (cleared) | oklch(0.52 0.12 155) | oklch(0.62 0.14 155) | green solid |
| `--warning` (pending) | oklch(0.8 0.15 80) | oklch(0.82 0.15 80) | yellow solid |
| `--destructive` (uncleared) | oklch(0.42 0.18 25) | oklch(0.55 0.2 25) | red solid |
| `--success-soft` / `-soft-foreground` | oklch(0.95 0.04 155) / oklch(0.38 0.09 155) | oklch(0.28 0.06 155) / oklch(0.86 0.1 155) | green chip |
| `--warning-soft` / `-soft-foreground` | oklch(0.96 0.05 88) / oklch(0.42 0.09 70) | oklch(0.3 0.06 85) / oklch(0.88 0.1 85) | yellow chip |
| `--destructive-soft` / `-soft-foreground` | oklch(0.95 0.03 25) / oklch(0.4 0.15 25) | oklch(0.28 0.07 25) / oklch(0.87 0.09 25) | red chip |

Other values, from the kit: corner radius `--radius: 0.625rem` (smaller sizes are fractions of it); text 15px with line height 1.5; the minimum height of a button, input and select is `--touch: 40px`; body font Geist, then the system font (Geist is not bundled yet); Urdu uses Noto Nastaliq Urdu; right-to-left is on (`rtl: true`), so use start and end, never left and right. Status words: Cleared, Pending, Uncleared, each with its icon (check, clock, warning triangle).

## How the plain JavaScript screens use it
- The kit's variables exist only inside the kit's own container (`.grvy-kit`), so a plain screen cannot see them. `css/grvy-studio.css` (Built, 28 Dec) defines the same names under a `.grvy-studio` class, copied from the kit's `tokens.css` with only the selectors changed. It is not linked from any page yet, so it changes nothing today. To use it, a screen links the file, puts class `grvy-studio` on its container, then uses `var(--card)` and the rest. The first screen that links it also adds it to the precache list in `sw.js` and bumps `CACHE_VERSION`. A test (`tests/grvy-studio-css.test.js`) checks that every selector stays under `.grvy-studio` and that light and dark define the same names. The kit's `tokens.css` stays the single source: change a value there first, then copy it.
- Plain screens do not add new hard-coded colours; status colours stay to the three above.
- Status uses the same three words and icons as the kit's `StatusChip`.

## Which part to use when
Read from the kit on 28 Dec; "target" marks what is not built yet.

**Page.** Every screen is one column, centred (`mx-auto`), with a width chosen per screen: `max-w-3xl` for a single record (Profile), `max-w-4xl` for lists, `max-w-5xl` and `max-w-6xl` for wide data. Section gap is 3 or 4 spacing units (12 or 16px), inside a card 2 or 3 units. Page padding is 4px, with extra bottom space (128px on phones, 96px from 640px) so the floating Report Bug button never covers the last row. Spacing uses the default 4px scale only; there is no custom scale. Header: a title (`text-xl`, semibold) with a muted count on the same line; actions sit on that line or in the card header. There are no breadcrumbs; the old app's top bar supplies the title bar. Sections are cards (title, description, content).

**Sizes.** Body text 15px (line 1.5); table and helper text 14px and 12px; corner radius 0.625rem. Buttons, inputs and selects are at least 40px tall (`--touch`). Open (Ammar): the kit's `SCREENS.md` says 44px for phones, while the code and this file use 40px; until Ammar chooses, build to 40px. Widths tested: 360 (touch) and 1280, light and dark. The layout switches at 640px (a few tables at 768px); there are no container queries.

**Tables.** A table is for 640px and up; on a phone the same rows are a list of bordered cards (never a sideways-scrolling table). Header cell 40px, body cell 8px padding, numbers right-aligned, long text wraps. Long lists load in parts with "Showing X of Y" and a "Show N more" button (not page numbers); part sizes are set per screen (25, 30 or 50). Sorting is a Select above the list, not clickable column headers. Rows are not clickable today; a row's action is a button in its last cell. States: loading is a Skeleton inside a card, empty is a centred muted line with a button that clears the filter, an error is a message with a Retry button.

**Status.** Always the StatusChip: icon, word, soft background (green Cleared, yellow Pending, red Uncleared). Metric scales (High, Watch, Healthy) and stock levels use their own chips and are not status.

**Filters and forms.** A filter or tab choice is a ToggleButton: the chosen one is a solid fill with a tick and bold text, never a pale fill (a pale fill looked disabled), with `aria-pressed`. Search is an Input with a search icon, a live count below it, and an aria-label. A form has the label above the field, two columns from 640px, a Switch for on or off, and Save and Cancel buttons.

**Which part when.** Alert (notices, inline errors), Avatar (a person), Badge (role, count), Button (every action), Card (every section), DropdownMenu (column picker), Input, Label, Select (one choice from many), Skeleton (loading), Switch, Table, Textarea, ToggleButton (filters, tabs, theme), StatusChip. The kit has no Dialog, AlertDialog, Sheet or Drawer yet: edits, resets and confirms still open today's old dialogs. Target (not built, to be added once in the shared kit): Dialog for a short form, AlertDialog for a destructive confirm, a side Sheet on the web and a Drawer on the phone for a record panel. Do not copy kit parts into a screen.

**Plain JavaScript screens.** Follow the section above. The stylesheet defines colours only: the font, the 15px text size and the old heading styles are the screen's own job (old page rules style bare headings, so give headings an explicit colour). Not tested yet: how a plain screen looks next to the old rules; the first screen to opt in checks it at 360 and 1280.


## Before a screen is finished (check each)
1. It matches the mockup Ammar approved.
2. Light and dark both read well; no colour value typed in, only variables.
3. Status shows an icon and a word, never colour alone.
4. Works at 360px (touch, 40px targets) and at 1280px, with nothing cut off or overflowing.
5. Right-to-left and Urdu text do not break it.
6. Every changed flow was walked end to end and checked again after a reload; empty and error states exist.
7. No staff pay, personal data, customer data or business numbers in the file or in test data.
