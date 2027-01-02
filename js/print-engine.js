/* Groovy Operations — print-engine.js
   ──────────────────────────────────────────────────────────────────────────
   FOUNDATIONAL print/PDF engine. Plain global classic script (NO modules).
   Load order (index.html): shared.js → print-engine.js → auth.js → domain → boot.

   Public API (the ONLY global it exposes):

     window.printDocument({
       type: 'po' | 'embroidery-vendor' | 'sublimation-vendor' |
             'gate-pass' | 'placement-sheet' | 'qc-report' | 'generic',
       data: { ...,                         // type-specific payload
               urduLevel: 'none'|'minimal'|'full' },  // optional; see below
       filename: 'optional-name.pdf'        // default: {type}-{id}-{date}.pdf
     })

   - Uses jsPDF (gvLib in js/shared.js loads it when it is first needed) at point units, A4 portrait.
   - Embeds Aptos / Aptos Display via addFileToVFS()+addFont() (Helvetica
     fallback if missing). The ~10 MB Jameel Noori Nastaleeq TTF is fetched
     and embedded ONLY when urduLevel resolves to 'full' — see the
     _PRINT_URDU_DEFAULTS table for per-type defaults. 'minimal'/'none' never
     download or embed JNN: the footer is English-only and every bilingual
     component drops its Urdu side cleanly (no tofu). This keeps light
     documents small (~tens of KB) instead of ~14 MB.
   - Opens the PDF in a new tab AND triggers a download.
   - Only the 'generic' variant is implemented. Every other `type` logs a
     console.warn and renders the generic fallback. Variant builders
     (po, embroidery-vendor, …) are added in later prompts and MUST reuse the
     internal `_render*` components below — do not bypass this engine.

   Internal-only (NOT global) reusable components, all documented with JSDoc:
     _renderHeader, _renderFooter, _renderSectionHeader, _renderBilingualLabel,
     _renderInfoTable, _renderSignatureRow, _renderDivider, _renderTitleBlock.

   Internal doc contract: printDocument stashes two things on the jsPDF
   instance so the fixed-signature components can find them:
     doc.__groovyFonts   → { logicalFamily: actualJsPDFFontName } resolver map
     doc.__groovyDocType  → document-type label (used by the per-page footer)
     doc.__groovyY        → running content cursor (Y), maintained by builders
   ────────────────────────────────────────────────────────────────────────── */

/* Print engine is now the DEFAULT path for all 5 legacy PDF generators.
   Default true. Escape hatch preserved: set `window.__usePrintEngine = false`
   in the browser console to fall back to the old jsPDF generators (their
   code is intact below each guard in pos.js / gatepass.js / hrm.js). An
   explicit pre-load `window.__usePrintEngine = false` is also honored. */
window.__usePrintEngine = (window.__usePrintEngine !== false);

/* ── PART 4 — Color / font / size / layout constants ───────────────────── */
const PRINT_COLORS = {
  black: '#000000',
  text: '#1A1A1A',
  greyAccent: '#555555',
  greyLine: '#CCCCCC',
  greyShade: '#F4F4F4',
  greyShadeLight: '#F9F9F9',
  white: '#FFFFFF',
  red: '#DC2626'   // PO notes — always rendered in this color, never the default text color
};
const PRINT_FONTS = {
  bodyRegular: 'Aptos',
  bodyBold: 'Aptos',
  display: 'AptosDisplay',
  urdu: 'JameelNooriNastaleeq'
};
const PRINT_SIZES = {
  hero: 22,
  sectionTitle: 14,
  subsectionTitle: 12,
  body: 11,
  bodySmall: 10,
  footer: 8,
  urduSmall: 8.5,
  urduBody: 10
};
const PRINT_LAYOUT = {
  pageWidth: 595,    // A4 portrait in points
  pageHeight: 842,
  marginLeft: 36,
  marginRight: 36,
  marginTop: 36,
  marginBottom: 36,
  contentWidth: 523  // pageWidth - marginLeft - marginRight
};
/* A4 LANDSCAPE, same margins — the page of a document that asks for it
   (`data.orientation: 'landscape'`, or its type's default below; Master
   Accounts' ledger, M1.4). Only printDocument ever hands it out, through
   doc.__groovyPage — see _pageBox(). */
const PRINT_LAYOUT_LANDSCAPE = {
  pageWidth: 842,
  pageHeight: 595,
  marginLeft: 36,
  marginRight: 36,
  marginTop: 36,
  marginBottom: 36,
  contentWidth: 770
};

/* Document-type → human label (footer text + default filename + fallback). */
const _PRINT_DOC_LABELS = {
  'po': 'Production Order',
  'po-draft': 'Cutting Sheet',
  'embroidery-vendor': 'Embroidery Vendor Sheet',
  'embroidery-job': 'Embroidery Job',
  'printing-job': 'Printing Job',
  'washing-job': 'Washing Job',
  'sublimation-vendor': 'Sublimation Vendor Sheet',
  'gate-pass': 'Gate Pass',
  'placement-sheet': 'Placement Sheet',
  'qc-report': 'QC Report',
  'payslip': 'Payslip',
  'daily-performance': 'Daily Performance',
  'stock-transfer': 'Stock Transfer',
  'exit-settlement': 'Exit Settlement',
  'employee-purchase-bill': 'Employee Purchase Bill',
  'mood-board': 'Mood Board',
  'bstock-carton': 'B-Stock Carton',
  'consumable-log': 'Consumable Log',
  'vendor-invoice': 'Vendor Invoice',
  'vendor-claim': 'Supplier Claim',
  'denim-report': 'Project Denim',
  'ma-ledger': 'Ledger',
  'ma-statement-party': 'Statement of Account',
  'ma-statement-holder': 'Holder Statement',
  'ma-receipt': 'Handover Receipt',
  'ma-voucher': 'Payment Voucher',
  'ma-collection': 'Collection Receipt',
  'generic': 'Document'
};

/* Per-document Urdu policy. `data.urduLevel` ∈ none|minimal|full overrides;
   otherwise the per-type default below applies (unknown type → 'minimal').
   - 'full'    → fetch + embed the (~10 MB) Jameel Noori Nastaleeq TTF and
                 render the full bilingual document.
   - 'minimal' → never fetch/embed JNN; footer is English-only and every
                 bilingual component silently drops its Urdu side (no tofu).
   - 'none'    → identical handling to 'minimal' here (no JNN, no Urdu); kept
                 distinct so callers can express "deliberately no Urdu".
   Only 'full' incurs the ~14 MB base64 font payload per PDF. */
const _PRINT_URDU_DEFAULTS = {
  'generic': 'minimal',
  'gate-pass': 'none',   // English only since Dec 2026: no Urdu font fetch for a gate pass
  'payroll-sheet': 'minimal',
  'payslip': 'minimal',
  'daily-performance': 'minimal',
  'stock-transfer': 'minimal',
  'exit-settlement': 'none',   // English only, like the gate pass: no Urdu font fetch
  'employee-purchase-bill': 'none',   // English only: the Urdu font draws blanks (see Fonts)
  'mood-board': 'minimal',
  'po': 'minimal',   // the Urdu font draws blank space (see Fonts); the PO draws no Urdu
  'embroidery-vendor': 'full',
  'embroidery-job': 'minimal',   // English only, like the PO
  'printing-job': 'minimal',
  'washing-job': 'minimal',   // Urdu comes as caller-rasterised pictures, never as jsPDF text
  'sublimation-vendor': 'full',
  'qc-report': 'full',
  'placement-sheet': 'full',
  'po-draft': 'none',   // English only
  'bstock-carton': 'none',   // English only: the Urdu font draws blanks (see Fonts)
  'consumable-log': 'minimal',
  'vendor-invoice': 'none',   // English only
  'vendor-claim': 'none',   // English only, like the invoice it asks to adjust
  'ma-ledger': 'none',
  'ma-statement-party': 'minimal',
  'ma-statement-holder': 'none',
  'denim-report': 'none',
  'ma-receipt': 'full',
  'ma-voucher': 'full',
  'ma-collection': 'full'
};

/* Page per type, when the caller names none. The two slips a person signs
   are A5 (420×595 pt — a custom page, so they draw their own layout);
   the ledger's eight columns want A4 LANDSCAPE. Every other
   type is A4 portrait exactly as before. `data.page` / `data.orientation`
   still win when given. */
const _PRINT_PAGE_DEFAULTS = {
  'bstock-carton': { w: 420, h: 595 },   // A5 portrait, drawn by _renderBstockCarton
  'ma-receipt': { w: 420, h: 595 },
  'ma-voucher': { w: 420, h: 595 },
  'ma-collection': { w: 420, h: 595 }
};
const _PRINT_ORIENTATION_DEFAULTS = {
  'denim-report': 'landscape',
  'ma-ledger': 'landscape'
};
/* Types that lay out off _pageBox(doc) — the shared components only, or
   their own page-aware drawing — and so may be drawn landscape. Every other
   variant carries its own A4-portrait geometry and STAYS portrait whatever
   it is asked (printDocument says so in the console). The generic renderer
   also serves every known-but-unbuilt type, so it is ready by renderer. */
const _PRINT_LANDSCAPE_READY = {
  'generic': 1,
  'denim-report': 1,
  'ma-ledger': 1,
  'ma-statement-party': 1,
  'ma-statement-holder': 1
};

/* Urdu footer tail, keyed by the English documentType label so each
   variant gets the right phrase (not a hardcoded "Production Order").
   Falls back to a generic "internal use only" for unmapped types. */
const _PRINT_FOOTER_UR = 'پروڈکشن آرڈر — صرف اندرونی استعمال'; // Production Order (default/legacy)
const _PRINT_FOOTER_UR_BY_TYPE = {
  'Production Order': 'پروڈکشن آرڈر — صرف اندرونی استعمال',
  'Payslip': 'پے سلپ — صرف اندرونی استعمال',
  'Handover Receipt': 'رسید — صرف اندرونی استعمال',
  'Payment Voucher': 'واؤچر — صرف اندرونی استعمال',
  'Collection Receipt': 'وصولی رسید — صرف اندرونی استعمال'
};
function _footerUr(docType) {
  return _PRINT_FOOTER_UR_BY_TYPE[docType] || 'صرف اندرونی استعمال';
}

/* Self-hosted font manifest, split so the heavy Urdu TTF is only ever
   fetched when a document actually needs it. style values match jsPDF
   addFont() styles. */
const _PRINT_FONT_FILES_CORE = [
  { vfs: 'Aptos-Regular.ttf',        family: PRINT_FONTS.bodyRegular, style: 'normal',     url: '/assets/fonts/Aptos-Regular.ttf' },
  { vfs: 'Aptos-Bold.ttf',           family: PRINT_FONTS.bodyRegular, style: 'bold',       url: '/assets/fonts/Aptos-Bold.ttf' },
  { vfs: 'Aptos-Italic.ttf',         family: PRINT_FONTS.bodyRegular, style: 'italic',     url: '/assets/fonts/Aptos-Italic.ttf' },
  { vfs: 'Aptos-BoldItalic.ttf',     family: PRINT_FONTS.bodyRegular, style: 'bolditalic', url: '/assets/fonts/Aptos-BoldItalic.ttf' },
  { vfs: 'AptosDisplay-Regular.ttf', family: PRINT_FONTS.display,     style: 'normal',     url: '/assets/fonts/AptosDisplay-Regular.ttf' },
  { vfs: 'AptosDisplay-Bold.ttf',    family: PRINT_FONTS.display,     style: 'bold',       url: '/assets/fonts/AptosDisplay-Bold.ttf' }
];
/* ~10 MB — fetched + embedded ONLY when urduLevel === 'full'. */
const _PRINT_FONT_FILES_URDU = [
  { vfs: 'JameelNooriNastaleeq-Regular.ttf', family: PRINT_FONTS.urdu, style: 'normal', url: '/assets/fonts/JameelNooriNastaleeq-Regular.ttf' },
  { vfs: 'JameelNooriNastaleeq-Bold.ttf',    family: PRINT_FONTS.urdu, style: 'bold',   url: '/assets/fonts/JameelNooriNastaleeq-Bold.ttf' }
];

let _fontCacheCore = null; // [{...,ok,base64}] — Aptos, fetched once
let _fontCacheUrdu = null; // [{...,ok,base64}] — JNN, fetched once, lazily

/* hex '#RRGGBB' → [r,g,b] ints. */
function _pc(hex) {
  const h = String(hex || '#000000').replace('#', '');
  return [
    parseInt(h.substring(0, 2), 16) || 0,
    parseInt(h.substring(2, 4), 16) || 0,
    parseInt(h.substring(4, 6), 16) || 0
  ];
}

/* One picture as {dataUrl, fmt, w, h} for addImage(), or null after 8 seconds at most. Asked for at about 900 px, the size a paper needs: an original of many MB, or
   of a kind the browser cannot open (HEIC), comes as a small ordinary picture. The first answer may be a copy that a screen left in the browser without the right to
   read it, so a failed load is asked again past every kept copy, then once as the original. */
async function _loadImgDataURL(url) {
  if (!url) return null;
  const sized = typeof _plibImg === 'function' && _plibImg(url, 900) || url, stop = new AbortController(), limit = setTimeout(function () { stop.abort(); }, 8000);
  const draw = async function (src) {
    const img = new Image();
    await new Promise(function (ok, no) { img.onload = ok; img.onerror = no; img.src = src; });
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return { dataUrl: c.toDataURL('image/jpeg', 0.85), fmt: 'JPEG', w: c.width, h: c.height };
  };
  const ask = async function (src, cache) {
    if (/^(data|blob):/.test(src)) return draw(src);
    const r = await fetch(src, { mode: 'cors', credentials: 'omit', cache: cache, signal: stop.signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const u = URL.createObjectURL(await r.blob());
    try { return await draw(u); } finally { URL.revokeObjectURL(u); }
  };
  for (const [src, cache] of [[sized, 'default'], [sized, 'reload'], [url, 'reload']]) {
    try { const got = await ask(src, cache); clearTimeout(limit); return got; } catch (e) { console.warn('[print-engine] picture:', src, e && e.message || 'cannot be opened'); if (stop.signal.aborted) break; }
  }
  clearTimeout(limit);
  return null;
}
/* The product's own picture, for a PO whose picture is missing or does not come: the Product Library, then the Shopify copy, of exactly this code (a code that two
   Shopify products share is left out: it could be the other colour). */
async function _prProductPic(code) {
  code = String(code || '').trim().toUpperCase();
  if (!code || typeof _plibDoc !== 'function') return null;
  const [a, s] = await Promise.all(['articles', 'shopify_articles'].map(function (c) { return _plibDoc(c, code).catch(function () { return null; }); }));
  if (s && (s.product_ids || []).length > 1) return null;
  return await _loadImgDataURL(a && (a.images || [])[0]) || await _loadImgDataURL(s && s.image_url);
}
/* The pictures of a document, side by side. On a PO paper the product's own picture is asked for too when the PO's fails, or is not here after 3 seconds; the first
   to come is printed. 8 seconds in all. */
async function _prPhotos(type, data) {
  const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms, null); }); };
  const front = async function () {
    const own = _loadImgDataURL(data.productImage);
    if (!/^po(-draft)?$|-job$/.test(type)) return own;
    const soon = await Promise.race([own, wait(3000)]); if (soon) return soon;
    const spare = _prProductPic(data.articleCode || data.code);
    return Promise.race([own.then(function (x) { return x || spare; }), spare.then(function (x) { return x || own; }), wait(data.productImage ? 5000 : 8000)]);
  };
  const more = type === 'po-draft' ? [data.backImage, data.chartImg] : [];   // chartImg: a size chart that is a picture
  const got = await Promise.all([data.__productImg || front()].concat(more.map(_loadImgDataURL)));
  data.__productImg = got[0]; if (more.length) { data.__backImg = got[1]; data.__chartImg = got[2]; }
}
/* What an empty picture box says, and why it is empty. */
function _prNoPic(doc, has, w) { return doc.splitTextToSize(has ? 'The picture could not be loaded. Print again.' : 'This PO has no picture.', w); }

/* ArrayBuffer → base64 (chunked to avoid call-stack limits). */
function _ab2b64(buf) {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  }
  return btoa(bin);
}

/* True only for a real sfnt (TTF/OTF) signature jsPDF can embed.
   Rejects our text placeholders, WOFF/WOFF2, HTML error pages, etc. */
function _isValidSfnt(bytes) {
  if (!bytes || bytes.length < 4) return false;
  const b = bytes;
  const u32 = (b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3];
  if (u32 === 0x00010000) return true;                 // TrueType
  const tag = String.fromCharCode(b[0], b[1], b[2], b[3]);
  return tag === 'true' || tag === 'typ1' || tag === 'OTTO' || tag === 'ttcf';
}

/* Fetch + validate one manifest. Best-effort: a missing/placeholder file is
   marked ok:false so that family/style falls back to Helvetica. */
async function _fetchFontSet(manifest) {
  try {
    return await Promise.all(manifest.map(async (f) => {
      try {
        const r = await fetch(f.url, { cache: 'force-cache' });
        if (!r.ok) return Object.assign({}, f, { ok: false });
        const buf = await r.arrayBuffer();
        const bytes = new Uint8Array(buf);
        if (bytes.length < 2048 || !_isValidSfnt(bytes)) {
          return Object.assign({}, f, { ok: false });
        }
        return Object.assign({}, f, { ok: true, base64: _ab2b64(buf) });
      } catch (e) {
        return Object.assign({}, f, { ok: false });
      }
    }));
  } catch (e) {
    return manifest.map((f) => Object.assign({}, f, { ok: false }));
  }
}

/**
 * Ensure fonts are loaded + cached. Core (Aptos) is always loaded once. The
 * heavy Urdu TTF is fetched (and cached) ONLY when `includeUrdu` is true —
 * this is the whole point of conditional embedding: a 'minimal'/'none'
 * document never triggers the ~10 MB JNN download or embed.
 * @param {boolean} includeUrdu
 * @returns {Promise<{embedded:boolean, urduEmbedded:boolean, files:Array}>}
 */
async function _ensurePrintFonts(includeUrdu) {
  if (!_fontCacheCore) {
    _fontCacheCore = await _fetchFontSet(_PRINT_FONT_FILES_CORE);
    if (!_fontCacheCore.some((f) => f.ok)) {
      console.warn(
        '[print-engine] Custom fonts unavailable (placeholders or unreachable) — ' +
        'PDFs will use Helvetica. See /assets/fonts/FONT_INSTALL.md.'
      );
    }
  }
  let files = _fontCacheCore.slice();
  let urduEmbedded = false;
  if (includeUrdu) {
    if (!_fontCacheUrdu) _fontCacheUrdu = await _fetchFontSet(_PRINT_FONT_FILES_URDU);
    files = files.concat(_fontCacheUrdu);
    urduEmbedded = _fontCacheUrdu.some((f) => f.ok);
  }
  return { embedded: files.some((f) => f.ok), urduEmbedded: urduEmbedded, files: files };
}

/* Whether real Urdu (JNN) is embedded on this doc. Components consult this to
   decide whether to draw their Urdu side at all (never draw Urdu in
   Helvetica — that produces tofu). */
function _urduOn(doc) {
  return !!(doc && doc.__groovyUrdu);
}

/* Write a lightweight interim page into the pre-opened preview tab so it is
   never a stark about:blank while the (possibly slow, bilingual) PDF is
   generated. Best-effort; ignored if the blank window isn't writable. */
function _previewLoading(win, label) {
  if (!win) return;
  try {
    win.document.open();
    win.document.write(
      '<!doctype html><html><head><meta charset="utf-8">' +
      '<title>' + label + ' — generating…</title><style>' +
      'html,body{height:100%;margin:0}' +
      'body{display:flex;align-items:center;justify-content:center;' +
      'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
      'background:#F4F4F4;color:#111}.b{text-align:center;padding:24px}' +
      '.s{width:34px;height:34px;border:3px solid #ccc;border-top-color:#111;' +
      'border-radius:50%;margin:0 auto 14px;animation:r .8s linear infinite}' +
      '@keyframes r{to{transform:rotate(360deg)}}' +
      '.t{font-size:16px;font-weight:600}.h{font-size:13px;color:#6B6B6B;margin-top:6px}' +
      '</style></head><body><div class="b"><div class="s"></div>' +
      '<div class="t">Generating ' + label + ' PDF…</div>' +
      '<div class="h">Bilingual documents embed a large Urdu font — ' +
      'this can take a few seconds.</div></div></body></html>'
    );
    win.document.close();
  } catch (e) { /* not writable in some browsers — leave as-is */ }
}

/* Replace the preview tab with a readable error instead of a blank/closed
   tab when generation fails. */
function _previewError(win, msg) {
  if (!win) return;
  const safe = String(msg == null ? '' : msg).replace(/[<>&]/g, '');
  try {
    win.document.open();
    win.document.write(
      '<!doctype html><meta charset="utf-8">' +
      '<body style="font-family:-apple-system,BlinkMacSystemFont,sans-serif;' +
      'padding:24px;color:#7B1F2A"><h3 style="margin:0 0 8px">' +
      'PDF generation failed</h3><div style="color:#111;font-size:14px">' +
      safe + '</div><div style="color:#6B6B6B;font-size:13px;margin-top:10px">' +
      'Close this tab and retry. If it persists, report it.</div></body>'
    );
    win.document.close();
  } catch (e) {
    try { win.close(); } catch (e2) { /* noop */ }
  }
}

/* Register fetched fonts onto this jsPDF instance; build the resolver map.
   Logical family → actual jsPDF font name (Helvetica when not embedded). */
function _registerFonts(doc, fontState) {
  const map = {};
  map[PRINT_FONTS.bodyRegular] = 'helvetica';
  map[PRINT_FONTS.display] = 'helvetica';
  map[PRINT_FONTS.urdu] = 'helvetica';
  if (fontState && fontState.embedded) {
    fontState.files.forEach((f) => {
      if (!f.ok) return;
      try {
        doc.addFileToVFS(f.vfs, f.base64);
        doc.addFont(f.vfs, f.family, f.style);
        map[f.family] = f.family;
      } catch (e) { /* keep Helvetica fallback for this family */ }
    });
  }
  return map;
}

/* Resolve a logical PRINT_FONTS family to the real jsPDF font name. */
function _resolveFont(doc, logical) {
  const m = doc && doc.__groovyFonts;
  return (m && m[logical]) || 'helvetica';
}

/* Set font+style+size+colour in one call. style: normal|bold|italic|bolditalic.
   Helvetica supports all four, so the fallback path is safe. */
function _setFont(doc, logical, style, size, hexColor) {
  doc.setFont(_resolveFont(doc, logical), style || 'normal');
  if (size != null) doc.setFontSize(size);
  if (hexColor) {
    const c = _pc(hexColor);
    doc.setTextColor(c[0], c[1], c[2]);
  }
}

/* The page the shared components lay out on. It is PRINT_LAYOUT itself —
   the same object, so the same numbers — for every A4 portrait document:
   every existing variant draws exactly as it did. Only a document
   printDocument made landscape carries doc.__groovyPage
   (PRINT_LAYOUT_LANDSCAPE), and then the header, the footer, the section
   band, the tables' page breaks and the generic body all use ITS width and
   height, never 595/842. A custom page (the A5 slips)
   gets no box here: those variants draw their whole page themselves. */
function _pageBox(doc) {
  return (doc && doc.__groovyPage) || PRINT_LAYOUT;
}

/* ── PART 3 — Shared internal components ───────────────────────────────────
   NOT exposed globally. Variant builders (added later) compose these. Every
   component returns the Y position just below what it drew and also updates
   doc.__groovyY so callers can chain without tracking Y manually. */

/**
 * Standard document header.
 * "GROOVY" (Aptos Display 22pt bold, left) + document type (Aptos 11pt grey)
 * on the left; document number (Aptos Display 16pt bold) + "Created: … by …"
 * (Aptos 9pt grey) right-aligned; a 0.5pt #CCCCCC rule below with 6pt of
 * breathing room above and below it.
 * @param {jsPDF} doc
 * @param {{documentType:string, documentNumber:string,
 *          issuedDate:string, issuedBy:string}} o
 * @returns {number} Y just below the header rule.
 */
function _renderHeader(doc, o) {
  o = o || {};
  const P = _pageBox(doc);
  const L = P.marginLeft;
  const R = P.pageWidth - P.marginRight;
  let top = P.marginTop;

  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.hero, PRINT_COLORS.black);
  if (o.boldMark) {
    // PO only: AptosDisplay-Bold is the heaviest real face, so thicken the
    // wordmark with a stroke in the text colour (fill + stroke text).
    const bk = _pc(PRINT_COLORS.black);
    doc.setDrawColor(bk[0], bk[1], bk[2]);
    doc.setLineWidth(1);
    doc.text('GROOVY', L, top + 16, { renderingMode: 'fillThenStroke' });
  } else {
    doc.text('GROOVY', L, top + 16);
  }

  if (o.documentNumber) {
    // o.numberSize (the PO only) enlarges the number; unset = the old 16pt.
    const numSize = o.numberSize || 16;
    _setFont(doc, PRINT_FONTS.display, 'bold', numSize, PRINT_COLORS.black);
    doc.text(String(o.documentNumber), R, top + (o.numberSize ? numSize * 0.85 : 14), { align: 'right' });
  }

  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.greyAccent);
  doc.text(String(o.documentType || 'Document'), L, top + 32);

  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.greyAccent);
  if (o.startDateLabel) {
    // PO only: START DATE top-middle in red; no date yet = a line to write on.
    const lab = o.startDateLabel + ':  ';
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.red);
    const labW = doc.getTextWidth(lab);
    const val = o.startDate ? String(o.startDate) : '';
    const valW = val ? doc.getTextWidth(val) : 96;
    const sx = (L + R) / 2 - (labW + valW) / 2;
    doc.text(lab, sx, top + 30);
    if (val) doc.text(val, sx + labW, top + 30);
    else {
      const rc = _pc(PRINT_COLORS.red);
      doc.setDrawColor(rc[0], rc[1], rc[2]);
      doc.setLineWidth(0.8);
      doc.line(sx + labW, top + 31.5, sx + labW + valW, top + 31.5);
    }
  } else {
    const created = 'Created: ' + (o.issuedDate || '—') + ' by ' + (o.issuedBy || '—');
    doc.text(created, R, top + 30, { align: 'right' });
  }

  const ruleY = top + 38 + 6; // 6pt spacing above the rule
  const c = _pc(PRINT_COLORS.greyLine);
  doc.setDrawColor(c[0], c[1], c[2]);
  doc.setLineWidth(0.5);
  doc.line(L, ruleY, R, ruleY);

  const y = ruleY + 6; // 6pt spacing below the rule
  doc.__groovyY = y;
  return y;
}

/**
 * Per-page footer. Called for every page by _stampFooters() after the body is
 * laid out so it can show the correct total page count. Positioned 36pt from
 * the bottom. Left: "Page n of m" (Aptos 8pt grey). Right: the bilingual
 * confidentiality line, Latin in Aptos 8pt grey + the Urdu tail in Jameel
 * Noori Nastaleeq, right-aligned to the right margin.
 * @param {jsPDF} doc
 * @param {number} pageNum  1-based current page.
 * @param {number} totalPages
 * @returns {number} the footer baseline Y.
 */
function _renderFooter(doc, pageNum, totalPages) {
  const P = _pageBox(doc);
  const L = P.marginLeft;
  const R = P.pageWidth - P.marginRight;
  const y = P.pageHeight - 36;
  const dt = doc.__groovyDocType || 'Document';

  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.footer, PRINT_COLORS.greyAccent);
  doc.text('Page ' + pageNum + ' of ' + totalPages, L, y);

  if (_urduOn(doc)) {
    // Bilingual: Urdu tail right-aligned, Latin part ending just left of it.
    const urTail = _footerUr(dt);
    _setFont(doc, PRINT_FONTS.urdu, 'normal', PRINT_SIZES.footer, PRINT_COLORS.greyAccent);
    let urW = 0;
    try { urW = doc.getTextWidth(urTail); } catch (e) { urW = 0; }
    doc.text(urTail, R, y, { align: 'right' });
    const latin = 'GROOVY · ' + dt + ' · Internal Use Only · Confidential | ';
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.footer, PRINT_COLORS.greyAccent);
    doc.text(latin, R - urW, y, { align: 'right' });
  } else {
    // English-only — clean, no tofu, no trailing separator.
    const latin = 'GROOVY · ' + dt + (doc.__groovyOut === true ? '' : ' · Internal Use Only · Confidential');
    doc.text(latin, R, y, { align: 'right' });
  }
  return y;
}

/**
 * Full-width section band: light-grey background, English title in Aptos
 * Display 12pt bold UPPERCASE, then " — " and the Urdu title in Jameel Noori
 * Nastaleeq 11pt, with an optional owner name (Aptos 10pt bold) flushed
 * right. 10pt margin above the block, 8pt vertical padding inside it.
 * Uses doc.__groovyY as the starting Y (no startY arg in the spec signature).
 * @param {jsPDF} doc
 * @param {{titleEn:string, titleUr?:string, ownerName?:string}} o
 * @returns {number} Y just below the band.
 */
function _renderSectionHeader(doc, o) {
  o = o || {};
  const P = _pageBox(doc);
  const L = P.marginLeft;
  const W = P.contentWidth;
  const startY = (doc.__groovyY || P.marginTop) + 10; // 10pt margin above
  const pad = 8;
  const bandH = pad + 14 + pad;

  const bg = _pc(PRINT_COLORS.greyShade);
  doc.setFillColor(bg[0], bg[1], bg[2]);
  doc.rect(L, startY, W, bandH, 'F');

  const textY = startY + pad + 11;
  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
  const en = String(o.titleEn || '').toUpperCase();
  doc.text(en, L + pad, textY);
  let x = L + pad + (en ? doc.getTextWidth(en) : 0);

  if (o.titleUr && _urduOn(doc)) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
    doc.text('  —  ', x, textY);
    x += doc.getTextWidth('  —  ');
    _setFont(doc, PRINT_FONTS.urdu, 'normal', 11, PRINT_COLORS.text);
    doc.text(String(o.titleUr), x, textY);
  }

  if (o.ownerName) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    doc.text(String(o.ownerName), L + W - pad, textY, { align: 'right' });
  }

  const y = startY + bandH;
  doc.__groovyY = y;
  return y;
}

/**
 * Inline bilingual label rendered as `{en} / {ur}` on one line: English in
 * Aptos bold at `fontSize`, Urdu in Jameel Noori Nastaleeq at `fontSize - 1`.
 * @param {jsPDF} doc
 * @param {{en:string, ur:string, x:number, y:number, fontSize:number}} o
 * @returns {number} the total horizontal width consumed (so the caller can
 *                   position whatever comes next on the same line).
 */
function _renderBilingualLabel(doc, o) {
  o = o || {};
  const fs = o.fontSize || PRINT_SIZES.body;
  const P = _pageBox(doc);
  let x = o.x || P.marginLeft;
  const startX = x;
  const y = o.y || (doc.__groovyY || P.marginTop);

  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', fs, PRINT_COLORS.text);
  const en = String(o.en || '');
  doc.text(en, x, y);
  x += doc.getTextWidth(en);

  // Urdu side only when JNN is embedded; otherwise English-only (no tofu).
  if (o.ur && _urduOn(doc)) {
    const sep = ' / ';
    doc.text(sep, x, y);
    x += doc.getTextWidth(sep);
    _setFont(doc, PRINT_FONTS.urdu, 'normal', Math.max(1, fs - 1), PRINT_COLORS.text);
    const ur = String(o.ur);
    doc.text(ur, x, y);
    x += doc.getTextWidth(ur);
  }

  return x - startX;
}

/**
 * Two- or four-column info table.
 * rows: array of either
 *   { labelEn, labelUr, value }                                   (1 pair)
 * or
 *   { labelEn, labelUr, value, labelEn2, labelUr2, value2 }        (2 pairs)
 * Thin grey borders (#CCCCCC, 0.25pt). Label cells get a #F9F9F9 shade with
 * the English label in Aptos bold and the Urdu label in JNN beneath it; value
 * cells are white with Aptos regular 11pt. 6pt cell padding.
 * @param {jsPDF} doc
 * @param {{rows:Array, startY:number, columnWidths?:number[]}} o
 * @returns {number} Y just below the table.
 */
function _renderInfoTable(doc, o) {
  o = o || {};
  const rows = o.rows || [];
  const P = _pageBox(doc);
  const L = P.marginLeft;
  const W = P.contentWidth;
  let y = o.startY != null ? o.startY : (doc.__groovyY || P.marginTop);
  const pad = 6;
  const twoPair = rows.some((r) => r && (r.labelEn2 != null || r.value2 != null));
  const cw = (o.columnWidths && o.columnWidths.length)
    ? o.columnWidths
    : (twoPair ? [W * 0.18, W * 0.32, W * 0.18, W * 0.32] : [W * 0.30, W * 0.70]);
  const rowH = pad + 11 + 3 + 9 + pad; // En line + gap + Ur line + padding
  const line = _pc(PRINT_COLORS.greyLine);
  const shade = _pc(PRINT_COLORS.greyShadeLight);
  const white = _pc(PRINT_COLORS.white);

  const cell = (x, w, isLabel, labelEn, labelUr, value) => {
    if (isLabel) doc.setFillColor(shade[0], shade[1], shade[2]);
    else doc.setFillColor(white[0], white[1], white[2]);
    doc.rect(x, y, w, rowH, 'F');
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(0.25);
    doc.rect(x, y, w, rowH, 'S');
    if (isLabel) {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
      doc.text(String(labelEn || ''), x + pad, y + pad + 9, {
        maxWidth: w - pad * 2
      });
      if (labelUr && _urduOn(doc)) {
        _setFont(doc, PRINT_FONTS.urdu, 'normal', PRINT_SIZES.urduSmall, PRINT_COLORS.greyAccent);
        doc.text(String(labelUr), x + pad, y + pad + 9 + 12, { maxWidth: w - pad * 2 });
      }
    } else {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
      doc.text(String(value == null ? '' : value), x + pad, y + pad + 10, {
        maxWidth: w - pad * 2
      });
    }
  };

  rows.forEach((r) => {
    if (y + rowH > P.pageHeight - P.marginBottom - 24) {
      doc.addPage();
      y = P.marginTop;
    }
    let x = L;
    cell(x, cw[0], true, r.labelEn, r.labelUr); x += cw[0];
    cell(x, cw[1], false, null, null, r.value); x += cw[1];
    if (twoPair) {
      cell(x, cw[2] || cw[0], true, r.labelEn2, r.labelUr2); x += (cw[2] || cw[0]);
      cell(x, cw[3] || cw[1], false, null, null, r.value2);
    }
    y += rowH;
  });

  doc.__groovyY = y;
  return y;
}

/**
 * Signature line: `Signature: ____________  Name: {name} ({roleEn} / {roleUr})`
 * in Aptos 11pt regular with the role names bold and the Urdu role in JNN.
 * Leaves 24pt of vertical space above the line.
 * @param {jsPDF} doc
 * @param {{roleEn:string, roleUr:string, name?:string, startY:number}} o
 * @returns {number} Y just below the signature line.
 */
function _renderSignatureRow(doc, o) {
  o = o || {};
  const P = _pageBox(doc);
  const L = P.marginLeft;
  const y = (o.startY != null ? o.startY : (doc.__groovyY || P.marginTop)) + 24;
  let x = L;

  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
  const sig = 'Signature: ________________     Name: ' + (o.name || '________________') + '   (';
  doc.text(sig, x, y);
  x += doc.getTextWidth(sig);

  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  const re = String(o.roleEn || '');
  doc.text(re, x, y);
  x += doc.getTextWidth(re);

  if (o.roleUr && _urduOn(doc)) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
    doc.text(' / ', x, y);
    x += doc.getTextWidth(' / ');
    _setFont(doc, PRINT_FONTS.urdu, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
    const ru = String(o.roleUr);
    doc.text(ru, x, y);
    x += doc.getTextWidth(ru);
  }

  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text(')', x, y);

  doc.__groovyY = y;
  return y;
}

/**
 * Thin grey horizontal rule (0.5pt #CCCCCC) at Y, with 8pt of space above
 * and below.
 * @param {jsPDF} doc
 * @param {number} y
 * @returns {number} Y just below the divider (y + 8 + 8).
 */
function _renderDivider(doc, y) {
  const P = _pageBox(doc);
  const L = P.marginLeft;
  const R = P.pageWidth - P.marginRight;
  const ruleY = (y != null ? y : (doc.__groovyY || P.marginTop)) + 8;
  const c = _pc(PRINT_COLORS.greyLine);
  doc.setDrawColor(c[0], c[1], c[2]);
  doc.setLineWidth(0.5);
  doc.line(L, ruleY, R, ruleY);
  const out = ruleY + 8;
  doc.__groovyY = out;
  return out;
}

/**
 * Hero title block (used when a big title sits below the standard header,
 * e.g. "Complexity Tiers Framework"): title in Aptos Display 22pt bold,
 * subtitle below in Aptos 11pt regular grey.
 * @param {jsPDF} doc
 * @param {{title:string, subtitle?:string, startY:number}} o
 * @returns {number} Y just below the block.
 */
function _renderTitleBlock(doc, o) {
  o = o || {};
  const P = _pageBox(doc);
  const L = P.marginLeft;
  let y = (o.startY != null ? o.startY : (doc.__groovyY || P.marginTop)) + 10;

  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.hero, PRINT_COLORS.text);
  doc.text(String(o.title || ''), L, y + 18);
  y += 26;

  if (o.subtitle) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.greyAccent);
    doc.text(String(o.subtitle), L, y + 6);
    y += 16;
  }

  doc.__groovyY = y;
  return y;
}

/* ── Footer stamping (every page, after layout) ─────────────────────────── */
function _stampFooters(doc) {
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    _renderFooter(doc, p, total);
  }
}

/* ── Generic fallback renderer ─────────────────────────────────────────────
   Minimal sheet: standard header + optional hero title block + body text.
   data.bodyHtml is rendered as plain text (tags stripped, block tags →
   line breaks) since jsPDF has no DOM renderer here. Paginates long bodies;
   footers are stamped on every page afterwards. */
function _stripHtml(html) {
  if (html == null) return '';
  let s = String(html);
  s = s.replace(/<\s*(br|\/p|\/div|\/li|\/tr|\/h[1-6])\s*>/gi, '\n');
  s = s.replace(/<\s*li[^>]*>/gi, '• ');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&')
       .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&quot;/gi, '"');
  s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

function _renderGeneric(doc, data) {
  data = data || {};
  let sess = (typeof session !== 'undefined' && session) ? session : null;
  const today = new Date().toLocaleDateString('en-GB');

  _renderHeader(doc, {
    documentType: doc.__groovyDocType || 'Document',
    documentNumber: data.documentNumber || data.id || '',
    issuedDate: data.issuedDate || today,
    issuedBy: data.issuedBy || (sess && sess.name) || 'system'
  });

  if (data.title) {
    _renderTitleBlock(doc, {
      title: data.title,
      subtitle: data.subtitle || '',
      startY: doc.__groovyY
    });
  }

  const body = _stripHtml(data.bodyHtml);
  const P = _pageBox(doc);
  let y = (doc.__groovyY || P.marginTop) + 14;
  if (body) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
    const maxY = P.pageHeight - P.marginBottom - 28;
    const lineH = 16;
    body.split('\n').forEach((para) => {
      if (para.trim() === '') { y += lineH * 0.6; return; }
      const lines = doc.splitTextToSize(para, P.contentWidth);
      lines.forEach((ln) => {
        if (y > maxY) { doc.addPage(); y = P.marginTop + 8; }
        doc.text(ln, P.marginLeft, y);
        y += lineH;
      });
    });
  } else {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.greyAccent);
    doc.text('(No body content provided.)', P.marginLeft, y);
  }
  doc.__groovyY = y;
}

