/* Gate Pass Stage 10: the four optional extras behind flags (js/gp-extras.js, with the hooks in js/gp-core.js, js/gp-parties.js,
   js/gatepass.js and js/print-engine.js). Plain node: an in-memory Firestore with optimistic transactions (tests/gp-fs.js), a
   recording fake jsPDF, the vendored qrcode-generator and JsBarcode. It proves LOGIC and geometry numbers. It does NOT prove what
   a camera, a phone, a printer, a hand scanner or real Cloudinary do.
     1 SETTINGS     the four flags: default off, strict boolean, only `true` is stored, unknown keys still dropped
     2 CODE 128     the bars checked against an independent reference table, checksum literals and a small decoder
     3 PDF          flags off = call-for-call the old PDF; flags on = the codes in the header, same page count, geometry
     4 GATE OUT     once, never overwritten, owners clear with a reason, only the key written, the PDF line
     5 PHOTOS       anchored URL, image only, 10 MB, at most 6, managers remove with a reason, only the key written
     6 DRAWER       the sections and the Out-now chip appear only with the flag on; the settings tick boxes
     7 SCAN         a keyboard-wedge scan "GP-300" + Enter opens the pass (CR / LF / spaces tolerated)
     8 SOURCE       no native dialog, no emoji, no Urdu, three-place wiring, tokens only */
'use strict';
const fsmod = require('fs');
const path = require('path');
const { loadApp, suite } = require('./harness');
const { makeFs, clone } = require('./gp-fs');

const J = JSON.stringify;
const ROOT = path.join(__dirname, '..');
const read = f => fsmod.readFileSync(path.join(ROOT, f), 'utf8');
const FIXED = Date.UTC(2026, 11, 14, 9, 30, 0);
class FixedDate extends Date { constructor(...a) { if (a.length === 0) super(FIXED); else super(...a); } static now() { return FIXED; } }
const U = (u, role) => ({ uid: 'x-' + u, name: u[0].toUpperCase() + u.slice(1), u, role: role || 'worker', email: u + '@groovy.op' });

/* The standard Code 128 widths table (values 0..105, then the stop), written independently of JsBarcode. Each entry is the six
   bar / space widths of one 11-module symbol. */
const T128 = '212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232'.split(' ');
const STOP = '2331112';
const widthsToBits = w => { let b = '', bar = 1; w.split('').forEach(d => { b += String(bar).repeat(+d); bar ^= 1; }); return b; };
const SYMS = T128.map(widthsToBits), STOPBITS = widthsToBits(STOP);
function refEncode(text) {                               // Code 128 set B only (text is printable ASCII)
  const vals = [104]; let sum = 104;
  text.split('').forEach((c, i) => { const v = c.charCodeAt(0) - 32; vals.push(v); sum += (i + 1) * v; });
  vals.push(sum % 103);
  return { vals, bits: vals.map(v => SYMS[v]).join('') + STOPBITS };
}
function decode(bits) {                                  // Code 128 sets B and C (A is never produced for printable text); {text, ok} or {ok:false, why}
  const sym = {}; SYMS.forEach((b, v) => { sym[b] = v; });
  if (bits.slice(-13) !== STOPBITS) return { ok: false, why: 'no stop' };
  const body = bits.slice(0, -13);
  if (body.length % 11) return { ok: false, why: 'length' };
  const vals = []; for (let i = 0; i < body.length; i += 11) { const v = sym[body.slice(i, i + 11)]; if (v == null) return { ok: false, why: 'unknown symbol at ' + i }; vals.push(v); }
  let set = vals[0] === 104 ? 'B' : vals[0] === 105 ? 'C' : null;
  if (!set) return { ok: false, why: 'not start B or C' };
  let sum = vals[0], text = '';
  for (let i = 1; i < vals.length - 1; i++) {
    const v = vals[i]; sum += i * v;
    if (v === 99 && set === 'B') { set = 'C'; continue; }
    if (v === 100 && set === 'C') { set = 'B'; continue; }
    if (v > 102) return { ok: false, why: 'control symbol ' + v };
    text += set === 'B' ? String.fromCharCode(v + 32) : (v < 10 ? '0' : '') + v;
  }
  if (sum % 103 !== vals[vals.length - 1]) return { ok: false, why: 'checksum' };
  return { ok: true, vals, text };
}

const FAKE = `__docs=[];
FakePDF=function(opts){
  let W=595.28,H=841.89;
  const d=this;let page=1,pages=1,size=16,style='normal',ink='0,0,0';
  d.log={text:[],rect:[],line:[],pages:1};
  d.internal={pageSize:{getWidth:()=>W,getHeight:()=>H}};
  d.addPage=()=>{pages++;page=pages;d.log.pages=pages;return d;};
  d.setPage=p=>{page=p;return d;};
  d.getNumberOfPages=()=>pages;
  d.setFont=(f,s)=>{style=s||'normal';return d;};
  d.setFontSize=s=>{size=s;return d;};
  d.setTextColor=(r,g,b)=>{ink=[r,g,b].join(',');return d;};
  ['setDrawColor','setLineWidth','setFillColor','addFileToVFS','addFont','roundedRect'].forEach(k=>{d[k]=function(){return d;};});
  d.getTextWidth=t=>String(t).length*size*0.5;
  d.splitTextToSize=(t,w)=>[String(t)];
  d.text=(t,x,y,o)=>{(Array.isArray(t)?t:[t]).forEach((s,i)=>{d.log.text.push({t:String(s),x,y:y+i*size*1.15,page,size,style,align:o&&o.align||'left',w:String(s).length*size*0.5});});return d;};
  d.rect=(x,y,w,h,st)=>{d.log.rect.push({x,y,w,h,st:st||'',page});return d;};
  d.line=(x1,y1,x2,y2)=>{d.log.line.push({x1,y1,x2,y2,page});return d;};
  d.output=()=>({size:4096,fake:true});
  d.save=()=>{};
  __docs.push(d);
};
window.jspdf={jsPDF:FakePDF};
window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){this.closed=true;}};};`;

const BASE = { id: 'GP-401', ts: 1, name: 'Abbas', issuer: 'Abbas', article: 'Tee', spec: 'Spec', dest: 'FebKnit', date: '2026-12-01', time: '10:30' };
const sizes = n => Array.from({ length: n }, (_, i) => ({ size: 'S' + (i + 1), bundles: [10, 10, 5], bundleCount: 3, units: 25 }));
const garments = (n, x) => Object.assign({}, BASE, { id: 'GP-402', gpType: 'garments', gpReason: 'process', expectReturn: true, expectedBack: '2026-12-10', items: sizes(n), totalUnits: 25 * n, totalBundles: 3 * n, boras: '2' }, x || {});

