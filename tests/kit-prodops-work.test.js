/* Production Ops WORKING parts of the new kit (ui-kit/src/logic/prodops-work.js): Queue plan, marks, instructions, masters. Plain node.
   Drives the REAL js/ph-core.js, ph-data.js, ph-write.js, ph-i18n.js, ph-mod-queue.js, ph-mod-marks.js, ph-mod-instructions.js and ph-mod-admin.js (no DOM
   needed: the pure functions and the save functions are run, the writers are replaced by recorders) and compares the plain logic with them on the same input:
   filters, the plan input and its refusals (as i18n descriptors, so the Urdu-first pairs stay the old ones), who may move a cut job, the history detail,
   the mark / instruction cleaning, the master name check, and the CALL each save makes (the arguments phqSavePlan / phmkSave / phmkAddComment pass to
   phSaveCutJob / phMarksSave / phMarkComment; the master writers' first refusal, with the connection cut so a pass shows as "offline").
   Not proved here: how it looks; the instructions editor's button wiring (a source scan holds it); the writers' transactions (tests/ph-*.test.js).
   Every Urdu string the logic can hand out is checked to exist in js/ph-i18n.js with both languages. */
'use strict';
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const harness = require('./harness');
const { suite } = harness;
const ROOT = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const J = JSON.stringify;
const eq = (a, b) => J(a) === J(b);
const FILES = ['js/ph-core.js', 'js/ph-data.js', 'js/ph-write.js', 'js/ph-i18n.js', 'js/ph-mod-queue.js', 'js/ph-mod-marks.js', 'js/ph-mod-instructions.js', 'js/ph-mod-admin.js'];
const USERS = ['afnan', 'ammar', 'mustafa', 'uzaib', 'haris', 'faizan', 'claude', ''];
const norm = e => (e && typeof e === 'object' && e.__phi18n ? (e.params ? { key: e.key, params: JSON.parse(J(e.params)) } : { key: e.key }) : e);   // an old i18n descriptor -> {key, params}
const deep = x => (x && typeof x === 'object' && x.__phi18n ? norm(x) : (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, deep(v)])) : x));
const textOf = (ctx, e) => (e && e.key ? ctx.phI18nStr(ctx.phI18nD(e.key, e.params)) : e);