/* ── Stock Transfer variant ────────────────────────────────────────────────
   Faizan's finished-goods handoff receipt: header + title + info table +
   an items-by-size table with a bold total (the summary), + issue/receive
   signatures. English-only (urduLevel 'minimal') — an internal transfer doc.
   data: { poId, poName, productCode, items:[{size,qty}], total, fromLabel,
           toLabel, documentNumber/id, issuedBy, issuedDate }. */
function _renderStockTransfer(doc, data) {
  data = data || {};
  const sess = (typeof session !== 'undefined' && session) ? session : null;
  const today = new Date().toLocaleDateString('en-GB');
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth;
  const by = data.issuedBy || (sess && sess.name) || 'system';

  _renderHeader(doc, {
    documentType: doc.__groovyDocType || 'Stock Transfer',
    documentNumber: data.documentNumber || data.id || '',
    issuedDate: data.issuedDate || today,
    issuedBy: by
  });
  _renderTitleBlock(doc, {
    title: 'STOCK TRANSFER',
    subtitle: (data.poId || '') + (data.poName ? ('  —  ' + data.poName) : ''),
    startY: doc.__groovyY
  });
  _renderInfoTable(doc, {
    startY: doc.__groovyY + 8,
    rows: [
      { labelEn: 'PO Number', value: data.poId || '—', labelEn2: 'Article', value2: data.productCode || '—' },
      { labelEn: 'From', value: data.fromLabel || 'Packing (Faizan)', labelEn2: 'To', value2: data.toLabel || 'Warehouse' },
      { labelEn: 'Booked by', value: by, labelEn2: 'Date', value2: data.issuedDate || today }
    ]
  });

  _renderSectionHeader(doc, { titleEn: 'Items transferred' });
  let y = doc.__groovyY + 4;
  const items = data.items || [];
  const col1 = W * 0.6;
  const line = _pc(PRINT_COLORS.greyLine), shade = _pc(PRINT_COLORS.greyShade);
  const rowH = 22;
  // Header
  doc.setFillColor(shade[0], shade[1], shade[2]); doc.rect(L, y, W, rowH, 'F');
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
  doc.text('SIZE', L + 8, y + 14); doc.text('QTY', L + col1 + 8, y + 14);
  y += rowH;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
  items.forEach(function (it) {
    if (y + rowH > PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 60) { doc.addPage(); y = PRINT_LAYOUT.marginTop; }
    doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.25); doc.rect(L, y, W, rowH, 'S');
    doc.text(String(it.size || ''), L + 8, y + 14);
    doc.text(String(it.qty || 0), L + col1 + 8, y + 14);
    y += rowH;
  });
  // Total
  const total = data.total != null ? data.total : items.reduce(function (a, it) { return a + (Number(it.qty) || 0); }, 0);
  doc.setFillColor(shade[0], shade[1], shade[2]); doc.rect(L, y, W, rowH, 'F');
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text('TOTAL PIECES', L + 8, y + 14); doc.text(String(total), L + col1 + 8, y + 14);
  y += rowH;
  doc.__groovyY = y;

  _renderSignatureRow(doc, { roleEn: 'Issued by', roleUr: '', name: by, startY: doc.__groovyY });
  _renderSignatureRow(doc, { roleEn: 'Received by', roleUr: '', name: '', startY: doc.__groovyY });
}

/* ── Exit Settlement variant (Employee exit, phase 3, Dec 2026) ────────────
   The final settlement of a person who is leaving, as a PRINTED STATEMENT (a payslip cannot end on a last working day). English only.
   The engine draws what js/hrm-exit.js `hexitStatementData` built and computes NO figure. A settlement that is not yet approved is stamped DRAFT.
   data: { employeeName, employeeCode, designation, joinDate, typeLabel, noticeGivenDate, lastWorkingDay, reason, statusLabel, approved,
           lines:[{label,detail,amount,kind}] (amount already text), netText, outstanding:[text], warnings:[text], accountantNote,
           checklist:[{label,done,who,when,note}], preparedBy, approvedBy, documentNumber, issuedBy, issuedDate }. */
function _renderExitSettlement(doc, data) {
  data = data || {};
  const sess = (typeof session !== 'undefined' && session) ? session : null;
  const today = new Date().toLocaleDateString('en-GB');
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth;
  const bottom = PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 30;
  const by = data.issuedBy || (sess && sess.name) || 'system';
  const line = _pc(PRINT_COLORS.greyLine), shade = _pc(PRINT_COLORS.greyShade);
  const S = function (v) { return v == null ? '' : String(v); };
  const need = function (y, h) { if (y + h > bottom) { doc.addPage(); return PRINT_LAYOUT.marginTop; } return y; };

  _renderHeader(doc, {
    documentType: doc.__groovyDocType || 'Exit Settlement',
    documentNumber: data.documentNumber || '',
    issuedDate: data.issuedDate || today,
    issuedBy: by
  });
  _renderTitleBlock(doc, {
    title: data.approved ? 'FINAL SETTLEMENT' : 'FINAL SETTLEMENT — DRAFT, NOT APPROVED',
    subtitle: S(data.employeeName) + (data.designation ? ('  —  ' + data.designation) : ''),
    startY: doc.__groovyY
  });
  _renderInfoTable(doc, {
    startY: doc.__groovyY + 8,
    rows: [
      { labelEn: 'Employee', value: S(data.employeeName) || '—', labelEn2: 'Code', value2: S(data.employeeCode) || '—' },
      { labelEn: 'Exit type', value: S(data.typeLabel) || '—', labelEn2: 'Joined', value2: S(data.joinDate) || '—' },
      { labelEn: 'Notice given', value: S(data.noticeGivenDate) || '—', labelEn2: 'Last working day', value2: S(data.lastWorkingDay) || '—' },
      { labelEn: 'Reason', value: S(data.reason) || '—', labelEn2: 'Exit status', value2: S(data.statusLabel) || '—' }
    ]
  });

  _renderSectionHeader(doc, { titleEn: 'Settlement' });
  let y = doc.__groovyY + 4;
  const c1 = W * 0.30, c2 = W * 0.46, c3 = W - c1 - c2;
  const rowsIn = Array.isArray(data.lines) ? data.lines : [];
  const heads = function () {
    doc.setFillColor(shade[0], shade[1], shade[2]); doc.rect(L, y, W, 20, 'F');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    doc.text('ITEM', L + 6, y + 13); doc.text('DETAIL', L + c1 + 6, y + 13); doc.text('AMOUNT', L + W - 6, y + 13, { align: 'right' });
    y += 20;
  };
  heads();
  rowsIn.forEach(function (r) {
    const strong = r.kind === 'total' || r.kind === 'sub';
    _setFont(doc, PRINT_FONTS.bodyRegular, strong ? 'bold' : 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    const lab = doc.splitTextToSize(S(r.label), c1 - 12);
    const det = doc.splitTextToSize(S(r.detail), c2 - 12);
    const h = Math.max(lab.length, det.length, 1) * 12 + 8;
    const before = y; y = need(y, h);
    if (y !== before) heads();
    if (strong) { doc.setFillColor(shade[0], shade[1], shade[2]); doc.rect(L, y, W, h, 'F'); }
    doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.25); doc.rect(L, y, W, h, 'S');
    _setFont(doc, PRINT_FONTS.bodyRegular, strong ? 'bold' : 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    doc.text(lab, L + 6, y + 13);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.greyAccent);
    doc.text(det, L + c1 + 6, y + 13);
    _setFont(doc, PRINT_FONTS.bodyRegular, strong ? 'bold' : 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
    doc.text(S(r.amountText), L + W - 6, y + 13, { align: 'right' });
    y += h;
  });
  y += 8;

  const notes = [].concat(Array.isArray(data.outstanding) ? data.outstanding : [], Array.isArray(data.warnings) ? data.warnings : []);
  if (notes.length) {
    y = need(y, 24);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    doc.text('NOTES', L, y + 10); y += 16;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    notes.forEach(function (n) {
      const ls = doc.splitTextToSize('•  ' + S(n), W);
      y = need(y, ls.length * 12 + 2);
      doc.text(ls, L, y + 10); y += ls.length * 12 + 2;
    });
    y += 6;
  }

  y = need(y, 40);
  doc.__groovyY = y;
  _renderSectionHeader(doc, { titleEn: 'Clearance' });
  y = doc.__groovyY + 4;
  (Array.isArray(data.checklist) ? data.checklist : []).forEach(function (c) {
    const txt = (c.done ? '[x]  ' : '[  ]  ') + S(c.label) + (c.done ? ('   —   ' + S(c.who) + ', ' + S(c.when)) : '   —   not cleared') + (c.note ? ('   (' + S(c.note) + ')') : '');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    const ls = doc.splitTextToSize(txt, W);
    y = need(y, ls.length * 12 + 2);
    doc.text(ls, L, y + 10); y += ls.length * 12 + 2;
  });
  y += 6;
  if (data.accountantNote) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'italic', PRINT_SIZES.bodySmall, PRINT_COLORS.greyAccent);
    const ls = doc.splitTextToSize(S(data.accountantNote), W);
    y = need(y, ls.length * 12 + 2);
    doc.text(ls, L, y + 10); y += ls.length * 12 + 2;
  }
  y = need(y, 100);
  doc.__groovyY = y;
  _renderSignatureRow(doc, { roleEn: 'Prepared by', roleUr: '', name: S(data.preparedBy), startY: doc.__groovyY });
  _renderSignatureRow(doc, { roleEn: 'Approved by', roleUr: '', name: S(data.approvedBy), startY: doc.__groovyY });
  _renderSignatureRow(doc, { roleEn: 'Received by employee', roleUr: '', name: '', startY: doc.__groovyY });
}

/* ── Employee purchase bill (Dec 2026) ─────────────────────────────────────
   One A4 portrait bill for a staff-discount purchase (Fulfilment ▸ Purchases).
   English only (printDocument forces urduLevel 'none'); no figure is computed
   here: every amount is a STORED one handed in by js/purchases-core.js
   pbuyBillData. data: {billNumber,billDate 'YYYY-MM-DD',employeeName,
   employeeCode,grade,recordedBy,void:null|{by,at,reason},items:[{articleName,
   sku,qty,unitPrice,discountPct,listTotal,discount,finalPrice}],totals:
   {listTotal,discount,finalPrice},note,purchaseIds}. Rows paginate; the totals
   and the two signature blocks are measured and kept together on one page. */
const _EPB_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function _epbDay(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v == null ? '' : v));
  if (!m || +m[2] < 1 || +m[2] > 12) return String(v == null ? '' : v);
  return +m[3] + ' ' + _EPB_MONTHS[+m[2] - 1] + ' ' + m[1];
}
function _epbRs(n) {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-' : '') + 'Rs ' + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function _renderEmployeePurchaseBill(doc, data) {
  data = data || {};
  const P = _pageBox(doc);
  const L = P.marginLeft, W = P.contentWidth, R = L + W;
  const items = Array.isArray(data.items) ? data.items : [];
  const tot = data.totals || {};
  const isVoid = !!data.void;
  const line = _pc(PRINT_COLORS.greyLine), shade = _pc(PRINT_COLORS.greyShade), shadeL = _pc(PRINT_COLORS.greyShadeLight);
  const red = _pc(PRINT_COLORS.red), ink = _pc(PRINT_COLORS.text);
  const bottom = P.pageHeight - P.marginBottom - 24;
  const day = _epbDay(data.billDate);

  _renderHeader(doc, {
    documentType: doc.__groovyDocType || 'Employee Purchase Bill',
    documentNumber: data.billNumber || '',
    issuedDate: day || 'not stated',
    issuedBy: data.recordedBy || 'not stated'
  });
  _renderTitleBlock(doc, {
    title: 'EMPLOYEE PURCHASE BILL',
    subtitle: 'Staff discount purchase' + (data.grade ? ' at grade ' + data.grade : ''),
    startY: doc.__groovyY
  });
  let y = doc.__groovyY + 6;

  // VOID stamp: a red box that says who, when and why; the figures below stay readable.
  if (isVoid) {
    const v = data.void || {};
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.red);
    const why = [];
    why.push('Voided' + (v.at ? ' on ' + _epbDay(new Date(v.at + 5 * 3600000).toISOString().slice(0, 10)) : '') + (v.by ? ' by ' + v.by : '') + '.');
    if (v.reason) doc.splitTextToSize('Reason: ' + v.reason, W - 110).forEach(function (t) { why.push(t); });
    why.push('This bill is cancelled and the amount below is not payable.');
    const h = Math.max(40, 14 + why.length * 12);
    doc.setDrawColor(red[0], red[1], red[2]); doc.setLineWidth(2); doc.rect(L, y, W, h, 'S');
    _setFont(doc, PRINT_FONTS.display, 'bold', 26, PRINT_COLORS.red);
    doc.text('VOID', L + 14, y + 28);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.red);
    why.forEach(function (t, i) { doc.text(t, L + 100, y + 18 + i * 12); });
    y += h + 10;
  }

  // Employee block: label / value cells (compact; the shared info table reserves an Urdu line this sheet never draws).
  const cells = [
    ['Employee name', data.employeeName || ''], ['Employee code', data.employeeCode || ''],
    ['Discount grade', data.grade || ''], ['Bill date', day],
    ['Bill number', data.billNumber || ''], ['Recorded by', data.recordedBy || '']
  ];
  const cw = [W * 0.17, W * 0.33, W * 0.17, W * 0.33], rowH = 24;
  doc.setLineWidth(0.25);
  for (let r = 0; r < cells.length; r += 2) {
    for (let c = 0; c < 2; c++) {
      const cell = cells[r + c]; if (!cell) continue;
      const x0 = L + (c ? cw[0] + cw[1] : 0);
      doc.setFillColor(shadeL[0], shadeL[1], shadeL[2]); doc.rect(x0, y, cw[0], rowH, 'F');
      doc.setDrawColor(line[0], line[1], line[2]);
      doc.rect(x0, y, cw[0], rowH, 'S'); doc.rect(x0 + cw[0], y, cw[1], rowH, 'S');
      _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
      doc.text(cell[0], x0 + 6, y + 15, { maxWidth: cw[0] - 10 });
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', cell[0] === 'Bill number' ? 9 : PRINT_SIZES.body, PRINT_COLORS.text);
      doc.text(String(cell[1]), x0 + cw[0] + 6, y + 15, { maxWidth: cw[1] - 10 });
    }
    y += rowH;
  }
  if ((data.purchaseIds || []).length > 1) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.greyAccent);
    doc.splitTextToSize('Purchase ids: ' + data.purchaseIds.join(', '), W).forEach(function (t) { doc.text(t, L, y + 11); y += 10; });
    y += 2;
  }
  y += 6;

  // Items table: # | Article | Qty | Unit price | List total | Disc % | Discount | Net
  const cols = [22, 168, 30, 62, 68, 40, 60, 73];
  const colX = [L]; cols.forEach(function (w, i) { colX.push(colX[i] + w); });
  const heads = ['#', 'ARTICLE', 'QTY', 'UNIT PRICE', 'LIST TOTAL', 'DISC %', 'DISCOUNT', 'NET'];
  const head = function () {
    doc.setFillColor(shade[0], shade[1], shade[2]); doc.rect(L, y, W, 22, 'F');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 8.5, PRINT_COLORS.text);
    heads.forEach(function (t, i) {
      if (i < 2) doc.text(t, colX[i] + 5, y + 14);
      else doc.text(t, colX[i + 1] - 5, y + 14, { align: 'right' });
    });
    y += 22;
  };
  head();
  items.forEach(function (it, idx) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    const nameLines = doc.splitTextToSize(String(it.articleName || ''), cols[1] - 10).slice(0, 3);
    const h = Math.max(24, 8 + nameLines.length * 11 + (it.sku ? 11 : 0));
    if (y + h > bottom) { doc.addPage(); y = P.marginTop; head(); }
    doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.25); doc.rect(L, y, W, h, 'S');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    doc.text(String(idx + 1), colX[0] + 5, y + 15);
    nameLines.forEach(function (t, i) { doc.text(t, colX[1] + 5, y + 14 + i * 11); });
    if (it.sku) {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.greyAccent);
      doc.text('SKU ' + it.sku, colX[1] + 5, y + 14 + nameLines.length * 11);
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    }
    const vals = [String(it.qty), _epbRs(it.unitPrice), _epbRs(it.listTotal), String(it.discountPct) + '%', _epbRs(it.discount), _epbRs(it.finalPrice)];
    vals.forEach(function (t, i) {
      if (i === 5) _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
      doc.text(t, colX[i + 3] - 5, y + 15, { align: 'right' });
    });
    y += h;
  });
  y += 10;

  // Totals + the two signature blocks are kept together on one page.
  const totH = 3 * 20 + 6, sigH = 170;
  if (y + totH + sigH > bottom) { doc.addPage(); y = P.marginTop; }
  const bx = L + W - 270;
  const tRow = function (label, val, strong) {
    if (strong) { doc.setFillColor(shade[0], shade[1], shade[2]); doc.rect(bx, y, 270, 24, 'F'); }
    doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(strong ? 0.9 : 0.25);
    doc.rect(bx, y, 270, strong ? 24 : 20, 'S');
    _setFont(doc, PRINT_FONTS.bodyRegular, strong ? 'bold' : 'normal', strong ? PRINT_SIZES.sectionTitle : PRINT_SIZES.body, PRINT_COLORS.text);
    doc.text(label, bx + 8, y + (strong ? 16 : 14));
    doc.text(val, bx + 262, y + (strong ? 16 : 14), { align: 'right' });
    y += strong ? 24 : 20;
  };
  tRow('Total at list price', _epbRs(tot.listTotal));
  tRow('Discount received', _epbRs(tot.discount));
  tRow(isVoid ? 'Net (void, not payable)' : 'NET PAYABLE BY EMPLOYEE', _epbRs(tot.finalPrice), true);
  y += 14;

  if (data.note) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.greyAccent);
    doc.splitTextToSize('Note: ' + data.note, W).slice(0, 3).forEach(function (t) { doc.text(t, L, y + 8); y += 12; });
    y += 4;
  }

  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
  doc.text('The employee confirms the items above were received and the net amount is correct.', L, y + 8);
  y += 26;

  // Two signature blocks, side by side: signature, name and date lines for each.
  const bw = (W - 24) / 2;
  [['FULFILMENT TEAM MEMBER', L], ['EMPLOYEE / CUSTOMER', L + bw + 24]].forEach(function (b) {
    const x = b[1];
    _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    doc.text(b[0], x, y);
    doc.setDrawColor(ink[0], ink[1], ink[2]); doc.setLineWidth(0.6);
    ['Signature', 'Name', 'Date'].forEach(function (f, i) {
      const ly = y + 14 + (i + 1) * 36;
      doc.line(x, ly, x + bw, ly);
    });
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8.5, PRINT_COLORS.greyAccent);
    ['Signature', 'Name', 'Date'].forEach(function (f, i) {
      doc.text(f, x, y + 14 + (i + 1) * 36 + 10);
    });
  });
  doc.__groovyY = y + 130;
}

/* ── Gate Pass variant ─────────────────────────────────────────────────────
   English-only transit document (Phase 2, Dec 2026). Uses _renderHeader and
   the per-page footer (_stampFooters) and its own measured blocks below.
   printDocument forces urduLevel 'none' for this type: the Urdu font is
   never fetched or embedded. */

function _gpTo12(h, mi) {
  const ap = h >= 12 ? 'PM' : 'AM';
  let hh = h % 12; if (hh === 0) hh = 12;
  return hh + ':' + String(mi).padStart(2, '0') + ' ' + ap;
}
/* Tolerant DD - MM - YYYY formatter; unparseable → original; empty → em-dash. */
function _gpFmtDate(v) {
  if (v == null || v === '') return '—';
  let d = null, m;
  if (v instanceof Date) d = v;
  else {
    const s = String(v).trim();
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) d = new Date(+m[1], +m[2] - 1, +m[3]);
    else if ((m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/))) d = new Date(+m[3], +m[2] - 1, +m[1]);
    else { const t = Date.parse(s); if (!isNaN(t)) d = new Date(t); }
  }
  if (!d || isNaN(d.getTime())) return String(v);
  return String(d.getDate()).padStart(2, '0') + ' - ' +
    String(d.getMonth() + 1).padStart(2, '0') + ' - ' + d.getFullYear();
}
/* Tolerant 12-hour formatter; already-12h passes through; empty → em-dash. */
function _gpFmtTime(v) {
  if (v == null || v === '') return '—';
  const s = String(v).trim();
  if (/[ap]\.?\s?m/i.test(s)) return s;
  let m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return _gpTo12(+m[1], +m[2]);
  const t = Date.parse(s);
  if (!isNaN(t)) { const d = new Date(t); return _gpTo12(d.getHours(), d.getMinutes()); }
  return String(v);
}
function _gpDash(v) {
  return (v == null || String(v).trim() === '') ? '—' : String(v);
}

/* ── Gate Pass layout (Phase 2, Dec 2026) ──────────────────────────────────
   ENGLISH ONLY: no Urdu string is drawn and printDocument never fetches the
   Urdu font for a gate pass. Page rule (owner): a pass with up to
   GP_PDF_ONE_PAGE_LINES lines prints on exactly ONE page; a longer pass flows
   onto more pages, the table head repeats, every page names the GP number
   (header / "continued" head) and "Page n of N" (footer), and the totals and
   the signature blocks sit on the LAST page only.
   A "line" = one LOGICAL row of the items table: a fabric row (one per fabric,
   plus the rib row), an item line, a size row (garments), or the row of the
   underlying table of a sale pass. A long cell wraps inside its row (capped,
   then an ellipsis); roll codes, the cut by size and remarks are text blocks,
   not lines. The blocks are MEASURED before anything is drawn; if a short pass
   does not fit one page at the comfortable density a tighter tier is used. */
const GP_PDF_ROLL_CODES_ONE_PAGE = 30; // above this many roll codes the roll list flows onto further pages
const GP_PDF_ONE_PAGE_LINES = 10;   // a later phase reads this from Gate Pass settings
// Gate Pass settings (js/gp-parties.js) may carry a different limit. Absent, unread or out of range: the constant above, exactly as before.
function _gpOnePageLines() {
  try { if (typeof gppPdfOnePageLines === 'function') { const n = gppPdfOnePageLines(); if (Number.isInteger(n) && n >= 1 && n <= 50) return n; } } catch (e) { /* use the constant */ }
  return GP_PDF_ONE_PAGE_LINES;
}
const _GP_REASON_TXT = { process: 'For process', sale: 'Sale', return_vendor: 'Return to vendor', other: 'Other' };
const _GP_TIERS = [
  { id: 'comfortable', fs: 10, rowH: 18, wrap: 3, det: 2, banner: 28, sigH: 72, gap: 10, caps: { all: 1e6, part: 2, size: 2, rem: 4 } },
  { id: 'compact', fs: 9.5, rowH: 15, wrap: 2, det: 1, banner: 24, sigH: 60, gap: 6, caps: { all: 1e6, part: 1, size: 2, rem: 2 } },
  { id: 'minimal', fs: 9, rowH: 14, wrap: 1, det: 1, banner: 22, sigH: 54, gap: 4, caps: { all: 1e6, part: 1, size: 1, rem: 1 } }
];
const _GP_HDR_END = 86;      // y below _renderHeader on page 1
const _GP_CONT_END = 78;     // y below the "continued" head on later pages
const _GP_BODY_BOTTOM = 790; // the footer baseline is 806

function _gpStr(v) { return v == null ? '' : String(v).trim(); }
function _gpIsMetres(u) { return /^(m|meter|meters|metre|metres)$/i.test(_gpStr(u)); }
function _gpMoney(n) {
  const r = Math.round(Number(n) || 0);
  return 'Rs ' + String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/* The unit of a goods (non-stock) pass: the stored qtyUnit (pcs / m / kg), else pcs.
   Read only; the stored value is never rewritten. */
function _gpGoodsUnit(d) {
  const u = _gpStr(d && d.qtyUnit).toLowerCase();
  if (_gpIsMetres(u)) return 'm';
  if (u === 'kg' || u === 'kgs') return 'kg';
  return 'pcs';
}

/* What kind of pass is this? Reads only stored fields. */
function _gpDocKind(d) {
  d = d || {};
  const t = _gpStr(d.gpType).toLowerCase();
  const reason = _gpStr(d.gpReason);
  const items = Array.isArray(d.items) ? d.items : [];
  let type = (t === 'fabric' || t === 'item' || t === 'garments') ? t : null;
  if (!type) {
    if (Array.isArray(d.assetItems) && d.assetItems.length) type = 'item';
    else if (items.some((it) => it && it.size != null)) type = 'garments';
    else if ((Array.isArray(d.fabrics) && d.fabrics.length) || d.fabricQty != null || d.fabricType) type = 'fabric';
    else type = 'other';
  }
  const sale = reason === 'sale' || (!!d.sale && typeof d.sale === 'object');
  // A fabric issue (Fabric page) is a fabric pass with no reason that names a
  // PO / cutting master / fabrics list; an outward fabric pass always has a reason.
  const issue = type === 'fabric' && !reason && !sale &&
    !!(_gpStr(d.poId) || _gpStr(d.cutMaster) || (Array.isArray(d.fabrics) && d.fabrics.length));
  return { type: type, reason: reason, sale: sale, issue: issue };
}
function _gpBanner(k) {
  if (k.issue) return 'FABRIC ISSUE · TO CUTTING';
  const noun = { fabric: 'FABRIC', item: 'ITEMS', garments: 'GARMENTS' }[k.type];
  if (k.sale) return 'GATE PASS · SALE' + (noun ? ' · ' + noun : '');
  const base = { fabric: 'FABRIC OUT', item: 'ITEMS OUT', garments: 'GARMENTS OUT' }[k.type] || 'OUTWARD';
  const suf = k.reason === 'process' ? ' · FOR PROCESS' : (k.reason === 'return_vendor' ? ' · RETURN TO VENDOR' : '');
  return 'GATE PASS · ' + base + suf;
}

/* The items table: columns + logical rows (arrays of strings) + totals. */
function _gpTable(d, k) {
  const items = Array.isArray(d.items) ? d.items : [];
  let cols, rows = [];
  if (k.type === 'item' && Array.isArray(d.assetItems)) {
    const gu = _gpGoodsUnit(d);
    cols = [{ en: '#', w: 28 }, { en: 'Item', w: 315 }, { en: gu === 'pcs' ? 'Qty' : 'Qty (' + gu + ')', w: 90 }, { en: 'Returnable', w: 90 }];
    rows = d.assetItems.map((it, i) => [i + 1, _gpDash(it && it.name), _gpDash(it && it.qty), it && it.returnable ? 'Yes' : 'No']);
  } else if (k.type === 'fabric') {
    const fabs = (Array.isArray(d.fabrics) && d.fabrics.length) ? d.fabrics
      : [{ fabType: d.fabricType, gsm: d.fabricGsm, color: d.fabricColor, rollsCount: d.rollsCount != null ? d.rollsCount : (Array.isArray(d.rollCodes) ? d.rollCodes.length : undefined), weight: d.fabricQty, unit: d.fabricUnit }];
    const nM = fabs.filter((f) => _gpIsMetres(f && f.unit)).length;
    const head = nM === 0 ? 'Weight' : (nM === fabs.length ? 'Length' : 'Weight / Length');
    cols = [{ en: '#', w: 28 }, { en: 'Fabric', w: 275 }, { en: 'Rolls', w: 100 }, { en: head, w: 120 }];
    rows = fabs.map((f, i) => {
      f = f || {};
      const label = [f.fabType, f.gsm ? f.gsm + 'gsm' : '', f.color].filter(Boolean).join(' ');
      const rc = f.rollsCount != null ? f.rollsCount : (Array.isArray(f.rollCodes) ? f.rollCodes.length : undefined);
      return [i + 1, _gpDash(label || d.article), _gpDash(rc) + (Number(rc) === 1 ? ' roll' : ' rolls'), _gpDash(f.weight) + ' ' + (f.unit || 'kg')];
    });
    const rw = Number(d.ribWeight) || 0, rr = Number(d.ribRolls) || 0;
    if (d.ribType || rw > 0 || rr > 0) {
      const fu = _gpStr(fabs[0] && fabs[0].unit);
      const rl = ['Rib', [d.ribType, d.ribGsm ? d.ribGsm + 'gsm' : '', d.ribColor].filter(Boolean).join(' ')].filter(Boolean).join(' — ');
      const rn = rr || (Array.isArray(d.ribRollCodes) ? d.ribRollCodes.length : '');
      rows.push([rows.length + 1, rl, _gpDash(rn) + (Number(rn) === 1 ? ' roll' : ' rolls'), rw ? rw + (!fu || !_gpIsMetres(fu) ? ' kg' : '') : '—']);
    }
  } else if (k.type === 'garments' || items.some((it) => it && it.size != null)) {
    const nz = items.filter((it) => it && ((Number(it.units) || 0) > 0 || (Array.isArray(it.bundles) && it.bundles.length)));
    const use = nz.length ? nz : items;
    const hasW = use.some((it) => it && Number(it.weight) > 0);
    const gu = _gpGoodsUnit(d), uh = gu === 'pcs' ? 'Units' : 'Qty (' + gu + ')';
    cols = hasW ? [{ en: '#', w: 28 }, { en: 'Size', w: 110 }, { en: 'Bundles', w: 200 }, { en: uh, w: 90 }, { en: 'Weight', w: 95 }]
      : [{ en: '#', w: 28 }, { en: 'Size', w: 150 }, { en: 'Bundles', w: 215 }, { en: uh, w: 130 }];
    rows = use.map((it, i) => {
      it = it || {};
      const r = [i + 1, _gpDash(it.size), _gpDash(Array.isArray(it.bundles) ? it.bundles.join('-') : ''), _gpDash(it.units)];
      if (hasW) r.push(_gpDash(it.weight));
      return r;
    });
  } else {
    const gu = _gpGoodsUnit(d);
    cols = [{ en: '#', w: 28 }, { en: 'Article', w: 207 }, { en: 'Spec', w: 120 }, { en: gu === 'pcs' ? 'Units' : 'Qty (' + gu + ')', w: 84 }, { en: 'Weight', w: 84 }];
    rows = items.map((it, i) => [i + 1, _gpDash((it && (it.article || it.name)) || d.article), _gpDash((it && (it.spec || it.size)) || d.spec), _gpDash(it && (it.units != null ? it.units : it.qty)), _gpDash(it && it.weight)]);
  }
  return { cols: cols, rows: rows };
}

/* Totals strip boxes: [{label, value, strong}] */
function _gpTotals(d, k, tbl) {
  const boxes = [];
  const items = Array.isArray(d.items) ? d.items : [];
  let qty = null, unitTxt = 'pcs';
  if (k.type === 'fabric') {
    const fabs = (Array.isArray(d.fabrics) && d.fabrics.length) ? d.fabrics : [{ weight: d.fabricQty, unit: d.fabricUnit, rollsCount: d.rollsCount }];
    const nM = fabs.filter((f) => f && _gpIsMetres(f.unit)).length;
    const label = nM === 0 ? 'TOTAL WEIGHT' : (nM === fabs.length ? 'TOTAL LENGTH' : 'TOTAL WEIGHT / LENGTH');
    let val;
    const stored = d.fabricQty != null && d.fabricQty !== '' && isFinite(Number(d.fabricQty));
    if ((nM === 0 || nM === fabs.length) && stored) {
      unitTxt = _gpStr(d.fabricUnit) || _gpStr(fabs[0] && fabs[0].unit) || 'kg';
      qty = Number(d.fabricQty); val = qty + ' ' + unitTxt;
    } else {
      let kg = 0, m = 0;
      fabs.forEach((f) => { const w = Number(f && f.weight) || 0; if (f && _gpIsMetres(f.unit)) m += w; else kg += w; });
      val = [kg ? (+kg.toFixed(2)) + ' kg' : '', m ? (+m.toFixed(2)) + ' m' : ''].filter(Boolean).join(' + ') || '—';
    }
    boxes.push({ label: label, value: val, strong: true });
    const rolls = d.rollsCount != null ? d.rollsCount : (Array.isArray(d.rollCodes) ? d.rollCodes.length : fabs.reduce((s, f) => s + (Number(f && f.rollsCount) || 0), 0));
    boxes.push({ label: 'ROLLS', value: String(rolls) });
    if (k.issue) {
      if (Number(d.cutQty) > 0) boxes.push({ label: 'CUT QTY', value: d.cutQty + ' pcs' });
      if (Number(d.totalBundles) > 0) boxes.push({ label: 'BUNDLES', value: String(d.totalBundles) });
    }
  } else if (k.type === 'item') {
    const list = Array.isArray(d.assetItems) ? d.assetItems : [];
    qty = list.length ? list.reduce((s, it) => s + (Number(it && it.qty) || 0), 0) : (Number(d.totalUnits) || 0);
    const giu = _gpGoodsUnit(d); unitTxt = giu;
    boxes.push({ label: 'TOTAL QTY', value: String(qty) + (giu === 'pcs' ? '' : ' ' + giu), strong: true });
    if (list.length) boxes.push({ label: 'RETURNABLE LINES', value: list.filter((it) => it && it.returnable).length + ' of ' + list.length });
  } else if (k.type === 'garments') {
    qty = d.totalUnits != null && isFinite(Number(d.totalUnits)) ? Number(d.totalUnits) : items.reduce((s, it) => s + (Number(it && it.units) || 0), 0);
    const tb = d.totalBundles != null && isFinite(Number(d.totalBundles)) ? Number(d.totalBundles)
      : items.reduce((s, it) => s + (Number(it && it.bundleCount) || (Array.isArray(it && it.bundles) ? it.bundles.length : 0)), 0);
    const ggu = _gpGoodsUnit(d); unitTxt = ggu;
    boxes.push({ label: ggu === 'm' ? 'TOTAL LENGTH' : (ggu === 'kg' ? 'TOTAL WEIGHT' : 'TOTAL UNITS'), value: String(qty) + (ggu === 'pcs' ? '' : ' ' + ggu), strong: true });
    if (tb) boxes.push({ label: 'TOTAL BUNDLES', value: String(tb) });
    if (Number(d.boras) > 0) boxes.push({ label: 'BORAS', value: String(d.boras) });
  } else {
    qty = items.reduce((s, it) => s + (Number(it && (it.units != null ? it.units : it.qty)) || 0), 0);
    const wt = items.reduce((s, it) => s + (Number(it && it.weight) || 0), 0);
    boxes.push({ label: 'TOTAL UNITS', value: String(qty), strong: true });
    if (wt) boxes.push({ label: 'TOTAL WEIGHT', value: wt + ' kg' });
  }
  if (k.sale && d.sale && typeof d.sale === 'object') {
    const su = _gpStr(d.sale.unit) || unitTxt;
    if (Number(d.sale.rate) > 0) boxes.push({ label: 'RATE', value: 'Rs ' + d.sale.rate + ' / ' + su });
    if (d.sale.amount != null && isFinite(Number(d.sale.amount))) boxes.push({ label: 'AMOUNT (Rs)', value: _gpMoney(d.sale.amount), amount: true });
  }
  return boxes;
}

/* Detail cells: [{label, value}] — only stored values; no invented fields. */
function _gpDetails(d, k) {
  const c = [];
  const add = (l, v, always) => { const s = _gpStr(v); if (s || always) c.push({ label: l, value: s || '—' }); };
  const sess = (typeof session !== 'undefined' && session) ? session : null;
  const issuer = _gpStr(d.issuedBy || d.issuer || d.name) || (sess ? _gpStr(sess.name) : '');
  add('Date', d.date ? _gpFmtDate(d.date) : '', true);
  if (_gpStr(d.time)) add('Time', _gpFmtTime(d.time));
  add('Type', k.issue ? 'Fabric issue' : ({ fabric: 'Fabric', item: 'Items / assets', garments: 'Garments' }[k.type] || 'Outward'));
  if (k.issue) add('Reason', 'To cutting');
  else if (k.reason) add('Reason', _GP_REASON_TXT[k.reason] || k.reason);
  add(k.sale ? 'Customer' : 'Destination', d.destination || d.dest, true);
  if (k.sale && d.sale) { add('Customer phone', d.sale.phone); add('Paid into', d.saleAccountLabel || d.sale.account); }
  if (k.reason === 'return_vendor') add('Return to vendor', d.sourceVendor);
  add('Issued by', issuer, true);
  const person = _gpStr(d.person || d.recipientName);
  if (person && person !== issuer) add('Person', person);
  const po = _gpStr(d.poId);
  add('PO', /^\d+$/.test(po) ? 'PO-' + po.padStart(3, '0') : po);
  if (k.issue) { add('Article', d.articleName || d.article, true); add('Article code', d.articleCode); }
  else add('Article', d.article || d.articleName, true);
  if (!(k.issue && _gpStr(d.poId))) add('Specification', d.spec);
  add('Cutting master', d.cutMaster);
  add('Purpose', d.purpose);
  if (k.issue && Number(d.avgConsumption) > 0) add('Avg consumption', d.avgConsumption + ' ' + (_gpStr(d.consumptionUnit) || _gpStr(d.fabricUnit) || 'kg') + ' / pc');
  if (!k.issue && !k.sale && typeof d.expectReturn === 'boolean') {
    // a pass that is fully back or closed short no longer waits, but its paper keeps the day it was given
    add('Expected back', d.expectReturn || d.closedAt || d.closedShort ? ('Yes' + (_gpStr(d.expectedBack) ? ' — by ' + _gpFmtDate(d.expectedBack) : '')) : 'No (one way)');
  }
  return c;
}

/* Wrap text to a width: breaks over-long tokens, caps the lines with an ellipsis. */
function _gpWrap(doc, text, w, maxLines) {
  const s = _gpStr(text).replace(/\s+/g, ' ');
  if (!s) return [''];
  const lines = [];
  let cur = '';
  s.split(' ').forEach((word) => {
    while (word && doc.getTextWidth(word) > w) {
      let cut = word.length;
      while (cut > 1 && doc.getTextWidth(word.slice(0, cut)) > w) cut--;
      if (cur) { lines.push(cur); cur = ''; }
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    if (!word) return;
    const cand = cur ? cur + ' ' + word : word;
    if (doc.getTextWidth(cand) <= w) cur = cand;
    else { lines.push(cur); cur = word; }
  });
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let l = lines[maxLines - 1];
    while (l && doc.getTextWidth(l + '…') > w) l = l.slice(0, -1);
    lines[maxLines - 1] = l + '…';
  }
  return lines;
}
/* A comma list wrapped to maxLines; a cut list ends "+K more". */
function _gpWrapList(doc, items, w, maxLines) {
  const all = items.map(_gpStr).filter(Boolean);
  let lines = _gpWrap(doc, all.join(', '), w, 1000);
  if (lines.length <= maxLines) return lines;
  lines = lines.slice(0, maxLines);
  const shown = lines.join(' ').split(',').filter((x) => x.trim()).length;
  const more = ' … +' + Math.max(1, all.length - shown + 1) + ' more';
  let l = lines[maxLines - 1].replace(/,?\s*$/, '');
  while (l && doc.getTextWidth(l + more) > w) l = l.slice(0, -1).replace(/,?\s*$/, '');
  lines[maxLines - 1] = l + more;
  return lines;
}

/* Measure everything for one density tier and flow it onto pages. */
function _gpPlan(doc, M, T) {
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth;
  const fs = T.fs;
  const sf = (size, bold) => _setFont(doc, PRINT_FONTS.bodyRegular, bold ? 'bold' : 'normal', size, PRINT_COLORS.text);
  // details grid
  sf(fs, false);
  const half = W / 2;
  const dcells = M.details.map((c) => ({ label: c.label, lines: _gpWrap(doc, c.value, half - 14, T.det) }));
  const drows = [];
  for (let i = 0; i < dcells.length; i += 2) {
    const a = dcells[i], b = dcells[i + 1] || null;
    const n = Math.max(a.lines.length, b ? b.lines.length : 1);
    drows.push({ a: a, b: b, h: 14 + n * (fs + 2.5) + 6 });
  }
  const detailsH = drows.reduce((s, r) => s + r.h, 0);
  // table
  const lh = fs + 2.5;
  const rows = M.table.rows.map((cells) => {
    sf(fs, false);
    const wr = cells.map((v, i) => _gpWrap(doc, v, M.table.cols[i].w - 10, T.wrap));
    const n = Math.max.apply(null, wr.map((x) => x.length));
    return { wr: wr, h: Math.max(T.rowH, 6 + n * lh) };
  });
  const headH = 20;
  // tail: totals, text blocks, signatures
  const totalsH = M.totals.length ? 38 : 0;
  const blocks = [];
  const bw = W;
  M.blocks.forEach((b) => {
    sf(8.5, false);
    const lines = b.list ? _gpWrapList(doc, b.list, bw - 4, T.caps[b.cap]) : _gpWrap(doc, b.text, bw - 4, T.caps[b.cap]);
    blocks.push({ title: b.title, lines: lines, roll: !!b.roll, h: 12 + lines.length * 10.5 + 4 });
  });
  // A roll list longer than the one-page cap flows after the table, line by line.
  const flowBlocks = M.longRolls ? blocks.filter((b) => b.roll) : [];
  const tailBlocks = M.longRolls ? blocks.filter((b) => !b.roll) : blocks;
  const blocksH = tailBlocks.reduce((s, b) => s + b.h, 0);
  const tailH = (totalsH ? totalsH + T.gap : 0) + blocksH + (tailBlocks.length ? T.gap : 0) + T.sigH;
  // flow
  const ops = [[]];
  let page = 0, y = _GP_HDR_END;
  const put = (op, h) => { op.y = y; op.h = h; ops[page].push(op); y += h; };
  const next = () => { page++; ops.push([]); y = _GP_CONT_END; };
  put({ t: 'banner' }, T.banner + T.gap);
  put({ t: 'details', rows: drows }, detailsH + T.gap);
  const firstH = rows.length ? rows[0].h : T.rowH;
  if (y + headH + firstH > _GP_BODY_BOTTOM) next();
  put({ t: 'thead' }, headH);
  rows.forEach((r, i) => {
    if (y + r.h > _GP_BODY_BOTTOM) { next(); put({ t: 'thead' }, headH); }
    put({ t: 'row', r: r, i: i }, r.h);
  });
  y += T.gap;
  flowBlocks.forEach((b) => {
    if (y + 12 + 10.5 > _GP_BODY_BOTTOM) next();
    put({ t: 'rolltitle', title: b.title }, 12);
    b.lines.forEach((ln) => {
      if (y + 10.5 > _GP_BODY_BOTTOM) { next(); put({ t: 'rolltitle', title: b.title + ' — continued' }, 12); }
      put({ t: 'rollline', ln: ln }, 10.5);
    });
    y += 4;
  });
  if (y + tailH > _GP_BODY_BOTTOM) {
    const pg = ops[page];
    const rowOps = pg.filter((o) => o.t === 'row');
    const pull = Math.min(3, rowOps.length - 1);
    const moved = pull > 0 ? pg.splice(pg.length - pull, pull) : [];
    next();
    if (moved.length) {
      put({ t: 'thead' }, headH);
      moved.forEach((o) => put({ t: 'row', r: o.r, i: o.i }, o.r.h));
      y += T.gap;
    }
  }
  put({ t: 'tail', totalsH: totalsH, blocks: tailBlocks, blocksH: blocksH }, tailH);
  return { ops: ops, pages: ops.length, tier: T, rows: rows, fits: ops.every((p) => p.every((o) => o.y + o.h <= _GP_BODY_BOTTOM + 0.5)) };
}

function _gpModel(data) {
  const k = _gpDocKind(data);
  const table = _gpTable(data, k);
  const blocks = [];
  if (k.type === 'fabric') {
    const rc = Array.isArray(data.rollCodes) ? data.rollCodes : [];
    if (rc.length) blocks.push({ title: 'Roll codes (' + rc.length + ')', list: rc, cap: 'all', roll: true });
    const rr = Array.isArray(data.ribRollCodes) ? data.ribRollCodes : [];
    if (rr.length) blocks.push({ title: 'Rib roll codes (' + rr.length + ')', list: rr, cap: 'all', roll: true });
    const pr = Array.isArray(data.partialRolls) ? data.partialRolls : [];
    if (pr.length) blocks.push({ title: 'Part rolls (used / before)', list: pr.map((p) => (p && p.rollCode) + ': ' + (p && p.usedWeight) + ' of ' + (p && p.weightBefore) + ' ' + _gpStr((p && p.unit) || 'kg')), cap: 'part' });
    const sb = Array.isArray(data.sizeBreakdown) ? data.sizeBreakdown : [];
    if (k.issue && sb.length) blocks.push({ title: 'Cut by size', list: sb.map((s) => _gpStr(s && s.size) + ' ' + (s && (s.qty != null ? s.qty : s.units)) + (s && s.bundleCount ? ' (' + s.bundleCount + (Number(s.bundleCount) === 1 ? ' bundle)' : ' bundles)') : '')), cap: 'size' });
  }
  const rem = _gpStr(data.remarks || data.notes);
  if (rem) blocks.push({ title: 'Remarks', text: rem, cap: 'rem' });
  const nRolls = blocks.filter((b) => b.roll).reduce((n, b) => n + b.list.length, 0);
  return { kind: k, banner: _gpBanner(k), details: _gpDetails(data, k), table: table, totals: _gpTotals(data, k, table), blocks: blocks, lineCount: table.rows.length, longRolls: nRolls > GP_PDF_ROLL_CODES_ONE_PAGE, data: data };
}

function _gpDrawPage(doc, M, plan, pageOps, pageNo) {
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth, R = L + W;
  const T = plan.tier, fs = T.fs;
  const line = _pc(PRINT_COLORS.greyLine), shade = _pc(PRINT_COLORS.greyShade);
  const sf = (size, bold, col) => _setFont(doc, PRINT_FONTS.bodyRegular, bold ? 'bold' : 'normal', size, col || PRINT_COLORS.text);
  const num = M.data.documentNumber || M.data.id || '';
  if (pageNo > 0) {
    _setFont(doc, PRINT_FONTS.display, 'bold', 14, PRINT_COLORS.black);
    doc.text('GROOVY', L, 52);
    doc.text(String(num), R, 52, { align: 'right' });
    sf(9, false, PRINT_COLORS.greyAccent);
    doc.text('Gate Pass — continued', L, 66);
    doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.5);
    doc.line(L, 72, R, 72);
  }
  pageOps.forEach((o) => {
    if (o.t === 'banner') {
      doc.setFillColor(shade[0], shade[1], shade[2]);
      doc.rect(L, o.y, W, T.banner, 'F');
      _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.sectionTitle, PRINT_COLORS.text);
      doc.text(M.banner, L + W / 2, o.y + T.banner / 2 + 5, { align: 'center' });
    } else if (o.t === 'details') {
      let y = o.y;
      o.rows.forEach((r) => {
        [r.a, r.b].forEach((c, i) => {
          if (!c) return;
          const x = L + i * (W / 2);
          sf(8, false, PRINT_COLORS.greyAccent);
          doc.text(c.label.toUpperCase(), x + 2, y + 9);
          sf(fs, false);
          c.lines.forEach((ln, j) => doc.text(ln, x + 2, y + 9 + (fs + 3) + j * (fs + 2.5)));
        });
        doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.25);
        doc.line(L, y + r.h - 2, R, y + r.h - 2);
        y += r.h;
      });
    } else if (o.t === 'thead') {
      doc.setFillColor(shade[0], shade[1], shade[2]);
      doc.rect(L, o.y, W, o.h, 'F');
      let cx = L;
      M.table.cols.forEach((c) => {
        doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.25);
        doc.rect(cx, o.y, c.w, o.h, 'S');
        sf(9.5, true);
        doc.text(c.en, cx + 5, o.y + 13);
        cx += c.w;
      });
    } else if (o.t === 'row') {
      let cx = L;
      M.table.cols.forEach((c, i) => {
        doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.25);
        doc.rect(cx, o.y, c.w, o.h, 'S');
        sf(fs, false);
        o.r.wr[i].forEach((ln, j) => { if (ln !== '' ) doc.text(ln, cx + 5, o.y + 12 + j * (fs + 2.5)); });
        cx += c.w;
      });
    } else if (o.t === 'rolltitle') {
      sf(8.5, true, PRINT_COLORS.greyAccent);
      doc.text(o.title.toUpperCase(), L, o.y + 9);
    } else if (o.t === 'rollline') {
      sf(8.5, false);
      doc.text(o.ln, L + 2, o.y + 8);
    } else if (o.t === 'tail') {
      let y = o.y;
      if (M.totals.length) {
        const n = M.totals.length, bw = W / n;
        M.totals.forEach((b, i) => {
          const x = L + i * bw;
          doc.setDrawColor(line[0], line[1], line[2]);
          doc.setLineWidth(b.amount ? 1.2 : 0.5);
          doc.rect(x, y, bw, o.totalsH, 'S');
          sf(8, true, PRINT_COLORS.greyAccent);
          doc.text(b.label, x + 6, y + 12);
          sf(b.strong || b.amount ? 13 : 11.5, true);
          doc.text(_gpFit(doc, b.value, bw - 12), x + 6, y + 30);
        });
        y += o.totalsH + T.gap;
      }
      o.blocks.forEach((b) => {
        sf(8.5, true, PRINT_COLORS.greyAccent);
        doc.text(b.title.toUpperCase(), L, y + 9);
        sf(8.5, false);
        b.lines.forEach((ln, j) => doc.text(ln, L + 2, y + 20 + j * 10.5));
        y += b.h;
      });
      if (o.blocks.length) y += T.gap;
      // signatures: three boxes
      const gap = 8, bw = (W - gap * 2) / 3, bh = T.sigH;
      const sig = [
        ['Issued by', _gpStr(M.data.issuedBy || M.data.issuer || M.data.name), 'Date: ________________'],
        ['Gate Guard', _gpStr(M.data.gateOutBy), M.data.gateOutText ? _gpStr(M.data.gateOutText) : 'Time out: ________  Vehicle: ________'],
        ['Received by', '', 'Date: ________________']
      ];
      sig.forEach((s, i) => {
        const x = L + i * (bw + gap);
        doc.setDrawColor(line[0], line[1], line[2]); doc.setLineWidth(0.5);
        doc.rect(x, y, bw, bh, 'S');
        sf(10, true);
        doc.text(s[0], x + 8, y + 15);
        sf(8.5, false, PRINT_COLORS.greyAccent);
        const step = (bh - 24) / 3;
        doc.text(_gpFit(doc, 'Name: ' + (s[1] || '____________________'), bw - 14), x + 8, y + 18 + step);
        doc.text('Signature: ____________________', x + 8, y + 18 + step * 2);
        doc.text(_gpFit(doc, s[2], bw - 14), x + 8, y + 18 + step * 3);
      });
    }
  });
}
function _gpFit(doc, text, w) {
  let s = _gpStr(text);
  if (doc.getTextWidth(s) <= w) return s;
  while (s && doc.getTextWidth(s + '…') > w) s = s.slice(0, -1);
  return s + '…';
}