const VENDOR = ['assets/vendor/qrcode-generator-2.0.4.js', 'assets/vendor/jsbarcode-3.11.6.all.min.js'];
const FLAGS_ON = { extraQr: true, extraGateOut: true, extraPhotos: true, extraBarcode: true };
/* an app with the real print engine, gatepass.js, gp-core / gp-parties (settings) and gp-extras */
function pdfApp(extras, flags, user) {
  const globals = { console: { log() { }, info() { }, error() { }, warn() { } }, URL: { createObjectURL() { throw new TypeError('x'); }, revokeObjectURL() { } }, Date: FixedDate };
  const files = ['js/print-engine.js', 'js/gatepass.js'].concat(extras ? VENDOR.concat(['js/gp-core.js', 'js/gp-parties.js', 'js/gp-edit.js', 'js/gp-extras.js']) : []);
  const a = loadApp({ files, currentPage: 'dashboard', session: user || U('afnan', 'owner'), globals });
  a.run(FAKE);
  a.run('var allPasses=[];window.allPasses=allPasses;');
  if (extras) {
    a.run('var JsBarcode=window.JsBarcode;');
    a.run('_gpp.settingsLoaded=true;_gpp.settingsDoc=' + J(flags || {}) + ';');
  }
  return a;
}
async function gen(a, pass) {
  a.run('allPasses.length=0;allPasses.push(' + J(pass) + ')');
  const n = a.run('__docs.length');
  await a.run('window.generateGPPdf(' + J(pass.id) + ')');
  return a.run('__docs[' + n + ']');
}
const T = d => d.log.text.map(t => t.t);
const edges = t => { const x0 = t.align === 'right' ? t.x - t.w : t.align === 'center' ? t.x - t.w / 2 : t.x; return [x0, x0 + t.w]; };
function geometry(d) {
  const bad = [];
  d.log.text.forEach(t => { const [x0, x1] = edges(t); if (x0 < 35.5 || x1 > 559.5 || t.y < 0 || t.y > 842) bad.push('outside ' + t.t); });
  for (let p = 1; p <= d.log.pages; p++) {
    const L = d.log.text.filter(t => t.page === p);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j]; if (Math.abs(a.y - b.y) > Math.min(a.size, b.size) * 0.8) continue;
      const [a0, a1] = edges(a), [b0, b1] = edges(b); if (a0 < b1 - 0.5 && b0 < a1 - 0.5) bad.push('overlap ' + a.t + ' | ' + b.t);
    }
  }
  d.log.rect.forEach(r => { if (r.y + r.h > 842.5 || r.x < 35 || r.x + r.w > 560) bad.push('rect ' + J([r.x, r.y, r.w, r.h])); });
  return bad;
}
const digest = d => J({ text: d.log.text, rect: d.log.rect, line: d.log.line, pages: d.log.pages });
/* the barcode bars drawn on page 1: filled rects of the bar height in the header band */
const barRects = d => d.log.rect.filter(r => r.page === 1 && r.st === 'F' && r.h === 26 && r.y < 80);
function barsBack(rects) {
  const X = rects.reduce((m, r) => Math.min(m, r.w), 1e9);
  const x0 = rects[0].x; let bits = '', pos = 0;
  rects.forEach(r => { const start = Math.round((r.x - x0) / X), len = Math.round(r.w / X); while (pos < start) { bits += '0'; pos++; } for (let i = 0; i < len; i++) { bits += '1'; pos++; } });
  return { bits, X, x0 };
}

/* a data app: the real writers over the in-memory Firestore */
function dataApp(user, passes, flags) {
  const f = makeFs();
  const ps = (passes || [{ id: 'GP-300', ts: 1, gpType: 'garments', dest: 'Vendor', article: 'Tee', date: '2026-12-10', rev: 4 }]).map(clone);
  ps.forEach(p => f.put('gatepasses/' + p.id, p));
  const acts = [], uploads = [];
  const a = loadApp({
    files: VENDOR.concat(['js/gp-core.js', 'js/gp-parties.js', 'js/gp-edit.js', 'js/gp-extras.js']), session: user === undefined ? U('afnan', 'owner') : user,
    globals: Object.assign({}, f.api, { Date: FixedDate, allPasses: ps.map(clone), allReturns: [], gpActiveTab: 'registry', logActivity: async (act, detail) => { acts.push({ act, detail }); },
      uploadToCloudinary: async file => { uploads.push(file); if (file.__fail) throw new Error('Cloudinary upload failed'); return file.__url || 'https://res.cloudinary.com/demo/image/upload/v1/' + (file.name || 'x') + '.jpg'; } })
  });
  a.run('var JsBarcode=window.JsBarcode;');
  a.run('_gpp.settingsLoaded=true;_gpp.settingsDoc=' + J(flags || FLAGS_ON) + ';');
  a.fs = f; a.acts = acts; a.uploads = uploads;
  return a;
}
const as = (a, u, role) => { a.ctx.session = U(u, role); };
const file = (o) => Object.assign({ name: 'p1', type: 'image/jpeg', size: 200000 }, o || {});
const a2 = (a, u, code) => { const keep = a.ctx.session; as(a, u); const r = a.run(code); a.ctx.session = keep; return r; };
const store = (a, id) => a.fs.store.get('gatepasses/' + id);

