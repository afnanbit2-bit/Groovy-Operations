# Print Engine (moved verbatim from CLAUDE.md)

## Print design system

Foundational shared engine for ALL print/PDF output. **Every future print
output (Production Order, Embroidery Vendor Sheet, Sublimation Vendor Sheet,
Gate Pass, QC Report, Placement Sheet, …) MUST route through this engine —
do not call jsPDF directly for new print features.**

- **Location:** `/js/print-engine.js` — plain global classic script, loaded
  in `index.html` AFTER `shared.js` and BEFORE `auth.js` / all domain files.
- **Fonts:** self-hosted in `/assets/fonts/` — Aptos (regular/bold/italic/
  bold-italic), Aptos Display (regular/bold), Jameel Noori Nastaleeq
  (regular/bold). `@font-face` (screen, `font-display:swap`) lives at the top
  of `css/main.css`; the engine embeds the same TTFs into PDFs via
  `addFileToVFS()` + `addFont()`. **7 of 8 fonts are real:** all four Aptos
  weights (`BoldItalic` = bold), `AptosDisplay-Regular` (= Aptos SemiBold),
  `AptosDisplay-Bold` (= Aptos Black) and `JameelNooriNastaleeq-Regular`
  (~10 MB) are real; only `JameelNooriNastaleeq-Bold` is still a placeholder
  stub (bold-Urdu source unavailable). Validation is per-file, so the engine
  embeds all real fonts and falls back to Helvetica only for that one stub
  (nothing breaks); screen uses the CSS fallback stack. See
  `/assets/fonts/FONT_INSTALL.md`. **Urdu is NOT DRAWN in any PDF — this
  line said "drawn unshaped" until 29 Sept 2026 (found 28 Sept), and that
  was wrong.**
  jsPDF 2.5.1's arabic plugin runs on every `text()` call (it subscribes to
  `preProcessText`) and rewrites each Arabic-script letter into a Unicode
  PRESENTATION FORM (U+FB50–FDFF, U+FE70–FEFF). The committed Jameel Noori
  Nastaleeq Regular maps **0** code points in U+FE70–FEFF and **4** in
  U+FB50–FDFF (U+FD3E, U+FD3F, U+FDF2, U+FDFA — two ornate brackets and two
  ligatures, no letter). A code point the font lacks becomes glyph 0
  (jsPDF's `characterToGlyph` returns `codeMap[c] || 0`), and JNN's glyph 0
  has an EMPTY outline (0 bytes in `glyf`, advance 1024 of 2048 units). So
  every Urdu letter is laid out and printed as blank space: "گیٹ پاس" goes
  out as six code points, none of them in the font. Of the 484 non-space
  code points in the engine's 51 Urdu string literals after that rewrite,
  the 44 that reach a real glyph are all Latin letters and punctuation
  (dashes, underscores, brackets) — no Arabic-script letter. What jsPDF
  leaves alone does draw: Urdu digits (U+06F0–06F9), the Urdu full stop
  (U+06D4) and, in a wider sample, one letter it has no form for (U+06C3).
  **Verified** by reading the committed TTF's `cmap`, `loca` and `glyf` and
  calling the vendored jsPDF's `processArabic` from node (reproducible from
  a session; re-run 29 Sept). A real gate pass rendered through pdf.js in
  headless Chromium showed the blank slots (**reported** from the M1.4
  session, not re-run). **Not seen on a device or a printer.**
  What a `full` document still costs: JNN is fetched (~10 MB) and embedded
  as a subset — the same PO measured ~552 KB at `full` against ~116 KB at
  `minimal` — for text nobody can see. Master Accounts' `ma-receipt` and
  `ma-voucher` ask the font first (`_prMaUrduOk`: every Urdu string they
  may draw, after `processArabic`, must map to a real glyph) and print
  clean English when it cannot; a font that carries the forms turns them
  bilingual with no code change. **The PO and every other
  `full` variant do not ask, and print the gaps (the gate pass no longer draws Urdu at all, 11 Dec 2026 — see "Gate pass PDF, Phase 2").** A task to fix their Urdu
  was queued in that session (reported; its state is not in the repo).
  Screen text (`@font-face`, the browser's own shaping) is unaffected.
- **Public API (only global):**
  `window.printDocument({ type, data, filename })` where `type` ∈
  `po | embroidery-vendor | sublimation-vendor | gate-pass |
  placement-sheet | qc-report | payslip | daily-performance |
  stock-transfer | mood-board | generic`. **Implemented variants**
  (verified from the `_VARIANTS` registry in `printDocument`,
  `js/print-engine.js` — this list was stale here before, said only
  `gate-pass` shipped): ✅ `po` (`_renderPO`), ✅ `gate-pass`
  (`_renderGatePass`, rebuilt 11 Dec 2026 as ENGLISH-ONLY measured blocks — see "Gate pass PDF, Phase 2"; formerly a single-page transit document laid out in English and
  Urdu — its Urdu half prints as blank space today, see **Fonts**), ✅
  `payslip` (`_renderPayslip`), ✅ `daily-performance`
  (`_renderDailyPerformance`), ✅ `stock-transfer`
  (`_renderStockTransfer`), and ✅ **`mood-board`** (Sept 2026 — the board
  as one picture fitted to the page plus a text index of every card
  carrying text; `_renderMoodBoard`), and ✅ **`po-draft`** (Dec 2026, the one-page
  English sheet for cutting; `_renderPoDraft`, data from `ponSheet` in `js/po-new.js`), and ✅ **`vendor-invoice`** (31 Dec 2026, `_renderVendorInvoice`,
  data from `vinPdf` in `js/vendor-invoices.js`: lines only, no grey and no black fills, the head of the table on every page; it goes to an outside vendor, so
  `doc.__groovyOut=true` leaves "Internal Use Only" off the footer). The mood-board picture is rasterised
  by the CALLER (`js/boards.js` draws the board onto a 2D canvas and
  passes a JPEG data URL) so the variant stays synchronous like every
  other one and the engine never learns how a board is drawn. ✅
  **`consumable-log`** (23 Sept 2026 — a metered vendor's daily log for
  one month plus its billing; `_renderConsumableLog`, `urduLevel`
  `minimal`; see "Store Accounts"). ✅ **Master Accounts** (M1.4, 28 Sept
  2026 — every figure is built by `js/ma-core.js`'s `maPdf*Data`; the engine
  formats and draws, and computes none): `ma-ledger` (one account for a
  range, **A4 landscape**, its table head redrawn on every page),
  `ma-statement-party` and `ma-statement-holder` (A4 portrait), and
  `ma-receipt` (a transfer's handover slip) and `ma-voucher` (a Money-out
  payment voucher), both **A5 (420×595)** drawing their own layout and
  footer, with VOID and "Revised · rev N" stamps. The
  two slips are `full`, but draw Urdu only when the embedded font has the
  glyphs jsPDF actually emits (`_prMaUrduOk`); JNN was measured with none of
  those presentation forms, so today they print clean English. Still not
  built: `embroidery-vendor`, `sublimation-vendor`, `placement-sheet`,
  `qc-report` — any of those (or an unknown type) logs a `console.warn`
  and renders the generic fallback (header + optional hero title +
  `data.bodyHtml` as text + bilingual footer). Opens the PDF in a new tab
  AND triggers download. The pre-opened tab shows a `_previewLoading`
  interim page (never a stark `about:blank`) during the font fetch/subset,
  and `_previewError` renders a readable failure page instead of a
  blank/closed tab. Remaining variant builders reuse the components below.
- **Final PO of a new-style PO** (`data.final`, `_renderPoFinal`; tickets v559, 28 Dec 2026): always one A4 page, black and white, bundles as dashed tickets fitted by `_poTicketFit`; ranges past the limit say "each" only when the bundles are really equal. A part is measured by drawing it on `Object.create(doc)` whose drawing calls do nothing. Rules and limits: docs/claude/po-flow.md, "The final PO sheet".
- **Pictures** (30 Dec 2026): hand the stored address to the engine; `_loadImgDataURL` asks for the 900 px version (`_plibImg`) with CORS, again past every kept copy, then the original, 8 s in all. `_prPhotos` loads them side by side. On PO papers (`po`, `po-draft`, `*-job`) the product's own picture (`articles`, then `shopify_articles`, exactly this code, never a code two Shopify products share) is printed when the PO's fails or takes over 3 s. An empty box says "This PO has no picture." or "The picture could not be loaded. Print again."; the old-style PO leaves the box out, as before.
- **`embroidery-job` (2 Oct 2026, step 1 of 3 job copies; printing and washing
  are NOT built).** `_renderEmbroideryJob`: its own single A4 page, OUTSIDE the
  PO's two-page limit, `minimal` Urdu, English only. Typed: big PO number top
  right (header, as the PO), big ARTICLE CODE in a red-bordered title band,
  article name, product photo (the same `__productImg` preload every variant
  gets). Handwritten: red START DATE (header line), PLACEMENT, CANDLE / SHADE
  CODE (five ruled lines), DATE HANDED OVER, ACTUAL CUT QUANTITY BY SIZE (Size |
  Qty, rows from `_PO_SIZE_ROWS`, shared with the PO tables, red boxed TOTAL),
  red END DATE, and a square 8 x 8 cm "Fabric sample — staple here" box. Called
  from the console as `window.generateEmbroideryJobPdf(po | fbKey)` (`js/pos.js`);
  no PO-creation checkbox or button yet. An article name over two lines is cut
  to two. `tests/job-print.test.js`. **Not seen on a printer.** `embroidery-vendor`
  is still the unbuilt stub.
- **`printing-job` (2 Oct 2026, step 2 of 3).**
  `_renderPrintingJob`: same single A4 page, header, red-bordered band, photo
  and line colours as the embroidery copy, `minimal` Urdu, footer "Printing
  Job". Typed: PO number, article code, article name, photo, title PRINTING
  JOB. Handwritten: red START DATE, PLACEMENT (3 lines), PANTONE CODE (5
  lines), PRINT NAME / DESIGN NAME, Size | Qty
  (`_PO_SIZE_ROWS`, red boxed TOTAL row = the ONLY total; the separate TOTAL
  ACTUAL CUT UNITS box was removed, 2 Oct, and the table now uses the full
  width), red END DATE; no fabric sample box. **START DATE is ALWAYS
  handwritten on every job copy** (red label + blank line): `_jobTop` never
  passes a date to the header and `generate*JobPdf` no longer send
  `startDate`; washing must follow the same rule. The PO keeps its auto date. The
  two job copies now share `_jobKit`/`_jobTop`/`_jobNameRow`/`_jobWriteBox`/
  `_jobPhoto`/`_jobSizeTable`/`_jobEndDate` (the embroidery tests pass
  unchanged). Console: `window.generatePrintingJobPdf(po | fbKey)`; no UI.
  `tests/job-print.test.js`. **Not seen on a printer.**
- **`washing-job` (2 Oct 2026, step 3 of 3 — the set is complete).**
  `_renderWashingJob`: the same single A4 page, header (START DATE handwritten
  via `_jobTop`), red-bordered band "WASHING JOB", article name, photo and
  `_jobSizeTable` (ONE boxed red TOTAL row, no separate total) and red END DATE.
  Between them: a prominent "COMPLETE BEFORE CUTTING" box and a short checklist
  to confirm before cutting, each line with a hand tick box: Fabric is 100%
  cotton / Rib is 100% cotton / Shrinkage of fabric is done; then Checked by
  (name), Signature, Date checked and one Remarks line. `minimal` Urdu, footer
  "Washing Job". Console: `window.generateWashingJobPdf(po | fbKey)` (async);
  no UI.
  **URDU WORKS HERE, AND NOT THROUGH jsPDF.** The engine still cannot draw Urdu
  (see Fonts). The CALLER (`js/pos.js`, `_washRasterUrdu`) rasterises each Urdu
  line with the browser's own shaping — a 2D canvas, `direction='rtl'`, the
  self-hosted Jameel Noori Nastaleeq @font-face (`document.fonts.load` awaited
  first), 72px, transparent, ink `#262626`, cropped to the ink box — and passes
  `data.urduImages = {note, fabric, rib, shrink}` (`{dataUrl, w, h, fontPx}`);
  the renderer places them with `addImage` at 22pt-equivalent (26pt for the
  note), right-aligned, aspect kept, capped at 300pt wide. No Urdu string ever
  reaches `doc.text`. **Font unavailable, no canvas, or a throw = no pictures
  and the same sheet in clean English only** (never blanks, never tofu; held by
  tests). `"100%"` is wrapped in LRI/PDI (U+2066/2069) or the canvas's bidi
  prints it `%100`. **Cost, measured in headless Chromium:** the font is the
  ~10 MB TTF, fetched by the browser on first `document.fonts.load` (it is only
  fetched when something on the page uses it; locally 382 ms for the first
  print, ~70 ms after); the four pictures make the PDF ~1.2 MB (English-only
  ~130 KB). **The Urdu wording below was written by Claude and has NOT been
  checked by an Urdu speaker:** کٹنگ سے پہلے مکمل کریں / کپڑا 100% کاٹن ہے؟ /
  ریب 100% کاٹن ہے؟ / کپڑے کی شرنکیج (سکڑنا) مکمل ہو چکی ہے؟ — get them
  reviewed before printing in bulk. **Not seen on a printer.**
- **Landscape (M1.4):** `data.orientation:'landscape'` (or the type's default
  in `_PRINT_ORIENTATION_DEFAULTS`) builds A4 landscape (842×595) for a type
  in `_PRINT_LANDSCAPE_READY`; the shared components read the page from
  `_pageBox(doc)`. Every other variant stays A4 portrait, drawn exactly as
  before, and says so in a `console.warn`.
- **Blob delivery (M1.4):** `printDocument({…, deliver:'blob'})` opens no
  tab, downloads nothing and shows no toast; it resolves `{blob, filename}`,
  and a failure rejects. Without `deliver`, nothing changes.
- **`_renderPO` — Notes (Sept 2026), REVERSED 2 Oct 2026:** the free-text
  `po.notes` field is still entered in `renderPOCreate()` (`#po-notes`), saved
  as `po.notes` and shown in red on the PO detail page and in the legacy
  (`__usePrintEngine = false`) fallback — but **the printed PO traveler no
  longer prints notes at all** (Afnan crossed the Notes line out on both
  pages). `_renderPO` ignores `data.notes`; `tests/po-print.test.js` passes a
  note and asserts it is never drawn.
- **`_renderPO` layout (2 Oct 2026):** at most TWO A4 pages and a station block
  is never split — every part is a measured block, `_PO_DENSITIES` is tried
  comfortable → compact and the first whose simulated page flow fits two pages
  is drawn. START DATE (po.startDate; a red line when empty) is top-middle in
  the header and the GROOVY wordmark is thickened (fill+stroke text, 1pt),
  every station carries red START / END DATE lines, every table has a boxed
  TOTAL row. **Red is only for what matters most:** START DATE, station bands
  (and their dates), TOTAL rows and the Total Quantity / Ratio / Total Weight /
  Average Per Unit boxes; all ordinary table and info-grid lines are a dark
  neutral (`#262626`) at the same heavier width. The printout prints **no
  Notes and no "Grand Total Quantity Processed"** (the boxed TOTAL row is the
  only total) and the Stitching sign-off is a blank "With Name" line (the
  owner name stays under the heading). The Sizes row prints each size with its
  quantity and ratio, e.g. `S 100(1)  M 200(2)` — the `(n)` in red
  (`_poSizeTokens`): quantity = totalQty × ratio ÷ Σratio, shown only when
  whole numbers summing to totalQty, else `S(1)  M(2)`; no/unparseable ratio =
  the plain sizes string. Stitching columns: Date 73 / Size + Bundle 209 /
  OFFLINE 146 / Total 95 pt (~14/40/28/18%). Station titles and the name
  printed under each live in `_PO_STATIONS`. No Urdu is drawn on the PO (the
  font draws blanks), so `po` defaults to `minimal`. `tests/po-print.test.js`;
  **not seen on a printer.**
- **Internal components (NOT global; JSDoc'd in the file):**
  `_renderHeader`, `_renderFooter` (auto every page via `_stampFooters`),
  `_renderSectionHeader`, `_renderBilingualLabel`, `_renderInfoTable`,
  `_renderSignatureRow`, `_renderDivider`, `_renderTitleBlock`. They read
  `doc.__groovyFonts` (font resolver), `doc.__groovyDocType` (footer label)
  and maintain `doc.__groovyY` (running content cursor).
- **Constants:** `PRINT_COLORS`, `PRINT_FONTS`, `PRINT_SIZES`,
  `PRINT_LAYOUT` (A4 portrait in points: 595×842, 36pt margins,
  523pt content width) — declared at the top of `print-engine.js`.
- **Conditional Urdu embedding (`data.urduLevel`):** per-document flag
  `'none' | 'minimal' | 'full'` controlling whether the ~10 MB Jameel Noori
  Nastaleeq TTF is fetched + embedded. `'full'` fetches and embeds JNN —
  its Urdu letters are not drawn today (see **Fonts** above);
  `'minimal'`/`'none'` never download or
  embed JNN — the footer is English-only (`GROOVY · {documentType} ·
  Internal Use Only · Confidential`) and every bilingual component
  (`_renderFooter`, `_renderSectionHeader`, `_renderBilingualLabel`,
  `_renderInfoTable`, `_renderSignatureRow`) silently drops its Urdu side
  (no tofu). Explicit `data.urduLevel` wins; otherwise the per-type default
  in `_PRINT_URDU_DEFAULTS` applies; an unknown type/level → `'minimal'`.
  `gate-pass` is **forced to `'none'`** regardless of caller input (since 11 Dec 2026
  it is English only; it used to be forced `'full'` and paid the ~10 MB font fetch for blank gaps). The footer Urdu
  tail is type-aware via `_footerUr(documentType)` /
  `_PRINT_FOOTER_UR_BY_TYPE` (Production Order → `پروڈکشن آرڈر …`, else generic `صرف اندرونی استعمال`).
  Resolution sets `doc.__groovyUrdu` (the `_urduOn(doc)` flag components
  read) — a `'full'` request with JNN unavailable degrades to clean
  English-only, never tofu; WITH JNN available the Urdu side prints as blank
  space, not tofu (see **Fonts**). Font fetch is split (`_fontCacheCore` always,
  `_fontCacheUrdu` lazily only on the first `'full'`). Per-render the engine
  serializes the PDF once and logs `[print-engine] Generated {type} PDF —
  urduLevel: {level}, size: ~{X}KB`.

  | Default `urduLevel` | Types |
  |---|---|
  | `none` | `gate-pass` (forced, Dec 2026), `po-draft`, `vendor-invoice`, `ma-ledger`, `ma-statement-holder`, `stitch-statement` |
  | `minimal` | `po` (2 Oct 2026), `generic`, `payroll-sheet`, `payslip`, `daily-performance`, `stock-transfer`, `mood-board`, `consumable-log`, `ma-statement-party` |
  | `full` | `embroidery-vendor`, `sublimation-vendor`, `qc-report`, `placement-sheet`, `ma-receipt`, `ma-voucher` |

  Measured (same PO, real JNN): `minimal` ≈ 116 KB / 0 JNN fetch · `full`
  ≈ 552 KB / JNN fetched. jsPDF 2.5.1 subsets embedded TTFs so `full` is far
  below the raw 10 MB font; the main saving from `minimal` is skipping the
  ~10 MB **fetch** + base64 + subsetting work entirely.
- **Default path (shipped):** `window.__usePrintEngine` now defaults to
  `true` — all 5 legacy generators (`generatePOPdf`, `generateGPPdf`,
  `generateJobSheetPDF`, `exportPayrollPDF`, `downloadPayslipPDF`)
  short-circuit through `printDocument` (generic) by default. The legacy
  jsPDF code paths are **preserved as fallback only**, intact below each
  guard in `pos.js` / `gatepass.js` / `hrm.js`. Escape hatch: set
  `window.__usePrintEngine = false` in the browser console (or pre-load) to
  restore the old generators if anything breaks in production.