/**
 * Render the Gate Pass variant (English only; see the note above).
 * @param {jsPDF} doc
 * @param {object} data  the gate-pass record (+ documentType/documentNumber/
 *                       id/issuedBy meta added by the caller).
 */
/* Stage 10 optional extras, drawn ONLY when the caller (js/gp-extras.js) handed over data.qr (a boolean matrix) and / or
   data.barcode (an array of 1 / 0 modules of a Code 128 symbol): in the free middle of the first page's header, between the
   wordmark block and the "Created" text, so no block moves and the page count cannot change. The engine never learns a library.
   The barcode keeps a quiet zone of 10 modules each side and a bar width of at least 0.8 pt; it is kept before the QR code,
   which is dropped (never the barcode) when the free width is too small. Nothing is drawn on a page after the first. */
const GP_BARCODE_X = 1.0, GP_BARCODE_X_MIN = 0.8, GP_BARCODE_QUIET = 10, GP_BARCODE_H = 26, GP_QR_SIZE = 42, GP_HDR_LEFT_FREE = 156;
function _gpHeaderCodes(doc, data, createdText) {
  const hasQr = Array.isArray(data.qr) && data.qr.length > 0;
  const bars = Array.isArray(data.barcode) && data.barcode.length > 0 ? data.barcode : null;
  if (!hasQr && !bars) return;
  const P = _pageBox(doc), R = P.pageWidth - P.marginRight, top = P.marginTop;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.greyAccent);
  const rightW = doc.getTextWidth(String(createdText));
  const rightMax = R - rightW - 10, avail = rightMax - GP_HDR_LEFT_FREE;
  const n = bars ? bars.length : 0;
  let X = GP_BARCODE_X, useQr = hasQr;
  const need = (x, qr) => (n ? n * x + GP_BARCODE_QUIET * 2 : 0) + (qr ? GP_QR_SIZE + (n ? 8 : 0) : 0);
  if (need(X, useQr) > avail) X = GP_BARCODE_X_MIN;
  if (need(X, useQr) > avail && n) useQr = false;
  if (need(X, useQr) > avail) return;
  const start = rightMax - need(X, useQr);
  if (n) {
    const bx = start + GP_BARCODE_QUIET, by = top + 3;
    doc.setFillColor(0, 0, 0);
    let i = 0;
    while (i < n) {
      if (!bars[i]) { i++; continue; }
      let j = i; while (j < n && bars[j]) j++;
      doc.rect(bx + i * X, by, (j - i) * X, GP_BARCODE_H, 'F');
      i = j;
    }
    if (data.barcodeText) { _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 7.5, PRINT_COLORS.text); doc.text(String(data.barcodeText), bx + (n * X) / 2, by + GP_BARCODE_H + 9, { align: 'center' }); }
  }
  if (useQr) _drawQrMatrix(doc, data.qr, rightMax - GP_QR_SIZE, top - 1, GP_QR_SIZE);
}
function _renderGatePass(doc, data) {
  data = data || {};
  const sess = (typeof session !== 'undefined' && session) ? session : null;
  const issuedBy = _gpDash(data.issuedBy || data.issuer || data.name);
  const hdrDate = data.date ? _gpFmtDate(data.date) : new Date().toLocaleDateString('en-GB');
  const hdrBy = (issuedBy === '—' && sess) ? sess.name : issuedBy;
  _renderHeader(doc, {
    documentType: 'Gate Pass',
    documentNumber: data.documentNumber || data.id || '',
    issuedDate: hdrDate,
    issuedBy: hdrBy
  });
  if (data.qr || data.barcode) _gpHeaderCodes(doc, data, 'Created: ' + (hdrDate || '—') + ' by ' + (hdrBy || '—'));
  const M = _gpModel(data);
  let plan = null;
  for (let i = 0; i < _GP_TIERS.length; i++) {
    plan = _gpPlan(doc, M, _GP_TIERS[i]);
    if (M.lineCount > _gpOnePageLines() || M.longRolls) { plan = _gpPlan(doc, M, _GP_TIERS[0]); break; }
    if (plan.pages === 1 && plan.fits) break;
  }
  plan.ops.forEach((ops, p) => {
    if (p > 0) doc.addPage();
    _gpDrawPage(doc, M, plan, ops, p);
  });
  doc.__groovyY = _GP_BODY_BOTTOM;
}

/* ── Payslip variant ──────────────────────────────────────────────────────
   Professional structured payslip: employee info grid, earnings/deductions
   side-by-side, attendance summary, prominent NET PAYABLE band. */

function _psFmt(n) {
  return 'PKR ' + (Number(n) || 0).toLocaleString('en-PK');
}

/* Payment-record block used INSTEAD of the attendance summary when a payslip
   was recorded as paid outside the app. Occupies the same 74pt as the heading
   (20) + the four tiles (54), so the earnings summary and everything below sit
   exactly where they do on an ordinary payslip. Text only, never markup; no
   Urdu is drawn (the payslip is a `minimal` document). Returns the new y. */
function _psPaidOutsideBlock(doc, data, y, L, W) {
  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
  doc.text('PAYMENT RECORD', L, y + 12);
  y += 20;

  var bg = _pc('#F8FAFC');
  var border = _pc('#E2E8F0');
  doc.setFillColor(bg[0], bg[1], bg[2]);
  doc.roundedRect(L, y, W, 44, 4, 4, 'F');
  doc.setDrawColor(border[0], border[1], border[2]);
  doc.setLineWidth(0.5);
  doc.roundedRect(L, y, W, 44, 4, 4, 'S');

  var paidOn = data.paidOn ? String(data.paidOn) : '';
  var by = data.paidBy ? String(data.paidBy) : '';
  var msg = 'Paid outside the app' + (paidOn ? ' on ' + paidOn : '') + '.' +
            (by ? ' Recorded by ' + by + '.' : '');
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text(_psClipLine(doc, msg, W - 20), L + 10, y + 18);

  var note = data.paidOutsideNote ? String(data.paidOutsideNote).replace(/\s+/g, ' ').trim() : '';
  if (note) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.greyAccent);
    doc.text(_psClipLine(doc, 'How it was paid: ' + note, W - 20), L + 10, y + 33);
  }
  return y + 54;
}

/* One line of text cut with an ellipsis so it never runs past width w
   (cut character by character, so a single very long word cannot spill). */
function _psClipLine(doc, text, w) {
  var t = String(text == null ? '' : text);
  if (doc.getTextWidth(t) <= w) return t;
  while (t.length > 1 && doc.getTextWidth(t + '…') > w) t = t.slice(0, -1);
  return t.replace(/[\s·.,;:-]+$/, '') + '…';
}

/* Phase B (individual payslips). Latin text only is ever handed to doc.text:
   a string holding an Arabic-script letter is dropped whole (this engine
   cannot draw Urdu, see Fonts), control characters and runs of whitespace
   collapse, and it is cut to `max` characters. Returns '' for nothing usable. */
var _PS_ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
function _psLatin(v, max) {
  var t = String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (_PS_ARABIC_SCRIPT.test(t)) return '';
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/* The same words on at most two lines, each no wider than w (the second cut
   with an ellipsis, a first word wider than w cut as well), so a very long
   note can never leave its block. The caller has set the font. */
function _psWrap2(doc, text, w) {
  var words = String(text).split(' ');
  var l1 = '', i = 0;
  while (i < words.length) {
    var nx = l1 ? l1 + ' ' + words[i] : words[i];
    if (doc.getTextWidth(nx) <= w) { l1 = nx; i++; } else break;
  }
  if (!l1) { l1 = _psClipLine(doc, words[0], w); i = 1; }
  var rest = words.slice(i).join(' ');
  return rest ? [l1, _psClipLine(doc, rest, w)] : [l1];
}

/* TIME block of an INDIVIDUAL payslip whose attendance was not counted in
   full (data.attendanceTreatment 'ignored' or 'partly'). Used INSTEAD of the
   four attendance tiles and occupies exactly the same 74pt (heading 20 + box
   54), like _psPaidOutsideBlock, so nothing below it moves. Says in words what
   happened to attendance and draws data.attendanceNote (at most two lines,
   clipped to the box). Text only; returns the new y. */
function _psTimeBlock(doc, data, y, L, W) {
  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
  doc.text('TIME', L, y + 12);
  y += 20;

  var bg = _pc('#F8FAFC');
  var border = _pc('#E2E8F0');
  doc.setFillColor(bg[0], bg[1], bg[2]);
  doc.roundedRect(L, y, W, 44, 4, 4, 'F');
  doc.setDrawColor(border[0], border[1], border[2]);
  doc.setLineWidth(0.5);
  doc.roundedRect(L, y, W, 44, 4, 4, 'S');

  var label = _psLatin(data.monthLabel, 60) || 'this period';
  var msg = data.attendanceTreatment === 'partly'
    ? 'Attendance counted for part of ' + label
    : 'Attendance not counted for ' + label;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text(_psClipLine(doc, msg, W - 20), L + 10, y + 16);

  var note = _psLatin(data.attendanceNote, 400);
  if (note) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.greyAccent);
    var lines = _psWrap2(doc, note, W - 20);
    for (var n = 0; n < lines.length; n++) doc.text(lines[n], L + 10, y + 28 + n * 10);
  }
  return y + 54;
}

/* Phase E (piece pay for the cutting masters): a payslip made by piece carries data.piece = {lines,more,moreAmount,gross,adjustment,unrated,flags,passCount}
   (js/payroll-individual.js pindPiecePdfData; ONLY a piece payslip has the key, so every other payslip draws exactly what it drew before). The earnings
   table then lists the first 4 lines (article, pieces x rate) and one row for the rest, then the owner's adjustment; the summary box shows the pieces and
   the adjustment; a TIME block says "Paid by piece" in place of the attendance tiles (same 74pt, nothing below moves). Latin text only (_psLatin), every
   figure a whole number; the rows add up to the gross by construction (a line beyond the first 10 is folded into moreAmount). */
function _psPieceNum(v) { v = Math.round(Number(v)); return isFinite(v) ? v : 0; }
function _psPieceRows(doc, P, w) {
  var rows = [];
  var lines = Array.isArray(P.lines) ? P.lines : [];
  var cap = 4;     // the cutting masters' gate-pass lines (simple piece pay has its own rows: _psSimpleRows, every line)
  lines.slice(0, cap).forEach(function (l) {
    l = l && typeof l === 'object' ? l : {};
    var p = _psPieceNum(l.ratePaisa);
    var rate = Math.floor(p / 100) + '.' + ('0' + (p % 100)).slice(-2);
    var lbl = (_psLatin(l.articleCode, 20) || 'All articles') + '  ' + _psPieceNum(l.qty) + ' x ' + rate + '/' + (l.unit === 'dozen' ? 'doz' : 'pc');
    rows.push([_psClipLine(doc, lbl, w), _psPieceNum(l.amount)]);
  });
  var rest = lines.slice(cap), restAmt = _psPieceNum(P.moreAmount);
  rest.forEach(function (l) { restAmt += _psPieceNum(l && l.amount); });
  var restN = rest.length + Math.max(0, _psPieceNum(P.more));
  if (restN > 0) rows.push(['+ ' + restN + ' more line' + (restN === 1 ? '' : 's'), restAmt]);
  var a = P.adjustment && typeof P.adjustment === 'object' ? P.adjustment : null;
  if (a && _psPieceNum(a.amount) !== 0) rows.push([_psClipLine(doc, 'Adjustment: ' + (_psLatin(a.reason, 80) || 'owner'), w), _psPieceNum(a.amount)]);
  return rows.length ? rows : [['No gate passes this week', 0]];
}
/* Simple piece pay (data.piece.simple): one entry per line, EVERY line, the variant name in FULL (wrapped over as many lines as it needs, never cut) and then
   "pieces x price/pc". A name this engine cannot draw (Arabic-script/Urdu, or any letter outside the Latin range of the embedded Aptos font) is printed as
   "Variant N" (N = the line number) and never as a made-up label, so two variants can never look the same. A payslip of PKR 0 carries its reason as a last entry.
   Returns [{lines:[text...], amount:number|null}]. The caller has NOT set the font: it is set here, because the widths depend on it. */
var _PS_DRAWABLE = /^[\u0020-\u007E\u00A0-\u024F\u2010-\u2027]*$/;
function _psDrawableName(v) {
  var t = String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t && _PS_DRAWABLE.test(t) ? t : '';
}
function _psWrapAll(doc, text, w) {
  var out = [], words = String(text).split(' '), cur = '';
  for (var i = 0; i < words.length; i++) {
    var wd = words[i];
    var nx = cur ? cur + ' ' + wd : wd;
    if (doc.getTextWidth(nx) <= w) { cur = nx; continue; }
    if (cur) { out.push(cur); cur = ''; }
    while (wd && doc.getTextWidth(wd) > w) {           // one very long word: broken at the width, every character kept
      var k = wd.length;
      while (k > 1 && doc.getTextWidth(wd.slice(0, k)) > w) k--;
      out.push(wd.slice(0, k)); wd = wd.slice(k);
    }
    cur = wd;
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}
function _psSimpleRows(doc, P, w) {
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
  var rows = [];
  (Array.isArray(P.lines) ? P.lines : []).forEach(function (l, i) {
    l = l && typeof l === 'object' ? l : {};
    var n = _psPieceNum(l.n) > 0 ? _psPieceNum(l.n) : i + 1;
    var nm = _psDrawableName(l.articleCode) || ('Variant ' + n);
    var rate = typeof l.rateText === 'string' && /^[0-9]+\.[0-9]{2,4}$/.test(l.rateText) ? l.rateText
      : Math.floor(_psPieceNum(l.ratePaisa) / 100) + '.' + ('0' + (_psPieceNum(l.ratePaisa) % 100)).slice(-2);
    var lines = _psWrapAll(doc, nm, w);
    lines.push(_psPieceNum(l.qty).toLocaleString('en-US') + ' x ' + rate + '/pc');
    rows.push({ lines: lines, amount: _psPieceNum(l.amount) });
  });
  if (!rows.length) rows.push({ lines: ['No pieces entered'], amount: 0 });
  var zr = P.zeroReason ? (_psDrawableName(P.zeroReason) || 'typed in the app') : '';
  if (zr) rows.push({ lines: _psWrapAll(doc, 'Reason for PKR 0: ' + zr, w), amount: null });
  return rows;
}
function _psPieceSummary(P) {
  var rows = [['Piece earnings', _psPieceNum(P.gross)]];
  var a = P.adjustment && typeof P.adjustment === 'object' ? P.adjustment : null;
  if (a && _psPieceNum(a.amount) !== 0) rows.push(['Adjustment', _psPieceNum(a.amount)]);
  return rows;
}
function _psPieceTimeBlock(doc, data, y, L, W) {
  var P = data.piece;
  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
  doc.text('TIME', L, y + 12);
  y += 20;
  var bg = _pc('#F8FAFC');
  var border = _pc('#E2E8F0');
  doc.setFillColor(bg[0], bg[1], bg[2]);
  doc.roundedRect(L, y, W, 44, 4, 4, 'F');
  doc.setDrawColor(border[0], border[1], border[2]);
  doc.setLineWidth(0.5);
  doc.roundedRect(L, y, W, 44, 4, 4, 'S');
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text(_psClipLine(doc, 'Paid by piece - not paid for time', W - 20), L + 10, y + 16);
  var bits = P.simple === true ? ['Pieces cut x price each, typed on the payslip'] : [_psPieceNum(P.passCount) + ' gate pass' + (_psPieceNum(P.passCount) === 1 ? '' : 'es') + ' paid; pieces are the quantity typed on the fabric issue'];
  if (_psPieceNum(P.unrated) > 0) bits.push(_psPieceNum(P.unrated) + ' pass' + (_psPieceNum(P.unrated) === 1 ? '' : 'es') + ' not paid (no rate in force)');
  if (Array.isArray(P.flags) && P.flags.indexOf('piece-empty') >= 0) bits = ['No gate passes were found for this week'];
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.greyAccent);
  var lines = _psWrap2(doc, _psLatin(bits.join('. '), 300), W - 20);
  for (var n = 0; n < lines.length; n++) doc.text(lines[n], L + 10, y + 28 + n * 10);
  return y + 54;
}

/* Phase D: the PURCHASES block of a payslip made with the itemised employee purchases (data.purchases, a key only those payslips carry;
   without it NOTHING is drawn and the page is exactly what it was). Sits between the deductions table and the attendance block and takes
   as much height as it has lines (a payslip with one purchase adds about 60pt; the page has room for the full block, and if it ever
   runs past, the disclaimer at the foot moves to a second page like it always could). Lines: the first 8 purchases (date, article, qty,
   discount, pay), "+ N more (see the app)", what was carried in, the credits for voided purchases (first 4), what could not be
   taken and is carried on, and the refund paid with this payslip. Latin text only is ever handed to doc.text (_psLatin); every
   figure is read as a whole number. Returns the new y. */
function _psPurchasesBlock(doc, data, y, L, W) {
  var P = data.purchases;
  var n = function (v) { v = Math.round(Number(v)); return isFinite(v) && v > 0 ? v : 0; };
  var rows = [];
  (Array.isArray(P.items) ? P.items : []).slice(0, 8).forEach(function (it) {
    it = it && typeof it === 'object' ? it : {};
    var left = [_psLatin(it.date, 10), _psLatin(it.articleName, 60) || 'Purchase'].filter(Boolean).join(' · ') +
      (n(it.qty) > 1 ? ' x' + n(it.qty) : '') + (n(it.discountPct) > 0 ? '  (' + n(it.discountPct) + '% off)' : '');
    rows.push({ l: left, r: _psFmt(n(it.finalPrice)) });
  });
  if (n(P.more) > 0) rows.push({ l: '+ ' + n(P.more) + ' more (see the app)', r: '', muted: true });
  if (n(P.carriedIn) > 0) rows.push({ l: 'Carried in from the last payslip', r: _psFmt(n(P.carriedIn)) });
  (Array.isArray(P.credits) ? P.credits : []).slice(0, 4).forEach(function (c) {
    c = c && typeof c === 'object' ? c : {};
    rows.push({ l: 'Credit for a voided purchase: ' + (_psLatin(c.articleName, 50) || 'purchase'), r: '- ' + _psFmt(n(c.amount)) });
  });
  if (n(P.moreCredits) > 0) rows.push({ l: '+ ' + n(P.moreCredits) + ' more credits (see the app)', r: '', muted: true });
  if (n(P.short) > 0) rows.push({ l: 'Not taken this time, carried to the next payslip', r: _psFmt(n(P.short)), muted: true });
  if (n(P.refund) > 0) rows.push({ l: 'Refund paid with this payslip', r: '+ ' + _psFmt(n(P.refund)), bold: true });
  if (typeof P.waitingText === 'string' && P.waitingText) rows.push({ l: _psLatin(P.waitingText, 140), r: '', muted: true });   // F2: lines left for the next payslip (the cap)
  if (!rows.length) return y;
  y += 10;
  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
  doc.text('PURCHASES', L, y + 12);
  y += 18;
  var rowH = 12, boxH = rows.length * rowH + 10;
  var bg = _pc('#F8FAFC'), border = _pc('#E2E8F0');
  doc.setFillColor(bg[0], bg[1], bg[2]);
  doc.roundedRect(L, y, W, boxH, 4, 4, 'F');
  doc.setDrawColor(border[0], border[1], border[2]);
  doc.setLineWidth(0.5);
  doc.roundedRect(L, y, W, boxH, 4, 4, 'S');
  for (var i = 0; i < rows.length; i++) {
    var ry = y + 14 + i * rowH;
    _setFont(doc, PRINT_FONTS.bodyRegular, rows[i].bold ? 'bold' : 'normal', 8, rows[i].muted ? PRINT_COLORS.greyAccent : PRINT_COLORS.text);
    doc.text(_psClipLine(doc, rows[i].l, W - 130), L + 10, ry);
    if (rows[i].r) doc.text(rows[i].r, L + W - 10, ry, { align: 'right' });
  }
  return y + boxH;
}

function _renderPayslip(doc, data) {
  data = data || {};
  var sess = (typeof session !== 'undefined' && session) ? session : null;
  var today = new Date().toLocaleDateString('en-GB');
  var L = PRINT_LAYOUT.marginLeft;
  var R = PRINT_LAYOUT.pageWidth - PRINT_LAYOUT.marginRight;
  var W = PRINT_LAYOUT.contentWidth;
  var monthLabel = data.monthLabel || '—';

  _renderHeader(doc, {
    documentType: 'Payslip',
    documentNumber: data.employeeId || data.id || '',
    issuedDate: data.issuedDate || today,
    issuedBy: data.issuedBy || (sess && sess.name) || 'system'
  });

  _renderTitleBlock(doc, {
    title: 'Payslip — ' + (data.employeeName || '—'),
    subtitle: [data.designation, data.department, monthLabel].filter(Boolean).join(' · '),
    startY: doc.__groovyY
  });

  // ── Employee info grid ────────────────────────────────────────────────
  _renderInfoTable(doc, { rows: [
    { labelEn: 'EMPLOYEE NAME',  value: data.employeeName || '—',
      labelEn2: 'EMPLOYEE ID',   value2: data.employeeId || '—' },
    { labelEn: 'DEPARTMENT',     value: data.department || '—',
      labelEn2: 'DESIGNATION',   value2: (data.designation || '—') + (data.paygrade ? '  [' + data.paygrade + ']' : '') },
    { labelEn: 'PAY GRADE',      value: data.paygrade || '—',
      labelEn2: 'PAY PERIOD',    value2: monthLabel }
  ]});

  // ── Earnings + Deductions side-by-side table ──────────────────────────
  var y = (doc.__groovyY || L) + 14;
  var colW = W / 4;
  var rowH = 22;
  var line = _pc(PRINT_COLORS.greyLine);
  var shade = _pc(PRINT_COLORS.greyShade);
  var white = _pc(PRINT_COLORS.white);

  var earnings = data.earnings || [['Basic Salary', data.basicSalary || 0]];
  // Phase E: a piece payslip (data.piece, a key only a piece payslip carries) lists its pieces; everyone else is exactly as before
  var pieceBlock = (data.piece && typeof data.piece === 'object' && !Array.isArray(data.piece)) ? data.piece : null;
  var simpleRows = (pieceBlock && pieceBlock.simple === true) ? _psSimpleRows(doc, pieceBlock, colW * 2 - 110) : null;
  if (simpleRows) earnings = simpleRows.map(function (r) { return [r.lines[0], r.amount]; });
  else if (pieceBlock) earnings = _psPieceRows(doc, pieceBlock, colW * 2 - 110);
  var deductions = data.deductions || [];
  var maxRows = Math.max(earnings.length, deductions.length);

  // Table header (a function: a simple-piece payslip that runs onto a second page draws it again there; every other payslip draws it once, as it always did)
  var headH = 24;
  var drawTableHead = function (yy, more) {
    doc.setFillColor(shade[0], shade[1], shade[2]);
    doc.rect(L, yy, W, headH, 'F');
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(0.25);
    doc.rect(L, yy, W, headH, 'S');

    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, '#14532D');
    doc.text(more ? 'Earnings (continued)' : 'Earnings', L + 6, yy + 15);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, '#14532D');
    doc.text('Amount (PKR)', L + colW - 6, yy + 15, { align: 'right' });

    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, '#991B1B');
    doc.text('Deductions', L + colW * 2 + 6, yy + 15);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, '#991B1B');
    doc.text('Amount (PKR)', L + W - 6, yy + 15, { align: 'right' });
  };
  drawTableHead(y, false);

  // Vertical separator
  doc.setDrawColor(line[0], line[1], line[2]);
  doc.setLineWidth(0.5);
  var rowHeight = function (i) {
    if (!simpleRows || i >= simpleRows.length) return rowH;
    return Math.max(rowH, 10 + simpleRows[i].lines.length * 11);
  };
  var pageLimit = PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 14;
  var segTop = y;
  if (!simpleRows) doc.line(L + colW * 2, y, L + colW * 2, y + headH + maxRows * rowH);

  y += headH;

  for (var i = 0; i < maxRows; i++) {
    var rh = rowHeight(i);
    if (simpleRows && y + rh > pageLimit) {            // a simple-piece payslip with more lines than the page holds: a second page, header again, nothing cut
      doc.setDrawColor(line[0], line[1], line[2]);
      doc.setLineWidth(0.5);
      doc.line(L + colW * 2, segTop, L + colW * 2, y);
      doc.addPage();
      y = PRINT_LAYOUT.marginTop;
      drawTableHead(y, true);
      segTop = y;
      y += headH;
    }
    doc.setFillColor(white[0], white[1], white[2]);
    doc.rect(L, y, W, rh, 'F');
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(0.25);
    doc.rect(L, y, colW * 2, rh, 'S');
    doc.rect(L + colW * 2, y, colW * 2, rh, 'S');

    if (i < earnings.length) {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
      if (simpleRows) {
        for (var ln = 0; ln < simpleRows[i].lines.length; ln++) doc.text(String(simpleRows[i].lines[ln]), L + 6, y + 14 + ln * 11);
        if (simpleRows[i].amount !== null) doc.text((Number(earnings[i][1]) || 0).toLocaleString('en-PK'), L + colW * 2 - 6, y + 14, { align: 'right' });
      } else {
        doc.text(String(earnings[i][0] || ''), L + 6, y + 14);
        doc.text((Number(earnings[i][1]) || 0).toLocaleString('en-PK'), L + colW * 2 - 6, y + 14, { align: 'right' });
      }
    }
    if (i < deductions.length) {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
      doc.text(String(deductions[i][0] || ''), L + colW * 2 + 6, y + 14);
      doc.text((Number(deductions[i][1]) || 0).toLocaleString('en-PK'), L + W - 6, y + 14, { align: 'right' });
    }
    y += rh;
  }
  if (simpleRows) {
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(0.5);
    doc.line(L + colW * 2, segTop, L + colW * 2, y);
  }

  // Phase D: the itemised purchases (only a payslip made with them carries data.purchases; any other draws nothing here)
  if (data.purchases && typeof data.purchases === 'object' && !Array.isArray(data.purchases)) {
    y = _psPurchasesBlock(doc, data, y, L, W);
  }
  // A simple-piece payslip keeps its totals together: the time block, the earnings summary, the NET PAYABLE band, the paid line and the footer all go on the page where the
  // lines end, or all of them on a new one (never the net on one page and its lines on another with the band cut in two).
  if (simpleRows) {
    var sumN = _psPieceSummary(pieceBlock).length;
    var needBelow = 10 + 74 + 6 + (8 + (sumN + 1) * 18 + 10) + 8 + 48 + ((data.status === 'paid' && data.paidOn) ? 22 : 0) + 20;
    if (y + needBelow > PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 40) { doc.addPage(); y = PRINT_LAYOUT.marginTop - 10; }
  }
  doc.__groovyY = y;

  // ── Attendance summary ────────────────────────────────────────────────
  // A payslip recorded as paid OUTSIDE the app (data.paidOutside === true,
  // set only by downloadPayslipPDF for a payslip stored with paidExternally)
  // has no attendance, so the four tiles (which would read "0") are replaced
  // by a payment-record block of exactly the same height: nothing below it
  // moves. Without the flag the else-branch is the code that was here before,
  // untouched apart from its indentation.
  y += 10;
  // Phase B: an INDIVIDUAL payslip whose attendance was not counted in full
  // (data.attendanceTreatment 'ignored' / 'partly', a key only individual
  // payslips carry) gets a same-height TIME block instead of the tiles.
  // 'counted', absent or anything else draws the tiles exactly as before.
  if (data.paidOutside === true) {
    y = _psPaidOutsideBlock(doc, data, y, L, W);
  } else if (pieceBlock) {
    y = _psPieceTimeBlock(doc, data, y, L, W);
  } else if (data.attendanceTreatment === 'ignored' || data.attendanceTreatment === 'partly') {
    y = _psTimeBlock(doc, data, y, L, W);
  } else {
    _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
    doc.text('ATTENDANCE SUMMARY', L, y + 12);
    y += 20;

    var attItems = [
      { label: 'Present',   value: data.presentDays   || 0, color: '#14532D', bg: '#DCFCE7' },
      { label: 'Late',      value: data.lateDays       || 0, color: '#92400E', bg: '#FEF3C7' },
      { label: 'Late→Abs', value: data.lateAbsentEquivalent || 0, color: '#92400E', bg: '#FEF3C7' },
      { label: 'Absent',    value: data.actualAbsentDays || 0, color: '#991B1B', bg: '#FEE2E2' }
    ];
    var boxW = (W - 18) / 4; // 6pt gap between boxes
    for (var a = 0; a < 4; a++) {
      var bx = L + a * (boxW + 6);
      var bgC = _pc(attItems[a].bg);
      doc.setFillColor(bgC[0], bgC[1], bgC[2]);
      doc.roundedRect(bx, y, boxW, 44, 4, 4, 'F');

      _setFont(doc, PRINT_FONTS.display, 'bold', 18, attItems[a].color);
      var numStr = String(attItems[a].value);
      var numW = doc.getTextWidth(numStr);
      doc.text(numStr, bx + (boxW - numW) / 2, y + 22);

      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.greyAccent);
      var lblW = doc.getTextWidth(attItems[a].label);
      doc.text(attItems[a].label, bx + (boxW - lblW) / 2, y + 36);
    }
    y += 54;
  }
  doc.__groovyY = y;

  // ── Earnings summary box ──────────────────────────────────────────────
  y += 6;
  var summBg = _pc('#F8FAFC');
  var summBorder = _pc('#E2E8F0');
  var summRows = pieceBlock ? _psPieceSummary(pieceBlock) : earnings;     // Phase E: the same array for everyone else
  var summH = 8 + (summRows.length + 1) * 18 + 10;
  doc.setFillColor(summBg[0], summBg[1], summBg[2]);
  doc.roundedRect(L, y, W, summH, 4, 4, 'F');
  doc.setDrawColor(summBorder[0], summBorder[1], summBorder[2]);
  doc.setLineWidth(0.5);
  doc.roundedRect(L, y, W, summH, 4, 4, 'S');

  _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, '#14532D');
  doc.text('Earnings Summary', L + 10, y + 16);
  // Phase B: the pay day of an individual payslip (data.payDay, absent on every
  // other payslip) goes on the right of this title line. The info grid has no
  // free cell, and adding a row would move everything below it.
  var payDayTxt = _psLatin(data.payDay, 40);
  if (payDayTxt) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.greyAccent);
    doc.text(_psClipLine(doc, 'Pay day ' + payDayTxt, W / 2 - 20), L + W - 10, y + 16, { align: 'right' });
  }
  var sy = y + 28;

  var gross = 0;
  for (var e = 0; e < summRows.length; e++) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
    doc.text(String(summRows[e][0] || ''), L + 10, sy);
    doc.text(_psFmt(summRows[e][1] || 0), L + W - 10, sy, { align: 'right' });
    gross += (Number(summRows[e][1]) || 0);
    sy += 18;
  }
  // Gross total line
  var grossLineY = sy - 4;
  doc.setDrawColor(line[0], line[1], line[2]);
  doc.setLineWidth(0.25);
  doc.line(L + 10, grossLineY, L + W - 10, grossLineY);
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text('Gross Pay', L + 10, sy + 2);
  doc.text(_psFmt(data.grossSalary || gross), L + W - 10, sy + 2, { align: 'right' });

  y += summH + 8;
  doc.__groovyY = y;

  // ── NET PAYABLE band ──────────────────────────────────────────────────
  var netH = 48;
  var netBg = _pc('#1A1A2E');
  doc.setFillColor(netBg[0], netBg[1], netBg[2]);
  doc.roundedRect(L, y, W, netH, 4, 4, 'F');

  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 10, '#FFFFFF');
  doc.text('NET PAYABLE', L + (W / 2), y + 16, { align: 'center' });

  _setFont(doc, PRINT_FONTS.display, 'bold', 22, '#FFFFFF');
  doc.text(_psFmt(data.netPayable || 0), L + (W / 2), y + 36, { align: 'center' });

  y += netH;

  // ── Payment status (if paid) ──────────────────────────────────────────
  if (data.status === 'paid' && data.paidOn) {
    y += 8;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.greyAccent);
    // Paid OUTSIDE the app: paidBy is whoever RECORDED the payment, not
    // necessarily who paid it, so the generic "by <name>" is never printed
    // (the PAYMENT RECORD block above already says "Recorded by"). No paidOn
    // means this whole line is skipped, as for any payslip.
    // Phase B: an individual payslip names who HANDED the money over
    // (data.handedOverBy, absent on every other payslip) instead of the
    // recorder. The paid-outside wording above takes precedence.
    var handedBy = data.paidOutside === true ? '' : _psLatin(data.handedOverBy, 80);
    var paidOnTxt = handedBy ? _psLatin(data.paidOn, 40) : '';
    doc.text(data.paidOutside === true
      ? 'Paid outside the app on ' + data.paidOn
      : (handedBy && paidOnTxt)
        ? _psClipLine(doc, 'Paid on ' + paidOnTxt + ', handed over by ' + handedBy, W - 20)
        : 'Paid on ' + data.paidOn + (data.paidBy ? ' by ' + data.paidBy : ''), L + (W / 2), y + 6, { align: 'center' });
    y += 14;
  }

  // ── Footer disclaimer ─────────────────────────────────────────────────
  y += 20;
  if (y > PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 40) {
    doc.addPage();
    y = PRINT_LAYOUT.marginTop;
  }
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.greyAccent);
  doc.text(
    'This is a computer-generated payslip and does not require a signature. For queries, contact management.',
    L + (W / 2), y + 4, { align: 'center' }
  );

  doc.__groovyY = y + 12;
}