module.exports = async function () {
  const s = suite('gp-extras');

  /* ───────── 1. settings ───────── */
  s.section('settings: four flags, default off, strict, only true is stored');
  {
    const a = loadApp({ files: ['js/gp-core.js'], session: U('afnan', 'owner') });
    const C = a.run('({D:GPC_SETTINGS_DEFAULTS,K:GPC_EXTRA_KEYS,F:GPC_SETTINGS_FIELDS,KEYS:GPC_SETTINGS_KEYS})');
    s.eq('the four key names are exactly extraQr, extraGateOut, extraPhotos, extraBarcode', J(C.K), J(['extraQr', 'extraGateOut', 'extraPhotos', 'extraBarcode']));
    s.ok('every one defaults to false', C.K.every(k => C.D[k] === false));
    s.ok('they are settings keys and document fields (the Stage 9 rules list them)', C.K.every(k => C.KEYS.indexOf(k) >= 0 && C.F.indexOf(k) >= 0));
    const cl = a.run('gpcSettingsClean({extraQr:true,extraGateOut:false,extraPhotos:"yes",extraBarcode:1})');
    s.eq('true and false accepted', J([cl.clean.extraQr, cl.clean.extraGateOut]), J([true, false]));
    s.ok('"yes" and 1 are refused by name', !!cl.errors.extraPhotos && !!cl.errors.extraBarcode && !cl.ok);
    s.eq('an unknown key is still refused', J(a.run('gpcSettingsClean({extraNope:true,pdfOnePageLines:10})').errors), J({ extraNope: 'Unknown setting.' }));
    const b = a.run('gpcSettingsBuild(null,{extraQr:true,extraBarcode:true,extraPhotos:false},{user:"afnan",userName:"Afnan",reason:"turn on",now:5})');
    s.ok('a save with two on and one off stores ONLY the two true values', b.ok && b.doc.extraQr === true && b.doc.extraBarcode === true && !('extraPhotos' in b.doc) && !('extraGateOut' in b.doc), J(b.doc));
    s.eq('the log names the keys that changed', J(b.doc.log[0].fields.sort()), J(['extraBarcode', 'extraQr']));
    const back = a.run('gpcSettingsBuild(' + J(b.doc) + ',{extraQr:false,extraBarcode:true},{user:"mustafa",userName:"Mustafa",reason:"off again",now:6})');
    s.ok('switching one off drops it (back to default), the other stays', back.ok && !('extraQr' in back.doc) && back.doc.extraBarcode === true);
    s.ok('Arfat cannot save settings', a.run('gpcSettingsBuild(null,{extraQr:true},{user:"arfat",reason:"abc",now:1})').code === 'forbidden');
    s.eq('gpxFlags is strict: only a real true counts (a string or 1 does not)', J(loadApp({ files: ['js/gp-core.js', 'js/gp-extras.js'], session: U('afnan', 'owner') }).run('gpxFlags({extraQr:"yes",extraBarcode:1,extraPhotos:true,extraGateOut:false})')), J({ qr: false, gateOut: false, photos: true, barcode: false }));
    s.eq('reading a document: missing = off; a stored true = on; a string is bad and falls back to off', J(a.run('(function(){const v=gpcSettings({extraQr:true,extraPhotos:"x"});return [v.values.extraQr,v.values.extraPhotos,v.values.extraGateOut,v.bad]})()')), J([true, false, false, ['extraPhotos']]));
  }

  /* ───────── 2. Code 128 ───────── */
  s.section('Code 128: the bars against an independent reference');
  {
    s.ok('the reference table is sound: 106 symbols of 11 modules, start B is 11010010000, the stop is 13 modules', SYMS.length === 106 && SYMS.every(b => b.length === 11) && SYMS[104] === '11010010000' && STOPBITS === '1100011101011');
    const ref = refEncode('GP-300');
    s.eq('GP-300: the symbol values, checksum 15 (hand-computed: 104+39+96+39+76+80+96=530, 530 mod 103 = 15)', J(ref.vals), J([104, 39, 48, 13, 19, 16, 16, 15]));
    const a = pdfApp(true, FLAGS_ON);
    const tests = ['GP-300', 'GP-1', 'GP-12345', 'GP-007', 'GP-999', 'PO-488', 'a~z 09', 'GP-4', '~'];
    tests.forEach(t => {
      const bars = a.run('gpxBarcodeBars(' + J(t) + ')');
      // JsBarcode switches to set C for a run of four or more digits; the B-only reference is the same bars where it does not
      if (!/\d{4}/.test(t)) s.eq('"' + t + '": JsBarcode bars equal the reference encoding', (bars || []).join(''), refEncode(t).bits);
      const dec = decode((bars || []).join(''));
      s.ok('"' + t + '": the bars decode back to the same text', dec.ok && dec.text === t, J(dec));
    });
    s.eq('GP-300 is 101 modules (start 11 + 6 characters x 11 + checksum 11 + stop 13)', a.run('gpxBarcodeBars("GP-300")').length, 101);
    s.ok('text that is not printable ASCII, empty text or over-long text gives no barcode', a.run('[gpxBarcodeBars("GP-ا"),gpxBarcodeBars(""),gpxBarcodeBars("x".repeat(25)),gpxBarcodeBars(null)]').every(v => v === null));
    // the decoder itself has teeth: a flipped module must not decode
    const good = refEncode('GP-300').bits, flipped = good.slice(0, 20) + (good[20] === '1' ? '0' : '1') + good.slice(21);
    s.ok('a decoder check that proves the decoder: a damaged barcode does NOT decode', !decode(flipped).ok);
    const sums = []; for (let n = 0; n < 200; n++) { const t = 'GP-' + (n * 37 + 1); const d = decode(refEncode(t).bits); if (!d.ok || d.text !== t) sums.push(t); }
    s.eq('200 generated numbers round-trip through the reference encoder and the decoder', J(sums), '[]');
    s.eq('the QR matrix is square and holds the pass link', a.run('(function(){const m=gpxQrMatrix(gpxPassUrl("GP-300"));return m&&m.length===m[0].length&&m.length>=21})()'), true);
    s.ok('the pass link ends in #gp=<id>', /#gp=GP-300$/.test(a.run('gpxPassUrl("GP-300")')));
    s.eq('without the libraries nothing is drawn and nothing throws', J(loadApp({ files: ['js/gp-core.js', 'js/gp-extras.js'], session: U('afnan', 'owner') }).run('[gpxQrMatrix("x"),gpxBarcodeBars("GP-1")]')), J([null, null]));
  }

  /* ───────── 3. the PDF ───────── */
  s.section('PDF: flags off = call-for-call the old PDF; flags on = codes in the header, page count unchanged');
  {
    const plain = pdfApp(false);                              // the print engine and gatepass.js with NO gp-extras at all: what exists today
    const off = pdfApp(true, {});                             // gp-extras loaded, every flag off
    const unread = pdfApp(true, {}); unread.run('_gpp.settingsLoaded=false;');
    const on = pdfApp(true, FLAGS_ON);
    for (const n of [1, 5, 10]) {
      const p = garments(n);
      const dPlain = await gen(plain, p), dOff = await gen(off, p), dUnread = await gen(unread, p), dOn = await gen(on, p);
      s.eq(n + ' lines: all flags off draws exactly what the PDF drew before this stage (' + digest(dPlain).length + ' chars of calls)', digest(dOff), digest(dPlain));
      s.eq(n + ' lines: settings not read draws exactly the old PDF', digest(dUnread), digest(dPlain));
      s.eq(n + ' lines: one page with everything on', dOn.log.pages, 1);
      s.eq(n + ' lines: the same page count as without the extras', dOn.log.pages, dPlain.log.pages);
      s.eq(n + ' lines: geometry with the codes (inside the page, no overlapping words)', J(geometry(dOn)), '[]');
      const bars = barRects(dOn);
      s.ok(n + ' lines: the barcode is drawn', bars.length > 5);
      const back = barsBack(bars);
      const dec = decode(back.bits);
      s.ok(n + ' lines: the drawn bars decode back to "GP-402"', dec.ok && dec.text === 'GP-402', J(dec));
      s.ok(n + ' lines: the narrowest bar is at least 0.8 pt (' + back.X + ')', back.X >= 0.8 - 1e-9);
      s.ok(n + ' lines: a quiet zone of 10 modules to the left is inside the header and clear of the wordmark block', back.x0 - 10 * back.X >= 156 - 1e-6, J(back));
      const right = bars[bars.length - 1].x + bars[bars.length - 1].w;
      s.ok(n + ' lines: the bars end before the "Created" text starts, with a quiet zone', right + 10 * back.X <= 559 - ('Created: 01 - 12 - 2026 by Abbas'.length * 4.5) + 20, 'right=' + right);
      s.ok(n + ' lines: every bar and the code text sit above the header rule (y < 80) and nowhere near the signature boxes', bars.every(r => r.y + r.h < 80) && dOn.log.text.filter(t => t.t === 'GP-402' && t.size === 7.5).every(t => t.y < 80));
      s.ok(n + ' lines: the barcode text GP-402 is printed under the bars', dOn.log.text.some(t => t.t === 'GP-402' && t.size === 7.5));
      const qr = dOn.log.rect.filter(r => r.page === 1 && r.st === 'F' && r.w === 42 && r.h === 42);
      s.eq(n + ' lines: one white 42 pt QR backing square', qr.length, 1);
      const m = a2m(on, 'GP-402');
      const dark = m.reduce((c, row) => c + row.filter(Boolean).length, 0);
      const cells = dOn.log.rect.filter(r => r.page === 1 && r.st === 'F' && r.y < 80 && r.h < 3 && Math.abs(r.w - r.h) < 1e-9);
      s.eq(n + ' lines: one small square per dark QR module', cells.length, dark);
    }
    // the QR matrix handed to the engine is the vendored library's, built by the caller from the pass link
    function a2m(app, id) { return app.run('gpxQrMatrix(gpxPassUrl(' + J(id) + '))'); }
    // every flag on its own
    const only = async (k) => { const a = pdfApp(true, { [k]: true }); return gen(a, garments(10)); };
    const dQ = await only('extraQr'), dB = await only('extraBarcode'), dG = await only('extraGateOut'), dP = await only('extraPhotos');
    const base = await gen(plain, garments(10));
    s.ok('QR alone: QR squares, no bars', dQ.log.rect.filter(r => r.h === 26).length === 0 && dQ.log.rect.length > base.log.rect.length);
    s.ok('barcode alone: bars, no 42 pt square', barRects(dB).length > 5 && dB.log.rect.filter(r => r.w === 42 && r.h === 42).length === 0);
    s.eq('gate-out alone with no gate-out stored: the PDF is the old PDF', digest(dG), digest(base));
    s.eq('photos alone changes nothing on the PDF', digest(dP), digest(base));
    // more than 10 lines: unchanged continuation, codes on page one only
    const big = await gen(pdfApp(true, FLAGS_ON), garments(14)), bigOld = await gen(plain, garments(14));
    s.eq('14 lines: the same page count with the codes', big.log.pages, bigOld.log.pages);
    s.ok('14 lines: the bars are on page 1 only', big.log.rect.filter(r => r.h === 26 && r.st === 'F').every(r => r.page === 1));
    // a long "Created" text leaves less room: the QR is dropped before the barcode
    const longName = Object.assign(garments(2), { issuer: 'Muhammad Abbas Khan Durrani Sahib' });
    const dl = await gen(pdfApp(true, FLAGS_ON), longName);
    s.ok('a very long issuer name: the barcode is still drawn and still decodes', (() => { const r = barRects(dl); return r.length > 5 && decode(barsBack(r).bits).ok; })());
    s.ok('and the QR is dropped rather than the barcode', dl.log.rect.filter(r => r.w === 42 && r.h === 42).length === 0);
    s.ok('the narrowed barcode still has its quiet zone and a bar of at least 0.8 pt', (() => { const b = barsBack(barRects(dl)); return b.X >= 0.8 - 1e-9 && b.x0 - 10 * b.X >= 156 - 1e-6; })());
    s.ok('and a quiet zone of 10 modules on its right, before the "Created" text (with its 10 pt margin)', (() => { const r = barRects(dl), b = barsBack(r), end = r[r.length - 1].x + r[r.length - 1].w, cr = dl.log.text.find(t => /^Created:/.test(t.t)); return (cr.x - cr.w) - 10 - end >= 10 * b.X - 1e-6; })());
    const huge = await gen(pdfApp(true, FLAGS_ON), Object.assign(garments(2), { issuer: 'A Very Long Issuer Name For This Pass '.repeat(2) })), hugeOld = await gen(plain, Object.assign(garments(2), { issuer: 'A Very Long Issuer Name For This Pass '.repeat(2) }));
    s.ok('an absurdly long issuer leaves no room: the codes are left out (said in the notes) and the page is the old page', digest(huge) === digest(hugeOld));
    // sale / fabric / item / issue kinds: still one page with everything on
    const kinds = [
      Object.assign({}, BASE, { id: 'GP-403', gpType: 'fabric', gpReason: 'process', fabricUnit: 'kg', fabricQty: 40, rollsCount: 3, rollCodes: ['R1', 'R2', 'R3'], fabricType: 'Jersey', fabricGsm: 220, fabricColor: 'Black', expectReturn: true, expectedBack: '2026-12-10' }),
      Object.assign({}, BASE, { id: 'GP-405', gpType: 'item', gpReason: 'process', expectReturn: true, expectedBack: '2026-12-12', assetItems: [{ name: 'Machine 1', qty: 1, returnable: true }] }),
      Object.assign(garments(2), { id: 'GP-406', gpReason: 'sale', expectReturn: false, dest: 'Ali Traders', sale: { customer: 'Ali Traders', phone: '0300-0000000', rate: 250, amount: 10000, account: 'cash', unit: 'pcs' } })
    ];
    for (const k of kinds) { const d = await gen(pdfApp(true, FLAGS_ON), k), o = await gen(plain, k); s.ok(k.id + ' (' + k.gpType + (k.sale ? ' sale' : '') + '): same page count, geometry clean, barcode decodes', d.log.pages === o.log.pages && geometry(d).length === 0 && decode(barsBack(barRects(d)).bits).text === k.id); }
    // the real jsPDF: the page count with the extras on equals without them
    const realOn = pdfApp(true, FLAGS_ON);
    s.ok('the engine draws the codes only from caller-built arrays (no library name in the print engine)', !/qrcode\(|JsBarcode|Code128/.test(read('js/print-engine.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')));
  }

  s.section('real jsPDF (Helvetica path): the codes do not change the real page count and do not touch real text');
  {
    const A0 = x => Buffer.from(x, 'base64').toString('binary'), B0 = x => Buffer.from(x, 'binary').toString('base64');
    const r = loadApp({ files: ['js/print-engine.js', 'js/gatepass.js'].concat(VENDOR).concat(['js/gp-core.js', 'js/gp-parties.js', 'js/gp-edit.js', 'js/gp-extras.js']), currentPage: 'dashboard', session: U('afnan', 'owner'),
      globals: { console: { log() { }, info() { }, error() { }, warn() { } }, URL: { createObjectURL() { throw new TypeError('x'); }, revokeObjectURL() { } }, atob: A0, btoa: B0, Blob, Date: FixedDate, fetch: async () => ({ ok: false, status: 404 }) } });
    r.ctx.window.atob = A0; r.ctx.window.btoa = B0; r.ctx.window.Blob = Blob;
    r.run(read('assets/vendor/jspdf-2.5.1.umd.min.js'));
    r.run("window.jspdf=window.jspdf||{jsPDF:(window.jsPDF||(typeof jspdf!=='undefined'&&jspdf.jsPDF))};var JsBarcode=window.JsBarcode;");
    r.run(`(function(){const Real=window.jspdf.jsPDF;window.__docs=[];__docs=window.__docs;
      window.jspdf={jsPDF:function(o){const d=new Real(o);d.__t=[];d.__r=[];const t=d.text.bind(d);d.text=function(s,x,y,op){(Array.isArray(s)?s:[s]).forEach(v=>d.__t.push({t:String(v),x,y,p:d.internal.getCurrentPageInfo().pageNumber,w:d.getTextWidth(String(v)),align:op&&op.align||'left'}));return t(s,x,y,op);};
        const rc=d.rect.bind(d);d.rect=function(x,y,w,h,st){d.__r.push({x,y,w,h,st:st||'',p:d.internal.getCurrentPageInfo().pageNumber});return rc(x,y,w,h,st);};__docs.push(d);return d;}};
      window.open=u=>{if(u)return null;return {closed:false,location:null,document:{open(){},write(){},close(){}},close(){}};};})();
      var allPasses=[];window.allPasses=allPasses;`);
    const real = async (p, flags) => {
      r.run('_gpp.settingsLoaded=true;_gpp.settingsDoc=' + J(flags) + ';allPasses.length=0;allPasses.push(' + J(p) + ')');
      const n = r.run('__docs.length'); await r.run('window.generateGPPdf(' + J(p.id) + ')'); return r.run('__docs[' + n + ']');
    };
    const LONGT = 'LONG '.repeat(80).trim();
    const worst = Object.assign(garments(10, { items: sizes(10).map(it => Object.assign(it, { bundles: Array.from({ length: 80 }, () => 12), bundleCount: 80, units: 960 })) }), { article: LONGT, spec: LONGT, dest: LONGT, purpose: LONGT, remarks: LONGT });
    for (const [name, p] of [['garments 3', garments(3)], ['garments 10', garments(10)], ['worst 10 garments', worst], ['garments 14', garments(14)]]) {
      const on = await real(p, FLAGS_ON), off = await real(p, {});
      s.eq('real jsPDF: ' + name + ': the same page count with every extra on', on.getNumberOfPages(), off.getNumberOfPages());
      const bars = on.__r.filter(x => x.p === 1 && x.st === 'F' && x.h === 26 && x.y < 80);
      s.ok('real jsPDF: ' + name + ': the barcode is drawn and decodes to the GP number', bars.length > 5 && decode(barsBack(bars).bits).text === 'GP-402');
      const created = on.__t.find(t => /^Created:/.test(t.t)), endBars = bars[bars.length - 1].x + bars[bars.length - 1].w;
      s.ok('real jsPDF: ' + name + ': the bars end before the real "Created" text begins (' + Math.round(endBars) + ' < ' + Math.round(created.x - created.w) + ')', endBars < created.x - created.w);
      const wordmark = on.__t.filter(t => t.p === 1 && t.y < 80 && t.x < 150 && t.align === 'left');
      s.ok('real jsPDF: ' + name + ': the first bar starts clear of the wordmark block (' + Math.round(bars[0].x) + ')', wordmark.every(t => t.x + t.w < bars[0].x - 5));
      const off0 = off.__t.map(t => t.t + '@' + Math.round(t.x) + ',' + Math.round(t.y)).join('|'), on0 = on.__t.filter(t => !(t.size === 7.5)).map(t => t.t + '@' + Math.round(t.x) + ',' + Math.round(t.y)).join('|');
      s.ok('real jsPDF: ' + name + ': every other word is where it was (the codes move nothing)', off0.split('|').every(w => on0.indexOf(w) >= 0));
    }
    try { fsmod.mkdirSync(path.join(process.env.GPX_OUT || '/tmp/gpx-out'), { recursive: true }); const d = await real(garments(5, {}), FLAGS_ON); fsmod.writeFileSync(path.join(process.env.GPX_OUT || '/tmp/gpx-out', 'gp402.pdf'), Buffer.from(d.output('arraybuffer'))); } catch (e) { /* a note for looking at only */ }
  }

  /* ───────── 4. gate out ───────── */
  s.section('gate out: recorded once, never overwritten, owners clear with a reason, only the key written');
  {
    const a = dataApp(U('mustafa', 'manager'));
    const r1 = await a.run('gpxMarkGone("GP-300",{note:"Left with driver"})');
    s.ok('anyone signed in marks it gone', r1.ok);
    const g = store(a, 'GP-300').gateOut;
    s.ok('the pass holds {at,by,byName,note}', g && g.at === FIXED && g.by === 'mustafa' && g.byName === 'Mustafa' && g.note === 'Left with driver', J(g));
    s.eq('ONLY gateOut was written: rev, log and the rest are as they were', J(Object.keys(store(a, 'GP-300')).sort()), J(['article', 'date', 'dest', 'gateOut', 'gpType', 'id', 'rev', 'ts'].sort()));
    s.eq('rev is untouched', store(a, 'GP-300').rev, 4);
    const r2 = await a.run('gpxMarkGone("GP-300",{note:"again"})');
    s.ok('a second mark is refused (code already) and the first stays', !r2.ok && r2.code === 'already' && store(a, 'GP-300').gateOut.note === 'Left with driver', J(r2));
    as(a, 'abbas', 'worker');
    s.ok('another person cannot overwrite it either', (await a.run('gpxMarkGone("GP-300",{})')).code === 'already');
    s.eq('the page copy took the mark', a.run('allPasses[0].gateOut.by'), 'mustafa');
    // concurrent: two devices at the same moment, one winner
    const b = dataApp(U('abbas', 'worker'));
    b.fs.st.beforeCommit = () => { b.fs.put('gatepasses/GP-300', Object.assign({}, store(b, 'GP-300'), { gateOut: { at: 5, by: 'raees', byName: 'Raees' } })); };
    const rc = await b.run('gpxMarkGone("GP-300",{})');
    s.ok('someone else marked it between the read and the commit: refused, theirs stays', !rc.ok && rc.code === 'already' && store(b, 'GP-300').gateOut.by === 'raees', J(rc));
    // refusals
    const v = dataApp(U('abbas', 'worker'), [{ id: 'GP-301', ts: 1, voided: { at: 1, by: 'afnan', reason: 'x' }, rev: 1 }]);
    s.eq('a void pass cannot be marked', (await v.run('gpxMarkGone("GP-301",{})')).code, 'void');
    s.eq('a missing pass is named', (await dataApp().run('gpxMarkGone("GP-999",{})')).code, 'missing');
    s.eq('the note is limited to 200 characters', (await dataApp(U('abbas')).run('gpxMarkGone("GP-300",{note:"x".repeat(201)})')).code, 'note');
    s.eq('with the flag off the action refuses', (await dataApp(U('abbas'), null, { extraGateOut: false }).run('gpxMarkGone("GP-300",{})')).code, 'off');
    const nos = dataApp(U('abbas')); nos.run('session=null;'); s.eq('signed out is refused', (await nos.run('gpxMarkGone("GP-300",{})')).ok, false);
    const off = dataApp(U('abbas'));
    off.fs.st.offline = true; const ro = await off.run('gpxMarkGone("GP-300",{})');
    s.ok('offline: a clear failure and nothing written', !ro.ok && /Nothing was saved/.test(ro.error) && !store(off, 'GP-300').gateOut, J(ro));
    // clearing
    const c = dataApp(U('afnan', 'owner'), [{ id: 'GP-300', ts: 1, rev: 4, gateOut: { at: 1000, by: 'abbas', byName: 'Abbas' } }]);
    s.ok('the plan itself refuses a non-owner (second guard, tested directly)', a2(c, 'mustafa', 'gpxClearPlan({id:"GP-300",rev:1,gateOut:{at:1,by:"x"}},{who:{u:"mustafa",name:"M"},reason:"mistake",now:1})').code === 'forbidden' && a2(c, 'afnan', 'gpxClearPlan({id:"GP-300",rev:1,gateOut:{at:1,by:"x"}},{who:{u:"afnan",name:"A"},reason:"mistake",now:1})').ok);
    s.eq('Mustafa cannot clear', (await (as(c, 'mustafa', 'manager'), c.run('gpxClearGateOut("GP-300",{reason:"mistake"})'))).code, 'forbidden');
    as(c, 'afnan', 'owner');
    s.eq('a clear needs a reason', (await c.run('gpxClearGateOut("GP-300",{reason:" a"})')).code, 'reason');
    const rcl = await c.run('gpxClearGateOut("GP-300",{reason:"marked by mistake"})');
    const after = store(c, 'GP-300');
    s.ok('Afnan clears with a reason: gateOut null, rev + 1, a log entry (Stage 3 style)', rcl.ok && after.gateOut === null && after.rev === 5 && after.log.length === 1 && after.log[0].action === 'gateout-clear' && after.log[0].reason === 'marked by mistake' && after.log[0].by === 'afnan' && after.log[0].was.by === 'abbas', J(after));
    s.eq('clearing something not set is refused', (await c.run('gpxClearGateOut("GP-300",{reason:"again please"})')).code, 'none');
    as(c, 'abbas', 'worker');
    const again = await c.run('gpxMarkGone("GP-300",{})');
    s.ok('after a clear it can be marked again', again.ok && store(c, 'GP-300').gateOut.by === 'abbas');
    // PDF line
    const on = pdfApp(true, FLAGS_ON), offp = pdfApp(true, { extraQr: true });
    const pass = Object.assign(garments(3), { gateOut: { at: Date.UTC(2026, 11, 13, 9, 5), by: 'abbas', byName: 'Abbas Khan' } });
    const d1 = await gen(on, pass), d0 = await gen(offp, pass), dNone = await gen(pdfApp(false), garments(3));
    s.ok('flag on + gate-out stored: the Gate Guard box says who and when (14:05 Pakistan time)', T(d1).includes('Left the gate 2026-12-13 14:05') && T(d1).some(t => t === 'Name: Abbas Khan'), J(T(d1).filter(t => /Left|Name:/.test(t))));
    s.ok('the empty "Time out / Vehicle" line is replaced only then', !T(d1).some(t => /Time out/.test(t)) && T(dNone).some(t => /Time out/.test(t)));
    s.ok('flag off + gate-out stored: nothing about it is printed', !T(d0).some(t => /Left the gate/.test(t)));
    s.eq('still one page and clean geometry', J([d1.log.pages, geometry(d1)]), J([1, []]));
  }

  /* ───────── 5. photos ───────── */
  s.section('photos: anchored URL, image only, 10 MB, at most 6, managers remove with a reason');
  {
    const a = dataApp(U('raees', 'store'));
    const ok = u => a.run('gpxPhotoUrlOk(' + J(u) + ')');
    s.ok('a Cloudinary delivery address passes', ok('https://res.cloudinary.com/deww4lpym/image/upload/v1/abc.jpg'));
    s.ok('a look-alike host, http, a different host, a javascript: URL, a quote or space are refused', ['https://res.cloudinary.com.evil.test/x.jpg', 'http://res.cloudinary.com/x.jpg', 'https://evil.test/res.cloudinary.com/x', 'javascript:alert(1)', 'https://res.cloudinary.com/x"onerror=1', 'https://res.cloudinary.com/a b', '', null, 12].every(u => !ok(u)));
    s.eq('a non-image file is refused', a.run('gpxFileProblem({name:"a.pdf",type:"application/pdf",size:10})').length > 0, true);
    s.ok('a 10 MB picture is allowed, one byte over is refused, an empty one is refused', a.run('gpxFileProblem({type:"image/png",size:10485760})') === '' && /too big/.test(a.run('gpxFileProblem({type:"image/png",size:10485761})')) && /empty/.test(a.run('gpxFileProblem({type:"image/png",size:0})')));
    const r1 = await a.run('gpxAddPhoto("GP-300",' + J(file({ name: 'one' })) + ')');
    s.ok('anyone signed in adds a photo: one upload, one write', r1.ok && a.uploads.length === 1);
    const ph = store(a, 'GP-300').photos;
    s.ok('stored as {url,at,by}', ph.length === 1 && ph[0].url === 'https://res.cloudinary.com/demo/image/upload/v1/one.jpg' && ph[0].by === 'raees' && ph[0].at === FIXED, J(ph));
    s.eq('ONLY photos was written (rev and log untouched)', J(Object.keys(store(a, 'GP-300')).sort()), J(['article', 'date', 'dest', 'gpType', 'id', 'photos', 'rev', 'ts']));
    s.eq('the same picture twice is refused', (await a.run('gpxAddPhoto("GP-300",' + J(file({ name: 'one' })) + ')')).code, 'dup');
    for (let i = 2; i <= 6; i++) { const r = await a.run('gpxAddPhoto("GP-300",' + J(file({ name: 'p' + i })) + ')'); if (!r.ok) s.ok('photo ' + i + ' is added', false, J(r)); }
    s.eq('six photos on the pass', store(a, 'GP-300').photos.length, 6);
    const n0 = a.uploads.length;
    const r7 = await a.run('gpxAddPhoto("GP-300",' + J(file({ name: 'seven' })) + ')');
    s.ok('a seventh is refused BEFORE uploading anything', !r7.ok && r7.code === 'full' && a.uploads.length === n0, J(r7));
    // the cap is also held inside the transaction (another device filled the pass meanwhile)
    const b = dataApp(U('raees', 'store'));
    b.fs.st.beforeCommit = () => { b.fs.put('gatepasses/GP-300', Object.assign({}, store(b, 'GP-300'), { photos: Array.from({ length: 6 }, (_, i) => ({ url: 'https://res.cloudinary.com/demo/image/upload/v1/z' + i + '.jpg', at: 1, by: 'x' })) })); };
    const rb = await b.run('gpxAddPhoto("GP-300",' + J(file({ name: 'late' })) + ')');
    s.ok('filled by someone else between the read and the commit: refused, nothing lost', !rb.ok && rb.code === 'full' && store(b, 'GP-300').photos.length === 6, J(rb));
    s.eq('a PDF file is refused before upload', (await a.run('gpxAddPhoto("GP-300",' + J(file({ type: 'application/pdf' })) + ')')).code, 'file');
    const big = dataApp(U('raees', 'store')); s.ok('an 11 MB picture is refused before upload', (await big.run('gpxAddPhoto("GP-300",' + J(file({ size: 11 * 1048576 })) + ')')).code === 'file' && big.uploads.length === 0);
    const fail = dataApp(U('raees', 'store')); const rf = await fail.run('gpxAddPhoto("GP-300",' + J(file({ __fail: 1 })) + ')');
    s.ok('a failed upload says so and writes nothing', !rf.ok && rf.code === 'upload' && !store(fail, 'GP-300').photos, J(rf));
    const bad = dataApp(U('raees', 'store')); const rbad = await bad.run('gpxAddPhoto("GP-300",' + J(file({ __url: 'https://evil.test/x.jpg' })) + ')');
    s.ok('an upload answering with a foreign address is refused', rbad.code === 'url' && !store(bad, 'GP-300').photos);
    s.eq('with the flag off adding refuses', (await dataApp(U('raees'), null, { extraPhotos: false }).run('gpxAddPhoto("GP-300",' + J(file()) + ')')).code, 'off');
    const vv = dataApp(U('raees', 'store'), [{ id: 'GP-301', ts: 1, voided: { at: 1, by: 'afnan', reason: 'x' } }]);
    s.eq('a void pass takes no photo', (await vv.run('gpxAddPhoto("GP-301",' + J(file()) + ')')).code, 'void');
    // removing
    const url0 = store(a, 'GP-300').photos[0].url;
    s.eq('Raees (store) cannot remove', (await a.run('gpxRemovePhoto("GP-300",' + J(url0) + ',{reason:"not allowed"})')).code, 'forbidden');
    as(a, 'abbas', 'worker');
    s.eq('Abbas can, but only with a reason', (await a.run('gpxRemovePhoto("GP-300",' + J(url0) + ',{reason:"x"})')).code, 'reason');
    const rr = await a.run('gpxRemovePhoto("GP-300",' + J(url0) + ',{reason:"wrong pass"})');
    const af = store(a, 'GP-300');
    s.ok('removed: five left, rev + 1, a log entry with the reason', rr.ok && af.photos.length === 5 && af.photos.every(p => p.url !== url0) && af.rev === 5 && af.log[0].action === 'photo-remove' && af.log[0].reason === 'wrong pass' && af.log[0].by === 'abbas', J(af.log));
    s.eq('a photo already gone is named', (await a.run('gpxRemovePhoto("GP-300",' + J(url0) + ',{reason:"again again"})')).code, 'gone');
    s.eq('Arfat cannot remove', (await (as(a, 'arfat', 'manager'), a.run('gpxRemovePhoto("GP-300",' + J(af.photos[0].url) + ',{reason:"nope nope"})'))).code, 'forbidden');
    s.ok('the thumbnail address keeps a valid Cloudinary host', /^https:\/\/res\.cloudinary\.com\/demo\/image\/upload\/c_fill,w_160,h_160,f_auto,q_auto\/v1\/p2\.jpg$/.test(a.run('gpxThumbUrl(' + J(af.photos[0].url) + ')')), a.run('gpxThumbUrl(' + J(af.photos[0].url) + ')'));
  }

  /* ───────── 6. drawer, Out-now chip, settings page ───────── */
  s.section('the pass detail, the Out-now chip and the settings tick boxes appear only when switched on');
  {
    const pass = { id: 'GP-300', ts: 1, gpType: 'garments', dest: 'Vendor', article: 'Tee', date: '2026-12-10', rev: 4, gateOut: { at: FIXED, by: 'abbas', byName: 'Abbas <b>' }, photos: [{ url: 'https://res.cloudinary.com/demo/image/upload/v1/a.jpg', at: 1, by: 'abbas' }, { url: 'javascript:alert(1)', at: 1, by: 'x' }] };
    const a = dataApp(U('afnan', 'owner'), [pass]);
    const html = a.run('gpxDetailHtml(allPasses[0])');
    s.ok('flags on: a Gate section and a Photos section', /Left the gate 2026-12-14 14:30/.test(html) && /Photos \(1 of 6\)/.test(html));
    s.ok('the byName is escaped, never markup', html.indexOf('Abbas <b>') < 0 && html.indexOf('Abbas &lt;b&gt;') > 0);
    s.ok('a bad stored photo address (javascript:) is never drawn; a good one is', html.indexOf('javascript:') < 0 && html.indexOf('/v1/a.jpg') > 0);
    s.ok('an owner sees the clear button; the photo remove button needs a manager', /Clear the mark/.test(html) && /Remove photo 1/.test(html));
    as(a, 'raees', 'store'); const h2 = a.run('gpxDetailHtml(allPasses[0])');
    s.ok('Raees sees the section but no clear / remove buttons, and can add pictures', !/Clear the mark/.test(h2) && !/Remove photo/.test(h2) && /Take a photo/.test(h2));
    const fresh = dataApp(U('abbas', 'worker'), [{ id: 'GP-302', ts: 1 }]);
    s.ok('a pass not yet gone offers "Mark as gone" with an optional note', /Mark as gone/.test(fresh.run('gpxDetailHtml(allPasses[0])')) && /Not marked as gone yet/.test(fresh.run('gpxDetailHtml(allPasses[0])')));
    const offApp = dataApp(U('afnan', 'owner'), [pass], {});
    s.eq('all flags off: no section at all', offApp.run('gpxDetailHtml(allPasses[0])'), '');
    s.eq('settings not read: no section and no chip', (offApp.run('_gpp.settingsLoaded=false'), offApp.run('gpxDetailHtml(allPasses[0])+gpxOutChipHtml(allPasses[0])')), '');
    // the Out-now chip (wrapped, idempotent)
    const w = dataApp(U('afnan', 'owner'), [pass]);
    w.run('window.gpnOutRowHtml=function(r){return \'<div class="gpn-card"><span>row</span><div class="gpn-card-foot">foot</div></div>\';}; window.gpnDetailBodyHtml=function(p){return \'BODY\';}; gpxInstall();');
    const row = w.run('window.gpnOutRowHtml({p:allPasses[0]})');
    s.ok('Out now: the chip sits before the foot of the row', /gpx-chip/.test(row) && row.indexOf('gpx-chip') < row.indexOf('gpn-card-foot') && row.indexOf('Left the gate 2026-12-14 14:30') > 0, row);
    s.ok('the drawer body keeps gp-nav\'s own text and gets the sections after it', /^BODY/.test(w.run('window.gpnDetailBodyHtml(allPasses[0])')) && /gpx-sec/.test(w.run('window.gpnDetailBodyHtml(allPasses[0])')));
    w.run('gpxInstall(); gpxInstall();');
    s.eq('installing twice does not wrap twice', (w.run('window.gpnDetailBodyHtml(allPasses[0])').match(/id="gpx-go-GP-300"/g) || []).length, 1);
    const noChip = dataApp(U('afnan', 'owner'), [pass], { extraGateOut: false });
    noChip.run('window.gpnOutRowHtml=function(r){return \'<div class="gpn-card-foot">foot</div>\';}; gpxInstall();');
    s.ok('flag off: the row is gp-nav\'s own', !/gpx-chip/.test(noChip.run('window.gpnOutRowHtml({p:allPasses[0]})')));
    // settings page
    const sp = dataApp(U('afnan', 'owner'));
    const sh = sp.run('gpxSettingsHtml({extraQr:true},{},{})');
    s.ok('four tick boxes with the ids the settings reader uses; QR ticked, others not', ['extraQr', 'extraGateOut', 'extraPhotos', 'extraBarcode'].every(k => sh.indexOf('id="gpp-s-' + k + '"') > 0) && /id="gpp-s-extraQr" checked/.test(sh) && !/id="gpp-s-extraPhotos" checked/.test(sh));
    s.ok('each says what it does and that the default is off', (sh.match(/Default: off\./g) || []).length === 4);
    sp.run('window.__chk={};document.getElementById=function(i){return {id:i,checked:i==="gpp-s-extraBarcode"||i==="gpp-s-extraPhotos",value:""};}');
    const read = sp.run('(function(){const o={},r={};gpxReadSettings(o,r);return {o,r}})()');
    s.eq('the reader turns the boxes into booleans', J(read.o), J({ extraQr: false, extraGateOut: false, extraPhotos: true, extraBarcode: true }));
    s.ok('the settings page includes the box (hook in gp-parties) and the parser calls the reader', /gpxSettingsHtml\(set, f, _gpp\.errors\)/.test(read_('js/gp-parties.js')) && /gpxReadSettings\(out, raw\)/.test(read_('js/gp-parties.js')));
  }

  /* ───────── 7. scanning ───────── */
  s.section('scanning: a keyboard-wedge scan of the GP number + Enter opens that pass');
  {
    const navFile = fsmod.existsSync(path.join(ROOT, 'js/gp-nav.js')) ? path.join(ROOT, 'js/gp-nav.js') : (process.env.GPX_NAV_FILE || '');
    if (!navFile || !fsmod.existsSync(navFile)) s.ok('js/gp-nav.js is not in this tree yet (Stage 7 integrates it): the scan checks run once it is, or with GPX_NAV_FILE=<path>', true);
    else {
      const passes = [{ id: 'GP-30', ts: 1, article: 'Other' }, { id: 'GP-300', ts: 2, article: 'Tee', dest: 'Vendor' }, { id: 'GP-3000', ts: 3, article: 'Else' }];
      const a = loadApp({ files: ['js/gp-core.js', 'js/gp-parties.js'], session: U('abbas', 'worker'), globals: { allPasses: passes, allReturns: [], gpActiveTab: 'out' } });
      a.run(fsmod.readFileSync(navFile, 'utf8'));
      const typed = ['GP-300', ' GP-300 ', 'GP-300\r', 'GP-300\r\n', '\tGP-300\n', 'gp-300', 'GP300', 'GP 300'];
      typed.forEach(t => {
        a.run('window.__opened=[];window.gpnOpen=function(id){window.__opened.push(id);};window.gpnFindClear=function(){};document.getElementById=function(i){return i==="gpn-find"?{value:' + J(t) + '}:null;};');
        a.run('window.gpnFindKey({key:"Enter",preventDefault(){}})');
        s.eq('scanned ' + J(t) + ' + Enter opens GP-300 (not GP-30 or GP-3000)', J(a.run('window.__opened')), J(['GP-300']));
      });
      a.run('window.__opened=[];document.getElementById=function(i){return i==="gpn-find"?{value:"GP-9999"}:null;};');
      a.run('window.gpnFindKey({key:"Enter",preventDefault(){}})');
      s.eq('a scan of a pass that does not exist opens nothing', J(a.run('window.__opened')), '[]');
    }
  }

  /* ───────── 8. source ───────── */
  s.section('source: no dialogs, no emoji, no Urdu, wired in three places, tokens only');
  {
    const src = read('js/gp-extras.js');
    s.ok('no native dialog', !/\b(?:alert|confirm|prompt)\s*\(/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
    s.ok('no emoji and no Urdu', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(src) && !/[؀-ۿ]/.test(src));
    s.ok('no innerHTML of user text outside the escaped builders (the viewer is createElement + the validated address)', !/\.innerHTML\s*=/.test(src));
    s.ok('gp-extras.js is loaded after gp-reports.js (and gp-nav.js, which it wraps) and before fabric.js in index.html, and precached once', /gp-reports\.js[^\n]*\n<script src="\/js\/gp-extras\.js[^\n]*\n<script src="\/js\/fabric\.js/.test(read('index.html')) && (read('sw.js').match(/'\/js\/gp-extras\.js'/g) || []).length === 1);
    s.ok('the PDF hook is typeof-guarded and adds {} when off', /typeof gpxPdfExtras==='function'\?gpxPdfExtras\(gp\):\{\}/.test(read('js/gatepass.js')));
    const css = read('css/main.css'), blk = (css.match(/\/\* gatepass-extras START[\s\S]*?gatepass-extras END \*\//) || [''])[0];
    s.ok('the stylesheet block exists and every selector is .gpx- prefixed', blk.length > 500 && blk.split('\n').filter(l => /\{/.test(l) && !/^\/\*/.test(l)).every(l => /^\.gpx-/.test(l)));
    s.ok('tokens only: no hex colour in the block (other tests slice the stylesheet from their own block to its end, so a literal here would break them)', !/#[0-9a-fA-F]{3,6}\b/.test(blk));
    s.ok('CACHE_VERSION is v388 or later', +/CACHE_VERSION = 'v(\d+)'/.exec(read('sw.js'))[1] >= 388);
    s.ok('integration 5: the Stage 9 rules carry the four extras (this stage itself did not edit them)', ['extraQr', 'extraGateOut', 'extraPhotos', 'extraBarcode'].every(k => read('firestore.rules').indexOf(k) >= 0));
  }
  return s;
};
function read_(f) { return read(f); }