module.exports = async function () {
  const W = await import(pathToFileURL(path.join(ROOT, 'ui-kit/src/logic/prodops-work.js')).href);
  const s = suite('kit-prodops-work');
  const app = harness.loadApp({ files: FILES, session: { uid: 'u1', u: 'afnan', name: 'Afnan', role: 'owner' }, globals: { console: { log() {}, warn() {}, error() {}, info() {} }, navigator: { onLine: false } } });
  const ctx = app.ctx, R = c => app.run(c);
  const who = u => R('session=' + J({ uid: 'u-' + u, u, name: u, role: 'x' }));
  const O = (expr) => JSON.parse(J(R(expr)));

  s.section('1 Urdu-first: every message the logic can hand out is an old i18n key with an English and an Urdu string');
  { const miss = W.I18N_KEYS.filter(k => { const e = R('PH_I18N_STR[' + J(k) + ']'); return !e || !e.en || !e.ur });
    s.ok('all ' + W.I18N_KEYS.length + ' keys exist in js/ph-i18n.js with en and ur', miss.length === 0, miss.join());
    const src = read('ui-kit/src/logic/prodops-work.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const used = [...src.matchAll(/d\('([a-z_.]+)'/g)].map(m => m[1]);
    s.ok('every key the logic builds is in I18N_KEYS (none forgotten, none copied as a string)', used.every(k => W.I18N_KEYS.indexOf(k) > -1) && used.length >= 10, used.length + ' uses');
    s.ok('the Urdu of the plan refusals is the old pair (queue.bad_day)', /[\u0600-\u06FF]/.test(R('phI18nT("queue.bad_day",null,"ur")')) && textOf(ctx, { key: 'queue.bad_day' }) === R('phI18nStr(phI18nD("queue.bad_day"))')); }

  s.section('2 helpers: day, name, master key equal phIsDay / phNorm / phMasterKey');
  { let bad = [];
    ['2026-12-28', '2026-02-30', '2026-13-01', '28-12-2026', '', null, 5, '2026-12-28 ', '1899-01-01', '2024-02-29', '2025-02-29'].forEach(v => { if (R('phIsDay(' + J(v) + ')') !== W.isDay(v)) bad.push('day ' + v) });
    ['  Alam  ', 'ALAM  khan', 'a'.repeat(60), '', null, '  x\ty ', 'Hassan\u00a0Ali'].forEach(v => { if (R('phNorm(' + J(v) + ')') !== W.normName(v) || R('phMasterKey(' + J(v) + ')') !== W.masterKey(v)) bad.push('name ' + v) });
    s.ok('11 days and 7 names agree', bad.length === 0, bad.join()); }

  s.section('3 Queue: filters, plan input, who may move a cut job, history detail');
  const mk = (id, o) => Object.assign({ id, po: id, code: 'G' + id.slice(-3), name: 'Article ' + id, season: { key: null }, plan: { masterName: '' }, delayed: false, delay: { delayed: false } }, o || {});
  const tiles = [mk('PO-401', { season: { key: '2026-W' }, plan: { masterName: 'Alam' } }), mk('PO-402', { season: { key: '2026-S' }, plan: { masterName: ' alam ' }, delayed: true }), mk('PO-403', { plan: { masterName: 'Hassan' }, delay: { delayed: true } }),
    mk('PO-404', { name: 'Black Copper Hoodie' }), mk('PO-405', { season: { key: '2026-W' }, name: 'Cargo' })];
  { let bad = [];
    const fs_ = [{}, { season: '2026-W' }, { season: 'none' }, { master: 'alam' }, { master: '__none' }, { master: 'hassan' }, { q: 'hoodie' }, { q: ' PO-40 ' }, { q: 'zzz' }, { delayed: true }, { season: '2026-W', master: 'alam', q: 'po' }, null];
    fs_.forEach(f => { const a = O('phqFilterTiles(' + J(tiles) + ',' + J(f) + ')').map(t => t.id), b = W.filterTiles(tiles, f).map(t => t.id); if (!eq(a, b)) bad.push(J(f)) });
    s.ok('12 filter combinations (season, master, none, text, delayed) give the same tiles', bad.length === 0, bad.join()); }
  { let bad = [];
    const jobs = [null, { plannedCutDate: '2026-12-30', masterId: 'CM-001', rev: 2 }, { masterId: 'CM-002' }, {}];
    const masters = [{ fbKey: 'CM-001', name: 'Alam' }, { fbKey: 'CM-002', name: 'Hassan' }];
    const forms = [{ day: '', master: '__keep' }, { day: '2026-12-30', master: '__keep' }, { day: '2026-12-31', master: '__keep' }, { day: 'bad', master: '__keep' }, { day: '', master: '' }, { day: '2026-12-30', master: 'CM-001' }, { day: '2026-12-30', master: 'CM-002' }, { day: '', master: 'CM-999' }, { day: ' 2027-01-02 ', master: 'CM-002' }];
    jobs.forEach(j => forms.forEach(f => { const ff = Object.assign({ masters }, f); const a = deep(R('phqPlanInput(' + J(j) + ',' + J(ff) + ')')), b = W.planInput(j, ff); if (!eq(a, b)) bad.push(J(j) + J(f) + ' ' + J(a) + ' vs ' + J(b)) }));
    s.ok('plan input: 4 jobs x 9 forms give the same changed keys or the same refusal key (bad day, master not in the registry)', bad.length === 0, bad.slice(0, 2).join(' || ')); }
  { let bad = [];
    ['open', 'complete', 'overridden', 'done', 'weird'].forEach(a => ['open', 'complete', 'overridden', 'done', 'weird'].forEach(b => USERS.forEach(u => { who(u); if (R('phJobMoveProblem(' + J(a) + ',' + J(b) + ',' + J(u) + ')') !== W.jobMoveProblem(a, b, u)) bad.push(a + '>' + b + ' ' + u) })));
    s.ok('who may make each of 25 cut-job steps, for 8 people, equals phJobMoveProblem', bad.length === 0, bad.slice(0, 3).join()); }
  { let bad = [];
    ['open', 'complete', 'overridden', 'done', ''].forEach(st => USERS.forEach(u => { const j = st ? { status: st } : null; const a = R('phqPlanProblem(' + J(j) + ',' + J(u) + ')'), b = W.planProblem(j, u); if (!eq(norm(a), b)) bad.push(st + ' ' + u + J(a) + J(b)) }));
    s.ok('the re-plan gate (an overridden plan says its own Urdu-first sentence) equals phqPlanProblem', bad.length === 0, bad.slice(0, 2).join(' || ')); }
  { let bad = [];
    const prevs = [null, {}, { plannedCutDate: '2026-12-30' }, { masterId: 'CM-001', masterName: 'Alam' }, { plannedCutDate: '2026-12-30', masterId: 'CM-001', masterName: 'Alam' }];
    const ins = [{}, { plannedCutDate: '2026-12-31' }, { plannedCutDate: null }, { masterId: 'CM-002', masterName: 'Hassan' }, { plannedCutDate: '2027-01-01', masterId: null, masterName: '' }, { masterName: 'x'.repeat(120) }];
    prevs.forEach(p => ins.forEach(i => { if (!eq(O('phCutJobChangeData(' + J(p) + ',' + J(i) + ')'), W.planChangeData(p, i))) bad.push(J(p) + J(i)) }));
    s.ok('the structured history detail of a plan equals phCutJobChangeData (5 x 6 cases)', bad.length === 0, bad.slice(0, 2).join(' || ')); }
  { let bad = [];
    R('globalThis.__calls=[]'); ctx.phSaveCutJob = function () { ctx.__calls.push(Array.from(arguments)); return Promise.resolve({ ok: true }) };
    const job = { status: 'open', plannedCutDate: '2026-12-30', masterId: 'CM-001', masterName: 'Alam', rev: 3 };
    const liveJobs = [null, { fbKey: 'PO-401', status: 'open', plannedCutDate: '2026-12-29', rev: 4 }, { fbKey: 'PO-401', status: 'overridden', rev: 5 }];
    for (const u of ['afnan', 'mustafa', 'uzaib', 'haris']) for (const live of liveJobs) for (const [poId, input] of [['PO-401', { plannedCutDate: '2026-12-31' }], ['PO-401', { masterId: 'CM-002', masterName: 'Hassan' }], ['PO-401', {}], ['XX-1', { plannedCutDate: '2026-12-31' }]]) {
      who(u); ctx.phGet = () => (live ? { ok: true, rows: [live] } : { ok: false }); ctx.__calls.length = 0;
      const old = await R('phqSavePlan(' + J(poId) + ',' + J(input) + ',' + J(job) + ')');
      const call = ctx.__calls.length ? JSON.parse(J(ctx.__calls[0])) : null;
      const mine = W.planCall(poId, input, job, live, u);
      const okSame = mine.ok ? (call && eq(call, mine.args) && old.ok === true) : (!call && old.ok === false && old.code === mine.code && eq(norm(old.error), mine.error));
      if (!okSame) bad.push(u + ' ' + poId + J(input) + ' live=' + J(live) + ' old=' + J(old) + J(call) + ' mine=' + J(mine));
    }
    s.ok('the plan save: 4 people x 3 live copies x 4 inputs give the same phSaveCutJob arguments (input, history data, expected revision) or the same refusal', bad.length === 0, bad.slice(0, 2).join(' || ')); }

  s.section('4 Marks: cleaning, diff, notes, the form and the save / comment calls equal js/ph-core.js, ph-mod-marks.js');
  { let bad = [];
    const inputs = [{}, null, 'x', { priority: 'urgent' }, { priority: 'high', highlight: 'red', label: ' Rush ' }, { priority: 'normal' }, { priority: 'bogus' }, { hold: { reason: 'wait for trims' } }, { hold: { reason: '' } }, { hold: { on: false } }, { hold: 'text' }, { hold: false }, { hold: { reason: 'r'.repeat(201) } },
      { highlight: 'pink' }, { highlight: 'teal' }, { label: 'x'.repeat(61) }, { label: '   ' }, { priority: 'urgent', hold: { reason: 'a' }, highlight: 'amber', label: 'L' }];
    inputs.forEach(i => { const a = O('phMarksClean(' + J(i) + ')'), b = W.marksClean(i); if (!eq(a, b)) bad.push(J(i)); if (R('phMarksEmpty(' + J(a.value) + ')') !== W.marksEmpty(b.value)) bad.push('empty ' + J(i)) });
    s.ok('18 inputs: same cleaned marks and same refusal sentences, same emptiness', bad.length === 0, bad.slice(0, 3).join(' | '));
    bad = [];
    const ms = [{}, { priority: 'urgent' }, { priority: 'high', label: 'a' }, { hold: { reason: 'x' } }, { hold: { reason: 'y' }, highlight: 'red' }, null];
    ms.forEach(a => ms.forEach(b => { if (!eq(O('phMarksDiff(' + J(a) + ',' + J(b) + ')'), W.marksDiff(a, b))) bad.push(J(a) + J(b)) }));
    ['', '  ', 'ok', 'c'.repeat(500), 'c'.repeat(501), null, 5].forEach(t => { if (!eq(O('phMarkNoteClean(' + J(t) + ')'), W.noteClean(t))) bad.push('note ' + t) });
    s.ok('the diff of 36 pairs and 7 comment texts agree', bad.length === 0, bad.slice(0, 3).join(' | ')); }
  { let bad = [];
    const rows = [null, { marks: {} }, { marks: { priority: 'urgent', hold: { reason: 'w' }, highlight: 'red', label: 'L' }, rev: 2 }];
    rows.forEach(r => { ctx.phMarkOf = () => r; const a = O('_phmkSeed("PO-401")'), b = W.marksSeed('PO-401', r); if (!eq(a, b)) bad.push('seed ' + J(r)); if (!eq(O('_phmkInput(' + J(b) + ')'), W.marksInput(b))) bad.push('input ' + J(r)) });
    s.ok('the form seeded from a PO\'s marks, and what it sends, equal _phmkSeed / _phmkInput', bad.length === 0, bad.join()); }
  { let bad = [];
    R('globalThis.__calls=[]');
    ctx.phMarksSave = function () { ctx.__calls.push(Array.from(arguments)); return Promise.resolve(ctx.__saveRes) };
    ctx.phMarkComment = function () { ctx.__calls.push(Array.from(arguments)); return Promise.resolve(ctx.__saveRes) };
    ctx.phMarkNotesOf = () => Promise.resolve({ ok: true, rows: [] });
    const drafts = [{ po: 'PO-401', priority: 'urgent', holdOn: false, holdReason: '', highlight: '', label: '', note: 'hello' }, { po: 'PO-401', priority: 'normal', holdOn: true, holdReason: 'wait', highlight: 'red', label: ' L ', note: '' }, { po: 'PO-401', priority: 'normal', holdOn: false, holdReason: '', highlight: '', label: '', note: '   ' }];
    for (const u of ['afnan', 'mustafa', 'uzaib', 'haris']) for (const readable of [true, false]) for (const row of [null, { rev: 4 }]) for (const dr of drafts) for (const res of [{ ok: true }, { ok: false, error: 'stale' }]) {
      who(u); ctx.__saveRes = res;
      ctx.phMarksState = () => ({ ok: readable }); ctx.phMarkOf = () => row;
      R('_phmkDraft=' + J(dr) + ';_phmkBusy=false;_phmkMsg=null;'); ctx.__calls.length = 0;
      const old = await R('phmkSave(null)'); const call = ctx.__calls.length ? JSON.parse(J(ctx.__calls[0])) : null; const msg = R('_phmkMsg&&_phmkMsg.text');
      const mine = W.marksCall(dr, row, readable, u);
      const good = mine.ok ? (call && eq(call, mine.args) && msg === textOf(ctx, W.marksResult(res, mine.emptyAfter))) : (!call && old.ok === false && old.code === mine.code && old.error === textOf(ctx, mine.error));
      if (!good) bad.push(u + readable + J(row) + J(dr).slice(0, 60) + ' old=' + J(old) + J(call) + ' mine=' + J(mine));
      R('_phmkDraft=' + J(dr) + ';_phmkBusy=false;'); ctx.__calls.length = 0;
      const old2 = await R('phmkAddComment(null)'); const c2 = ctx.__calls.length ? JSON.parse(J(ctx.__calls[0])) : null;
      const m2 = W.commentCall(dr, readable, u);
      if (m2.ok ? !(c2 && eq(c2, m2.args)) : (c2 || old2.code !== m2.code || old2.error !== textOf(ctx, m2.error))) bad.push('comment ' + u + readable + J(dr).slice(0, 40) + J(old2) + J(m2));
    }
    s.ok('the marks save and the comment: 4 people x 2 read states x 2 rows x 3 drafts x 2 answers give the same writer call, the same result line (Urdu-first key) or the same refusal', bad.length === 0, bad.slice(0, 2).join(' || ')); }

  s.section('5 Instructions: cleaning, the form, the article picker, the Save button');
  { let bad = [];
    const inputs = [{}, null, { placements: [{ en: 'Left chest', ur: '', side: 'front' }, { en: '', ur: '' }, 'x', null, [1]], pantones: [{ code: '485c' }, { code: '19-1664 TCX', hex: '#abcdef', name: 'Red' }, { code: '', hex: '#fff' }, { code: '10', hex: '#FFFFF' }, { code: '7 TPX', system: 'TCX' }, { code: '12-1234', system: 'C' }], embroidery: [{ code: 'E1', candle: 'c' }, { code: '', note: '' }], notes: { en: ' n ', ur: 'u' } },
      { placements: Array.from({ length: 13 }, (_, i) => ({ en: 'p' + i })) }, { pantones: Array.from({ length: 17 }, (_, i) => ({ code: String(100 + i) })) }, { embroidery: Array.from({ length: 17 }, (_, i) => ({ code: 'E' + i })) }, { notes: { en: 'x'.repeat(1200) } }, { placements: 'no', pantones: 5 }];
    inputs.forEach(i => { const a = O('phInstructionsClean(' + J(i) + ')'), b = W.instructionsClean(i); if (!eq(a, b)) bad.push(J(i).slice(0, 80)); if (R('phInstructionsEmpty(' + J(a.value) + ')') !== W.instructionsEmpty(b.value)) bad.push('empty ' + J(i).slice(0, 50)) });
    ['485 C', '485c', '19-1664 TCX', '19-1664', 'TPX', '', ' 7  tpx ', 'abc'].forEach(c => ['C', 'TCX', undefined].forEach(sy => { if (!eq(O('phPantoneParse(' + J(c) + ',' + J(sy) + ')'), W.pantoneParse(c, sy))) bad.push('pan ' + c + sy) }));
    s.ok('9 inputs (over the caps, bad hex, junk rows) and 24 Pantone codes: same cleaned sets, same problems', bad.length === 0, bad.slice(0, 3).join(' | '));
    bad = [];
    [null, { code: 'GBH1', rev: 3, placements: [{ en: 'a' }], pantones: [{ code: '485 C' }], embroidery: [{ code: 'E' }], notes: { en: 'n', ur: 'u' } }].forEach(row => { const a = O('_phiFormFrom("GBH1",' + J(row) + ')'), b = W.instructionsForm('GBH1', row); if (!eq(a, b)) bad.push('form ' + J(row)); if (!eq(O('_phiInputOf(' + J(b) + ')'), W.instructionsInput(b))) bad.push('input') });
    const cat = [{ code: 'GBH1', name: 'Hoodie' }, { code: 'GCP2', name: 'Cargo pant' }, null, { code: 'GLS3' }];
    ['', 'g', 'HOOD', 'cargo', 'zz', '  gb ', null].forEach(q => { if (!eq(O('phiArticleMatches(' + J(q) + ',' + J(cat) + ')'), W.articleMatches(q, cat))) bad.push('pick ' + q) });
    s.ok('the editor form, what it sends and the article search equal _phiFormFrom / _phiInputOf / phiArticleMatches', bad.length === 0, bad.join()); }
  { const f = { code: 'GBH1', existing: true, rev: 2, reason: '' };
    s.ok('Save with no reason on an existing set is refused with the button\'s words; a bad hex is refused with the cleaning problems; ok gives phInstructionsSave(code, input, {expectedRev})',
      W.instructionsCall(f, {}, 'afnan').error === 'A reason is required for a new revision.' &&
      W.instructionsCall({ ...f, reason: 'r' }, { pantones: [{ code: '5', hex: '#12' }] }, 'afnan').error === ctx.phInstructionsClean({ pantones: [{ code: '5', hex: '#12' }] }).problems.join(' ') &&
      eq(W.instructionsCall({ ...f, reason: 'r' }, { notes: { en: 'a' } }, 'afnan'), { ok: true, fn: 'phInstructionsSave', args: ['GBH1', { notes: { en: 'a' } }, { expectedRev: 2 }] }) &&
      eq(W.instructionsCall({ ...f, existing: false, rev: 0 }, { notes: { en: 'a' } }, 'mustafa').args[2], { expectedRev: null }) && W.instructionsCall({ ...f, reason: 'r' }, {}, 'uzaib').code === 'forbidden');
    s.ok('the editor really calls phInstructionsSave(f.code, input, {expectedRev: f.existing ? f.rev : null}) after the reason and problem checks (source scan)', /if\(f\.existing&&!String\(f\.reason\|\|''\)\.trim\(\)\)/.test(read('js/ph-mod-instructions.js')) && /phInstructionsSave\(f\.code,input,\{expectedRev:f\.existing\?f\.rev:null\}\)/.test(read('js/ph-mod-instructions.js'))); }

  s.section('6 Masters: the name check, the new document, the first refusal of each writer');
  const list = [{ fbKey: 'CM-001', name: 'Alam', nameKey: 'alam', active: true, aliases: ['old alam'] }, { fbKey: 'CM-002', name: 'Hassan Ali', active: false }, { fbKey: 'CM-003', name: 'Zia' }];
  { let bad = [];
    ctx.phMasterList = () => list.map(x => ({ ...x }));
    ['Alam', ' alam ', 'ALAM', 'old alam', 'Hassan  ali', 'New one', '', '  ', null, 'a'.repeat(50)].forEach(n => [null, 'CM-001', 'CM-002'].forEach(ex => { if (!eq(O('_phMasterNameCheck(' + J(n) + ',' + J(ex) + ')'), W.masterNameCheck(n, list, ex))) bad.push(n + ex) }));
    ctx.phMasterList = () => null;
    if (!eq(O('_phMasterNameCheck("X",null)'), W.masterNameCheck('X', null, null))) bad.push('unread');
    s.ok('10 names x 3 "except" ids, plus an unread list, equal _phMasterNameCheck (exists, retired, alias, unread, empty)', bad.length === 0, bad.slice(0, 3).join()); }
  { const a = O('phBuildMaster(" New  Master ","CM-009",{u:"afnan",name:"Afnan",now:1700000000000},{kind:"outsource",notes:"n"})'), b = W.buildMaster(' New  Master ', 'CM-009', { u: 'afnan', name: 'Afnan', now: 1700000000000 }, { kind: 'outsource', notes: 'n' });
    const a2 = O('phBuildMaster("X","CM-010",{u:"afnan",now:5},{kind:"zzz"})'), b2 = W.buildMaster('X', 'CM-010', { u: 'afnan', now: 5 }, { kind: 'zzz' });
    s.ok('the new cutting_masters document equals phBuildMaster (kind falls back to unset)', eq(a, b) && eq(a2, b2) && b2.data.kind === 'unset'); }
  { let bad = [];
    ctx.phMasterList = () => list.map(x => ({ ...x }));
    const norm2 = r => r.ok ? 'pass' : r.error;   // with the connection cut (navigator.onLine false) a call that passed validation answers "offline"
    const verdict = r => (r.code === 'offline' ? 'pass' : r.error);
    const cases = [];
    for (const u of ['afnan', 'mustafa', 'uzaib', 'haris']) {
      ['New master', 'Alam', '', 'Hassan ali'].forEach(n => cases.push([u, 'add', n]));
      ['New', 'Alam', 'Zia', ''].forEach(n => cases.push([u, 'rename', n]));
      [[true, ''], [false, 'left'], [false, ''], ['x', 'r']].forEach(([a, r]) => cases.push([u, 'active', a, r]));
      ['inhouse', 'outsource', 'unset', 'junk'].forEach(k => cases.push([u, 'kind', k]));
    }
    for (const c of cases) {
      who(c[0]);
      let old, mine;
      if (c[1] === 'add') { old = await R('phMasterAdd(' + J(c[2]) + ',{kind:"unset"})'); mine = W.masterAddCall(c[2], 'unset', list, c[0]) }
      else if (c[1] === 'rename') { old = await R('phMasterRename("CM-003",' + J(c[2]) + ')'); mine = W.masterRenameCall('CM-003', c[2], list, c[0]) }
      else if (c[1] === 'active') { old = await R('phMasterSetActive("CM-003",' + J(c[2]) + ',' + J(c[3]) + ')'); mine = W.masterActiveCall('CM-003', c[2], c[3], c[0]) }
      else { old = await R('phMasterSetKind("CM-003",' + J(c[2]) + ')'); mine = W.masterKindCall('CM-003', c[2], c[0]) }
      // the Add button checks an empty name itself before the writer: its text is the same as the name check's
      let o = verdict(old); const m = mine.ok ? 'pass' : mine.error;
      if (c[1] === 'add' && !W.normName(c[2])) o = 'A master needs a name.';   // the Add button says this itself before it calls the writer (source scan below)
      if (o !== m) bad.push(J(c) + ' old=' + o + ' mine=' + m);
      if (mine.ok && c[1] === 'add' && !eq(mine.args, [W.normName(c[2]), { kind: 'unset' }])) bad.push('args ' + J(c));
    }
    s.ok(cases.length + ' attempts (4 people x add / rename / retire / kind with good and bad input): the same first refusal as the real writer, or both pass validation', bad.length === 0, bad.slice(0, 3).join(' || ')); }

  s.ok('the Add button checks an empty name itself, with this text, before calling phMasterAdd(name, {kind}) (source scan)', /if\(!name\)\{_phaFlash=\{tab:'masters',kind:'bad',text:'A master needs a name\.'\}/.test(read('js/ph-mod-admin.js')) && /phMasterAdd\(name,\{kind:_phaM\.newKind\}\)/.test(read('js/ph-mod-admin.js')));

  s.section('7 purity');
  { const src = read('ui-kit/src/logic/prodops-work.js').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    s.ok('no import, window, document, fetch, firebase or Date.now in prodops-work.js', !/\bimport\b|(?<![.\w])window\b|\bdocument\b|\bfetch\b|firebase|Date\.now/.test(src)); }
  return s;
};