/* ── Daily Performance variant ─────────────────────────────────────────────
   Single-page dispatch & returns report for one calendar day. English-only
   (urduLevel 'minimal' by default) — this is an internal logistics sheet, no
   Urdu needed. Draws two 4-column tables (Brand · Courier · Shipments ·
   Amount) with grand-total rows, then a short summary block.
   data: { dateLabel, issuedDate, issuedBy, dispatched:[{brand,courier,
           shipments,amount}], returns:[…], dispatchedTotal:{shipments,amount},
           returnsTotal:{…} } */
function _dpNum(n) { return Number(n || 0).toLocaleString('en-US'); }

function _dpTable(doc, rows, totals) {
  const L = PRINT_LAYOUT.marginLeft;
  const W = PRINT_LAYOUT.contentWidth;
  const cols = [{ w: 205, a: 'left' }, { w: 95, a: 'left' }, { w: 108, a: 'right' }, { w: 115, a: 'right' }];
  const xs = []; let acc = L; cols.forEach((c) => { xs.push(acc); acc += c.w; });
  const rowH = 20;
  let y = (doc.__groovyY || PRINT_LAYOUT.marginTop) + 2;
  const line = _pc(PRINT_COLORS.greyLine);
  const shade = _pc(PRINT_COLORS.greyShade);
  const white = _pc(PRINT_COLORS.white);

  const drawRow = (cells, opts) => {
    opts = opts || {};
    if (y + rowH > PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 24) {
      doc.addPage(); y = PRINT_LAYOUT.marginTop;
    }
    const bg = opts.head ? shade : white;
    doc.setFillColor(bg[0], bg[1], bg[2]);
    doc.rect(L, y, W, rowH, 'F');
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(opts.total ? 0.8 : 0.25);
    doc.rect(L, y, W, rowH, 'S');
    cells.forEach((txt, i) => {
      const bold = opts.head || opts.total;
      const size = opts.head ? PRINT_SIZES.bodySmall : PRINT_SIZES.body;
      const color = opts.head ? PRINT_COLORS.greyAccent : PRINT_COLORS.text;
      _setFont(doc, PRINT_FONTS.bodyRegular, bold ? 'bold' : 'normal', size, color);
      const c = cols[i];
      const tx = c.a === 'right' ? xs[i] + c.w - 6 : xs[i] + 6;
      doc.text(String(txt), tx, y + 13, { align: c.a === 'right' ? 'right' : 'left' });
    });
    y += rowH;
  };

  drawRow(['Brand', 'Courier', 'Shipments', 'Amount (Rs)'], { head: true });
  (rows || []).forEach((r) => drawRow([r.brand, r.courier, _dpNum(r.shipments), _dpNum(r.amount)]));
  drawRow(['GRAND TOTAL', '', _dpNum((totals || {}).shipments), _dpNum((totals || {}).amount)], { total: true });

  doc.__groovyY = y;
  return y;
}

function _renderDailyPerformance(doc, data) {
  data = data || {};
  const dateLabel = data.dateLabel || data.date || '';
  _renderHeader(doc, {
    documentType: 'Daily Performance',
    documentNumber: dateLabel,
    issuedDate: data.issuedDate || dateLabel,
    issuedBy: data.issuedBy || '—'
  });

  _renderSectionHeader(doc, { titleEn: 'Dispatched' });
  _dpTable(doc, data.dispatched || [], data.dispatchedTotal || { shipments: 0, amount: 0 });

  _renderSectionHeader(doc, { titleEn: 'Returns' });
  const retKnown = data.returnsRecorded !== false;   // false = the day was saved as "returns not recorded"
  if (retKnown) _dpTable(doc, data.returns || [], data.returnsTotal || { shipments: 0, amount: 0 });
  else {
    const ry = (doc.__groovyY || PRINT_LAYOUT.marginTop) + 16;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
    doc.text('Returns were not recorded for this day.', PRINT_LAYOUT.marginLeft + 6, ry);
    doc.__groovyY = ry + 6;
  }

  const dS = (data.dispatchedTotal || {}).shipments || 0;
  const dA = (data.dispatchedTotal || {}).amount || 0;
  const rS = (data.returnsTotal || {}).shipments || 0;
  const rA = (data.returnsTotal || {}).amount || 0;
  const rate = dS ? ((100 * rS / dS).toFixed(1) + '%') : '—';

  let y = (doc.__groovyY || PRINT_LAYOUT.marginTop) + 20;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text('Summary', PRINT_LAYOUT.marginLeft, y); y += 16;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.greyAccent);
  [
    'Dispatched:  ' + _dpNum(dS) + ' shipments  ·  Rs ' + _dpNum(dA),
    retKnown ? 'Returns:  ' + _dpNum(rS) + ' shipments  ·  Rs ' + _dpNum(rA) : 'Returns:  not recorded',
    retKnown ? 'Return rate:  ' + rate + '     ·     Net value:  Rs ' + _dpNum(dA - rA) : 'Return rate:  not recorded'
  ].forEach((l) => { doc.text(l, PRINT_LAYOUT.marginLeft, y); y += 15; });
  doc.__groovyY = y;
}

/* ── Vendor Invoice (type 'vendor-invoice'): several bills of one outside vendor on one paper. data: vinPdf (js/vendor-invoices.js), every figure as text; nothing is counted here.
   A4 portrait, English, for a black and white printer: lines and bold type only, no fill. The table head comes again on every page; the total and the signatures stay together. ── */
function _renderVendorInvoice(doc, d) {
  const P = _pageBox(doc), L = P.marginLeft, W = P.contentWidth, R = L + W, bottom = P.pageHeight - P.marginBottom - 22, F = PRINT_FONTS, C = PRINT_COLORS;
  const font = (bold, size, grey) => _setFont(doc, F.bodyRegular, bold ? 'bold' : 'normal', size, grey ? C.greyAccent : C.black);
  const line = (y, w, x1, x2) => { doc.setDrawColor(0, 0, 0); doc.setLineWidth(w); doc.line(x1 || L, y, x2 || R, y); };
  const cut = (t, w, n) => { const l = doc.splitTextToSize(String(t || ''), w); return l.length > n ? l.slice(0, n - 1).concat(String(l[n - 1]).replace(/.{0,3}$/, '...')) : l; };
  _renderHeader(doc, { documentType: 'Vendor Invoice', documentNumber: d.number, issuedDate: d.date, issuedBy: d.by });
  let y = doc.__groovyY + 12;
  if (d.version) { font(true, 9); doc.text(d.version, R, y, { align: 'right' }); }
  [['Vendor', d.vendor, 0], ['Dates', d.range, 0.42], ['POs', String(d.count), 0.7]].forEach(([k, v, at]) => {
    font(false, 9, true); doc.text(k, L + W * at, y);
    font(true, 12); doc.text(cut(v, W * (at ? 0.28 : 0.42) - 8, 1)[0], L + W * at, y + 15);
  });
  y += 28;
  if (d.stamp) {
    font(true, 11); const t = cut(d.stamp, W - 20, 2);
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(1.5); doc.rect(L, y, W, 12 + t.length * 13, 'S');
    t.forEach((s, i) => doc.text(s, L + 10, y + 16 + i * 13)); y += 24 + t.length * 13;
  }
  const cols = [62, 151, 42, 44, 58, 54, 52, 60], x = cols.reduce((l, w) => l.concat(l[l.length - 1] + w), [L]), heads = ['PO', 'Product', 'Pieces', 'Price', 'Bill', 'Adjusted', 'Paid', 'Due (Rs)'];
  const put = (i, t, at) => i < 2 ? doc.text(t, x[i], at) : doc.text(t, x[i + 1], at, { align: 'right' });
  const head = () => { font(true, 9); line(y, 1); heads.forEach((t, i) => put(i, t, y + 12)); y += 18; line(y, 1); };
  const next = () => { doc.addPage(); y = P.marginTop + 8; font(true, 10); doc.text(d.number + '  ' + d.vendor, L, y); font(false, 9, true); doc.text('continued', R, y, { align: 'right' }); y += 10; };
  const old = d.under.length ? 6 + d.under.length * 12 : 0, end = 30 + d.sums.length * 15 + 26 + old + 84;   // the last PO goes over with the total, which never stands alone on a page
  head();
  d.rows.forEach((r, i) => {
    font(false, 10); const name = cut(r.name, cols[1] - 8, 2); font(false, 9);
    const sub = [r.code, r.work].filter(Boolean).join(', '), notes = [].concat(...r.notes.map(t => cut(t, W - cols[0], 2))), h = 8 + name.length * 12 + 11 + notes.length * 11 + 3;
    if (y + h + (i && i === d.rows.length - 1 ? end : 0) > bottom) { next(); head(); }
    font(true, 10); put(0, r.po, y + 13); font(false, 10); name.forEach((t, i) => put(1, t, y + 13 + i * 12));
    [r.pieces, r.rate, r.amount, r.adjust, r.paid].forEach((t, i) => t && put(i + 2, t, y + 13)); font(true, 10); put(7, r.due, y + 13);
    font(false, 9, true); doc.text(r.date, L, y + 25); doc.text(cut(sub, cols[1] - 8, 1)[0], x[1], y + 13 + name.length * 12);
    font(false, 9); notes.forEach((t, i) => doc.text(t, x[1], y + 13 + name.length * 12 + 11 + i * 11));
    y += h; line(y, 0.4);
  });
  if (y + end > bottom) next();
  y += 18; font(false, 10); doc.text(d.pieces + ' pieces on ' + d.count + (d.count === 1 ? ' PO' : ' POs'), L, y);
  d.sums.forEach(([k, v]) => { font(false, 10); doc.text(k, R - 200, y); doc.text(v, R - 8, y, { align: 'right' }); y += 15; });
  doc.setDrawColor(0, 0, 0); doc.setLineWidth(1.5); doc.rect(R - 210, y - 6, 210, 26, 'S'); font(true, 13); doc.text('Total to pay', R - 200, y + 12); doc.text(d.total, R - 8, y + 12, { align: 'right' }); y += 26;
  font(false, 9); d.under.forEach((t, i) => doc.text(t, R, y + 10 + i * 12, { align: 'right' })); y += old;
  y += 58;
  [['For ' + d.vendor, L], ['For Groovy', L + W / 2 + 12]].forEach(([t, at]) => { line(y, 0.8, at, at + W / 2 - 12); font(false, 9); doc.text(cut(t, W / 2 - 90, 1)[0], at, y + 12); doc.text('Date', at + W / 2 - 80, y + 12); });
  doc.__groovyY = y + 20;
  doc.__groovyOut = true;   // it leaves the house: the footer does not say internal
}

/* ── Vendor Claim (type 'vendor-claim'): what failed QC at one outside vendor, for one PO and one job, and the billing adjustment asked for. data: qclaimPdfData (js/qc-claims-core.js), text and whole numbers;
   nothing is counted here. Money (rate, amount, own figure, the asked amount) is drawn only when d.showMoney is true: the caller sets that for an owner alone. A4 portrait, English, black and white:
   lines and bold type, no fill. The table head comes again on every page; the proof list, the request and the signatures stay together on the last. ── */
function _renderVendorClaim(doc, d) {
  const P = _pageBox(doc), L = P.marginLeft, W = P.contentWidth, R = L + W, bottom = P.pageHeight - P.marginBottom - 22, F = PRINT_FONTS, C = PRINT_COLORS;
  const font = (bold, size, grey) => _setFont(doc, F.bodyRegular, bold ? 'bold' : 'normal', size, grey ? C.greyAccent : C.black);
  const line = (y, w, x1, x2) => { doc.setDrawColor(0, 0, 0); doc.setLineWidth(w); doc.line(x1 || L, y, x2 || R, y); };
  const cut = (t, w, n) => { const l = doc.splitTextToSize(String(t || ''), w); return l.length > n ? l.slice(0, n - 1).concat(String(l[n - 1]).replace(/.{0,3}$/, '...')) : l; };
  const rs = (n) => 'Rs ' + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const when = d.openedAt ? new Date(d.openedAt).toLocaleDateString('en-GB') : '';
  _renderHeader(doc, { documentType: 'Supplier Claim', documentNumber: d.claimId, issuedDate: when, issuedBy: d.openedBy || 'QC' });
  let y = doc.__groovyY + 12;
  [['Vendor', d.vendorName, 0], ['PO', d.poId, 0.5], ['Work', d.job, 0.75]].forEach(([k, v, at]) => {
    font(false, 9, true); doc.text(k, L + W * at, y);
    font(true, 12); doc.text(cut(v, W * (at === 0 ? 0.48 : 0.23) - 8, 1)[0], L + W * at, y + 15);
  });
  y += 30;
  if (!d.linked) {
    font(true, 11); const t = cut('Vendor not linked yet. This sheet waits for Accounts to link the vendor and the bill.', W - 20, 2);
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(1.5); doc.rect(L, y, W, 12 + t.length * 13, 'S');
    t.forEach((s, i) => doc.text(s, L + 10, y + 16 + i * 13)); y += 24 + t.length * 13;
  }
  const cols = [70, 90, W - 160], x = cols.reduce((l, w) => l.concat(l[l.length - 1] + w), [L]), heads = ['Size', 'Pieces', 'Fault'];
  const put = (i, t, at) => i === 1 ? doc.text(t, x[i + 1] - 12, at, { align: 'right' }) : doc.text(t, x[i], at);
  const head = () => { font(true, 9); line(y, 1); heads.forEach((t, i) => put(i, t, y + 12)); y += 18; line(y, 1); };
  const next = () => { doc.addPage(); y = P.marginTop + 8; font(true, 10); doc.text(d.claimId + '  ' + d.vendorName, L, y); font(false, 9, true); doc.text('continued', R, y, { align: 'right' }); y += 14; };
  const money = d.showMoney === true && d.rate !== null && d.rate !== undefined;
  const refs = (d.proofRefs || []).slice(0, 12), ask = cut(d.adjustRequest, W - 20, 6);
  const end = 30 + (money ? 3 * 15 + (d.adjReason ? 13 : 0) + 34 : 0) + 20 + (refs.length + 1) * 13 + 20 + 12 + ask.length * 13 + 100;
  head();
  (d.items || []).forEach((r, i, a) => {
    const f = cut(r.fault, cols[2] - 8, 2), h = 8 + f.length * 12 + 3;
    if (y + h + (i === a.length - 1 ? end : 0) > bottom) { next(); head(); }
    font(true, 10); put(0, String(r.size), y + 13); font(false, 10); put(1, String(r.pieces), y + 13); f.forEach((t, k) => put(2, t, y + 13 + k * 12));
    y += h; line(y, 0.4);
  });
  if (y + end > bottom) next();
  y += 18; font(true, 11); doc.text('Pieces that failed QC', L, y); doc.text(String(d.pieces), x[2] - 12, y, { align: 'right' }); y += 12;
  if (money) {
    y += 8;
    font(false, 10); doc.text('Rate per piece', R - 220, y); doc.text(rs(d.rate), R - 8, y, { align: 'right' }); y += 15;
    doc.text(d.pieces + ' pieces x ' + rs(d.rate), R - 220, y); doc.text(rs(d.amount), R - 8, y, { align: 'right' }); y += 15;
    if (d.adjAmount !== null && d.adjAmount !== undefined) {
      doc.text('Asked instead', R - 220, y); doc.text(rs(d.adjAmount), R - 8, y, { align: 'right' }); y += 15;
      if (d.adjReason) { font(false, 9, true); cut('Reason: ' + d.adjReason, 200, 1).forEach(t => { doc.text(t, R - 8, y, { align: 'right' }); }); y += 13; }
    }
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(1.5); doc.rect(R - 230, y - 6, 230, 26, 'S'); font(true, 13); doc.text('To take off', R - 220, y + 12); doc.text(rs(d.ask), R - 8, y + 12, { align: 'right' }); y += 34;
  }
  y += 14; font(true, 10); doc.text('Proof', L, y); y += 13; font(false, 10);
  if (refs.length) refs.forEach(t => { cut(t, W - 10, 1).forEach(s => doc.text(s, L, y)); y += 13; });
  else { doc.text('No proof attached', L, y); y += 13; }
  y += 14; font(true, 10); doc.text('Billing adjustment request', L, y); y += 13; font(false, 10);
  ask.forEach(t => { doc.text(t, L, y); y += 13; });
  y += 58;
  [['For ' + d.vendorName, L], ['For Groovy', L + W / 2 + 12]].forEach(([t, at]) => { line(y, 0.8, at, at + W / 2 - 12); font(false, 9); doc.text(cut(t, W / 2 - 90, 1)[0], at, y + 12); doc.text('Date', at + W / 2 - 80, y + 12); });
  doc.__groovyY = y + 20;
  doc.__groovyOut = true;   // it leaves the house: the footer does not say internal
}

/* ── Consumable Log variant ────────────────────────────────────────────────
   Store Accounts (js/store-accounts.js): one daily-consumable vendor
   (bottled water, gas) for one month — every day's entry, the month total,
   and the bill that was generated from it, so the sheet that goes to the
   vendor or into the file says what happened on each day AND what it cost.
   English-only: an internal reconciliation sheet.

   data: { vendorName, monthLabel, unit, weighed, rate,
           rows:[{day, weekday, qty, residual, net, amount, byName, note}],
           totalQty, totalAmount, daysLogged,
           bill:{amount, date, vendorBillAmount, variance} | null,
           issuedBy, issuedDate } */
function _renderConsumableLog(doc, data) {
  data = data || {};
  const L = PRINT_LAYOUT.marginLeft;
  const W = PRINT_LAYOUT.contentWidth;
  const unit = String(data.unit || 'unit');
  const weighed = !!data.weighed;
  const today = new Date().toLocaleDateString('en-GB');

  _renderHeader(doc, {
    documentType: 'Consumable Log',
    documentNumber: (data.vendorName || '') + (data.monthLabel ? ' · ' + data.monthLabel : ''),
    issuedDate: data.issuedDate || today,
    issuedBy: data.issuedBy || '—'
  });
  _renderTitleBlock(doc, {
    title: data.vendorName || 'Consumable',
    subtitle: (data.monthLabel || '') + '  ·  ' + (weighed ? 'weighed, net = delivered − returned' : 'counted') +
      '  ·  Rs ' + _dpNum(data.rate) + ' / ' + unit,
    startY: doc.__groovyY
  });
  _renderSectionHeader(doc, { titleEn: 'Daily log' });

  // Columns sum to the content width (523). A weighed vendor carries two
  // more numbers (delivered, returned) than a counted one.
  // The unit is in the subtitle, so the heads stay short enough for their
  // columns (a head that clips to "Delivered …" says nothing).
  const cols = weighed
    ? [{ w: 56, h: 'Day' }, { w: 66, h: 'Delivered', a: 'right' }, { w: 66, h: 'Returned', a: 'right' },
       { w: 56, h: 'Net', a: 'right' }, { w: 76, h: 'Amount (Rs)', a: 'right' }, { w: 88, h: 'Logged by' }, { w: 115, h: 'Note' }]
    : [{ w: 56, h: 'Day' }, { w: 84, h: 'Received', a: 'right' }, { w: 90, h: 'Amount (Rs)', a: 'right' },
       { w: 110, h: 'Logged by' }, { w: 183, h: 'Note' }];
  const xs = []; let acc = L; cols.forEach((c) => { xs.push(acc); acc += c.w; });
  const rowH = 18;
  const line = _pc(PRINT_COLORS.greyLine);
  const shade = _pc(PRINT_COLORS.greyShade);
  const white = _pc(PRINT_COLORS.white);
  const maxY = PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 24;
  let y = (doc.__groovyY || PRINT_LAYOUT.marginTop) + 2;

  const clip = (txt, w) => {
    txt = String(txt == null ? '' : txt);
    const maxChars = Math.max(3, Math.floor((w - 10) / 4.8));   // ~4.8pt per char at 10pt Aptos
    return txt.length > maxChars ? txt.slice(0, maxChars - 1) + '…' : txt;
  };
  const drawRow = (cells, opts) => {
    opts = opts || {};
    const bg = opts.head ? shade : white;
    doc.setFillColor(bg[0], bg[1], bg[2]);
    doc.rect(L, y, W, rowH, 'F');
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(opts.total ? 0.8 : 0.25);
    doc.rect(L, y, W, rowH, 'S');
    cells.forEach((txt, i) => {
      const c = cols[i];
      const bold = opts.head || opts.total;
      _setFont(doc, PRINT_FONTS.bodyRegular, bold ? 'bold' : 'normal',
        opts.head ? PRINT_SIZES.bodySmall : PRINT_SIZES.bodySmall, opts.head ? PRINT_COLORS.greyAccent : PRINT_COLORS.text);
      const tx = c.a === 'right' ? xs[i] + c.w - 5 : xs[i] + 5;
      doc.text(clip(txt, c.w), tx, y + 12, { align: c.a === 'right' ? 'right' : 'left' });
    });
    y += rowH;
  };
  const head = () => drawRow(cols.map((c) => c.h), { head: true });
  head();
  (data.rows || []).forEach((r) => {
    if (y + rowH > maxY) { doc.addPage(); y = PRINT_LAYOUT.marginTop; head(); }
    const logged = r.qty != null && r.qty !== '';
    const day = String(r.day) + (r.weekday ? ' ' + r.weekday : '');
    if (weighed) {
      drawRow([day, logged ? _dpNum(r.qty) : '—', logged ? _dpNum(r.residual || 0) : '—',
        logged ? _dpNum(r.net) : '', logged ? _dpNum(r.amount) : '', r.byName || '', r.note || '']);
    } else {
      drawRow([day, logged ? _dpNum(r.qty) : '—', logged ? _dpNum(r.amount) : '', r.byName || '', r.note || '']);
    }
  });
  if (y + rowH > maxY) { doc.addPage(); y = PRINT_LAYOUT.marginTop; head(); }
  const totalCells = weighed
    ? ['TOTAL', '', '', _dpNum(data.totalQty), _dpNum(data.totalAmount), (data.daysLogged || 0) + ' days logged', '']
    : ['TOTAL', _dpNum(data.totalQty), _dpNum(data.totalAmount), (data.daysLogged || 0) + ' days logged', ''];
  drawRow(totalCells, { total: true });
  doc.__groovyY = y;

  // Billing — what the log came to and what was actually put on the account.
  if (y + 110 > maxY) { doc.addPage(); doc.__groovyY = PRINT_LAYOUT.marginTop; }
  _renderSectionHeader(doc, { titleEn: 'Billing' });
  y = (doc.__groovyY || PRINT_LAYOUT.marginTop) + 14;
  const lines = [
    'Month total:  ' + _dpNum(data.totalQty) + ' ' + unit + (weighed ? '' : 's') + '  ×  Rs ' + _dpNum(data.rate) + '  =  Rs ' + _dpNum(data.totalAmount)
  ];
  const b = data.bill;
  if (b) {
    lines.push('Bill generated:  Rs ' + _dpNum(b.amount) + (b.date ? '  on ' + b.date : '') + '  ·  on ' + (data.vendorName || 'the vendor') + "'s account");
    if (b.vendorBillAmount != null) {
      const v = Number(b.variance || 0);
      lines.push("Vendor's own bill:  Rs " + _dpNum(b.vendorBillAmount) + '  ·  ' +
        (v === 0 ? 'matches our log' : (v > 0 ? 'vendor bills Rs ' + _dpNum(v) + ' MORE than our log' : 'vendor bills Rs ' + _dpNum(-v) + ' LESS than our log')));
    } else {
      lines.push("Vendor's own bill:  not entered yet");
    }
  } else {
    lines.push('No bill generated for this month yet.');
  }
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
  lines.forEach((l, i) => {
    _setFont(doc, PRINT_FONTS.bodyRegular, i === 0 ? 'bold' : 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
    doc.text(l, L, y); y += 16;
  });
  doc.__groovyY = y;
}

/* ── Mood Board variant ────────────────────────────────────────────────────
   A board exported for people who are not in the app — a vendor, the
   factory floor, a partner. Two parts: the board itself as one picture,
   scaled to fit the page, then a text index of every card that carries
   text, so the PDF is searchable and readable even where the picture is
   small.

   The picture is rasterised by the CALLER (js/boards.js draws the board
   onto a 2D canvas and passes a JPEG data URL) — this variant stays
   synchronous like every other one, and the engine never has to know how a
   board is drawn. English-only by default: an internal design reference
   does not need the ~10 MB Urdu font.

   data: { boardTitle, visibility, ownerName, cardCount, imageDataUrl,
           imageW, imageH, index:[{kind,text}], indexTruncated } */
function _renderMoodBoard(doc, data) {
  data = data || {};
  const L = PRINT_LAYOUT.marginLeft;
  const W = PRINT_LAYOUT.contentWidth;
  const sess = (typeof session !== 'undefined' && session) ? session : null;
  const today = new Date().toLocaleDateString('en-GB');

  _renderHeader(doc, {
    documentType: 'Mood Board',
    documentNumber: data.boardTitle || '',
    issuedDate: data.issuedDate || today,
    issuedBy: data.issuedBy || (sess && sess.name) || 'system'
  });

  const bits = [];
  if (data.visibility) bits.push(data.visibility);
  if (data.cardCount != null) bits.push(data.cardCount + ' card' + (data.cardCount === 1 ? '' : 's'));
  if (data.ownerName) bits.push(data.ownerName);
  _renderTitleBlock(doc, {
    title: data.boardTitle || 'Untitled board',
    subtitle: bits.join(' · '),
    startY: doc.__groovyY
  });

  // The board picture, fitted to the content width and to whatever height
  // is left on the page. A tall board gets its own page rather than being
  // squeezed into a strip.
  if (data.imageDataUrl && data.imageW && data.imageH) {
    const ratio = data.imageH / data.imageW;
    let y = (doc.__groovyY || PRINT_LAYOUT.marginTop) + 14;
    let avail = PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 24 - y;
    let w = W, h = W * ratio;
    if (h > avail) {
      const ownPage = PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginTop - PRINT_LAYOUT.marginBottom - 24;
      if (avail < ownPage * 0.55) {         // too little room left to be worth it
        doc.addPage();
        y = PRINT_LAYOUT.marginTop;
        avail = ownPage;
      }
      if (h > avail) { h = avail; w = h / ratio; }
    }
    try {
      doc.addImage(data.imageDataUrl, 'JPEG', L + (W - w) / 2, y, w, h);
    } catch (e) {
      console.warn('[print-engine] board image could not be embedded:', e);
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.greyAccent);
      doc.text('(Board image could not be embedded.)', L, y + 14);
      h = 20;
    }
    doc.__groovyY = y + h;
  }

  const index = Array.isArray(data.index) ? data.index : [];
  if (!index.length) return;

  _renderSectionHeader(doc, { titleEn: 'Card index' });
  let y = (doc.__groovyY || PRINT_LAYOUT.marginTop) + 14;
  const maxY = PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 28;
  const kindW = 74;
  index.forEach((row) => {
    const lines = doc.splitTextToSize(String(row.text || ''), W - kindW);
    if (y + lines.length * 13 > maxY) { doc.addPage(); y = PRINT_LAYOUT.marginTop + 8; }
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.greyAccent);
    doc.text(String(row.kind || '').toUpperCase(), L, y);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    lines.forEach((ln, i) => { doc.text(ln, L + kindW, y + i * 13); });
    y += lines.length * 13 + 5;
  });
  if (data.indexTruncated) {
    if (y > maxY) { doc.addPage(); y = PRINT_LAYOUT.marginTop + 8; }
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.bodySmall, PRINT_COLORS.greyAccent);
    doc.text('(Index truncated — this board has more cards than are listed here.)', L, y);
    y += 13;
  }
  doc.__groovyY = y;
}

/* ── Production Order variant ──────────────────────────────────────────────
   Manufacturing traveler / routing sheet: header (START DATE top-middle in
   red, large PO number), an order-info block with the product photo on the
   right, then the per-station size grids (Cutting + Bundling, Printing,
   Embroidery & QC, Bundling Before Stitching, Stitching, Washing).
   Quantity / bundle cells are left blank for pen entry on the floor.

   HARD LAYOUT RULES (tested in tests/po-print.test.js):
   - the main sheet is at most TWO A4 pages;
   - a station block (band, dates, table, total row, sign-off lines) is never
     split across a page break — each block is laid out as one unit;
   - red is kept for what matters most (START DATE, station bands and their
     START/END DATE, TOTAL rows, Total Quantity / Ratio / Weight / Average
     boxes); every ordinary table line is a dark neutral at double the old
     width. The printout prints no Notes and no "Grand Total Quantity
     Processed" (2 Oct 2026, reversal).
   Both follow from how it is built: every part is a block with a measured
   height, a planner tries four densities (comfortable → compact) and takes
   the first whose simulated page flow fits two pages, then draws exactly
   that plan. The Urdu parts are NOT drawn on this sheet: the Urdu font draws
   them as blank space (see "Fonts"), so 'po' defaults to urduLevel 'minimal'
   and this renderer carries no Urdu strings. */
const _PO_SIZE_ROWS = ['Small', 'Medium', 'Large', 'X-Large'];   // shared by the PO tables and the job copies
const _PO_STATIONS = {
  // ONE place for the station titles and the name printed under each.
  cutting:   { title: 'Cutting + Bundling',        owner: 'Department Manager: Kashif Bhai' },
  qc:        { title: 'Printing, Embroidery & QC', owner: 'Shameer' },
  bundling:  { title: 'Bundling Before Stitching', owner: '' },   // no name, by instruction
  stitching: { title: 'Stitching',                 owner: 'Waqas' },
  washing:   { title: 'Washing Department',        owner: 'Abbas' }
};
// The words and column titles of the traveler, in ONE place (hoisted, no value changed) so the on-screen
// paper of the PO flow reads the very same text the printout draws.
const _PO_INFO_LABELS = {
  poNumber: 'PO Number', issuedBy: 'Issued By', pattern: 'Pattern # / Name', articleName: 'Article Name',
  articleCode: 'Article Code', fabricCode: 'Fabric Code', fabricName: 'Fabric Name',
  sizes: 'Sizes', sizesCut: 'Sizes (actual cut)', totalQty: 'Total Quantity', totalQtyCut: 'Total Quantity (actual cut)',
  ratio: 'Ratio', totalWeight: 'Total Weight / Mtr', avgPerUnit: 'Average Per Unit'
};
const _PO_STATION_COLUMNS = {
  bundling:  [{ title: 'Size', w: 100 }, { title: 'Bundles', w: 270 }, { title: 'Total', w: 153 }],
  qc:        [{ title: 'Size', w: 100 }, { title: 'Total Passed', w: 130 }, { title: 'QA Not Passed But Forwarded', w: 173 }, { title: 'Rejected', w: 120 }],
  stitching: [{ title: 'Date', w: 73 }, { title: 'Size + Bundle', w: 209 }, { title: 'OFFLINE', w: 146 }, { title: 'Total', w: 95 }],   // ~14 / 40 / 28 / 18 %
  washing:   [{ title: 'Date Out', w: 131 }, { title: 'PCs / Kgs', w: 130 }, { title: 'Date Received', w: 132 }, { title: 'PCs / Kgs', w: 130 }]
};
const _PO_STATION_WORDS = {
  startDate: 'START DATE', endDate: 'END DATE', total: 'TOTAL', signature: 'Signature', withName: 'With Name: ________________',
  remarksQc: 'Remarks', remarksDefault: 'Defects / Remarks'
};
const _PO_DENSITIES = [
  { rowH: 22, hdrH: 26, gap: 10, kvMin: 26, imgH: 240, remH: 18, signH: 28 },
  { rowH: 20, hdrH: 24, gap: 8,  kvMin: 24, imgH: 215, remH: 16, signH: 26 },
  { rowH: 18, hdrH: 22, gap: 6,  kvMin: 22, imgH: 190, remH: 15, signH: 24 },
  { rowH: 16, hdrH: 20, gap: 4,  kvMin: 20, imgH: 160, remH: 14, signH: 22 }
];

/* Sizes row of the PO: each size with its quantity and ratio, e.g.
   S 100(1)  M 200(2). Returns null (print the plain sizes string) when the
   ratio is missing or does not give one number per size; otherwise one token
   per size = [{t,red}] parts. The quantity (totalQty * ratio / sum) is shown
   only when every quantity is a whole number summing to totalQty. */
function _poSizeTokens(sizes, ratio, totalQty) {
  const sz = String(sizes == null ? '' : sizes).split(/[-,\/\s]+/).filter(Boolean);
  const rt = String(ratio == null ? '' : ratio).split(/[:\-,\/\s]+/).filter(Boolean).map(Number);
  if (!sz.length || sz.length !== rt.length) return null;
  if (!rt.every(function (n) { return isFinite(n) && n >= 0; })) return null;
  const sum = rt.reduce(function (a, n) { return a + n; }, 0);
  if (!(sum > 0)) return null;
  const tot = Number(String(totalQty == null ? '' : totalQty).replace(/,/g, ''));
  let q = null;
  if (isFinite(tot) && tot > 0 && Math.floor(tot) === tot) {
    const cand = rt.map(function (n) { return tot * n / sum; });
    if (cand.every(function (v) { return Math.abs(v - Math.round(v)) < 1e-9; }) &&
        cand.reduce(function (a, v) { return a + Math.round(v); }, 0) === tot) q = cand.map(Math.round);
  }
  return sz.map(function (label, i) {
    return [{ t: q ? label + ' ' + q[i] : label, red: false }, { t: '(' + rt[i] + ')', red: true }];
  });
}

