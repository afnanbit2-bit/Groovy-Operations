---
owner: Ammar (design); both builders follow it
updated: 2026-12-28
now: Colours, status colours, type and touch size are fixed; page and table patterns are being added from the kit
next: Layout, spacing and table patterns
blocked: nothing; layout and table patterns still to be added
---

# Design: how every screen looks

One design for every screen, old and new, Ammar's and Afnan's. Marks: **Decided** (by whom, when), **Position**, **Proposed**, **Open**. Anything not marked Decided is not decided. This file holds no private data; the repository is public.

## Decided by Ammar
- Stock shadcn/ui in its default style (base-nova), used as far as possible before anything custom. (Ammar, 26 Dec)
- The Studio colours, light and dark, on every screen, factory floor included. (Ammar, 26 Dec.) Afnan agreed to Studio over slate; his yes was given through Ammar on 28 Dec, so both owners have decided it. New PO, Cutting, Gate Pass and PO Registry use Studio from now on.
- Status colours: green for cleared, red for uncleared (late, short, overdue, failed), yellow for pending or due. Always with an icon and a word, never colour alone. (Ammar, 26 Dec)
- React for the new build; the HR portal moves from Vue to React later and keeps its layout and flows. (Ammar, 26 Dec)
- Every new or redesigned screen gets a mockup that Ammar approves before it is built. (Ammar, standing)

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
To be added from the kit, not written from memory: page layout, spacing steps, table pattern, filter bar, form layout, dialog against sheet, empty and error states. The kit's source is the private repository `grvy-ui-kit`, with its gallery and the screens on branch `claude/kit-foundations-k7q2`. Verified from the kit so far: table rows that open something carry `data-clickable` and show a focus outline; status always goes through `StatusChip`.

## Before a screen is finished (check each)
1. It matches the mockup Ammar approved.
2. Light and dark both read well; no colour value typed in, only variables.
3. Status shows an icon and a word, never colour alone.
4. Works at 360px (touch, 40px targets) and at 1280px, with nothing cut off or overflowing.
5. Right-to-left and Urdu text do not break it.
6. Every changed flow was walked end to end and checked again after a reload; empty and error states exist.
7. No staff pay, personal data, customer data or business numbers in the file or in test data.