/* WP6: normalise data.cut ({sizes:{S:20,...}, bundles:[{no,size,units}] | null, by, fabricUsed}).
   Returns null when there is no usable cut (the page then prints the ordered values). Pure. */
function _poCutData(c) {
  if (!c || typeof c !== 'object' || !c.sizes || typeof c.sizes !== 'object') return null;
  const order = ['XXXS', 'XXS', 'XS', 'S', 'M', 'L', 'XL', '2XL'];
  const keys = Object.keys(c.sizes).filter(function (k) { return Number(c.sizes[k]) > 0; });
  keys.sort(function (a, b) { const ia = order.indexOf(a), ib = order.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a < b ? -1 : 1); });
  const sizes = keys.map(function (k) { return { k: k, q: Math.round(Number(c.sizes[k])) }; });
  const total = sizes.reduce(function (a, x) { return a + x.q; }, 0);
  if (!sizes.length) return null;
  const bl = Array.isArray(c.bundles) ? c.bundles.filter(function (b) { return b && b.no != null; }) : [];
  const bundleLines = [];
  if (bl.length) {
    bundleLines.push('Bundles (' + bl.length + '): ' + bl.map(function (b) { return '#' + b.no + ' ' + (b.size || '') + ' x' + (b.units != null ? b.units : '?'); }).join('   '));
  }
  return {
    sizes: sizes, total: total, by: c.by || '',
    sizeText: sizes.map(function (x) { return x.k + ' ' + x.q; }).join('   '),
    bundleLines: bundleLines,
    bundleNote: bl.length ? '' : (c.bundlesUnavailable ? 'Bundles unavailable - the bundle list could not be read. Quantities above are the cut recorded on the PO.' : 'No bundles on file for this cut.'),
    fabricNote: c.fabricUsed ? 'Fabric used: ' + String(c.fabricUsed) : ''
  };
}
function _renderPO(doc, data) {
  data = data || {};
  if (data.final) return _renderPoFinal(doc, data.final, data);   // a live new-style PO has its own one-page sheet
  const L = PRINT_LAYOUT.marginLeft;
  const W = PRINT_LAYOUT.contentWidth;
  const R = L + W;
  const sess = (typeof session !== 'undefined' && session) ? session : null;
  const RED = _pc(PRINT_COLORS.red);
  const shade = _pc('#E6E6E6');
  const shadeL = _pc(PRINT_COLORS.greyShade);
  const maxY = PRINT_LAYOUT.pageHeight - PRINT_LAYOUT.marginBottom - 22;
  const SIZE_ROWS = _PO_SIZE_ROWS;
  const LW = 0.8, LW_ROW = 0.6, LW_BOX = 1.5;   // table lines: double the old 0.4 / 0.3
  const DARK = _pc('#262626');                   // ordinary table lines (red is for the key items only)
  const darkLine = function (w) { doc.setDrawColor(DARK[0], DARK[1], DARK[2]); doc.setLineWidth(w); };

  const redLine = function (w) { doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(w); };
  const greyLine = function (w) { const g = _pc(PRINT_COLORS.greyAccent); doc.setDrawColor(g[0], g[1], g[2]); doc.setLineWidth(w); };
  const fill = function (c) { doc.setFillColor(c[0], c[1], c[2]); };
  const wrap = function (txt, w, fs, style) {
    _setFont(doc, PRINT_FONTS.bodyRegular, style || 'normal', fs, PRINT_COLORS.text);
    return doc.splitTextToSize(String(txt == null ? '' : txt), w);
  };

  // 1) HEADER — big PO number top right, START DATE top-middle in red.
  _renderHeader(doc, {
    documentType: 'Production Order',
    documentNumber: data.documentNumber || data.id || '',
    numberSize: 26,
    boldMark: true,
    startDateLabel: 'START DATE',
    startDate: data.startDate || ''
  });
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.greyAccent);
  doc.text('Department: Manufacturing', L, doc.__groovyY + 8);
  // WP6 (after-cut print): say which quantities this paper carries. data.cut = the recorded cut;
  // data.qtyBasis === 'ordered' = printed from the ordered quantities. Neither = the page is drawn exactly as before.
  const cut = _poCutData(data.cut);
  if (cut || data.qtyBasis === 'ordered') {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 9, PRINT_COLORS.text);
    doc.text(cut ? 'ACTUAL CUT QUANTITIES' : 'ORDERED QUANTITIES - BEFORE CUT', R, doc.__groovyY + 8, { align: 'right' });
  }
  const y0 = doc.__groovyY + 16;

  // ── blocks: {h, draw(y)} ────────────────────────────────────────────────

  // ORDER INFO: label/value grid (cells grow to fit their text) + photo.
  const infoBlock = function (d) {
    const im = (data.__productImg && data.__productImg.dataUrl) ? data.__productImg : null;
    const imgW = 200, imgGap = 12;
    const gridW = im ? (W - imgW - imgGap) : W;
    const halfW = gridW / 2;
    const ratio = cut ? '' : (data.ratio || '');
    const cell = function (label, value, o) { return Object.assign({ label: label, value: value == null ? '' : String(value) }, o || {}); };
    const rows = [
      [cell(_PO_INFO_LABELS.poNumber, data.poNumber || data.id), cell(_PO_INFO_LABELS.issuedBy, data.issuedBy)],
      [cell(_PO_INFO_LABELS.pattern, data.pattern)],
      [cell(_PO_INFO_LABELS.articleName, data.articleName)],
      [cell(_PO_INFO_LABELS.articleCode, data.articleCode), cell(_PO_INFO_LABELS.fabricCode, data.fabricCode)],
      [cell(_PO_INFO_LABELS.fabricName, data.fabricName)],
      cut ? [cell(_PO_INFO_LABELS.sizesCut, cut.sizeText)] : [cell(_PO_INFO_LABELS.sizes, data.sizes, { sizesRatio: ratio })],
      [cell(cut ? _PO_INFO_LABELS.totalQtyCut : _PO_INFO_LABELS.totalQty, cut ? String(cut.total) : data.totalQty, { red: true, box: true }),
        cell(_PO_INFO_LABELS.ratio, ratio, { red: true, box: true })],
      [cell(_PO_INFO_LABELS.totalWeight, data.totalWeight, { red: true, box: true }), cell(_PO_INFO_LABELS.avgPerUnit, data.avgPerUnit, { red: true, box: true })]
    ];
    // lay out every cell: wrapped label + value lines at the largest font that fits
    rows.forEach(function (row) {
      const w = row.length === 1 ? gridW : halfW;
      const labW = 70;   // one label width for every cell, so the columns line up
      const valW = w - labW - 8;
      row.forEach(function (c) {
        c.w = w; c.labW = labW;
        c.labLines = wrap(c.label, labW - 6, 8, 'bold');
        let fs = 10, lines = wrap(c.value, valW, fs, c.red ? 'bold' : 'normal');
        [9, 8, 7.5].forEach(function (f) {
          if (lines.length > 2) { fs = f; lines = wrap(c.value, valW, fs, c.red ? 'bold' : 'normal'); }
        });
        c.segs = lines.map(function (t) { return [{ t: t, red: !!c.red }]; });
        if (c.sizesRatio !== undefined) {
          const tk = _poSizeTokens(data.sizes, c.sizesRatio, data.totalQty);
          if (tk) {
            // each size is one unbreakable token: label (+ quantity) in body ink, "(n)" in red
            for (let k = 0; k < 4; k++) {
              fs = [10, 9, 8, 7.5][k];
              const sepW = (_setFont(doc, PRINT_FONTS.bodyRegular, 'normal', fs, PRINT_COLORS.text), doc.getTextWidth('  '));
              const wid = function (sg) { _setFont(doc, PRINT_FONTS.bodyRegular, sg.red ? 'bold' : 'normal', fs, PRINT_COLORS.text); return doc.getTextWidth(sg.t); };
              const out = [[]]; let used = 0;
              tk.forEach(function (parts) {
                const tw = parts.reduce(function (a, sg) { return a + wid(sg); }, 0);
                let cur = out[out.length - 1];
                if (cur.length && used + sepW + tw > valW) { cur = []; out.push(cur); used = 0; }
                if (cur.length) { cur.push({ t: '  ', red: false }); used += sepW; }
                parts.forEach(function (sg) { cur.push({ t: sg.t, red: sg.red }); });
                used += tw;
              });
              c.segs = out;
              if (out.length <= 2) break;
            }
          }
        }
        c.fs = fs;
        c.h = Math.max(d.kvMin, c.segs.length * fs * 1.2 + 8, c.labLines.length * 9.6 + 8);
      });
      row.h = Math.max.apply(null, row.map(function (c) { return c.h; }));
    });
    const gridH = rows.reduce(function (s, r) { return s + r.h; }, 0);
    const boxH = im ? Math.max(gridH, d.imgH) : gridH;
    const extra = (boxH - gridH) / rows.length;   // stretch rows to the photo's height
    return {
      h: 14 + boxH,
      draw: function (y) {
        let gy = y + 14;
        rows.forEach(function (row) {
          const rh = row.h + extra;
          let cx = L;
          row.forEach(function (c) {
            fill(shadeL); darkLine(LW_ROW);
            doc.rect(cx, gy, c.labW, rh, 'FD');
            doc.rect(cx + c.labW, gy, c.w - c.labW, rh, 'S');
            if (c.box) { redLine(LW_BOX); doc.rect(cx + c.labW, gy, c.w - c.labW, rh, 'S'); }
            _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 8, PRINT_COLORS.text);
            const lt = gy + (rh - c.labLines.length * 9.6) / 2;
            c.labLines.forEach(function (ln, i) { doc.text(ln, cx + 4, lt + 8 + i * 9.6); });
            const lh = c.fs * 1.2;
            const vt = gy + (rh - c.segs.length * lh) / 2;
            c.segs.forEach(function (line, i) {
              let tx = cx + c.labW + 4;
              line.forEach(function (sg) {
                _setFont(doc, PRINT_FONTS.bodyRegular, (sg.red || sg.bold) ? 'bold' : 'normal', c.fs, sg.red ? PRINT_COLORS.red : PRINT_COLORS.text);
                doc.text(sg.t, tx, vt + c.fs * 0.9 + i * lh);
                tx += doc.getTextWidth(sg.t);
              });
            });
            cx += c.w;
          });
          gy += rh;
        });
        if (im) {
          const ix = L + gridW + imgGap;
          darkLine(LW_ROW);
          doc.rect(ix, y + 14, imgW, boxH, 'S');
          const pad = 3;
          const ar = (im.w && im.h) ? (im.w / im.h) : 0.75;
          let dw = imgW - 2 * pad, dh = dw / ar;
          if (dh > boxH - 2 * pad) { dh = boxH - 2 * pad; dw = dh * ar; }
          try { doc.addImage(im.dataUrl, im.fmt || 'JPEG', ix + (imgW - dw) / 2, y + 14 + (boxH - dh) / 2, dw, dh); } catch (e) { /* skip */ }
        }
      }
    };
  };

  // WP6: the recorded cut, typed (sizes, bundles, fabric used). Its own measured block, so the
  // two-page planner and the "a block is never split" rule apply to it like any other.
  const cutBlock = function (d) {
    const lines = [];
    cut.bundleLines.forEach(function (t) { wrap(t, W - 12, 8, 'normal').forEach(function (ln) { lines.push(ln); }); });
    const shown = lines.slice(0, 6);
    const more = lines.length - shown.length;
    if (more > 0) shown.push('+ ' + more + ' more line' + (more === 1 ? '' : 's') + ' of bundles (see the PO in the app)');
    const extra = [];
    if (cut.bundleNote) extra.push(cut.bundleNote);
    if (cut.fabricNote) extra.push(cut.fabricNote);
    const rowsAll = shown.concat(extra);
    const bandH = 20, cellH = d.rowH + 4;
    const h = d.gap + bandH + cellH * 2 + 6 + rowsAll.length * 10.5 + 4;
    return {
      h: h,
      draw: function (y) {
        let yy = y + d.gap;
        fill(shadeL); redLine(LW);
        doc.rect(L, yy, W, bandH, 'FD');
        _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
        doc.text('ACTUAL CUT - RECORDED IN THE SYSTEM' + (cut.by ? ' BY ' + String(cut.by).toUpperCase() : ''), L + 8, yy + 14);
        yy += bandH;
        const n = cut.sizes.length + 1, cw = W / n;
        cut.sizes.concat([{ k: 'TOTAL', q: cut.total }]).forEach(function (c, i) {
          const x = L + i * cw, isT = c.k === 'TOTAL';
          fill(shade); darkLine(LW_ROW);
          doc.rect(x, yy, cw, cellH, 'FD');
          doc.rect(x, yy + cellH, cw, cellH, 'S');
          if (isT) { redLine(LW_BOX); doc.rect(x, yy, cw, cellH * 2, 'S'); }
          _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 9, PRINT_COLORS.text);
          doc.text(String(c.k), x + cw / 2, yy + cellH / 2 + 3, { align: 'center' });
          doc.text(String(c.q), x + cw / 2, yy + cellH * 1.5 + 3, { align: 'center' });
        });
        yy += cellH * 2 + 10;
        _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, PRINT_COLORS.text);
        rowsAll.forEach(function (t, i) { doc.text(String(t), L + 4, yy + i * 10.5); });
      }
    };
  };

  // One station: gap, titled band (manager left, START / END DATE to be
  // written by pen on the right), the table with its boxed TOTAL row, then
  // the sign-off lines. Everything is ONE block, so it is never split.
  const stationBlock = function (key, cols, sumCols, extras, d) {
    const st = _PO_STATIONS[key];
    const bandH = 38;
    const rowsN = cols.rows || SIZE_ROWS.length;
    const bodyH = d.hdrH + rowsN * d.rowH + (d.rowH + 2);
    let h = d.gap + bandH + 4 + bodyH;
    const ops = [];
    extras.forEach(function (x) {
      const eh = x === 'remarks' ? 14 + d.remH + 6 : d.signH;
      ops.push({ kind: x, h: eh });
      h += eh;
    });
    return {
      h: h,
      draw: function (y) {
        let yy = y + d.gap;
        // band
        fill(shadeL); redLine(LW);
        doc.rect(L, yy, W, bandH, 'FD');
        _setFont(doc, PRINT_FONTS.display, 'bold', PRINT_SIZES.subsectionTitle, PRINT_COLORS.text);
        doc.text(st.title.toUpperCase(), L + 8, yy + 16);
        if (st.owner) {
          _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
          doc.text(st.owner, L + 8, yy + 30);
        }
        // START DATE / END DATE — red, written by pen (SLA measurement)
        _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 9, PRINT_COLORS.red);
        const lineLen = 74, g = 14;
        const endW = doc.getTextWidth(_PO_STATION_WORDS.endDate), startW = doc.getTextWidth(_PO_STATION_WORDS.startDate);
        const endLx1 = R - 8, endLx0 = endLx1 - lineLen;
        const startLx1 = endLx0 - 4 - endW - g, startLx0 = startLx1 - lineLen;
        doc.text(_PO_STATION_WORDS.endDate, endLx0 - 4 - endW, yy + 25);
        doc.text(_PO_STATION_WORDS.startDate, startLx0 - 4 - startW, yy + 25);
        redLine(LW);
        doc.line(endLx0, yy + 26.5, endLx1, yy + 26.5);
        doc.line(startLx0, yy + 26.5, startLx1, yy + 26.5);
        yy += bandH + 4;
        // table
        const totalW = cols.reduce(function (s, c) { return s + c.w; }, 0);
        fill(shade); darkLine(LW);
        doc.rect(L, yy, totalW, d.hdrH, 'FD');
        let cx = L;
        cols.forEach(function (c) {
          darkLine(LW);
          doc.rect(cx, yy, c.w, d.hdrH, 'S');
          _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 9, PRINT_COLORS.text);
          doc.text(String(c.title || ''), cx + 5, yy + d.hdrH / 2 + 3, { maxWidth: c.w - 8 });
          cx += c.w;
        });
        yy += d.hdrH;
        const body = cols.rowLabels || [];
        for (let r = 0; r < rowsN; r++) {
          const rowH = d.rowH;
          cx = L;
          cols.forEach(function (c, i) {
            if (cols.shadeFirst && i === 0) { fill(shadeL); doc.rect(cx, yy, c.w, rowH, 'F'); }
            darkLine(LW_ROW);
            doc.rect(cx, yy, c.w, rowH, 'S');
            if (i === 0 && body[r]) {
              _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
              doc.text(String(body[r]), cx + 5, yy + rowH / 2 + 3.5, { maxWidth: c.w - 8 });
            }
            cx += c.w;
          });
          yy += rowH;
        }
        // TOTAL row — columns nobody sums are shaded out, the whole row boxed
        const th = d.rowH + 2;
        cx = L;
        cols.forEach(function (c, i) {
          if (i > 0 && sumCols.indexOf(i) < 0) { fill(shade); doc.rect(cx, yy, c.w, th, 'F'); }
          redLine(LW_ROW);
          doc.rect(cx, yy, c.w, th, 'S');
          cx += c.w;
        });
        _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
        doc.text(_PO_STATION_WORDS.total, L + 5, yy + th / 2 + 4);
        redLine(LW_BOX);
        doc.rect(L, yy, totalW, th, 'S');
        yy += th;
        // sign-off lines
        ops.forEach(function (x) {
          if (x.kind === 'sign') {
            _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
            let x0 = L;
            doc.text(_PO_STATION_WORDS.signature, x0, yy + 18); x0 += doc.getTextWidth(_PO_STATION_WORDS.signature);
            const s = ': ________________';
            doc.text(s, x0, yy + 18); x0 += doc.getTextWidth(s) + 20;
            doc.text(_PO_STATION_WORDS.withName, x0, yy + 18);
          } else if (x.kind === 'remarks') {
            const lab = (key === 'qc') ? _PO_STATION_WORDS.remarksQc : _PO_STATION_WORDS.remarksDefault;
            _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', PRINT_SIZES.body, PRINT_COLORS.text);
            doc.text(lab, L, yy + 14);
            greyLine(0.6);
            doc.line(L + doc.getTextWidth(lab) + 8, yy + 16, R, yy + 16);
            doc.line(L, yy + 16 + d.remH, R, yy + 16 + d.remH);
          }
          yy += x.h;
        });
      }
    };
  };

  const cols3 = function () {
    const c = _PO_STATION_COLUMNS.bundling.map(function (x) { return { title: x.title, w: x.w }; });
    c.shadeFirst = true; c.rowLabels = SIZE_ROWS;
    return c;
  };
  const colsQc = function () {
    const c = _PO_STATION_COLUMNS.qc.map(function (x) { return { title: x.title, w: x.w }; });
    c.shadeFirst = true; c.rowLabels = SIZE_ROWS;
    return c;
  };
  const colsStitch = function () {
    const c = _PO_STATION_COLUMNS.stitching.map(function (x) { return { title: x.title, w: x.w }; });
    c.rows = 4;
    return c;
  };
  const colsWash = function () {
    const c = _PO_STATION_COLUMNS.washing.map(function (x) { return { title: x.title, w: x.w }; });
    c.rows = 3;
    return c;
  };

  const build = function (d) {
    const blocks = [infoBlock(d)];
    if (cut) blocks.push(cutBlock(d));
    blocks.push(stationBlock('cutting', cols3(), [1, 2], ['sign'], d));
    blocks.push(stationBlock('qc', colsQc(), [1, 2, 3], ['remarks'], d));
    blocks.push(stationBlock('bundling', cols3(), [1, 2], ['sign'], d));
    blocks.push(stationBlock('stitching', colsStitch(), [2, 3], ['sign', 'remarks'], d));
    blocks.push(stationBlock('washing', colsWash(), [1, 3], ['remarks', 'sign'], d));
    return blocks;
  };
  const pagesFor = function (blocks) {
    let y = y0, p = 1;
    blocks.forEach(function (b) {
      if (y + b.h > maxY) { p++; y = PRINT_LAYOUT.marginTop; }
      y += b.h;
    });
    return p;
  };

  // Plan: the most comfortable density whose page flow fits two pages.
  let plan = null, last = null;
  for (let i = 0; i < _PO_DENSITIES.length; i++) {
    last = build(_PO_DENSITIES[i]);
    if (pagesFor(last) <= 2) { plan = last; break; }
  }
  if (!plan) {
    console.warn('[print-engine] po: does not fit two pages even at the tightest density');
    plan = last;
  }
  let y = y0;
  plan.forEach(function (b) {
    if (y + b.h > maxY) { doc.addPage(); y = PRINT_LAYOUT.marginTop; }
    b.draw(y);
    y += b.h;
    doc.__groovyY = y;
  });
}

/* ── Embroidery job copy (step 1 of 3 job copies; printing and washing follow) ──
   Its own single A4 page, OUTSIDE the PO's two-page limit. Typed: PO number
   (big, top right, as on the PO), article code (big, in the title band),
   article name, product photo. Handwritten: START DATE (header, red), candle /
   shade codes, placement, date handed over, actual cut quantity by size with
   a boxed red TOTAL row, END DATE (red). A square 8 x 8 cm box is left for a
   fabric sample to be stapled. Same fonts, line widths and colours as
   _renderPO; red only for the dates, the TOTAL row and the title band. */
const _JOB_SAMPLE_PT = 8 * 72 / 2.54;   // 8 cm in points
/* Shared by the job copies (embroidery, printing; washing will follow): the
   drawing helpers, the header + title band, the product photo, the Size | Qty
   table and the END DATE line, so the copies cannot drift apart. */
function _jobKit(doc) {
  const RED = _pc(PRINT_COLORS.red), DARK = _pc('#262626');
  const k = { L: PRINT_LAYOUT.marginLeft, W: PRINT_LAYOUT.contentWidth, RED: RED,
    shade: _pc('#E6E6E6'), shadeL: _pc(PRINT_COLORS.greyShade), DARK: DARK,
    LW: 0.8, LW_ROW: 0.6, LW_BOX: 1.5 };
  k.R = k.L + k.W;
  k.dark = function (w) { doc.setDrawColor(DARK[0], DARK[1], DARK[2]); doc.setLineWidth(w); };
  k.red = function (w) { doc.setDrawColor(RED[0], RED[1], RED[2]); doc.setLineWidth(w); };
  k.fill = function (c) { doc.setFillColor(c[0], c[1], c[2]); };
  k.label = function (t, x, y) { _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 8, PRINT_COLORS.text); doc.text(t, x, y); };
  return k;
}
/* Header (bold GROOVY, PO number 26pt top right, red START DATE) and the
   red-bordered title band with the article code. Returns the y below it. */
function _jobTop(doc, k, data, documentType, title) {
  _renderHeader(doc, {
    documentType: documentType,
    documentNumber: data.poNumber || data.documentNumber || data.id || '',
    numberSize: 26,
    boldMark: true,
    // START DATE on EVERY job copy is handwritten: never pass a date here, whatever
    // data.startDate holds.
    startDateLabel: 'START DATE'
  });
  const y = doc.__groovyY + 8;
  const bandH = 46;
  k.fill(k.shadeL); k.red(k.LW);
  doc.rect(k.L, y, k.W, bandH, 'FD');
  _setFont(doc, PRINT_FONTS.display, 'bold', 20, PRINT_COLORS.text);
  doc.text(title, k.L + 10, y + 29);
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 8, PRINT_COLORS.text);
  doc.text('ARTICLE CODE', k.R - 10, y + 12, { align: 'right' });
  _setFont(doc, PRINT_FONTS.display, 'bold', 26, PRINT_COLORS.text);
  doc.text(String(data.articleCode || ''), k.R - 10, y + 38, { align: 'right' });
  return y + bandH + 10;
}
/* The "Article Name" row (two lines at most). Returns the y below it. */
function _jobNameRow(doc, k, data, y, colW) {
  k.fill(k.shadeL); k.dark(k.LW_ROW);
  doc.rect(k.L, y, 70, 40, 'FD'); doc.rect(k.L + 70, y, colW - 70, 40, 'S');
  k.label('Article Name', k.L + 4, y + 24);
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 11, PRINT_COLORS.text);
  doc.splitTextToSize(String(data.articleName || ''), colW - 70 - 10).slice(0, 2)
    .forEach(function (ln, i) { doc.text(ln, k.L + 74, y + 17 + i * 14); });
  return y + 40 + 12;
}
/* A boxed handwriting area with n ruled lines; returns the y below it. */
function _jobWriteBox(doc, k, y, w, title, n, lineH, typed) {
  const h = 16 + n * lineH + 4;
  k.dark(k.LW_ROW); doc.rect(k.L, y, w, h, 'S');
  k.label(title, k.L + 4, y + 11);
  k.dark(k.LW_ROW);
  for (let i = 1; i <= n; i++) doc.line(k.L + 6, y + 16 + i * lineH, k.L + w - 6, y + 16 + i * lineH);
  _jobTypedOn(doc, y, w, n, lineH, typed);
  return y + h + 12;
}
/* ── WP3c: typed product instructions on the job copies ──
   When the PO carries the instructions snapshot (data.instructions, from the PO's own `instructions` field), its
   values are printed TYPED on the ruled lines of the existing boxes, in a distinct style (bold, ink-blue, 10pt)
   so they cannot be mistaken for handwriting. A field with nothing in it prints nothing: its blank lines stay.
   No snapshot = no typed lines = the page is drawn exactly as before. Only Latin text is ever passed to doc.text:
   a string holding an Arabic-script letter is dropped (this engine cannot draw Urdu, see Fonts). */
const _JOB_TYPED_INK = '#1F3A8A', _JOB_TYPED_PT = 10;
function _jobTypedStr(v, max) {
  let t = String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(t)) return '';
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}
function _jobTypedJoin(parts) { return parts.filter(function (x) { return x; }).join(' · '); }
function _jobInstr(data) {
  const i = data && data.instructions;
  return (i && typeof i === 'object' && !Array.isArray(i)) ? i : null;
}
function _jobArr(x) { return Array.isArray(x) ? x : []; }
/* Lines for a box: kind 'placement' | 'pantone' | 'embroidery'. [] when there is nothing to type. */
function _jobTypedFor(data, kind) {
  const i = _jobInstr(data); if (!i) return [];
  const out = [];
  if (kind === 'placement') {
    _jobArr(i.placements).forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      const t = _jobTypedJoin([_jobTypedStr(r.side, 40), _jobTypedStr(r.en, 120)]);
      if (_jobTypedStr(r.en, 120)) out.push(t);
    });
  } else if (kind === 'pantone') {
    _jobArr(i.pantones).forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      const code = _jobTypedStr(r.code, 20); if (!code) return;
      const sys = r.system === 'TCX' ? 'TCX' : (r.system === 'C' ? 'C' : '');
      out.push(_jobTypedJoin([code + (sys ? ' ' + sys : ''), _jobTypedStr(r.name, 60), _jobTypedStr(r.use, 40)]));
    });
  } else if (kind === 'embroidery') {
    _jobArr(i.embroidery).forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      const c = _jobTypedStr(r.candle, 40), sh = _jobTypedStr(r.shade, 40);
      const t = _jobTypedJoin([_jobTypedStr(r.code, 30), c && 'candle ' + c, sh && 'shade ' + sh, _jobTypedStr(r.position, 40), _jobTypedStr(r.note, 60)]);
      if (t) out.push(t);
    });
  }
  return out;
}
function _jobTypedOn(doc, y, w, n, lineH, typed) {
  if (!Array.isArray(typed) || !typed.length) return;
  const rows = typed.length > n ? typed.slice(0, n - 1).concat(['+ ' + (typed.length - (n - 1)) + ' more (see product instructions)']) : typed;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', _JOB_TYPED_PT, _JOB_TYPED_INK);
  rows.forEach(function (t, i) {
    let fit = t;
    if (doc.getTextWidth(t) > w - 16) fit = String(doc.splitTextToSize(t, w - 24)[0]).replace(/[\s·]+$/, '') + '…';
    doc.text(fit, 8 + PRINT_LAYOUT.marginLeft, y + 16 + (i + 1) * lineH - 4);
  });
}
/* The product photo in its frame (right column). */
function _jobPhoto(doc, k, data, ix, top, imgW, bodyH) {
  const im = (data.__productImg && data.__productImg.dataUrl) ? data.__productImg : null;
  k.dark(k.LW_ROW);
  doc.rect(ix, top, imgW, bodyH, 'S');
  if (im) {
    const pad = 3, ar = (im.w && im.h) ? (im.w / im.h) : 0.75;
    let dw = imgW - 2 * pad, dh = dw / ar;
    if (dh > bodyH - 2 * pad) { dh = bodyH - 2 * pad; dw = dh * ar; }
    try { doc.addImage(im.dataUrl, im.fmt || 'JPEG', ix + (imgW - dw) / 2, top + (bodyH - dh) / 2, dw, dh); } catch (e) { /* skip */ }
  }
}
/* Size | Qty table (rows from _PO_SIZE_ROWS) with the boxed red TOTAL row. */
function _jobSizeTable(doc, k, y, lw) {
  const hdrH = 24, rowH = 28, cw = [Math.round(lw * 0.45), lw - Math.round(lw * 0.45)];
  const L = k.L;
  k.fill(k.shade); k.dark(k.LW);
  doc.rect(L, y, lw, hdrH, 'FD');
  ['Size', 'Qty'].forEach(function (t, i) {
    const cx = L + (i ? cw[0] : 0);
    k.dark(k.LW); doc.rect(cx, y, cw[i], hdrH, 'S');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 9, PRINT_COLORS.text);
    doc.text(t, cx + 5, y + hdrH / 2 + 3);
  });
  y += hdrH;
  _PO_SIZE_ROWS.forEach(function (sz) {
    k.fill(k.shadeL); doc.rect(L, y, cw[0], rowH, 'F');
    k.dark(k.LW_ROW); doc.rect(L, y, cw[0], rowH, 'S'); doc.rect(L + cw[0], y, cw[1], rowH, 'S');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.bodySmall, PRINT_COLORS.text);
    doc.text(sz, L + 5, y + rowH / 2 + 3.5);
    y += rowH;
  });
  const th = rowH + 2;
  k.red(k.LW_ROW);
  doc.rect(L, y, cw[0], th, 'S'); doc.rect(L + cw[0], y, cw[1], th, 'S');
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', PRINT_SIZES.body, PRINT_COLORS.text);
  doc.text('TOTAL', L + 5, y + th / 2 + 4);
  k.red(k.LW_BOX); doc.rect(L, y, lw, th, 'S');
  return y + th;
}
/* Red END DATE with its red writing line; returns the baseline y. */
function _jobEndDate(doc, k, y, lw) {
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 11, PRINT_COLORS.red);
  doc.text('END DATE', k.L, y);
  const ew = doc.getTextWidth('END DATE:  ');
  k.red(k.LW);
  doc.line(k.L + ew + 4, y + 1.5, k.L + lw, y + 1.5);
  return y;
}

function _renderEmbroideryJob(doc, data) {
  data = data || {};
  const k = _jobKit(doc), L = k.L, W = k.W, R = k.R;
  let y = _jobTop(doc, k, data, 'Embroidery Job', 'EMBROIDERY JOB');

  // Left column: article name, placement, candle / shade codes. Right: photo.
  const imgW = 200, gap = 14, colW = W - imgW - gap;
  const top = y;
  y = _jobNameRow(doc, k, data, y, colW);
  y = _jobWriteBox(doc, k, y, colW, 'PLACEMENT', 3, 24, _jobTypedFor(data, 'placement'));
  y = _jobWriteBox(doc, k, y, colW, 'CANDLE / SHADE CODE (thread book)', 5, 24, _jobTypedFor(data, 'embroidery'));
  const bodyH = Math.max(y - top - 12, 200);
  _jobPhoto(doc, k, data, L + colW + gap, top, imgW, bodyH);
  y = top + Math.max(bodyH, y - top - 12) + 14;

  // Lower row: left = handed over, quantity table, end date; right = sample box.
  const lowTop = y;
  const lw = W - _JOB_SAMPLE_PT - gap;
  k.dark(k.LW_ROW);
  doc.rect(L, y, lw, 30, 'S');
  k.label('DATE HANDED OVER', L + 4, y + 12);
  k.dark(k.LW_ROW); doc.line(L + 6, y + 25, L + lw - 6, y + 25);
  y += 30 + 14;
  k.label('ACTUAL CUT QUANTITY BY SIZE', L, y + 4);
  y += 10;
  y = _jobSizeTable(doc, k, y, lw) + 18;
  _jobEndDate(doc, k, y, lw);

  const sx = R - _JOB_SAMPLE_PT;
  k.label('Fabric sample — staple here', sx, lowTop + 10);
  k.dark(k.LW_BOX);
  doc.rect(sx, lowTop + 16, _JOB_SAMPLE_PT, _JOB_SAMPLE_PT, 'S');
  doc.__groovyY = Math.max(y, lowTop + 16 + _JOB_SAMPLE_PT);
}

/* ── Printing job copy (step 2 of 3; washing follows, NOT built) ──
   Same page, header, band, photo and lines as the embroidery copy. Typed: PO
   number, article code, article name, photo, title PRINTING JOB. Handwritten:
   red START DATE (always handwritten), PLACEMENT, PANTONE CODE (several lines), PRINT NAME, Size | Qty with a red TOTAL row, red END DATE. No
   fabric sample box. Single A4 page, outside the PO's two-page limit. */
function _renderPrintingJob(doc, data) {
  data = data || {};
  const k = _jobKit(doc), L = k.L, W = k.W, R = k.R;
  let y = _jobTop(doc, k, data, 'Printing Job', 'PRINTING JOB');

  const imgW = 200, gap = 14, colW = W - imgW - gap;
  const top = y;
  y = _jobNameRow(doc, k, data, y, colW);
  y = _jobWriteBox(doc, k, y, colW, 'PLACEMENT', 3, 24, _jobTypedFor(data, 'placement'));
  y = _jobWriteBox(doc, k, y, colW, 'PANTONE CODE', 5, 24, _jobTypedFor(data, 'pantone'));
  y = _jobWriteBox(doc, k, y, colW, 'PRINT NAME / DESIGN NAME', 1, 24);
  const bodyH = Math.max(y - top - 12, 200);
  _jobPhoto(doc, k, data, L + colW + gap, top, imgW, bodyH);
  y = top + Math.max(bodyH, y - top - 12) + 14;

  // Lower row: the Size | Qty table (its TOTAL row is the only total) and END DATE,
  // using the full width.
  const lw = W;
  k.label('ACTUAL CUT QUANTITY BY SIZE', L, y + 4);
  y += 10;
  y = _jobSizeTable(doc, k, y, lw) + 18;
  _jobEndDate(doc, k, y, lw);
  doc.__groovyY = y;
}

/* ── Washing job copy (step 3 of 3) ──
   Same page, header, band, photo and lines as the other two copies. A SHORT
   bilingual checklist to confirm BEFORE CUTTING: fabric 100% cotton, rib 100%
   cotton, shrinkage done, each with a hand tick box, then Checked by / Signature
   / Date checked, a remarks line, one Size | Qty table (its boxed red TOTAL row
   is the only total) and a red END DATE. START DATE is handwritten (_jobTop).
   URDU: this engine cannot draw Urdu through jsPDF (see Fonts), so the CALLER
   rasterises each Urdu line with the browser's own shaping and passes pictures in
   data.urduImages = { note, fabric, rib, shrink }, each {dataUrl (PNG), w, h (px),
   fontPx}. They are placed with addImage, right-aligned. No pictures (font not
   loaded, no canvas) = the same sheet in clean English only. No Urdu is ever
   passed to doc.text. */
function _jobUrduImg(doc, img, rightX, cy, maxW, maxH, fontPt) {
  if (!img || typeof img.dataUrl !== 'string' || img.dataUrl.indexOf('data:image/png') !== 0) return false;
  const iw = Number(img.w), ih = Number(img.h);
  if (!(iw > 0 && ih > 0)) return false;
  let sc = fontPt / (Number(img.fontPx) > 0 ? Number(img.fontPx) : 96);
  let dw = iw * sc, dh = ih * sc;
  if (dw > maxW) { dh *= maxW / dw; dw = maxW; }
  if (dh > maxH) { dw *= maxH / dh; dh = maxH; }
  try { doc.addImage(img.dataUrl, 'PNG', rightX - dw, cy - dh / 2, dw, dh); return true; } catch (e) { return false; }
}
const _WASH_CHECKS = [
  { key: 'fabric', en: 'Fabric is 100% cotton' },
  { key: 'rib', en: 'Rib is 100% cotton' },
  { key: 'shrink', en: 'Shrinkage of fabric is done' }
];
function _renderWashingJob(doc, data) {
  data = data || {};
  const k = _jobKit(doc), L = k.L, W = k.W, R = k.R;
  const U = data.urduImages || {};
  let y = _jobTop(doc, k, data, 'Washing Job', 'WASHING JOB');

  // Left: article name + the prominent "complete before cutting" note. Right: photo.
  const imgW = 200, gap = 14, colW = W - imgW - gap, bodyH = 150;
  const top = y;
  y = _jobNameRow(doc, k, data, y, colW);
  const nTop = y - 12 + 8, nH = top + bodyH - nTop;
  k.fill(k.shade); k.dark(k.LW_BOX);
  doc.rect(L, nTop, colW, nH, 'FD');
  const hasUr = _jobUrduImg(doc, U.note, L + colW - 12, nTop + 24 + (nH - 24) / 2, colW - 24, nH - 38, 26);
  _setFont(doc, PRINT_FONTS.display, 'bold', 15, PRINT_COLORS.text);
  // English only (no picture): the note sits in the middle of its box, not at the top of an empty one.
  doc.text('COMPLETE BEFORE CUTTING', L + colW / 2, hasUr ? nTop + 24 : nTop + nH / 2 + 5, { align: 'center' });
  _jobPhoto(doc, k, data, L + colW + gap, top, imgW, bodyH);
  y = top + bodyH + 14;

  // Checklist
  k.label('CONFIRM BEFORE CUTTING  (tick each box by hand)', L, y + 4);
  y += 10;
  const rowH = 42;
  _WASH_CHECKS.forEach(function (c) {
    k.dark(k.LW_ROW); doc.rect(L, y, W, rowH, 'S');
    k.dark(k.LW_BOX); doc.rect(L + 10, y + (rowH - 18) / 2, 18, 18, 'S');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 12, PRINT_COLORS.text);
    doc.text(c.en, L + 40, y + rowH / 2 + 4);
    _jobUrduImg(doc, U[c.key], R - 10, y + rowH / 2, 300, rowH - 8, 22);
    y += rowH;
  });
  y += 16;

  // Checked by / signature / date checked
  const cw = [Math.round(W * 0.4), Math.round(W * 0.34)]; cw.push(W - cw[0] - cw[1] - 2 * 14);
  let x = L;
  ['CHECKED BY (name)', 'SIGNATURE', 'DATE CHECKED'].forEach(function (t, i) {
    k.label(t, x, y);
    k.dark(k.LW_ROW); doc.line(x, y + 24, x + cw[i], y + 24);
    x += cw[i] + 14;
  });
  y += 24 + 16;
  k.label('REMARKS', L, y);
  k.dark(k.LW_ROW); doc.line(L + 56, y + 1, R, y + 1);
  y += 22;

  k.label('ACTUAL CUT QUANTITY BY SIZE', L, y + 4);
  y += 10;
  y = _jobSizeTable(doc, k, y, W) + 18;
  _jobEndDate(doc, k, y, W);
  doc.__groovyY = y;
}

/* ── The A4 sheet for cutting (type 'po-draft', js/po-new.js ponSheet) ──────
   ONE page, English, black on white, printed while a PO is not cut yet. It
   never names a fabric roll, except the free text on a sample: "Rolls used" and the row "Cut" stay empty for the pen. What does not
   fit is made smaller first and then cut with a line that says so, so one long
   note, a long name, a missing chart or a picture that did not load still
   gives one page that can be read. The traveler ('po') is another document. */
function _pdsText(doc, v) {   // the engine cannot draw Urdu: those lines are left out and named, never printed as empty boxes
  const lines = String(v == null ? '' : v).split(/\r?\n/).map(function (l) { return l.replace(/[\u0000-\u001f]+/g, ' ').trim(); });
  const ok = lines.filter(function (l) { return !_PS_ARABIC_SCRIPT.test(l); });
  if (ok.length < lines.length) ok.push('(A part in Urdu is not printed. Read it on the PO in the app.)');
  return ok.join('\n').trim();
}
/* The text at the largest size that fits the box; when even the smallest does not, it is cut and says so. Gives {lines, size, lead}. */
function _pdsFit(doc, text, w, h, sizes, style, tail) {
  let r = null;
  for (let i = 0; i < sizes.length; i++) {
    _setFont(doc, PRINT_FONTS.bodyRegular, style, sizes[i], PRINT_COLORS.black);
    r = { lines: doc.splitTextToSize(text, w), size: sizes[i], lead: sizes[i] * 1.25 };
    if (r.lines.length * r.lead <= h) return r;
  }
  r.lines = r.lines.slice(0, Math.max(1, Math.floor(h / r.lead)));
  if (tail) r.lines[r.lines.length - 1] = tail;
  else r.lines[r.lines.length - 1] = _psClipLine(doc, r.lines[r.lines.length - 1] + ' …', w);
  return r;
}
function _pdsDraw(doc, r, x, y) { r.lines.forEach(function (l, i) { doc.text(l, x, y + r.size + i * r.lead); }); return y + r.lines.length * r.lead; }
/* The top of a PO sheet, the same on the cutting sheet and the final one: priority band, PO number, barcode. Gives the y below it. */
function _pdsHead(doc, d) {
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth, R = L + W, B = PRINT_FONTS.bodyRegular, K = PRINT_COLORS.black;
  let y = PRINT_LAYOUT.marginTop - 6;
  // priority band
  const urgent = d.priority === 'urgent', high = d.priority === 'high', c = [0, 0, 0], fill = urgent && !d.mono;   // mono: the final sheet, for a black and white printer, has no filled band
  if (fill) { doc.setFillColor(200, 16, 46); doc.rect(L, y, W, 34, 'F'); } else { doc.setDrawColor(c[0], c[1], c[2]); doc.setLineWidth(urgent ? 4 : high ? 2.4 : 1.2); doc.rect(L, y, W, 34, 'S'); }
  _setFont(doc, PRINT_FONTS.display, 'bold', 19, fill ? PRINT_COLORS.white : K);
  doc.text([(urgent ? 'URGENT' : high ? 'HIGH PRIORITY' : d.priority === '' ? '' : 'NORMAL PRIORITY') + (d.sample ? ' SAMPLE' : ''), d.hold ? 'ON HOLD' : ''].filter(Boolean).join(', '), L + 12, y + 24);   // '': a PO that was never given one
  doc.text(String(d.state || 'DRAFT'), R - 12, y + 24, { align: 'right' });
  y += 34;
  // number and barcode
  _setFont(doc, B, 'normal', 11, d.mono ? K : PRINT_COLORS.greyAccent); doc.text(_psClipLine(doc, 'Production order, printed ' + d.printed + (d.by ? ' by ' + _psLatin(d.by, 40) : ''), W - 250), L, y + 22);   // clear of the widest barcode (230)
  _setFont(doc, PRINT_FONTS.display, 'bold', 38, K); doc.text(String(d.id || ''), L, y + 58);
  if (d.version) { const vx = L + doc.getTextWidth(String(d.id || '')) + 12; _setFont(doc, B, 'bold', 16, K); doc.text('Version ' + d.version, vx, y + 58); }   // the final sheet has none
  const bars = Array.isArray(d.barcode) ? d.barcode : null;
  if (bars) {
    const X = Math.min(1.7, 230 / bars.length), bx = R - bars.length * X;
    doc.setFillColor(0, 0, 0);
    for (let i = 0; i < bars.length;) { if (!bars[i]) { i++; continue; } let j = i; while (j < bars.length && bars[j]) j++; doc.rect(bx + i * X, y + 13, (j - i) * X, 38, 'F'); i = j; }
    _setFont(doc, B, 'normal', 10, K); doc.text(String(d.id), bx + bars.length * X / 2, y + 63, { align: 'center' });
  }
  return y + 74;
}
function _renderPoDraft(doc, d) {
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth, R = L + W, B = PRINT_FONTS.bodyRegular, K = PRINT_COLORS.black;
  const line = function (y, w) { doc.setDrawColor(0, 0, 0); doc.setLineWidth(w || 0.8); doc.line(L, y, R, y); };
  let y = _pdsHead(doc, d); line(y);
  // picture and details
  // what changed since the version before, on one line: the person who holds the older sheet looks for this
  if (d.changed) { y += 17; _setFont(doc, B, 'bold', 11.5, K); doc.text(_psClipLine(doc, 'Version ' + d.version + ' changed: ' + _pdsText(doc, d.changed).replace(/\n/g, ' '), W), L, y - 1); y += 5; line(y); }
  // the front picture, and beside it the back when the PO has one
  const top = y + 12, two = !!d.backImage, bw1 = two ? 128 : 176, pw = two ? bw1 * 2 + 8 : bw1, X0 = L + pw + 18, W0 = R - X0;
  const rows = [['Code', d.code], ['Fabric type', d.fabric]].concat(d.colour || d.version ? [[d.colourName || 'Colour', d.colour]] : [], d.finished ? [['Finished colour', d.finished]] : [], d.second ? [['Second fabric', d.second]] : [], d.roll ? [['Fabric or roll', d.roll]] : [], d.work, d.due ? [['Due date', d.due]] : []);
  const name = _pdsFit(doc, _pdsText(doc, d.name) || String(d.code || ''), W0, 66, [21, 18, 15, 13, 11], 'bold'), rowsAt = top + 9 + name.lines.length * name.lead;
  // The note goes before the measures: rows that would push it under a size the floor can read (10.5 pt for PON_NOTE characters, js/po-work-core.js) are left out and counted below the table.
  // Before a measure is left out, the picture gives up height, as far as the lines beside it can still be read.
  const CUT = 28, ROLLS = 27, end = PRINT_LAYOUT.pageHeight - 54, note = _pdsText(doc, d.notes), all = Math.min(12, (d.chart || []).length); _setFont(doc, B, 'normal', 10.5, K);
  const free = end - top - 24 - 22 - (d.ratio ? 24 : 0) - 36 - CUT - ROLLS - 29 - (note ? Math.min(190, doc.splitTextToSize(note, W - 16).length * 13.125 + 30) : 60);
  const ph = Math.min(220, Math.max(free - all * 16, Math.min(220, rowsAt - top + rows.length * 15.5))), room = free - ph;
  const pic = function (pi, x, side, url) {
    const im = pi && pi.dataUrl ? pi : null, bh = two ? ph - 14 : ph;
    let drawn = false, low = top + bh;
    if (im) try {
      const s = Math.min(bw1 / im.w, bh / im.h), w = im.w * s, h = im.h * s;
      doc.addImage(im.dataUrl, im.fmt || 'JPEG', x + (bw1 - w) / 2, top + (two ? 0 : (bh - h) / 2), w, h); drawn = true; low = top + h;
    } catch (e) { drawn = false; }
    if (!drawn) {
      doc.setDrawColor(150, 150, 150); doc.setLineWidth(0.8); doc.rect(x, top, bw1, bh, 'S');
      _setFont(doc, B, 'normal', 10, PRINT_COLORS.greyAccent); doc.text(d.__photosLater ? 'The picture is loading.' : _prNoPic(doc, url, bw1 - 12), x + bw1 / 2, top + bh / 2 - 4, { align: 'center' });
    }
    if (two) { _setFont(doc, B, 'normal', 10, K); doc.text(side, x + bw1 / 2, low + 12, { align: 'center' }); }
  };
  pic(d.__productImg, L, 'Front', d.productImage); if (two) pic(d.__backImg, L + bw1 + 8, 'Back', d.backImage);
  _setFont(doc, B, 'bold', name.size, K); _pdsDraw(doc, name, X0, top - 3); let ty = rowsAt;
  const rh = Math.min(30, (top + ph - ty) / rows.length);
  rows.forEach(function (r) {
    const v = _pdsFit(doc, _pdsText(doc, r[1]) || 'Not given', W0 - 84, rh - 1, [14, 12, 10, 8.5], 'bold'); _pdsDraw(doc, v, X0 + 84, ty);
    const lab = _pdsFit(doc, r[0], 80, rh - 1, [11, 9.5, 8.5, 8], 'normal'); _setFont(doc, B, 'normal', lab.size, PRINT_COLORS.greyAccent); _pdsDraw(doc, lab, X0, ty + (lab.lines.length > 1 ? 0 : v.size - lab.size));   // on the same line as the value
    ty += rh;
  });
  y = top + ph + 12; line(y); y += 12;
  // sizes, pieces, website size chart
  const ch = all > 8 || all * 21 > room ? 16 : 21;
  const n = Math.max(1, d.sizes.length), h0 = 118, cw = (W - h0) / n, chart = (d.chart || []).slice(0, Math.max(0, Math.min(all, Math.floor(room / ch)))), y0 = y;
  const cell = function (t, i, yy, h, size, style) { _setFont(doc, B, style, size, K); while (size > 6 && doc.getTextWidth(String(t)) > cw - 4) { size -= 1; doc.setFontSize(size); } doc.text(String(t), L + h0 + cw * (i + 0.5), yy + h / 2 + size * 0.36, { align: 'center' }); };
  const head = function (t, yy, h, style) { _setFont(doc, B, style, 11, K); doc.text(_psClipLine(doc, _psLatin(t, 60) || '-', h0 - 10), L + 6, yy + h / 2 + 4); };
  doc.setFillColor(232, 232, 232); doc.rect(L, y, W, 22, 'F');
  head('Size', y, 22, 'bold'); d.sizes.forEach(function (s, i) { cell(s[0], i, y, 22, 14, 'bold'); }); y += 22;
  const ys = [y0, y];
  if (d.ratio) { head('In one layer', y, 24, 'normal'); d.ratio.forEach(function (v, i) { cell(v, i, y, 24, 15, 'normal'); }); y += 24; ys.push(y); }
  head('To cut', y, 36, 'bold'); d.sizes.forEach(function (s, i) { cell(s[1], i, y, 36, 24, 'bold'); }); y += 36; ys.push(y);
  head('Cut', y, CUT, 'bold'); y += CUT; ys.push(y);   // empty: written in by hand, like the rolls
  chart.forEach(function (r) { head(r[0], y, ch, 'normal'); r[1].forEach(function (v, i) { cell(_psLatin(v, 12) || '-', i, y, ch, 11, 'normal'); }); y += ch; ys.push(y); });
  const y1 = y; head('Rolls used', y, ROLLS, 'bold'); y += ROLLS; ys.push(y);
  doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.8);
  ys.forEach(function (v) { doc.line(L, v, R, v); });
  [L].concat(d.sizes.map(function (s, i) { return L + h0 + cw * i; }), [R]).forEach(function (x, i) { doc.line(x, y0, x, i > 1 && i <= d.sizes.length ? y1 : y); });
  y += 17; _setFont(doc, B, 'bold', 15, K); doc.text((d.layers ? d.layers + (d.layers === 1 ? ' layer x ' : ' layers x ') + d.ratio.reduce(function (a, b) { return a + Number(b); }, 0) + ' = ' : 'Total ') + d.total + ' pieces', R, y, { align: 'right' });
  _setFont(doc, B, 'normal', 10, PRINT_COLORS.greyAccent);
  const cut = (d.chart || []).length - chart.length, ci = d.__chartImg && d.__chartImg.dataUrl ? d.__chartImg : null;
  doc.text(chart.length ? 'Measures: the size chart of the website.' + (cut > 0 ? ' ' + cut + ' more in the app.' : '') : ci ? 'Size chart of the website: below.' : d.chartImg ? (d.__photosLater ? 'The size chart is a picture that is loading.' : 'The size chart is a picture that did not load. See it in the app.') : d.chartUnread ? 'The size chart could not be read. Print again.' : 'No size chart in the Product Library.', L, y);
  y += 12;
  // notes, and beside them the chart when it is a picture
  let nw = W;
  if (ci && end - y > 60) {
    const bw = W * 0.55, s = Math.min(bw / ci.w, (end - y) / ci.h);
    try { doc.addImage(ci.dataUrl, ci.fmt || 'JPEG', R - ci.w * s, y, ci.w * s, ci.h * s); nw = W - ci.w * s - 12; } catch (e) { nw = W; }
  }
  doc.setLineWidth(0.8); doc.rect(L, y, nw, end - y, 'S');
  _setFont(doc, B, 'bold', 11, K); doc.text('Notes', L + 8, y + 15);
  if (note) _pdsDraw(doc, _pdsFit(doc, note, nw - 16, end - y - 26, [14, 12, 10.5, 9, 8], 'normal', '… The rest of the note is on the PO in the app.'), L + 8, y + 19);
}

/* ── The final PO sheet (type 'po' with data.final, js/po-print.js poPrintFinal) ──────
   A live new-style PO, for the floor and a black and white printer: ALWAYS one A4 page, no filled areas, no line under 0.3 mm (0.9 pt).
   Fabric rolls are a list with a roll sign; bundles are dashed tickets, so the two can not be taken for each other or for the sizes.
   The page is laid out by measuring: everything but the tickets is measured first, the tickets get the room that is left (_poTicketFit). When their
   numbers would go under PO_TICKET.min, the picture gives up room, then the note, then the spacing; after that, bundles in a row are written as "5019 to 5042": first only those with the same pieces ("12 each"), then all in a row with their pieces together ("431 pieces").
   min 12 pt bold: its digits are 2.8 mm high, 16 minutes of arc at 60 cm (arm's length), the usual lower limit for reading. */
const PO_TICKET = { min: 12, big: 16, max: 30, cols: 3, label: 50, gap: 4, groupGap: 4 };
/* Pure. groups: how many tickets each size has; num, sub, subAll: the widest number and the widest second line (without and with the size in it) at 1 pt; w, h: the room.
   Gives the layout with the largest number: {cols, rows, tw, th, size, sub, pad, grouped, height}, or null when that number would be under the limit.
   Each ticket says its size as long as the number is `big`; under that, tickets stand in groups with the size written once, if that makes the number larger. */
function _poTicketFit(q) {
  const T = PO_TICKET, all = q.groups.reduce(function (a, n) { return a + n; }, 0);
  if (!all) return null;
  const best = function (mode) {   // '' each ticket says its size; 'side' the size stands beside its tickets; 'flow' the size takes the place of one ticket, and no row is left half empty
    const grouped = !!mode, side = mode === 'side', w = q.w - (side ? T.label : 0), least = grouped ? 9 : 11, gaps = side ? (q.groups.length - 1) * T.groupGap : 0;
    let r = null;
    for (let cols = T.cols; cols <= Math.max(T.cols, all); cols++) {
      const tw = (w - (cols - 1) * T.gap) / cols;
      const rows = side ? q.groups.reduce(function (a, n) { return a + Math.ceil(n / cols); }, 0) : mode ? _poFlowCells(q.groups, cols).rows : Math.ceil(all / cols);
      for (let size = T.max; size >= T.min && (!r || size > r.size); size -= 0.5) {
        const sub = Math.min(16, Math.max(least, size * 0.6)), pad = Math.min(8, Math.max(4, size * 0.3));
        const th = pad * 2 + size * 0.72 + pad * 0.9 + sub * 0.72, height = rows * th + (rows - 1) * T.gap + gaps;
        if (height <= q.h && Math.max(q.num * size, (grouped ? q.sub : q.subAll) * sub) + pad * 2 <= tw) { r = { cols: cols, rows: rows, tw: tw, th: th, size: size, sub: sub, pad: pad, grouped: mode, height: height }; break; }
      }
      if (tw < q.num * T.min) break;
    }
    return r;
  };
  const one = q.ranges ? null : best('');
  if (one && one.size >= T.big) return one;
  const many = best('side');
  return (!one || (many && many.size > one.size) ? many : one) || (q.flow === false ? null : best('flow'));
}
/* Pure. Where the sizes and tickets of the 'flow' layout stand: {rows, at: for each group [cell of its size, cell of its first ticket]}. A size never stands alone at the end of a row. */
function _poFlowCells(groups, cols) {
  let c = 0;
  const at = groups.map(function (n) { if (c % cols === cols - 1) c++; const z = c; c += n + 1; return [z, z + 1]; });
  return { rows: Math.ceil(c / cols), at: at };
}
/* Pure. Bundles of one size whose numbers follow each other as one: {no:'5019 to 5042', size, units, n:24, pcs, same}. Only those with the same pieces, or with `any` all of them;
   units is the pieces of each and holds only while `same`, pcs is all of them together (null: the pieces of one are not recorded). */
function _poBundleRanges(list, any) {
  const out = [];
  list.forEach(function (b) {
    const l = out[out.length - 1], no = Number(b.no);
    if (l && l.size === b.size && (any || l.units === b.units) && no === l.last + 1) { l.same = l.same && l.units === b.units; l.pcs = l.pcs === null || b.units === null ? null : l.pcs + b.units; l.last = no; l.n++; l.no = l.first + ' to ' + no; }
    else out.push({ no: b.no, size: b.size, units: b.units, n: 1, pcs: b.units, same: true, first: b.no, last: b.no === null || b.no === '' ? NaN : no });
  });
  return out;
}
/* The tickets of one page: fitted into h points. list: bundles or ranges, already in the order of the sizes. null: does not fit. */
function _poTickets(doc, list, h, ranges, flow) {
  const groups = [], F = PRINT_FONTS.bodyRegular;
  list.forEach(function (b) { const g = groups[groups.length - 1]; if (g && g.k === b.size) g.list.push(b); else groups.push({ k: b.size, list: [b] }); });
  const sub = function (b) {   // pieces that are not recorded are left out, never made up
    if (b.n > 1) return b.n + ' bundles' + (b.pcs === null ? '' : b.same ? ', ' + b.units + ' each' : ', ' + b.pcs + ' pieces');
    return b.units === null ? '' : b.units + ' pcs';
  };
  const wide = function (f, style) { _setFont(doc, F, style, 10, PRINT_COLORS.black); return list.reduce(function (a, b) { return Math.max(a, doc.getTextWidth(f(b))); }, 0) / 10; };
  const fit = _poTicketFit({ groups: groups.map(function (g) { return g.list.length; }), num: wide(function (b) { return String(b.no); }, 'bold'), sub: wide(sub, 'normal'), subAll: wide(function (b) { return b.size + '   ' + sub(b); }, 'bold'), w: PRINT_LAYOUT.contentWidth, h: h, ranges: ranges, flow: flow });
  return fit && { fit: fit, groups: fit.grouped ? groups : [{ k: '', list: list }], sub: sub };
}
function _poTicketsDraw(doc, t, y) {
  const L = PRINT_LAYOUT.marginLeft, F = PRINT_FONTS.bodyRegular, K = PRINT_COLORS.black, f = t.fit, T = PO_TICKET, side = f.grouped === 'side', x0 = L + (side ? T.label : 0);
  const flow = f.grouped === 'flow' ? _poFlowCells(t.groups.map(function (g) { return g.list.length; }), f.cols) : null, cw = f.tw + T.gap, rh = f.th + T.gap;
  t.groups.forEach(function (g, gi) {
    const first = flow ? flow.at[gi][1] : 0;
    if (f.grouped) {   // the size once, with its pieces
      const zc = flow ? flow.at[gi][0] : 0, x = flow ? x0 + zc % f.cols * cw + f.tw / 2 : L, my = y + (flow ? Math.floor(zc / f.cols) * rh : 0) + f.th / 2, o = { align: flow ? 'center' : 'left' }, w = flow ? f.tw : T.label - 6;
      _pdsFit(doc, g.k, w, 23, [18, 16, 14, 12, 10, 8], 'bold'); doc.text(_psClipLine(doc, g.k, w), x, my + 1, o);
      const all = g.list.map(function (b) { return b.n ? b.pcs : b.units; }), sum = all.indexOf(null) >= 0 ? '' : all.reduce(function (a, v) { return a + v; }, 0) + ' pcs'; _pdsFit(doc, sum, w, 11.25, [9, 8, 7, 6], 'normal'); doc.text(sum, x, my + 11, o);
    }
    g.list.forEach(function (b, i) {
      const c = first + i, x = x0 + c % f.cols * cw, ty = y + Math.floor(c / f.cols) * rh, cx = x + f.tw / 2, s = t.sub(b), by = ty + f.th - f.pad;
      doc.setDrawColor(0, 0, 0); doc.setLineWidth(1); doc.setLineDashPattern([3, 2], 0); doc.roundedRect(x, ty, f.tw, f.th, 4, 4, 'S'); doc.setLineDashPattern([], 0);
      _setFont(doc, F, 'bold', f.size, K); doc.text(String(b.no), cx, ty + f.pad + f.size * 0.72, { align: 'center' });
      _setFont(doc, F, 'normal', f.sub, K);
      if (f.grouped) { doc.text(s, cx, by, { align: 'center' }); return; }
      const sw = doc.getTextWidth(s); _setFont(doc, F, 'bold', f.sub, K); const zw = doc.getTextWidth(b.size), gap = s ? f.sub * 0.6 : 0, sx = cx - (zw + gap + sw) / 2;
      doc.text(b.size, sx, by); _setFont(doc, F, 'normal', f.sub, K); doc.text(s, sx + zw + gap, by);
    });
    if (side) y += Math.ceil(g.list.length / f.cols) * rh + (gi < t.groups.length - 1 ? T.groupGap : 0);
  });
  return side ? y - T.gap : y + f.rows * rh - T.gap;
}
/* The parts above and below the tickets. Each draws at y and gives the y below it; o: {ph: picture height, note: most height of the note, tight}. */
function _poFinalTop(doc, d, data, o, y) {
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth, R = L + W, B = PRINT_FONTS.bodyRegular, K = PRINT_COLORS.black, gap = o.tight ? 5 : 9;
  const text = function (t, style, size, most) {   // wraps; most: no more lines than this
    _setFont(doc, B, style, size, K); let ls = doc.splitTextToSize(t, W);
    if (ls.length > most) { ls = ls.slice(0, most); ls[most - 1] = _psClipLine(doc, ls[most - 1] + ' …', W); }
    ls.forEach(function (l) { doc.text(l, L, y + size); y += size + 3; });
  };
  // picture and details: under 140 pt the details stand in two columns
  const top = y + 9, ph = o.ph, bw = Math.round(ph * 0.8), im = data.__productImg && data.__productImg.dataUrl ? data.__productImg : null;
  let drawn = false;
  if (im) try { const s = Math.min(bw / im.w, ph / im.h), w = im.w * s, h = im.h * s; doc.addImage(im.dataUrl, im.fmt || 'JPEG', L + (bw - w) / 2, top + (ph - h) / 2, w, h); drawn = true; } catch (e) { drawn = false; }
  if (!drawn) {
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.9); doc.rect(L, top, bw, ph, 'S');
    _setFont(doc, B, 'normal', 9, K); doc.text(_prNoPic(doc, data.productImage, bw - 10), L + bw / 2, top + ph / 2 - 3, { align: 'center' });
  }
  const X0 = L + bw + 14, W0 = R - X0, two = ph < 140, lw = two ? 86 : 108, cw = two ? (W0 - 12) / 2 : W0;
  const ty = _pdsDraw(doc, _pdsFit(doc, _pdsText(doc, d.name) || d.code, W0, two ? 28 : 46, [18, 15, 13, 11], 'bold'), X0, top - 3) + 4;
  const n = two ? Math.ceil(d.facts.length / 2) : d.facts.length, rh = Math.min(20, (top + ph - ty) / n);
  d.facts.forEach(function (f, i) {
    const x = X0 + Math.floor(i / n) * (cw + 12), yy = ty + (i % n) * rh;
    const v = _pdsFit(doc, _pdsText(doc, f[1]) || 'Not given', cw - lw - 4, rh, [12, 10.5, 9, 8, 7], 'bold'); _pdsDraw(doc, v, x + lw, yy);
    const lab = _pdsFit(doc, f[0], lw - 4, rh, [10, 9, 8, 7], 'normal'); _pdsDraw(doc, lab, x, yy + (lab.lines.length > 1 ? 0 : v.size - lab.size));
  });
  y = top + ph + gap;
  // sizes: planned and cut
  const cols = d.sizes.concat([{ k: 'Total', ordered: d.ordered, cut: d.cut }]), h0 = 74, c = Math.min(100, (W - h0) / cols.length), x1 = L + h0 + c * cols.length, y0 = y;
  [['Size', 'k', 13], ['Planned', 'ordered', 13], ['Cut', 'cut', 17]].forEach(function (r, i) {
    const h = r[2] + (o.tight ? 4 : 8), mid = y + h / 2;
    _setFont(doc, B, 'bold', 12, K); doc.text(r[0], L + 6, mid + 4.3);
    cols.forEach(function (s, j) {
      let size = r[2]; const t = String(s[r[1]]); _setFont(doc, B, i === 1 ? 'normal' : 'bold', size, K);
      while (size > 7 && doc.getTextWidth(t) > c - 5) { size -= 1; doc.setFontSize(size); }
      doc.text(t, L + h0 + c * (j + 0.5), mid + size * 0.36, { align: 'center' });
    });
    y += h; doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.9); doc.line(L, y, x1, y);
  });
  doc.line(L, y0, x1, y0); doc.line(L, y0, L, y);
  cols.concat([0]).forEach(function (s, j) { doc.setLineWidth(j === cols.length - 1 ? 1.8 : 0.9); doc.line(L + h0 + c * j, y0, L + h0 + c * j, y); });
  y += 2;
  const under = [d.diff, d.days].filter(Boolean).join('. '); if (under) text(under, 'normal', 11, 2);
  // fabric rolls: a roll sign, the number, the weight
  y += gap; _setFont(doc, B, 'bold', 14, K); doc.text('Fabric rolls', L, y + 11);
  const fx = L + doc.getTextWidth('Fabric rolls') + 12, fl = _pdsFit(doc, d.fabricLine, R - fx, 26, [11, 10, 9], 'normal'); _pdsDraw(doc, fl, fx, y + 11 - fl.size); y += Math.max(15, 11 - fl.size + fl.lines.length * fl.lead + 1);
  const size = o.tight ? 11 : 12, rp = size + (o.tight ? 3 : 6);
  _setFont(doc, B, 'bold', size, K); const cwid = d.rolls.reduce(function (a, r) { return Math.max(a, doc.getTextWidth(r[0])); }, 0);
  _setFont(doc, B, 'normal', size, K); const wwid = d.rolls.reduce(function (a, r) { return Math.max(a, doc.getTextWidth(r[1])); }, 0);
  const rc = Math.max(1, Math.min(3, Math.floor((W + 10) / (15 + cwid + 7 + wwid + 10)))), rw = W / rc, most = rc * 7, over = d.rolls.length - most, rolls = over > 0 ? d.rolls.slice(0, most - 1) : d.rolls;
  y += 2;
  rolls.forEach(function (r, i) {
    const x = L + (i % rc) * rw, yy = y + Math.floor(i / rc) * rp, cy = yy + size * 0.64, code = String(r[0]);
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(1); doc.circle(x + 5.5, cy, 4.8, 'S'); doc.circle(x + 5.5, cy, 1.6, 'S');
    _setFont(doc, B, 'bold', size, K); doc.text(_psClipLine(doc, code, rw - 22 - wwid - 6), x + 15, yy + size);
    _setFont(doc, B, 'normal', size, K); doc.text(r[1], x + 15 + Math.min(cwid, rw - 28 - wwid) + 7, yy + size);
  });
  if (over > 0) doc.text('and ' + (over + 1) + ' more in the app', L + ((most - 1) % rc) * rw, y + 6 * rp + size);
  y += Math.ceil(Math.min(most, d.rolls.length) / rc) * rp;
  if (d.odd) { y += 2; text(d.odd, 'bold', 11, 3); }
  // the heading of the bundles
  y += gap; _setFont(doc, B, 'bold', 14, K); doc.text('Bundles', L, y + 11);
  const bx = L + doc.getTextWidth('Bundles') + 12; _setFont(doc, B, 'normal', 11, K); doc.text(_psClipLine(doc, d.bundleNote + (o.ranges ? '. Numbers in a row' + (o.ranges === 'same' ? ' with the same count' : '') + ' are written as one' : ''), R - bx), bx, y + 11);
  return y + 17;
}
function _poFinalLow(doc, d, o, y) {
  const L = PRINT_LAYOUT.marginLeft, W = PRINT_LAYOUT.contentWidth, B = PRINT_FONTS.bodyRegular, K = PRINT_COLORS.black, gap = o.tight ? 5 : 9;
  if (d.jobs.length) {
    y += gap; _setFont(doc, B, 'bold', 14, K); doc.text('Outside work', L, y + 11); y += 16;
    const cw = [78, 110, 76, 126, W - 390], most = 8, over = d.jobs.length - most;
    const rows = [['Job', 'Vendor', 'Gate pass', 'Sent', 'Back']].concat(over > 0 ? d.jobs.slice(0, most - 1) : d.jobs);
    rows.forEach(function (r, i) {
      const cells = r.map(function (t, j) { return _pdsFit(doc, _pdsText(doc, t), cw[j] - 10, o.tight ? 25 : 27, [10.5, 9.5, 9, 8], !i || j === 0 || j === 2 ? 'bold' : 'normal'); });
      const h = Math.max.apply(null, cells.map(function (c) { return c.lines.length * c.lead; })) + (o.tight ? 3 : 7); let x = L;
      cells.forEach(function (c, j) {
        doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.9); doc.rect(x, y, cw[j], h, 'S');
        _setFont(doc, B, !i || j === 0 || j === 2 ? 'bold' : 'normal', c.size, K); _pdsDraw(doc, c, x + 5, y + (h - c.lines.length * c.lead) / 2 - c.size * 0.02); x += cw[j];
      });
      y += h;
    });
    if (over > 0) { _setFont(doc, B, 'normal', 10.5, K); doc.text('and ' + (over + 1) + ' more gate passes in the app', L, y + 12); y += 15; }
  }
  const note = _pdsText(doc, d.notes);
  if (note) {   // one box; what does not fit is cut, and the last line says so
    y += gap;
    _setFont(doc, B, 'bold', 11, K); const nx = doc.getTextWidth('Notes') + 14, w = W - nx - 7, r = _pdsFit(doc, note, w, o.note, [12, 10.5, 9.5], 'normal'), more = ' … more in the app';
    _setFont(doc, B, 'normal', r.size, K);
    const full = doc.splitTextToSize(note, w), last = r.lines.length - 1;
    if (full.length > r.lines.length) { let t = full[last]; while (t && doc.getTextWidth(t + more) > w) t = t.replace(/\s*\S+$/, ''); r.lines[last] = t + more; }
    const h = r.lines.length * r.lead + 7;
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.9); doc.rect(L, y, W, h, 'S');
    _pdsDraw(doc, r, L + nx, y + 1.5); _setFont(doc, B, 'bold', 11, K); doc.text('Notes', L + 7, y + 1.5 + Math.max(11, r.size)); y += h;
  }
  return y;
}
function _renderPoFinal(doc, d, data) {
  const L = PRINT_LAYOUT.marginLeft, B = PRINT_FONTS.bodyRegular, K = PRINT_COLORS.black, end = PRINT_LAYOUT.pageHeight - 72;
  const y0 = _pdsHead(doc, Object.assign({ mono: true }, d));
  doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.9); doc.line(L, y0, L + PRINT_LAYOUT.contentWidth, y0);
  const dry = Object.create(doc); ['text', 'line', 'rect', 'roundedRect', 'circle', 'addImage'].forEach(function (k) { dry[k] = function () { return dry; }; });   // measures, draws nothing
  // what gives way, in order: the picture (as far as 124 also to keep the numbers `big`), the note, the spacing
  const steps = [160, 142, 124, 104, 84].map(function (ph) { return { ph: ph, note: 160 }; }).concat([100, 60, 32].map(function (n) { return { ph: 84, note: n }; }), [{ ph: 84, note: 32, tight: true }]);
  const list = d.bundles || [], same = _poBundleRanges(list), row = _poBundleRanges(list, true);
  let o = null, t = null, room = 0;
  const attempt = function (l, ranges, least, flow) {
    for (let i = 0; i < (least ? 3 : steps.length); i++) {
      o = Object.assign({ ranges: l.length < list.length && ranges }, steps[i]); room = end - _poFinalTop(dry, d, data, o, y0) - _poFinalLow(dry, d, o, 0);
      t = l.length ? _poTickets(dry, l, room, ranges, flow) : null;
      if (t ? t.fit.size >= (least || 0) : !l.length && room >= 16) return true;
    }
    return false;
  };
  let left = 0;
  if (!attempt(list, '', PO_TICKET.big) && !attempt(list, '') && !attempt(same, 'same', 0, false) && !attempt(same, 'same') && !attempt(row, 'row', 0, false) && !attempt(row, 'row')) {   // so many numbers that do not follow each other that not even the ranges fit: as many as fit, and the rest is named
    let n = row.length; while (n > 1 && !(t = _poTickets(dry, row.slice(0, n), room - 15, true))) n--;
    left = row.slice(t ? n : 0).reduce(function (a, b) { return a + b.n; }, 0);
  }
  let y = _poFinalTop(doc, d, data, o, y0);
  if (t) y = _poTicketsDraw(doc, t, y);
  if (left) { _setFont(doc, B, 'bold', 11, K); doc.text((t ? 'and ' : '') + left + (left === 1 ? ' more bundle is' : ' more bundles are') + ' in the app', L, y + 12); y += 15; }
  _poFinalLow(doc, d, o, y);
  if (d.issuedBy) { _setFont(doc, B, 'normal', 11, K); doc.text('Issued by ' + _psLatin(d.issuedBy, 40), L, end + 17); }
}

/* ── Custom page size ──────────────────────────────────────────────────────
   Only a variant that draws its whole page itself may ask for one. Points. */
function _customPage(data) {
  const pg = data && data.page;
  if (!pg) return null;
  const w = Number(pg.w), h = Number(pg.h);
  if (!(w > 36 && h > 36 && w < 3000 && h < 3000)) return null;
  return { w: w, h: h };
}

/* Draw a QR module matrix (bool[][]) as filled squares with a quiet zone. */
function _drawQrMatrix(doc, matrix, x, y, size) {
  if (!matrix || !matrix.length) return;
  const n = matrix.length;
  const quiet = 2;                      // modules of white margin, per the spec's minimum for print
  const cell = size / (n + quiet * 2);
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, size, size, 'F');
  doc.setFillColor(0, 0, 0);
  for (let r = 0; r < n; r++) {
    const row = matrix[r] || [];
    for (let c = 0; c < n; c++) {
      if (row[c]) doc.rect(x + (c + quiet) * cell, y + (r + quiet) * cell, cell, cell, 'F');
    }
  }
}

/* ── B-stock carton — A5 packing list with the BOX NUMBER (QC M0.7) ─────────
   ONE carton, A5 portrait (a custom page: it draws its own layout and footer; English only, no
   Urdu, no bilingual component). The caller (js/production.js bstockPrintCarton -> bstockCartonPdfData) computes every
   figure and builds the QR matrix and the Code 128 bars; the engine formats and draws, and names no library.
   data = { id:'CTN-012', status:'open'|'transferred'|'void', transferredOn, transferBy, destination,
            printedAt, printedBy, boxedBy:[names], firstBoxed, lastChange, lineCount, totalPieces, rev,
            rows:[{po, code, name, size, qty}] (one per PO x article x size, already summed and sorted),
            sizeSummary:[{size, qty}], qr:bool[][], barcode:[1|0...], barcodeText, deviceCopy:bool }
   One page up to BSC_ONE_PAGE_ROWS (14) rows; more rows continue on further pages with the table head repeated,
   "Page n of N" on every page, and the TOTAL, size strip and signature lines on the LAST page only. A cell too long
   for its column is cut with an ellipsis (never wrapped, never overflowing). */
const BSC_ONE_PAGE_ROWS = 14, BSC_ROW_H = 16, BSC_M = 28;
const BSC_COLS = [{ k: 'po', t: 'PO', w: 58 }, { k: 'art', t: 'ARTICLE', w: 200 }, { k: 'size', t: 'SIZE', w: 50, c: 1 }, { k: 'qty', t: 'QTY', w: 56, c: 1 }];
function _bscStr(v) { return v == null ? '' : String(v); }
function _bscFit(doc, text, w) {
  let s = _bscStr(text);
  if (doc.getTextWidth(s) <= w) return s;
  while (s && doc.getTextWidth(s + '…') > w) s = s.slice(0, -1);
  return s + '…';
}
function _bscStatus(d) {
  const st = _bscStr(d.status).toLowerCase();
  if (st === 'transferred') return { word: 'TRANSFERRED', sub: d.transferredOn ? _bscStr(d.transferredOn) : 'sealed and sent', text: 'Transferred' + (d.transferredOn ? ' ' + d.transferredOn : '') };
  if (st === 'void') return { word: 'VOID', sub: 'carton cancelled', text: 'Void' };
  return { word: 'OPEN', sub: 'contents may change', text: 'Open (not sent)' };
}
function _bscRowPlan(n) {
  /* page rows: top of the rows on page 1 / a continuation, and how many rows each can take with and without the tail */
  const top1 = 250, topN = 76, tailTop = 474, noTailBottom = 560;
  const cap = (top, bottom) => Math.max(1, Math.floor((bottom - top) / BSC_ROW_H));
  const pages = [];
  let left = n, first = true;
  while (true) {
    const top = first ? top1 : topN;
    const withTail = cap(top, tailTop), noTail = cap(top, noTailBottom);
    if (left <= withTail) { pages.push({ top, rows: left, last: true }); break; }
    let take = Math.min(noTail, left);
    if (take === left) take = Math.max(1, left - 3);   // never leave the totals alone on a page of their own
    pages.push({ top, rows: take, last: false });
    left -= take; first = false;
  }
  return pages;
}
function _bscHead(doc, d, W, M, cont, pageNo, pageCount) {
  const ink = PRINT_COLORS.black, grey = PRINT_COLORS.greyAccent;
  _setFont(doc, PRINT_FONTS.display, 'bold', cont ? 16 : 22, ink);
  const bk = _pc(PRINT_COLORS.black);
  doc.setDrawColor(bk[0], bk[1], bk[2]); doc.setLineWidth(0.8);
  doc.text('GROOVY', M, M + (cont ? 12 : 17), { renderingMode: 'fillThenStroke' });
  if (cont) {
    _setFont(doc, PRINT_FONTS.bodyBold, 'bold', 11, ink);
    doc.text(_bscStr(d.id) + ' — continued', W - M, M + 11, { align: 'right' });
  } else {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, grey);
    doc.text('B-STOCK CARTON', W - M, M + 8, { align: 'right' });
    doc.text('PACKING LIST', W - M, M + 19, { align: 'right' });
  }
  doc.setDrawColor(bk[0], bk[1], bk[2]); doc.setLineWidth(1.4);
  const ly = M + (cont ? 20 : 26);
  doc.line(M, ly, W - M, ly);
}
function _bscTableHead(doc, M, y) {
  const w = BSC_COLS.reduce((a, c) => a + c.w, 0);
  const sh = _pc(PRINT_COLORS.greyShade), ln = _pc('#262626');
  doc.setFillColor(sh[0], sh[1], sh[2]); doc.rect(M, y, w, BSC_ROW_H - 2, 'F');
  doc.setDrawColor(ln[0], ln[1], ln[2]); doc.setLineWidth(0.7); doc.rect(M, y, w, BSC_ROW_H - 2, 'S');
  _setFont(doc, PRINT_FONTS.bodyBold, 'bold', 7.5, PRINT_COLORS.text);
  let x = M;
  BSC_COLS.forEach(c => { doc.text(c.t, c.c ? x + c.w / 2 : x + 5, y + 9.2, c.c ? { align: 'center' } : undefined); x += c.w; });
  return y + BSC_ROW_H - 2;
}
function _bscRow(doc, M, y, r) {
  const w = BSC_COLS.reduce((a, c) => a + c.w, 0);
  const ln = _pc('#262626');
  doc.setDrawColor(ln[0], ln[1], ln[2]); doc.setLineWidth(0.5);
  doc.rect(M, y, w, BSC_ROW_H, 'S');
  let x = M;
  BSC_COLS.slice(0, -1).forEach(c => { x += c.w; doc.line(x, y, x, y + BSC_ROW_H); });
  const art = [r.code, r.name].filter(Boolean).join(' · ');
  x = M;
  _setFont(doc, PRINT_FONTS.bodyBold, 'bold', 8.5, PRINT_COLORS.text);
  doc.text(_bscFit(doc, r.po, BSC_COLS[0].w - 8), x + 5, y + 11); x += BSC_COLS[0].w;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8.5, PRINT_COLORS.text);
  doc.text(_bscFit(doc, art, BSC_COLS[1].w - 10), x + 5, y + 11); x += BSC_COLS[1].w;
  _setFont(doc, PRINT_FONTS.bodyBold, 'bold', 8.5, PRINT_COLORS.text);
  doc.text(_bscFit(doc, r.size, BSC_COLS[2].w - 6), x + BSC_COLS[2].w / 2, y + 11, { align: 'center' }); x += BSC_COLS[2].w;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8.5, PRINT_COLORS.text);
  doc.text(_bscFit(doc, r.qty, BSC_COLS[3].w - 6), x + BSC_COLS[3].w / 2, y + 11, { align: 'center' });
}
function _renderBstockCarton(doc, data) {
  const d = data || {};
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
  const M = BSC_M, TW = W - 2 * M;
  const rows = Array.isArray(d.rows) ? d.rows : [];
  const plan = _bscRowPlan(rows.length || 1);
  const N = plan.length;
  const grey = PRINT_COLORS.greyAccent, ink = PRINT_COLORS.text, black = PRINT_COLORS.black;
  const ln = _pc('#262626');
  const st = _bscStatus(d);
  let idx = 0;
  plan.forEach((pg, pi) => {
    if (pi > 0) doc.addPage();
    const cont = pi > 0;
    _bscHead(doc, d, W, M, cont, pi + 1, N);
    let y;
    if (!cont) {
      /* BOX NUMBER, very large */
      _setFont(doc, PRINT_FONTS.display, 'bold', 42, black);
      const bk = _pc(PRINT_COLORS.black); doc.setDrawColor(bk[0], bk[1], bk[2]); doc.setLineWidth(1.1);
      doc.text(_bscFit(doc, d.id, TW - 120), M, M + 66, { renderingMode: 'fillThenStroke' });
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8.5, grey);
      doc.text('Box number', M, M + 79);
      /* status stamp: a ruled box with the WORD in it (never colour alone) */
      const sw = 104, sh = 34, sx = W - M - sw, sy = M + 40;
      doc.setDrawColor(ln[0], ln[1], ln[2]); doc.setLineWidth(1.6); doc.rect(sx, sy, sw, sh, 'S');
      _setFont(doc, PRINT_FONTS.display, 'bold', 15, black);
      doc.text(_bscFit(doc, st.word, sw - 10), sx + sw / 2, sy + 16, { align: 'center' });
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 7.5, ink);
      doc.text(_bscFit(doc, st.sub, sw - 10), sx + sw / 2, sy + 28, { align: 'center' });
      /* codes row: barcode left, QR right (drawn only when the caller handed them over) */
      const cy = M + 88;
      const bars = Array.isArray(d.barcode) && d.barcode.length ? d.barcode : null;
      const QRS = 46, hasQr = Array.isArray(d.qr) && d.qr.length > 0;
      if (bars) {
        const quiet = 10, n = bars.length;
        const avail = TW - (hasQr ? QRS + 12 : 0) - quiet * 2;
        let X = 1.2; if (n * X > avail) X = Math.max(0.8, avail / n);
        const bx = M + quiet, by = cy + 2;
        doc.setFillColor(0, 0, 0);
        let i = 0;
        while (i < n) {
          if (!bars[i]) { i++; continue; }
          let j = i; while (j < n && bars[j]) j++;
          doc.rect(bx + i * X, by, (j - i) * X, 28, 'F');
          i = j;
        }
        if (d.barcodeText) { _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, ink); doc.text(_bscStr(d.barcodeText), bx + (n * X) / 2, by + 38, { align: 'center' }); }
      }
      if (hasQr) _drawQrMatrix(doc, d.qr, W - M - QRS, cy - 2, QRS);
      /* facts grid, two columns, two rows */
      const gy = M + 138, gh = 26, cw = TW / 2;
      doc.setDrawColor(ln[0], ln[1], ln[2]); doc.setLineWidth(0.8);
      doc.rect(M, gy, TW, gh * 2, 'S'); doc.line(M + cw, gy, M + cw, gy + gh * 2); doc.line(M, gy + gh, M + TW, gy + gh);
      const boxed = Array.isArray(d.boxedBy) ? d.boxedBy.filter(Boolean).join(', ') : _bscStr(d.boxedBy);
      const facts = [
        ['DATE PRINTED', d.printedAt ? String(d.printedAt).split(' ').slice(0, 3).join(' ') : ''],
        ['STATUS', st.text],
        ['BOXED BY', boxed || '—'],
        ['CONTENTS', (d.lineCount != null ? d.lineCount : rows.length) + ' lines · ' + (d.totalPieces != null ? d.totalPieces : 0) + ' pcs' + (d.rev ? ' · rev ' + d.rev : '')]
      ];
      facts.forEach((f, k) => {
        const fx = M + (k % 2) * cw + 8, fy = gy + Math.floor(k / 2) * gh;
        _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 6.5, grey); doc.text(f[0], fx, fy + 9);
        _setFont(doc, PRINT_FONTS.bodyBold, 'bold', 9.5, black); doc.text(_bscFit(doc, f[1] || '—', cw - 16), fx, fy + 20);
      });
      _setFont(doc, PRINT_FONTS.bodyBold, 'bold', 7.5, black);
      doc.text('PRODUCTS IN THIS CARTON', M, gy + gh * 2 + 12);
      y = _bscTableHead(doc, M, 234);
    } else {
      y = _bscTableHead(doc, M, 60);
    }
    /* rows of this page */
    let ry = pg.top;
    if (!rows.length) {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8.5, grey);
      doc.text('Empty carton: nothing is boxed in it.', M + 5, ry + 11);
      ry += BSC_ROW_H;
    }
    for (let k = 0; k < pg.rows && idx < rows.length; k++, idx++) { _bscRow(doc, M, ry, rows[idx]); ry += BSC_ROW_H; }
    if (pg.last) {
      /* TOTAL (the only red), size strip, signatures */
      const tw = BSC_COLS.reduce((a, c) => a + c.w, 0);
      const ty = ry + 6, rd = _pc(PRINT_COLORS.red);
      doc.setDrawColor(rd[0], rd[1], rd[2]); doc.setLineWidth(1.3); doc.rect(M, ty, tw, 20, 'S');
      doc.line(M + tw - BSC_COLS[3].w, ty, M + tw - BSC_COLS[3].w, ty + 20);
      _setFont(doc, PRINT_FONTS.display, 'bold', 10.5, black);
      doc.text('TOTAL PIECES', M + 6, ty + 14);
      doc.text(_bscFit(doc, d.totalPieces != null ? d.totalPieces : 0, BSC_COLS[3].w - 6), M + tw - BSC_COLS[3].w / 2, ty + 14, { align: 'center' });
      const sy = ty + 26;
      const ss = Array.isArray(d.sizeSummary) ? d.sizeSummary : [];
      doc.setDrawColor(ln[0], ln[1], ln[2]); doc.setLineWidth(0.7); doc.rect(M, sy, tw, 18, 'S');
      _setFont(doc, PRINT_FONTS.bodyBold, 'bold', 8.5, black);
      doc.text(_bscFit(doc, 'By size:  ' + (ss.map(s => s.size + ' ' + s.qty).join('  ·  ') || '—'), tw - 12), M + 6, sy + 12);
      const gy2 = 546;
      doc.setDrawColor(ln[0], ln[1], ln[2]); doc.setLineWidth(0.8);
      const half = (TW - 20) / 2;
      doc.line(M, gy2, M + half, gy2); doc.line(M + half + 20, gy2, M + TW, gy2);
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8, grey);
      doc.text('Packed / sealed by', M, gy2 + 10); doc.text('Received by', M + half + 20, gy2 + 10);
    }
    /* footer: every page */
    const fy = H - M + 6;
    doc.setDrawColor(204, 204, 204); doc.setLineWidth(0.5); doc.line(M, fy - 10, W - M, fy - 10);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 6.5, grey);
    doc.text('GROOVY · B-Stock Carton · Internal Use Only', M, fy);
    const right = ['Printed ' + _bscStr(d.printedAt) + (d.printedBy ? ' by ' + d.printedBy : ''), 'page ' + (pi + 1) + ' of ' + N].join(' · ');
    doc.text(_bscFit(doc, right, TW - 190), W - M, fy, { align: 'right' });
    if (d.deviceCopy && !cont) { _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 6.5, black); doc.text('Printed from the device copy: may be out of date.', M, fy + 9); }
  });
}

/* ── Master Accounts — five variants (M1.4, MASTER_ACCOUNTS_PLAN.md §31) ──
     ma-ledger            A4 LANDSCAPE · urdu none    one account, a range
     ma-statement-party   A4 portrait  · minimal      their account + paid directly
     ma-statement-holder  A4 portrait  · none         movements, confirmations, count
     ma-receipt           A5 (420×595) · FULL         a transfer's handover slip
     ma-voucher           A5 (420×595) · FULL         a money-out payment voucher
     ma-collection        A5 (420×595) · FULL         a courier collection's receipt (M2)
   The three A4 ones use the shared header, section band and footer — page-
   aware through _pageBox() — plus one table (_prMaTable) whose head repeats
   on every page. The two slips are a custom page and draw their own layout
   and stamp their own footer.
   EVERY FIGURE ARRIVES COMPUTED by js/ma-core.js (maPdf*Data): nothing here
   adds, nets or balances — it formats and draws. Money prints the way the
   screen prints it (₨1,50,000, −₨2,500), falling back to "Rs " and "-" only
   when Aptos did not embed: Helvetica has neither glyph. Urdu is drawn only
   when the JNN font really embedded (_urduOn) — never tofu. Names are
   `_prMa*` / `_PR_MA_*`: classic scripts share one lexical scope. */
const _PR_MA_UR = {
  receipt: 'رقم حوالگی کی رسید',
  voucher: 'ادائیگی واؤچر',
  amount: 'رقم',
  paid: 'ادا شدہ رقم',
  from: 'منجانب',
  to: 'بنام',
  paidTo: 'بنام',
  paidFrom: 'ادائیگی از',
  forWhat: 'مد',
  tax: 'ٹیکس',
  particulars: 'تفصیل',
  note: 'نوٹ',
  centre: 'شعبہ',
  date: 'تاریخ',
  number: 'نمبر',
  state: 'کیفیت',
  givenBy: 'دینے والا',
  receivedBy: 'وصول کنندہ',
  voided: 'منسوخ',
  revised: 'ترمیم شدہ'
};
/* The collection receipt's own words. Kept apart from _PR_MA_UR so that
   _prMaUrduOk asks the font about these ONLY for a collection receipt — the
   receipt and the voucher are asked exactly what they always were. */
const _PR_MA_UR_COL = {
  title: 'وصولی کی رسید',
  amount: 'وصول شدہ رقم',
  courier: 'کوریئر',
  holder: 'ہولڈر',
  collectedBy: 'وصول کرنے والا',
  covers: 'رسیدیں',
  expected: 'متوقع',
  counted: 'گنتی',
  difference: 'فرق'
};
const _PR_MA_WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const _PR_MA_MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* ₨ and U+2212 only where the embedded Aptos can draw them. */
function _prMaGlyphs(doc) {
  const m = doc && doc.__groovyFonts;
  const ok = !!(m && m[PRINT_FONTS.bodyRegular] && m[PRINT_FONTS.bodyRegular] !== 'helvetica' &&
    m[PRINT_FONTS.display] && m[PRINT_FONTS.display] !== 'helvetica');
  return ok ? { rs: '₨', minus: '−' } : { rs: 'Rs ', minus: '-' };
}
/* 1,50,000 — three digits, then twos (maGroup's rule, js/ma-core.js). */
function _prMaGroup(n) {
  const s = String(Math.abs(Math.round(Number(n) || 0)));
  if (s.length <= 3) return s;
  const last = s.slice(-3); let rest = s.slice(0, -3); const parts = [];
  while (rest.length > 2) { parts.unshift(rest.slice(-2)); rest = rest.slice(0, -2); }
  if (rest) parts.unshift(rest);
  return parts.join(',') + ',' + last;
}
/* maRs's shape: −₨2,500. */
function _prMaRs(doc, n) {
  const v = Math.round(Number(n) || 0);
  const g = _prMaGlyphs(doc);
  return (v < 0 ? g.minus : '') + g.rs + _prMaGroup(v);
}
/* A debit or credit cell: blank for nothing, like the screen. */
function _prMaCell(doc, n) {
  return Math.round(Number(n) || 0) ? _prMaRs(doc, n) : '';
}
/* A party's balance: > 0 is a credit (Groovy owes them), < 0 a debit. */
function _prMaSide(doc, n) {
  const v = Math.round(Number(n) || 0);
  return v ? _prMaRs(doc, Math.abs(v)) + (v > 0 ? ' Cr' : ' Dr') : _prMaRs(doc, 0);
}
/* 'YYYY-MM-DD' → 'Tue 20 Oct 2026' (maDayLabel(day, true)'s shape). */
function _prMaDay(iso) {
  const s = String(iso == null ? '' : iso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const y = +s.slice(0, 4), m = +s.slice(5, 7), d = +s.slice(8, 10);
  return _PR_MA_WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ' ' + d + ' ' + _PR_MA_MO[m - 1] + ' ' + y;
}
/* A stored millisecond stamp → 'Tue 20 Oct 2026, 14:05' in this device's zone. */
function _prMaWhen(ms) {
  if (!Number.isFinite(ms) || !ms) return '';
  const d = new Date(ms);
  const p2 = (n) => String(n).padStart(2, '0');
  return _prMaDay(d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate())) + ', ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
}
function _prMaRange(r) {
  r = r || {};
  const span = r.from && r.to ? _prMaDay(r.from) + ' – ' + _prMaDay(r.to) : (r.to ? 'to ' + _prMaDay(r.to) : '');
  return [r.label, span].filter(Boolean).join(' · ');
}
/* Cut to a width with an ellipsis — measured with getTextWidth, never a
   character guess — for every cell that does not wrap. */
function _prMaFit(doc, txt, w) {
  txt = String(txt == null ? '' : txt);
  if (w <= 0) return '';
  let tw = 0;
  try { tw = doc.getTextWidth(txt); } catch (e) { return txt; }
  if (tw <= w) return txt;
  let lo = 0, hi = txt.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (doc.getTextWidth(txt.slice(0, mid) + '…') <= w) lo = mid; else hi = mid - 1;
  }
  return lo > 0 ? txt.slice(0, lo) + '…' : '';
}
function _prMaSplit(doc, txt, w) {
  txt = String(txt == null ? '' : txt);
  if (!txt) return [''];
  try {
    const out = doc.splitTextToSize(txt, w);
    return Array.isArray(out) && out.length ? out : [txt];
  } catch (e) { return [txt]; }
}
/* A particulars cell: each non-empty part on a line of its own, so an
   account name ("Payable — vendors") never runs into a note. */
function _prMaLines() {
  return Array.prototype.slice.call(arguments).filter(Boolean).join('\n');
}
/* Can the embedded Urdu font draw what jsPDF will actually emit? jsPDF 2.5.1
   rewrites every Arabic-script letter into a Unicode PRESENTATION FORM
   before drawing (its arabic plugin runs on every text() call), and the
   Jameel Noori Nastaleeq TTF carries none of those forms — measured 28 Sept
   2026: "گیٹ پاس" goes out as six code points and the font has none of
   them — so Urdu that "embedded" draws NOTHING, here and on the gate pass
   alike. A slip therefore asks the font itself, for every Urdu string it may
   draw, and prints clean English when the answer is no: an empty gap under
   every label reads as broken. A font that does carry the forms passes the
   same check, and the slip turns bilingual with no code change. */
function _prMaUrduOk(doc) {
  if (!_urduOn(doc)) return false;
  if (doc.__prMaUrduOk !== undefined) return doc.__prMaUrduOk;
  let ok = false;
  try {
    const font = doc.getFont(_resolveFont(doc, PRINT_FONTS.urdu), 'normal');
    const m = font && font.metadata;
    if (m && typeof m.characterToGlyph === 'function') {
      const all = Object.keys(_PR_MA_UR).map(function (k) { return _PR_MA_UR[k]; })
        .concat(doc.__groovyDocType === 'Collection Receipt'
          ? Object.keys(_PR_MA_UR_COL).map(function (k) { return _PR_MA_UR_COL[k]; }) : [])
        .concat([_footerUr(doc.__groovyDocType)]).join(' ');
      const drawn = typeof doc.processArabic === 'function' ? doc.processArabic(all) : all;
      ok = Array.from(String(drawn)).every(function (ch) { return /\s/.test(ch) || m.characterToGlyph(ch.codePointAt(0)) > 0; });
    }
  } catch (e) { ok = false; }
  doc.__prMaUrduOk = ok;
  return ok;
}

/* ── the three A4 documents: title, figures, notes, sections, the table ── */
function _prMaBottom(doc) {
  const P = _pageBox(doc);
  return P.pageHeight - P.marginBottom - 24;     // clear of the footer at pageHeight − 36
}
function _prMaTitle(doc, title, lines) {
  const P = _pageBox(doc);
  let y = (doc.__groovyY || P.marginTop) + 6;
  _setFont(doc, PRINT_FONTS.display, 'bold', 18, PRINT_COLORS.text);
  doc.text(_prMaFit(doc, title, P.contentWidth), P.marginLeft, y + 16);
  y += 24;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 10, PRINT_COLORS.greyAccent);
  (lines || []).filter(Boolean).forEach(function (s) {
    _prMaSplit(doc, s, P.contentWidth).forEach(function (ln) { doc.text(ln, P.marginLeft, y + 9); y += 13; });
  });
  doc.__groovyY = y + 4;
  return doc.__groovyY;
}
/* A row of figures: [[label, value], …] across the content width. */
function _prMaFigures(doc, items) {
  const P = _pageBox(doc);
  const y = (doc.__groovyY || P.marginTop) + 4;
  const w = P.contentWidth / items.length;
  items.forEach(function (it, i) {
    const x = P.marginLeft + i * w;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.greyAccent);
    doc.text(_prMaFit(doc, it[0], w - 12), x, y + 9);
    _setFont(doc, PRINT_FONTS.display, 'bold', 15, PRINT_COLORS.text);
    doc.text(_prMaFit(doc, it[1], w - 12), x, y + 27);
  });
  doc.__groovyY = y + 38;
  return doc.__groovyY;
}
/* A small paragraph, breaking to a new page when it has to. */
function _prMaNote(doc, text, o) {
  o = o || {};
  const P = _pageBox(doc);
  const size = o.size || 9;
  const lh = size + 3;
  let y = doc.__groovyY || P.marginTop;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', size, o.color || PRINT_COLORS.greyAccent);
  _prMaSplit(doc, text, P.contentWidth).forEach(function (ln) {
    if (y + lh > _prMaBottom(doc)) {
      doc.addPage(); y = P.marginTop;
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', size, o.color || PRINT_COLORS.greyAccent);
    }
    doc.text(ln, P.marginLeft, y + size);
    y += lh;
  });
  doc.__groovyY = y + 4;
  return doc.__groovyY;
}
/* The shared grey section band — on a fresh page if the band and the first
   rows under it would not fit. */
function _prMaSection(doc, title, need) {
  const P = _pageBox(doc);
  if ((doc.__groovyY || P.marginTop) + (need || 80) > _prMaBottom(doc)) { doc.addPage(); doc.__groovyY = P.marginTop; }
  _renderSectionHeader(doc, { titleEn: title });
  doc.__groovyY += 2;
  return doc.__groovyY;
}
/**
 * A table that breaks across pages and REPEATS ITS HEAD on every page it
 * reaches, under a "— continued" line naming what it continues.
 * o = { cols: [{ h, w (pt) | 'flex', a: 'right', wrap: true }],
 *       rows: [{ cells: [string], strong, rule }], size, continued }
 * A `wrap` column wraps — a description is never truncated — and every
 * other cell is fitted to its width with an ellipsis. The page geometry is
 * _pageBox(doc): portrait or landscape alike.
 * @returns {number} Y just below the last row.
 */
function _prMaTable(doc, o) {
  const P = _pageBox(doc);
  const size = o.size || 9;
  const lineH = size + 2.5;
  const pad = 5;
  const fixed = o.cols.reduce(function (t, c) { return t + (c.w === 'flex' ? 0 : c.w); }, 0);
  const flexN = o.cols.filter(function (c) { return c.w === 'flex'; }).length || 1;
  const ws = o.cols.map(function (c) { return c.w === 'flex' ? Math.max(40, (P.contentWidth - fixed) / flexN) : c.w; });
  const xs = []; let acc = P.marginLeft;
  ws.forEach(function (w) { xs.push(acc); acc += w; });
  const R = P.marginLeft + P.contentWidth;
  const line = _pc(PRINT_COLORS.greyLine), soft = _pc('#E6E6E6'), shade = _pc(PRINT_COLORS.greyShade), ink = _pc(PRINT_COLORS.text);
  let y = (doc.__groovyY || P.marginTop) + 4;
  const head = function () {
    const h = lineH + 9;
    doc.setFillColor(shade[0], shade[1], shade[2]);
    doc.rect(P.marginLeft, y, P.contentWidth, h, 'F');
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', size, PRINT_COLORS.greyAccent);
    o.cols.forEach(function (c, i) {
      const t = _prMaFit(doc, c.h, ws[i] - pad * 2);
      if (c.a === 'right') doc.text(t, xs[i] + ws[i] - pad, y + h - 6, { align: 'right' });
      else doc.text(t, xs[i] + pad, y + h - 6);
    });
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(0.6);
    doc.line(P.marginLeft, y + h, R, y + h);
    y += h;
  };
  head();
  (o.rows || []).forEach(function (r) {
    _setFont(doc, PRINT_FONTS.bodyRegular, r.strong ? 'bold' : 'normal', size, PRINT_COLORS.text);
    const cells = o.cols.map(function (c, i) {
      const v = r.cells[i] == null ? '' : String(r.cells[i]);
      return c.wrap ? _prMaSplit(doc, v, ws[i] - pad * 2) : [_prMaFit(doc, v, ws[i] - pad * 2)];
    });
    const n = cells.reduce(function (m, c) { return Math.max(m, c.length); }, 1);
    const h = n * lineH + 7;
    if (y + h > _prMaBottom(doc)) {
      doc.addPage();
      y = P.marginTop;
      if (o.continued) {
        _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 8.5, PRINT_COLORS.greyAccent);
        doc.text(_prMaFit(doc, o.continued + ' — continued', P.contentWidth), P.marginLeft, y + 9);
        y += 16;
      }
      head();
      _setFont(doc, PRINT_FONTS.bodyRegular, r.strong ? 'bold' : 'normal', size, PRINT_COLORS.text);
    }
    if (r.rule) {
      doc.setDrawColor(ink[0], ink[1], ink[2]);
      doc.setLineWidth(0.9);
      doc.line(P.marginLeft, y, R, y);
    }
    cells.forEach(function (ls, i) {
      if (o.cols[i].a === 'right') doc.text(ls, xs[i] + ws[i] - pad, y + lineH + 1.5, { align: 'right' });
      else doc.text(ls, xs[i] + pad, y + lineH + 1.5);
    });
    y += h;
    doc.setDrawColor(soft[0], soft[1], soft[2]);
    doc.setLineWidth(0.3);
    doc.line(P.marginLeft, y, R, y);
  });
  doc.__groovyY = y;
  return y;
}
function _prMaHeader(doc, type, number, data) {
  _renderHeader(doc, {
    documentType: type, documentNumber: number || '',
    issuedDate: _prMaDay(data.printedOn) || '—', issuedBy: data.printedBy || '—'
  });
}

/**
 * ma-ledger — one account for a range: opening, every posting with a
 * running balance, the period's totals, closing. A4 LANDSCAPE.
 * data (maPdfLedgerData) = { account:{code,name,normal}, range:{from,to,label},
 *   filters:[string], opening, closing, totals:{dr,cr,count},
 *   balanceHidden: null | {narrow:[string], mirror, why, mirrorBalance},
 *   rows:[{date,no,kind,who,contra,note,dr,cr,balance}], printedOn, printedBy }
 * balanceHidden (M1.6b): no opening, closing or Balance column — under a
 * narrowing filter the lines shown are not the account's balance, and the
 * drawer's balance is Store Accounts' (its figure, or "not read").
 */
function _renderMaLedger(doc, data) {
  data = data || {};
  const a = data.account || {};
  const t = data.totals || {};
  const rows = data.rows || [];
  const r = data.range || {};
  // M1.6b (money F4/F5): no running balance, opening or closing when the
  // core says it would not be the account's balance — a narrowing filter, or
  // the drawer, whose balance is Store Accounts' (printed as that module has
  // it, or "not read", the holder statement's way).
  const hid = data.balanceHidden || null;
  const name = (a.code ? a.code + ' · ' : '') + (a.name || 'Account');
  const why = hid && hid.why ? String(hid.why) : '';
  _prMaHeader(doc, 'Ledger', a.code, data);
  _prMaTitle(doc, name, [
    _prMaRange(r),
    (data.filters && data.filters.length) ? 'Filtered — ' + data.filters.join(' · ') : '',
    hid ? (hid.mirror ? 'Kept in Store Accounts: its balance is that module’s, and only handovers to and from it are listed here.'
      : (why ? why.charAt(0).toUpperCase() + why.slice(1) + '.' : 'No running balance under this filter.'))
      : (a.normal === 'cr' ? 'Credit' : 'Debit') + '-normal: the balance is in the account’s own sense; a minus sign is a balance on the other side.'
  ]);
  _prMaFigures(doc, !hid
    ? [['Opening', _prMaRs(doc, data.opening)], ['Debits', _prMaRs(doc, t.dr)], ['Credits', _prMaRs(doc, t.cr)], ['Closing', _prMaRs(doc, data.closing)]]
    : hid.mirror
      ? [['Debits', _prMaRs(doc, t.dr)], ['Credits', _prMaRs(doc, t.cr)],
         ['Balance in Store Accounts', hid.mirrorBalance == null ? 'not read' : _prMaRs(doc, hid.mirrorBalance)]]
      : [['Debits', _prMaRs(doc, t.dr)], ['Credits', _prMaRs(doc, t.cr)]]);
  const bal = function (cells, v) { if (!hid) cells.push(v); return cells; };
  const body = [];
  if (!hid) body.push({ cells: [_prMaDay(r.from), '', '', '', 'Opening balance', '', '', _prMaRs(doc, data.opening)], strong: true });
  rows.forEach(function (x) {
    body.push({ cells: bal([_prMaDay(x.date), x.no, x.kind, x.who, _prMaLines(x.contra, x.note),
      _prMaCell(doc, x.dr), _prMaCell(doc, x.cr)], _prMaRs(doc, x.balance)) });
  });
  if (!rows.length) body.push({ cells: bal(['', '', '', '', 'Nothing was posted to this account in the period.', '', ''], '') });
  body.push({ cells: bal(['', '', '', '', 'Period totals · ' + (t.count || 0) + ' posting' + (t.count === 1 ? '' : 's'),
    _prMaRs(doc, t.dr), _prMaRs(doc, t.cr)], ''), strong: true, rule: true });
  if (!hid) body.push({ cells: [_prMaDay(r.to), '', '', '', 'Closing balance', '', '', _prMaRs(doc, data.closing)], strong: true });
  const cols = [{ h: 'Date', w: 80 }, { h: 'No.', w: 62 }, { h: 'Kind', w: 92, wrap: true }, { h: 'Party / holder', w: 118, wrap: true },
    { h: 'Particulars', w: 'flex', wrap: true }, { h: 'Debit', w: 76, a: 'right' }, { h: 'Credit', w: 76, a: 'right' }];
  if (!hid) cols.push({ h: 'Balance', w: 84, a: 'right' });
  _prMaTable(doc, {
    size: 8.5, rows: body, continued: name + '  ·  ' + _prMaRange(r),
    cols: cols
  });
  doc.__groovyY += 8;
  _prMaNote(doc, 'Void documents post nothing and are not listed. A transfer still waiting to be confirmed counts in neither holder until it is.');
}

/**
 * denim-report — a Project Denim money report (Payments by CPR, or the Babar statement) for a date range. A4 LANDSCAPE, English only.
 * It formats and draws; every number was computed by js/pdv2-money.js (the same rows the screen shows) and computes nothing here.
 * data = { documentType, documentNumber, title, lines:[string], figures:[[label, value, 'rs'|'n'|'s']],
 *   cols:[{h, t:'s'|'n'|'rs', w:'flex'|pt}], rows:[[cell]], total:[cell]|null, empty:string, notes:[string], printedOn:'YYYY-MM-DD', printedBy }
 * The column set is chosen by the caller per audience; this renderer never adds a column.
 */
function _renderDenimReport(doc, data) {
  data = data || {};
  const cols = data.cols || [];
  const fmt = function (c, v) {
    if (c.t === 'rs') return v == null || v === '' ? '' : _prMaRs(doc, v);
    if (c.t === 'n') return v == null || v === '' ? '' : String(Math.round(Number(v) || 0));
    return v == null ? '' : String(v);
  };
  _prMaHeader(doc, doc.__groovyDocType || 'Project Denim', data.documentNumber, data);
  _prMaTitle(doc, data.title || 'Report', data.lines || []);
  if ((data.figures || []).length) {
    _prMaFigures(doc, data.figures.map(function (f) {
      return [f[0], f[2] === 'rs' ? _prMaRs(doc, f[1]) : String(f[1] == null ? '' : f[1])];
    }));
  }
  const body = (data.rows || []).map(function (r) {
    return { cells: cols.map(function (c, i) { return fmt(c, r[i]); }) };
  });
  if (!body.length) {
    body.push({ cells: cols.map(function (c, i) { return i === 0 ? (data.empty || 'Nothing in this range.') : ''; }) });
  }
  if (data.total) {
    body.push({ cells: cols.map(function (c, i) { return fmt(c, data.total[i]); }), strong: true, rule: true });
  }
  _prMaTable(doc, {
    size: 9, rows: body, continued: data.title || 'Project Denim',
    cols: cols.map(function (c) { return { h: c.h, w: c.w == null ? 'flex' : c.w, a: c.t === 's' ? undefined : 'right', wrap: c.t === 's' && (c.w == null || c.w === 'flex') }; })
  });
  doc.__groovyY += 8;
  (data.notes || []).forEach(function (n) { _prMaNote(doc, n); });
}

/**
 * ma-statement-holder — one holder for a range. A4 portrait.
 * data (maPdfHolderStatementData) = { holder:{code,name,person,mirror},
 *   range, opening, closing, mirrorBalance, totals:{in,out,count},
 *   rows:[{date,no,kind,who,contra,note,in,out,balance}], waiting:{in,out},
 *   confirmations:[{date,no,direction,other,amount,state,by,forWho,at,via,paper}],
 *   lastCount:{date,no,counted,difference}|null, printedOn, printedBy }
 * A holder kept in Store Accounts (mirror) prints no opening, closing or
 * running balance — its balance is that module's.
 */
function _renderMaStatementHolder(doc, data) {
  data = data || {};
  const h = data.holder || {};
  const t = data.totals || {};
  const rows = data.rows || [];
  const r = data.range || {};
  const mirror = !!h.mirror;
  _prMaHeader(doc, 'Holder Statement', h.code, data);
  _prMaTitle(doc, h.name || 'Holder', [
    [h.person ? 'Held by ' + h.person : '', _prMaRange(r)].filter(Boolean).join(' · '),
    mirror ? 'Kept in Store Accounts: its balance is that module’s, and only handovers to and from it are listed here.' : ''
  ]);
  _prMaFigures(doc, mirror
    ? [['Money in', _prMaRs(doc, t.in)], ['Money out', _prMaRs(doc, t.out)],
       ['Balance in Store Accounts', data.mirrorBalance == null ? 'not read' : _prMaRs(doc, data.mirrorBalance)]]
    : [['Opening', _prMaRs(doc, data.opening)], ['Money in', _prMaRs(doc, t.in)],
       ['Money out', _prMaRs(doc, t.out)], ['Closing', _prMaRs(doc, data.closing)]]);
  // Who (and the kind, unless In/Out already says it), the other side, the note.
  const what = function (x) {
    const kind = x.kind === 'Money out' || x.kind === 'Money in' ? '' : x.kind;
    return _prMaLines([kind, x.who].filter(Boolean).join(' · '), x.contra, x.note);
  };
  const body = [];
  if (!mirror) body.push({ cells: [_prMaDay(r.from), '', 'Opening balance', '', '', _prMaRs(doc, data.opening)], strong: true });
  rows.forEach(function (x) {
    const c = [_prMaDay(x.date), x.no, what(x), _prMaCell(doc, x.in), _prMaCell(doc, x.out)];
    if (!mirror) c.push(_prMaRs(doc, x.balance));
    body.push({ cells: c });
  });
  if (!rows.length) body.push({ cells: ['', '', 'Nothing moved in the period.', '', '', ''] });
  const tot = ['', '', 'Period totals · ' + (t.count || 0) + ' movement' + (t.count === 1 ? '' : 's'), _prMaRs(doc, t.in), _prMaRs(doc, t.out)];
  if (!mirror) tot.push('');
  body.push({ cells: tot, strong: true, rule: true });
  if (!mirror) body.push({ cells: [_prMaDay(r.to), '', 'Closing balance', '', '', _prMaRs(doc, data.closing)], strong: true });
  const cols = [{ h: 'Date', w: 80 }, { h: 'No.', w: 60 }, { h: 'Particulars', w: 'flex', wrap: true },
    { h: 'In', w: 70, a: 'right' }, { h: 'Out', w: 70, a: 'right' }];
  if (!mirror) cols.push({ h: 'Balance', w: 80, a: 'right' });
  _prMaTable(doc, { size: 9, rows: body, cols: cols, continued: (h.name || 'Holder') + '  ·  ' + _prMaRange(r) });

  const conf = data.confirmations || [];
  doc.__groovyY += 6;
  _prMaSection(doc, 'Confirmations');
  if (conf.length) {
    _prMaTable(doc, {
      size: 9, continued: (h.name || 'Holder') + ' — confirmations',
      cols: [{ h: 'Date', w: 80 }, { h: 'No.', w: 62 }, { h: 'Handover', w: 'flex', wrap: true },
        { h: 'Amount', w: 80, a: 'right' }, { h: 'State', w: 150, wrap: true }],
      rows: conf.map(function (x) {
        const state = x.state === 'waiting'
          ? 'Waiting for ' + (x.by || 'the receiver') + (x.paper ? ' — a signed receipt, then an owner confirms' : '')
          : 'Confirmed by ' + (x.by || '—') + (x.forWho ? ' for ' + x.forWho : '') + (x.via === 'paper' ? ', on paper' : '') + (x.at ? ' · ' + _prMaWhen(x.at) : '');
        return { cells: [_prMaDay(x.date), x.no, (x.direction === 'in' ? 'In from ' : 'Out to ') + (x.other || ''), _prMaRs(doc, x.amount), state] };
      })
    });
    doc.__groovyY += 6;
  } else {
    _prMaNote(doc, 'No handover to or from this holder needed a confirmation in the period.');
  }
  const w = data.waiting || {};
  if (w.in || w.out) {
    const sides = [w.in ? _prMaRs(doc, w.in) + ' in' : '', w.out ? _prMaRs(doc, w.out) + ' out' : ''].filter(Boolean).join(' · ');
    _prMaNote(doc, 'Waiting now: ' + sides + ' — money waiting to be confirmed counts in neither holder until it is.');
  }
  _prMaSection(doc, 'Last count', 50);
  const lc = data.lastCount;
  let text;
  if (lc) {
    const d = Math.round(Number(lc.difference) || 0);
    text = 'Counted ' + _prMaRs(doc, lc.counted) + ' on ' + _prMaDay(lc.date) + (lc.no ? ' (' + lc.no + ')' : '') + ' — ' +
      (d ? _prMaRs(doc, Math.abs(d)) + (d > 0 ? ' over' : ' short') + ' against the book.' : 'it matched the book.');
  } else {
    text = mirror ? 'Counted in Store Accounts, not here.' : 'This holder has never been counted.';
  }
  _prMaNote(doc, text, { size: 10, color: PRINT_COLORS.text });
}

/**
 * ma-statement-party — a party's statement for a range. A4 portrait.
 * data (maPdfPartyStatementData) = { party:{name,code,kind,terms,phone},
 *   range, opening, closing, totals:{dr,cr,count},
 *   rows:[{date,no,kind,account,contra,note,dr,cr,balance}],
 *   direct:{paid,received,count,rows:[{date,no,kind,holder,contra,note,paid,received}]},
 *   printedOn, printedBy }
 * Balance > 0 is a CREDIT (Groovy owes them), < 0 a DEBIT (they owe Groovy).
 */
function _renderMaStatementParty(doc, data) {
  data = data || {};
  const p = data.party || {};
  const t = data.totals || {};
  const rows = data.rows || [];
  const r = data.range || {};
  const dir = data.direct || {};
  const who = p.name || 'this party';
  _prMaHeader(doc, 'Statement of Account', p.code, data);
  _prMaTitle(doc, p.name || 'Party', [[p.kind, p.code, p.terms, p.phone].filter(Boolean).join(' · '), _prMaRange(r)]);
  _prMaFigures(doc, [['Opening', _prMaSide(doc, data.opening)], ['Debits', _prMaRs(doc, t.dr)],
    ['Credits', _prMaRs(doc, t.cr)], ['Closing', _prMaSide(doc, data.closing)]]);
  _prMaNote(doc, 'Cr — Groovy owes ' + who + '. Dr — ' + who + ' owes Groovy. Their account is every bill, payment, advance and opening balance booked against them.');

  _prMaSection(doc, 'Their account');
  const body = [{ cells: [_prMaDay(r.from), '', 'Opening balance', '', '', _prMaSide(doc, data.opening)], strong: true }];
  rows.forEach(function (x) {
    body.push({ cells: [_prMaDay(x.date), x.no, _prMaLines(x.kind, x.contra, x.note),
      _prMaCell(doc, x.dr), _prMaCell(doc, x.cr), _prMaSide(doc, x.balance)] });
  });
  if (!rows.length) body.push({ cells: ['', '', 'Nothing was booked against ' + who + '’s account in the period.', '', '', ''] });
  body.push({ cells: ['', '', 'Period totals · ' + (t.count || 0) + ' posting' + (t.count === 1 ? '' : 's'),
    _prMaRs(doc, t.dr), _prMaRs(doc, t.cr), ''], strong: true, rule: true });
  body.push({ cells: [_prMaDay(r.to), '', 'Closing balance', '', '', _prMaSide(doc, data.closing)], strong: true });
  _prMaTable(doc, {
    size: 9, rows: body, continued: who + ' — their account',
    cols: [{ h: 'Date', w: 80 }, { h: 'No.', w: 60 }, { h: 'Particulars', w: 'flex', wrap: true },
      { h: 'Debit', w: 70, a: 'right' }, { h: 'Credit', w: 70, a: 'right' }, { h: 'Balance', w: 86, a: 'right' }]
  });

  doc.__groovyY += 6;
  _prMaSection(doc, 'Paid and received directly');
  _prMaNote(doc, 'Settled on the spot, from or into one of Groovy’s holders — it did not go through their account, so the balance above does not move.');
  const drows = dir.rows || [];
  if (drows.length) {
    const b2 = drows.map(function (x) {
      return { cells: [_prMaDay(x.date), x.no, _prMaLines([x.kind, x.holder].filter(Boolean).join(' · '), x.contra, x.note),
        _prMaCell(doc, x.paid), _prMaCell(doc, x.received)] };
    });
    b2.push({ cells: ['', '', 'Totals · ' + (dir.count || 0) + ' posting' + (dir.count === 1 ? '' : 's'),
      _prMaRs(doc, dir.paid), _prMaRs(doc, dir.received)], strong: true, rule: true });
    _prMaTable(doc, {
      size: 9, rows: b2, continued: who + ' — paid and received directly',
      cols: [{ h: 'Date', w: 80 }, { h: 'No.', w: 60 }, { h: 'Particulars', w: 'flex', wrap: true },
        { h: 'Paid to them', w: 80, a: 'right' }, { h: 'Received', w: 76, a: 'right' }]
    });
  } else {
    _prMaNote(doc, 'Nothing was paid to or received from ' + who + ' directly in the period.');
  }
}

/* ── the two A5 slips: their own page, their own footer ─────────────────── */
function _prMaA5(doc) {
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 24;
  return { W: W, H: H, M: M, L: M, R: W - M, CW: W - 2 * M };
}
/* English label, and — only when JNN really embedded — its Urdu under it.
   @returns {number} the height used. */
function _prMaLabel(doc, en, ur, x, y, size) {
  size = size || 9;
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', size, PRINT_COLORS.greyAccent);
  doc.text(String(en || ''), x, y);
  if (ur && _prMaUrduOk(doc)) {
    _setFont(doc, PRINT_FONTS.urdu, 'normal', size + 1, PRINT_COLORS.greyAccent);
    doc.text(String(ur), x, y + size + 5);
    return size * 2 + 7;
  }
  return size + 2;
}
function _prMaSlipHead(doc, o) {
  const b = _prMaA5(doc);
  const top = b.M;
  _setFont(doc, PRINT_FONTS.display, 'bold', 18, PRINT_COLORS.black);
  doc.text('GROOVY', b.L, top + 15);
  _setFont(doc, PRINT_FONTS.display, 'bold', 13, PRINT_COLORS.black);
  doc.text(_prMaFit(doc, o.number || '', b.CW * 0.5), b.R, top + 13, { align: 'right' });
  _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 10, PRINT_COLORS.greyAccent);
  doc.text(String(o.title || ''), b.L, top + 31);
  doc.text(_prMaFit(doc, o.date || '', b.CW * 0.5), b.R, top + 29, { align: 'right' });
  let y = top + 31;
  if (o.titleUr && _prMaUrduOk(doc)) {
    _setFont(doc, PRINT_FONTS.urdu, 'normal', 12, PRINT_COLORS.greyAccent);
    doc.text(String(o.titleUr), b.L, y + 17);
    y += 17;
  }
  const c = _pc(PRINT_COLORS.greyLine);
  doc.setDrawColor(c[0], c[1], c[2]);
  doc.setLineWidth(0.5);
  doc.line(b.L, y + 9, b.R, y + 9);
  return y + 17;
}
/* VOID (a red box with who, when and why) and "Revised · rev N". */
function _prMaStamps(doc, data, y) {
  const b = _prMaA5(doc);
  if (data.void) {
    const v = data.void;
    const red = _pc(PRINT_COLORS.red);
    _setFont(doc, PRINT_FONTS.display, 'bold', 26, PRINT_COLORS.red);
    const tagW = doc.getTextWidth('VOID') + 26;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.red);
    const why = [].concat(
      _prMaSplit(doc, 'Voided' + (v.at ? ' ' + _prMaWhen(v.at) : '') + (v.by ? ' by ' + v.by : '') + '.', b.CW - tagW - 10),
      v.reason ? _prMaSplit(doc, 'Reason: ' + v.reason, b.CW - tagW - 10) : [],
      _prMaSplit(doc, 'It moves no money.', b.CW - tagW - 10));
    const h = Math.max(_prMaUrduOk(doc) ? 58 : 46, 12 + why.length * 11);
    doc.setDrawColor(red[0], red[1], red[2]);
    doc.setLineWidth(2);
    doc.rect(b.L, y, b.CW, h, 'S');
    _setFont(doc, PRINT_FONTS.display, 'bold', 26, PRINT_COLORS.red);
    doc.text('VOID', b.L + 12, y + 31);
    if (_prMaUrduOk(doc)) {
      _setFont(doc, PRINT_FONTS.urdu, 'normal', 12, PRINT_COLORS.red);
      doc.text(_PR_MA_UR.voided, b.L + 12, y + 49);
    }
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.red);
    doc.text(why, b.L + tagW, y + 15);
    y += h + 10;
  }
  if (data.revised) {
    const rv = data.revised;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 10, PRINT_COLORS.text);
    const head = 'Revised · rev ' + rv.n;
    doc.text(head, b.L, y + 10);
    let x = b.L + doc.getTextWidth(head) + 8;
    if (_prMaUrduOk(doc)) {
      _setFont(doc, PRINT_FONTS.urdu, 'normal', 10, PRINT_COLORS.text);
      doc.text(_PR_MA_UR.revised, b.R, y + 10, { align: 'right' });
    }
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.greyAccent);
    const tail = [(rv.at ? _prMaWhen(rv.at) : '') + (rv.by ? ' by ' + rv.by : ''), rv.reason].filter(Boolean).join(' — ');
    const lines = _prMaSplit(doc, tail, b.CW - (x - b.L) - (_prMaUrduOk(doc) ? 60 : 0));
    doc.text(lines, x, y + 10);
    y += 8 + lines.length * 11;
    y += 6;
  }
  return y;
}
function _prMaAmountBox(doc, y, en, ur, amount, words, isVoid) {
  const b = _prMaA5(doc);
  const shade = _pc(PRINT_COLORS.greyShade);
  _setFont(doc, PRINT_FONTS.bodyRegular, 'italic', 10, PRINT_COLORS.text);
  const lines = _prMaSplit(doc, String(words || ''), b.CW - 24);
  const h = 50 + lines.length * 13;
  doc.setFillColor(shade[0], shade[1], shade[2]);
  doc.rect(b.L, y, b.CW, h, 'F');
  _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 9, PRINT_COLORS.greyAccent);
  doc.text(String(en), b.L + 12, y + 15);
  if (ur && _prMaUrduOk(doc)) {
    _setFont(doc, PRINT_FONTS.urdu, 'normal', 11, PRINT_COLORS.greyAccent);
    doc.text(String(ur), b.R - 12, y + 16, { align: 'right' });
  }
  _setFont(doc, PRINT_FONTS.display, 'bold', 24, PRINT_COLORS.black);
  const fig = _prMaRs(doc, amount);
  doc.text(fig, b.L + 12, y + 40);
  if (isVoid) {
    // Struck through in red: a void slip's figure must never read as live.
    const red = _pc(PRINT_COLORS.red);
    doc.setDrawColor(red[0], red[1], red[2]);
    doc.setLineWidth(2.2);
    doc.line(b.L + 8, y + 32, b.L + 16 + doc.getTextWidth(fig), y + 32);
  }
  _setFont(doc, PRINT_FONTS.bodyRegular, 'italic', 10, PRINT_COLORS.text);
  doc.text(lines, b.L + 12, y + 56);
  return y + h + 10;
}
/* Label / value rows. rows: [[en, ur, value, strong]] — a blank value is
   left out. A value wraps; it is never cut. */
function _prMaSlipRows(doc, y, rows, stopAt) {
  const b = _prMaA5(doc);
  const lw = 112;
  const soft = _pc('#E6E6E6');
  rows.filter(function (r) { return r && r[2] !== undefined && r[2] !== null && r[2] !== ''; }).forEach(function (r) {
    _setFont(doc, PRINT_FONTS.bodyRegular, r[3] ? 'bold' : 'normal', 10.5, PRINT_COLORS.text);
    const vl = _prMaSplit(doc, r[2], b.CW - lw - 4);
    const lh = _prMaUrduOk(doc) && r[1] ? 27 : 12;
    const h = Math.max(lh, vl.length * 13) + 9;
    if (y + h > stopAt) { doc.addPage(); y = b.M; }
    _prMaLabel(doc, r[0], r[1], b.L, y + 11, 9);
    _setFont(doc, PRINT_FONTS.bodyRegular, r[3] ? 'bold' : 'normal', 10.5, PRINT_COLORS.text);
    doc.text(vl, b.L + lw, y + 11);
    y += h;
    doc.setDrawColor(soft[0], soft[1], soft[2]);
    doc.setLineWidth(0.3);
    doc.line(b.L, y - 3, b.R, y - 3);
  });
  return y;
}
/* Signature blocks side by side, sitting on the foot of the last page. A
   single block takes the right half — where a receiver signs. */
function _prMaSignatures(doc, y, sigs, top) {
  const b = _prMaA5(doc);
  if (y > top) { doc.addPage(); }
  const gap = 24;
  const w = (b.CW - gap) / 2;
  const x0 = sigs.length === 1 ? b.L + w + gap : b.L;
  const ink = _pc(PRINT_COLORS.text);
  sigs.forEach(function (s, i) {
    const x = x0 + i * (w + gap);
    doc.setDrawColor(ink[0], ink[1], ink[2]);
    doc.setLineWidth(0.7);
    doc.line(x, top + 28, x + w, top + 28);
    const used = _prMaLabel(doc, s.en, s.ur, x, top + 40, 9);
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9.5, PRINT_COLORS.text);
    doc.text(_prMaFit(doc, s.name ? s.name : 'Name: _______________', w), x, top + 40 + used + 3);
  });
}
/* Every page of a slip: who recorded it and who printed it, then the page
   count, the confidentiality line (+ its Urdu tail) and VOID if it is. */
function _prMaSlipFooter(doc, data) {
  const b = _prMaA5(doc);
  const total = doc.getNumberOfPages();
  const dt = doc.__groovyDocType || 'Document';
  const rec = data.recorded || {};
  const meta = [rec.by ? 'Recorded by ' + rec.by + (rec.at ? ', ' + _prMaWhen(rec.at) : '') : '',
    data.printedOn ? 'Printed ' + _prMaDay(data.printedOn) + (data.printedBy ? ' by ' + data.printedBy : '') : ''].filter(Boolean).join(' · ');
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    const y = b.H - 20;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 7.5, PRINT_COLORS.greyAccent);
    if (meta) doc.text(_prMaFit(doc, meta, b.CW), b.L, y - 12);
    doc.text('Page ' + p + ' of ' + total, b.L, y);
    if (data.void) {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 8, PRINT_COLORS.red);
      doc.text('VOID', b.L + 58, y);
    }
    const latin = 'GROOVY · ' + dt + ' · Internal Use Only';
    if (_prMaUrduOk(doc)) {
      const ur = _footerUr(dt);
      _setFont(doc, PRINT_FONTS.urdu, 'normal', 7.5, PRINT_COLORS.greyAccent);
      let urW = 0;
      try { urW = doc.getTextWidth(ur); } catch (e) { urW = 0; }
      doc.text(ur, b.R, y, { align: 'right' });
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 7.5, PRINT_COLORS.greyAccent);
      doc.text(latin + ' | ', b.R - urW, y, { align: 'right' });
    } else {
      _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 7.5, PRINT_COLORS.greyAccent);
      doc.text(latin, b.R, y, { align: 'right' });
    }
  }
}

/**
 * ma-receipt — a transfer's handover slip. A5, bilingual.
 * data (maPdfReceiptData) = { no, date, amount, amountWords,
 *   from:{code,name,person}, to:{code,name,person}, note,
 *   state:'pending'|'confirmed'|'posted'|'void', waitingFor, paper,
 *   confirm:{by,at,via,forWho}|null, revised:{n,at,by,reason}|null,
 *   void:{reason,by,at}|null, recorded:{by,at}, printedOn, printedBy }
 */
function _renderMaReceipt(doc, data) {
  data = data || {};
  const b = _prMaA5(doc);
  const f = data.from || {}, t = data.to || {};
  let y = _prMaSlipHead(doc, { title: 'Handover receipt', titleUr: _PR_MA_UR.receipt, number: data.no, date: _prMaDay(data.date) });
  y = _prMaStamps(doc, data, y);
  y = _prMaAmountBox(doc, y, 'Amount', _PR_MA_UR.amount, data.amount, data.amountWords, !!data.void);
  let state;
  if (data.state === 'void') state = 'Void — it moves no money.';
  else if (data.state === 'pending') {
    state = 'Waiting for ' + (data.waitingFor || 'the receiver') + ' to confirm' +
      (data.paper ? ' — sign below on receipt; an owner then confirms it in the app.' : ' in the app.') +
      ' It counts in neither holder until then.';
  } else if (data.state === 'confirmed' && data.confirm) {
    const c = data.confirm;
    state = 'Confirmed by ' + (c.by || '—') + (c.forWho ? ' for ' + c.forWho : '') + (c.via === 'paper' ? ', on paper' : ' in the app') +
      (c.at ? ' · ' + _prMaWhen(c.at) : '') + '.';
  } else state = 'Posted — nobody else had to confirm it.';
  const sigTop = b.H - 24 - 36 - 72;
  y = _prMaSlipRows(doc, y, [
    ['From', _PR_MA_UR.from, [f.name, f.person ? '(' + f.person + ')' : ''].filter(Boolean).join(' '), true],
    ['To', _PR_MA_UR.to, [t.name, t.person ? '(' + t.person + ')' : ''].filter(Boolean).join(' '), true],
    ['Date', _PR_MA_UR.date, _prMaDay(data.date)],
    ['Number', _PR_MA_UR.number, data.no],
    ['Note', _PR_MA_UR.note, data.note],
    ['State', _PR_MA_UR.state, state]
  ], sigTop);
  _prMaSignatures(doc, y, [
    { en: 'Given by', ur: _PR_MA_UR.givenBy, name: f.person || '' },
    { en: 'Received by', ur: _PR_MA_UR.receivedBy, name: t.person || '' }
  ], sigTop);
  _prMaSlipFooter(doc, data);
}

/**
 * ma-voucher — a money-out payment voucher. A5, bilingual.
 * data (maPdfVoucherData) = { no, date, paidTo:{name,code,party},
 *   from:{code,name,person}, account:{code,name}, amount,
 *   tax:{kind,label,rate,inclusive,claimable,amount,net,gross}|null,
 *   paid, paidWords, note, costCentre, commitment:{name,period}|null,
 *   revised, void, recorded, printedOn, printedBy }
 * `tax` is null for "No tax": the block prints only when there is one.
 */
function _renderMaVoucher(doc, data) {
  data = data || {};
  const b = _prMaA5(doc);
  const to = data.paidTo || {}, f = data.from || {}, a = data.account || {}, tx = data.tax;
  let y = _prMaSlipHead(doc, { title: 'Payment voucher', titleUr: _PR_MA_UR.voucher, number: data.no, date: _prMaDay(data.date) });
  y = _prMaStamps(doc, data, y);
  y = _prMaAmountBox(doc, y, 'Amount paid', _PR_MA_UR.paid, data.paid, data.paidWords, !!data.void);
  let taxText = '';
  if (tx) {
    if (tx.kind === 'withholding') {
      taxText = (tx.label || 'Withholding') + ' ' + tx.rate + '% on ' + _prMaRs(doc, tx.gross) + ': ' + _prMaRs(doc, tx.amount) +
        ' withheld from the payee — owed to the government.';
    } else if (tx.inclusive) {
      taxText = (tx.label || tx.kind) + ' ' + tx.rate + '%, included in ' + _prMaRs(doc, tx.gross) + ': ' + _prMaRs(doc, tx.amount) +
        (tx.claimable ? ' (claimable).' : '.');
    } else {
      taxText = (tx.label || tx.kind) + ' ' + tx.rate + '% on top of ' + _prMaRs(doc, tx.net) + ': ' + _prMaRs(doc, tx.amount) +
        (tx.claimable ? ' (claimable).' : '.');
    }
  }
  const cm = data.commitment;
  const sigTop = b.H - 24 - 36 - 72;
  y = _prMaSlipRows(doc, y, [
    ['Paid to', _PR_MA_UR.paidTo, [to.name, to.code ? '(' + to.code + ')' : ''].filter(Boolean).join(' '), true],
    ['Paid from', _PR_MA_UR.paidFrom, [f.name, f.person ? '(' + f.person + ')' : ''].filter(Boolean).join(' ')],
    ['For', _PR_MA_UR.forWhat, [a.code, a.name].filter(Boolean).join(' · ')],
    ['Tax', _PR_MA_UR.tax, taxText],
    ['Particulars', _PR_MA_UR.particulars, data.note],
    ['Cost centre', _PR_MA_UR.centre, data.costCentre],
    ['Commitment', null, cm ? [cm.name, cm.period].filter(Boolean).join(' · ') : ''],
    ['Date', _PR_MA_UR.date, _prMaDay(data.date)],
    ['Number', _PR_MA_UR.number, data.no]
  ], sigTop);
  _prMaSignatures(doc, y, [{ en: 'Received by', ur: _PR_MA_UR.receivedBy, name: to.name || '' }], sigTop);
  _prMaSlipFooter(doc, data);
}

/**
 * ma-collection — the receipt for cash collected from a courier. A5, bilingual.
 * data (maPdfCollectionData) = { no, date, amount, amountWords,
 *   courier:{key,name}, holder:{code,name,person}, collectedBy,
 *   covers:[{no,date,net}], expected, difference:int|null, note,
 *   state:'pending'|'confirmed'|'posted'|'void', waitingFor, paper,
 *   confirm:{by,at,via,forWho}|null, revised, void, recorded, printedOn, printedBy }
 * The covered receipts are listed one per line; a long list CONTINUES onto
 * further pages with its head redrawn, and the reconciliation and the
 * signatures follow the last row. Plain text only — every string is drawn
 * with doc.text, never parsed.
 */
function _renderMaCollection(doc, data) {
  data = data || {};
  const b = _prMaA5(doc);
  const h = data.holder || {}, cr = data.courier || {};
  const covers = data.covers || [];
  let y = _prMaSlipHead(doc, { title: 'Collection receipt', titleUr: _PR_MA_UR_COL.title, number: data.no, date: _prMaDay(data.date) });
  y = _prMaStamps(doc, data, y);
  y = _prMaAmountBox(doc, y, 'Amount collected', _PR_MA_UR_COL.amount, data.amount, data.amountWords, !!data.void);
  let state;
  if (data.state === 'void') state = 'Void — it moves no money.';
  else if (data.state === 'pending') {
    state = 'Waiting for ' + (data.waitingFor || 'the receiver') + ' to confirm' +
      (data.paper ? ' — sign below on receipt; an owner then confirms it in the app.' : ' in the app.') +
      ' It counts in no holder until then.';
  } else if (data.state === 'confirmed' && data.confirm) {
    const c = data.confirm;
    state = 'Confirmed by ' + (c.by || '—') + (c.forWho ? ' for ' + c.forWho : '') + (c.via === 'paper' ? ', on paper' : ' in the app') +
      (c.at ? ' · ' + _prMaWhen(c.at) : '') + '.';
  } else state = 'Posted — nobody else had to confirm it.';
  const sigTop = b.H - 24 - 36 - 72;
  y = _prMaSlipRows(doc, y, [
    ['Courier', _PR_MA_UR_COL.courier, cr.name, true],
    ['Into', _PR_MA_UR_COL.holder, [h.name, h.person ? '(' + h.person + ')' : ''].filter(Boolean).join(' '), true],
    ['Collected by', _PR_MA_UR_COL.collectedBy, data.collectedBy],
    ['Date', _PR_MA_UR.date, _prMaDay(data.date)],
    ['Number', _PR_MA_UR.number, data.no],
    ['Note', _PR_MA_UR.note, data.note],
    ['State', _PR_MA_UR.state, state]
  ], sigTop);

  // The receipts this collection covers: number · date · net, one per line.
  const RH = 12.5, colDate = b.L + 150, colNet = b.R;
  const soft = _pc('#E6E6E6');
  const head = function (cont) {
    _prMaLabel(doc, cont ? 'Receipts covered — continued' : 'Receipts covered', cont ? null : _PR_MA_UR_COL.covers, b.L, y + 10, 9);
    y += _prMaUrduOk(doc) && !cont ? 24 : 14;
    _setFont(doc, PRINT_FONTS.bodyRegular, 'bold', 8.5, PRINT_COLORS.greyAccent);
    doc.text('Receipt', b.L, y + 8);
    doc.text('Date', colDate, y + 8);
    doc.text('Net', colNet, y + 8, { align: 'right' });
    doc.setDrawColor(soft[0], soft[1], soft[2]);
    doc.setLineWidth(0.5);
    doc.line(b.L, y + 12, b.R, y + 12);
    y += 15;
  };
  y += 4;
  if (y + 60 > sigTop) { doc.addPage(); y = b.M; }
  head(false);
  if (!covers.length) {
    _setFont(doc, PRINT_FONTS.bodyRegular, 'italic', 9, PRINT_COLORS.greyAccent);
    doc.text('No receipts are listed — entered as the amount collected.', b.L, y + 9);
    y += RH + 2;
  }
  covers.forEach(function (c) {
    c = c || {};
    if (y + RH > sigTop - 4) { doc.addPage(); y = b.M; head(true); }
    _setFont(doc, PRINT_FONTS.bodyRegular, 'normal', 9, PRINT_COLORS.text);
    doc.text(_prMaFit(doc, c.no || '', 140), b.L, y + 9);
    doc.text(c.date ? _prMaDay(c.date) : '', colDate, y + 9);
    doc.text(_prMaRs(doc, c.net), colNet, y + 9, { align: 'right' });
    y += RH;
  });

  // Reconciliation: expected · counted · difference, as handed over.
  const d = data.difference == null ? null : Math.round(Number(data.difference) || 0);
  const recon = [
    ['Expected', _PR_MA_UR_COL.expected, _prMaRs(doc, data.expected)],
    ['Counted', _PR_MA_UR_COL.counted, _prMaRs(doc, data.amount)],
    ['Difference', _PR_MA_UR_COL.difference, d === null ? '—' : d === 0 ? 'Matches — nothing over or short.' :
      _prMaRs(doc, Math.abs(d)) + (d > 0 ? ' over' : ' short')]
  ];
  const need = recon.length * (_prMaUrduOk(doc) ? 36 : 21) + 6;
  y += 10;
  if (y + need > sigTop) { doc.addPage(); y = b.M; }
  y = _prMaSlipRows(doc, y, recon.map(function (r, i) { return [r[0], r[1], r[2], i === 2]; }), sigTop);
  _prMaSignatures(doc, y, [
    { en: 'Given by', ur: _PR_MA_UR.givenBy, name: data.collectedBy || '' },
    { en: 'Received by', ur: _PR_MA_UR.receivedBy, name: h.person || '' }
  ], sigTop);
  _prMaSlipFooter(doc, data);
}

/* ── The same page on the screen (opts.deliver === 'svg') ──────────────────
   Every draw call the renderer makes on the real jsPDF is also written as SVG, so the sheet on the screen and the printed one cannot differ.
   It knows the calls of the A4 sheet for cutting (text, rect, line, addImage, one page). Aptos comes from the @font-face lines of css/main.css (the
   same files the PDF embeds), without kerning, as jsPDF sets it. Gives back a function that returns the SVG. */
function _svgRecord(doc) {
  const out = [], st = { font: 'helvetica', style: 'normal', size: 16, ink: 'rgb(0,0,0)', fill: 'rgb(0,0,0)', draw: 'rgb(0,0,0)', w: 0.57 };
  const n = function (v) { return Math.round(v * 100) / 100; }, esc = function (v) { return String(v).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  const rgb = function (a) { return 'rgb(' + a.join(',') + ')'; };
  const family = {}; family[PRINT_FONTS.bodyRegular] = 'Aptos'; family[PRINT_FONTS.display] = "'Aptos Display'";
  const on = function (name, f) { const real = doc[name]; doc[name] = function () { f.apply(null, arguments); return real.apply(doc, arguments); }; };
  on('setFont', function (f, s) { st.font = f; st.style = s || 'normal'; });
  on('setFontSize', function (v) { st.size = v; });
  on('setTextColor', function (r, g, b) { st.ink = rgb([r, g, b]); });
  on('setFillColor', function (r, g, b) { st.fill = rgb([r, g, b]); });
  on('setDrawColor', function (r, g, b) { st.draw = rgb([r, g, b]); });
  on('setLineWidth', function (v) { st.w = v; });
  on('line', function (x1, y1, x2, y2) { out.push('<line x1="' + n(x1) + '" y1="' + n(y1) + '" x2="' + n(x2) + '" y2="' + n(y2) + '" stroke="' + st.draw + '" stroke-width="' + st.w + '"/>'); });
  on('rect', function (x, y, w, h, mode) { out.push('<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" ' + (mode === 'F' ? 'fill="' + st.fill + '"' : 'fill="none" stroke="' + st.draw + '" stroke-width="' + st.w + '"') + '/>'); });
  on('addImage', function (src, fmt, x, y, w, h) { out.push('<image href="' + esc(src) + '" x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" preserveAspectRatio="none"/>'); });
  on('text', function (t, x, y, o) {
    const al = o && o.align;
    (Array.isArray(t) ? t : [t]).forEach(function (l, i) {
      out.push('<text x="' + n(x) + '" y="' + n(y + i * st.size * 1.15) + '" font-family="' + (family[st.font] || 'Helvetica,Arial,sans-serif') + '" font-size="' + st.size + '"' + (/bold/.test(st.style) ? ' font-weight="700"' : '')
        + (/italic/.test(st.style) ? ' font-style="italic"' : '') + (al === 'center' ? ' text-anchor="middle"' : al === 'right' ? ' text-anchor="end"' : '') + ' fill="' + st.ink + '">' + esc(l) + '</text>');
    });
  });
  return function () {
    const p = doc.internal.pageSize, w = n(p.getWidth()), h = n(p.getHeight());
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" style="font-kerning:none;font-variant-ligatures:none"><rect width="' + w + '" height="' + h + '" fill="#fff"/>' + out.join('') + '</svg>';
  };
}

/* ── PART 2 — Public API ───────────────────────────────────────────────────
   The ONLY global this engine exposes.

   opts.deliver === 'blob' (Master Accounts M1.4 — a later milestone uploads
   these bytes for a share link): NO preview tab, NO download, NO toast; the
   promise RESOLVES {blob, filename}, and a failure REJECTS so the caller can
   say what went wrong. It sits on `opts` beside type/data/filename because
   it is about where the PDF goes, not what is on it. Without it every call
   behaves exactly as it always has, and resolves false when no PDF was made
   (the person has been told), so a caller never records a print that failed.

   opts.deliver === 'svg': the page as SVG text for the screen, {svg}; nothing
   is opened or saved, and a failure REJECTS. opts.photos === false draws it
   without waiting for the pictures (the sheet says that they are loading). */
window.printDocument = async function (opts) {
  opts = opts || {};
  const type = opts.type || 'generic';
  const data = opts.data || {};
  const toSvg = opts.deliver === 'svg', toBlob = opts.deliver === 'blob' || toSvg;   // quiet: no tab, no download, a failure rejects

  const known = ['po', 'embroidery-job', 'printing-job', 'washing-job', 'embroidery-vendor', 'sublimation-vendor',
    'gate-pass', 'placement-sheet', 'qc-report', 'payslip',
    'daily-performance', 'stock-transfer', 'exit-settlement', 'mood-board',
    'daily-performance', 'stock-transfer', 'employee-purchase-bill', 'mood-board',
    'ma-ledger', 'ma-statement-party', 'ma-statement-holder', 'ma-receipt', 'ma-voucher', 'ma-collection', 'denim-report',
    'vendor-invoice', 'vendor-claim', 'po-draft', 'bstock-carton', 'consumable-log', 'generic'];
  const _VARIANTS = {
    'po': _renderPO,
    'po-draft': _renderPoDraft,
    'embroidery-job': _renderEmbroideryJob,
    'printing-job': _renderPrintingJob,
    'washing-job': _renderWashingJob,
    'gate-pass': _renderGatePass,
    'payslip': _renderPayslip,
    'daily-performance': _renderDailyPerformance,
    'stock-transfer': _renderStockTransfer,
    'exit-settlement': _renderExitSettlement,
    'employee-purchase-bill': _renderEmployeePurchaseBill,
    'mood-board': _renderMoodBoard,
    'bstock-carton': _renderBstockCarton,
    'consumable-log': _renderConsumableLog,
    'vendor-invoice': _renderVendorInvoice,
    'vendor-claim': _renderVendorClaim,
    'ma-ledger': _renderMaLedger,
    'ma-statement-party': _renderMaStatementParty,
    'ma-statement-holder': _renderMaStatementHolder,
    'ma-receipt': _renderMaReceipt,
    'ma-voucher': _renderMaVoucher,
    'ma-collection': _renderMaCollection,
    'denim-report': _renderDenimReport
  };
  const render = _VARIANTS[type] || _renderGeneric;
  if (known.indexOf(type) === -1) {
    console.warn("Unknown print type '" + type + "' — falling back to generic");
  } else if (type !== 'generic' && !_VARIANTS[type]) {
    console.warn("Print variant '" + type + "' not yet implemented — falling back to generic");
  }

  // Open the preview tab synchronously NOW (before jsPDF and the fonts load) so
  // it counts as part of the click gesture and isn't popup-blocked. Show an
  // interim page immediately so it's never a stark about:blank during the
  // (slow for bilingual) font fetch + subset.
  const _docLabel = data.documentType || _PRINT_DOC_LABELS[type] || 'Document';
  let previewWin = null;
  if (!toBlob) {
    try { previewWin = window.open('', '_blank'); } catch (e) { previewWin = null; }
    _previewLoading(previewWin, _docLabel);
  }

  if (!window.jspdf && !await gvLib('jspdf').catch(() => null)) {
    const msg = 'PDF library not loaded yet, retry in a moment.';
    if (toBlob) throw new Error(msg);
    if (typeof showToast === 'function') showToast(msg, true);
    _previewError(previewWin, msg);
    return false;
  }

  // Resolve the Urdu policy: explicit data.urduLevel wins, else the per-type
  // default, else 'minimal'. Only 'full' fetches/embeds the heavy JNN TTF.
  const _levels = ['none', 'minimal', 'full'];
  let urduLevel = data.urduLevel;
  if (_levels.indexOf(urduLevel) === -1) {
    urduLevel = _PRINT_URDU_DEFAULTS[type] || 'minimal';
  }
  if (type === 'gate-pass') urduLevel = 'none'; // English only: never fetch/embed the Urdu font
  if (type === 'employee-purchase-bill') urduLevel = 'none'; // English only, same as the gate pass
  if (type === 'bstock-carton') urduLevel = 'none'; // English only: never fetch/embed the Urdu font
  const embedUrdu = (urduLevel === 'full');

  const { jsPDF } = window.jspdf;
  // Page size: A4 portrait for every document EXCEPT one that asks for its
  // own (data.page = {w,h} in points). The
  // shared components (_renderHeader, _renderFooter, _renderInfoTable, …)
  // are A4 by construction through PRINT_LAYOUT, so a custom-page variant
  // must draw its own layout and gets no automatic footer. A type may name
  // its own page (_PRINT_PAGE_DEFAULTS — the A5 slips); data.page wins.
  const customPage = _customPage(data.page ? data : { page: _PRINT_PAGE_DEFAULTS[type] });
  // A4 LANDSCAPE when asked (data.orientation, else the type's default) —
  // only for a renderer that lays out off _pageBox(); any other variant has
  // its own portrait geometry and stays portrait.
  const orientation = data.orientation || _PRINT_ORIENTATION_DEFAULTS[type] || 'portrait';
  let landscape = false;
  if (!customPage && orientation === 'landscape') {
    if (render === _renderGeneric || _PRINT_LANDSCAPE_READY[type]) landscape = true;
    else console.warn('[print-engine] ' + type + ' is laid out for A4 portrait — orientation "landscape" ignored.');
  }
  const doc = customPage
    ? new jsPDF({ unit: 'pt', format: [customPage.w, customPage.h], orientation: customPage.w > customPage.h ? 'landscape' : 'portrait' })
    : landscape
      ? new jsPDF({ unit: 'pt', format: 'a4', orientation: 'landscape' })
      : new jsPDF({ unit: 'pt', format: 'a4' });
  if (landscape) doc.__groovyPage = PRINT_LAYOUT_LANDSCAPE;

  const fontState = await _ensurePrintFonts(embedUrdu);
  doc.__groovyFonts = _registerFonts(doc, fontState);
  // Real Urdu only if 'full' AND a valid JNN actually registered; if 'full'
  // was asked but JNN is unavailable, components degrade to English-only
  // (clean) rather than tofu.
  doc.__groovyUrdu = embedUrdu && fontState.urduEmbedded &&
    (doc.__groovyFonts[PRINT_FONTS.urdu] !== 'helvetica');
  doc.__groovyUrduLevel = urduLevel;
  doc.__groovyDocType = data.documentType || _PRINT_DOC_LABELS[type] || 'Document';
  doc.__groovyY = PRINT_LAYOUT.marginTop;

  // The pictures first: a renderer draws in one go. One that does not come is left out, or its box says so.
  if (opts.photos === false) data.__photosLater = true;
  else await _prPhotos(type, data);

  const svg = toSvg ? _svgRecord(doc) : null;
  try {
    render(doc, data);
    if (!customPage) _stampFooters(doc);
    if (svg) return { svg: svg() };
  } catch (e) {
    console.error('[print-engine] render failed:', e);
    if (toBlob) throw e;
    if (typeof showToast === 'function') showToast('PDF generation failed: ' + e.message, true);
    _previewError(previewWin, e.message);
    return false;
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const idPart = data.id || data.documentNumber || 'doc';
  const filename = opts.filename || (type + '-' + idPart + '-' + stamp + '.pdf');

  // Serialize ONCE — a 'full' (Urdu-embedded) PDF can be ~14 MB; doing it
  // twice (once for preview, once for doc.save) would double the cost.
  let blob;
  try {
    blob = doc.output('blob');
  } catch (e) {
    console.error('[print-engine] PDF serialization failed:', e);
    if (toBlob) throw e;
    if (typeof showToast === 'function') showToast('PDF generation failed: ' + e.message, true);
    _previewError(previewWin, e.message);
    return false;
  }

  const sizeKB = Math.max(1, Math.round(blob.size / 1024));
  console.log('[print-engine] Generated ' + type + ' PDF — urduLevel: ' +
    urduLevel + ', size: ~' + sizeKB + 'KB');
  if (toBlob) return { blob: blob, filename: filename };

  let url = null;
  try {
    url = URL.createObjectURL(blob);
    if (previewWin && !previewWin.closed) {
      previewWin.location = url;                  // navigate the pre-opened tab
    } else {
      window.open(url, '_blank');                 // fallback (may be blocked)
    }
  } catch (e) {
    console.warn('[print-engine] could not open preview tab:', e);
    try { if (previewWin) previewWin.close(); } catch (e2) { /* noop */ }
  }
  // Download from the SAME blob (no second serialization).
  try {
    if (url) {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } else {
      doc.save(filename);
    }
  } catch (e) {
    try { doc.save(filename); } catch (e2) { console.error('[print-engine] download failed:', e2); }
  }
  if (url) setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  if (typeof showToast === 'function') showToast('PDF generated ✓');
};

/* ── Several papers in one PDF (js/po-sheet.js, "Print all") ───────────────
   window.printPapers({filename, items}): items() resolves [{type:'po'|'gate-pass', data}], after the tab is open (the click must open it). Each paper is drawn by
   its own renderer, starts on a new page and counts its own pages in its footer. Resolves true, or false when no PDF was made (the person has been told). */
window.printPapers = async function (o) {
  const draw = { 'po': _renderPO, 'gate-pass': _renderGatePass };
  let win = null, url = null;
  try { win = window.open('', '_blank'); } catch (e) { /* blocked: the file is still saved */ }
  _previewLoading(win, 'Papers');
  try {
    if (!window.jspdf) await gvLib('jspdf');
    const items = await o.items(), doc = new window.jspdf.jsPDF({ unit: 'pt', format: 'a4' });
    doc.__groovyFonts = _registerFonts(doc, await _ensurePrintFonts(false));
    const pages = doc.getNumberOfPages, turn = doc.setPage;
    for (let i = 0; i < items.length; i++) {
      const t = items[i].type, data = items[i].data;
      if (i) doc.addPage();
      const before = pages.call(doc) - 1;
      doc.getNumberOfPages = function () { return pages.call(doc) - before; };   // a renderer sees its own pages only
      doc.setPage = function (p) { return turn.call(doc, p + before); };
      Object.assign(doc, { __groovyUrdu: false, __groovyUrduLevel: t === 'po' ? _PRINT_URDU_DEFAULTS.po : 'none', __groovyDocType: data.documentType || _PRINT_DOC_LABELS[t], __groovyY: PRINT_LAYOUT.marginTop });
      await _prPhotos(t, data);
      draw[t](doc, data);
      _stampFooters(doc);
    }
    url = URL.createObjectURL(doc.output('blob'));
  } catch (e) {
    console.error('[print-engine] papers failed:', e);
    _previewError(win, e.message);
    if (typeof showToast === 'function') showToast('The papers could not be made: ' + (e && e.message || e), true);
    return false;
  }
  if (win && !win.closed) win.location = url;
  const a = document.createElement('a');
  a.href = url; a.download = o.filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  if (typeof showToast === 'function') showToast('PDF generated ✓');
  return true;
};
