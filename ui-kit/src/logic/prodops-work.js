// Production Ops WORKING parts (Queue plan, marks, instructions, masters) of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-prodops-work.test.js imports this under node and compares it with today's js/ph-mod-queue.js, ph-mod-marks.js, ph-mod-instructions.js,
// ph-mod-admin.js, ph-write.js and ph-core.js on the same data). The read-only tabs are ui-kit/src/logic/prodops.js.
// Each write is DESCRIBED as a call to the existing writer (phSaveCutJob, phMarksSave, phMarkComment, phInstructionsSave, phMasterAdd / Rename /
// SetActive / SetKind) with exactly the arguments today's button passes; the writer checks everything again and stays the authority.
// URDU-FIRST: a message that today is an i18n string (js/ph-i18n.js) is returned as a DESCRIPTOR {key, params}: the host shows it through
// window.phI18nStr / phI18nT, so the Urdu pairs are the old ones, never copied here. Plain English refusals of the writers are returned as they are.

// ── who ──
const MANAGERS = ['afnan', 'ammar', 'mustafa']
const FLOOR = ['uzaib']
const OWNERS = ['afnan', 'ammar']
const who = u => (typeof u === 'string' ? u : '')
export const canManage = u => MANAGERS.indexOf(who(u)) > -1
export const canSee = u => MANAGERS.concat(FLOOR).indexOf(who(u)) > -1
export const isOwner = u => OWNERS.indexOf(who(u)) > -1
export const canPlan = canManage
export const canMark = canManage

/** The i18n keys this file hands out as descriptors: tests/kit-prodops-work.test.js checks each has an English and an Urdu string in js/ph-i18n.js. */
export const I18N_KEYS = [
  'queue.bad_day', 'queue.master_not_in_registry', 'queue.planning_managers', 'queue.plan_overridden', 'queue.writers_missing', 'queue.not_po_id',
  'marks.not_managers', 'marks.unread_cannot_edit', 'marks.saved', 'marks.cleared', 'marks.fail', 'marks.comment_added',
]
const d = (key, params) => (params ? { key, params } : { key })

// ── shared helpers (js/ph-core.js) ──
const MASTER_NAME_MAX = 40
const str = x => (x == null ? '' : (typeof x === 'symbol' ? '' : String(x)))
/** phNorm: spaces collapsed, trimmed, at most 40 characters. */
export const normName = s => str(s).replace(/\s+/g, ' ').trim().slice(0, MASTER_NAME_MAX).trim()
/** phMasterKey: case- and space-insensitive key of a master's name. */
export const masterKey = name => normName(name).toLowerCase()
/** phIsDay: a real calendar day YYYY-MM-DD. */
export function isDay(s) {
  if (typeof s !== 'string') return false
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if (!m) return false
  const y = +m[1], mo = +m[2], da = +m[3]
  if (y < 1900 || y > 9999 || mo < 1 || mo > 12 || da < 1) return false
  const t = new Date(Date.UTC(y, mo - 1, da))
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === da
}
export const PO_ID_RE = /^PO-[0-9]{3,}$/

// ═══ Queue (js/ph-mod-queue.js) ═══
/** phqFilterTiles. f = {season:'' | 'none' | key, master:'' | '__none' | masterKey, q:'', delayed:false}. */
export function filterTiles(tiles, f) {
  const F = f || {}
  const q = str(F.q).trim().toLowerCase()
  return tiles.filter(t => {
    if (F.season) { if (F.season === 'none') { if (t.season.key !== null) return false } else if (t.season.key !== F.season) return false }
    if (F.master) {
      if (F.master === '__none') { if (t.plan.masterName) return false } else if (masterKey(t.plan.masterName) !== F.master) return false
    }
    if (q && (t.code + ' ' + t.name + ' ' + t.po + ' ' + t.id).toLowerCase().indexOf(q) < 0) return false
    if (F.delayed && !t.delayed && !t.delay.delayed) return false
    return true
  })
}
/** phqPlanInput: only the keys that CHANGED. form = {day, master:'' | '__keep' | 'CM-nnn', masters:[{fbKey,name}]}. -> {error:descriptor} | {input, changed}. */
export function planInput(job, form) {
  const out = {}
  const day = str(form.day).trim()
  const curDay = job && job.plannedCutDate ? job.plannedCutDate : ''
  if (day !== curDay) {
    if (day && !isDay(day)) return { error: d('queue.bad_day') }
    out.plannedCutDate = day || null
  }
  const curId = job && job.masterId ? job.masterId : ''
  const sel = str(form.master)
  if (sel !== '__keep' && sel !== curId) {
    if (sel === '') { out.masterId = null; out.masterName = '' }
    else {
      const m = (form.masters || []).filter(r => r.fbKey === sel)[0]
      if (!m) return { error: d('queue.master_not_in_registry') }
      out.masterId = sel; out.masterName = str(m.name)
    }
  }
  return { input: out, changed: Object.keys(out).length > 0 }
}
// PH_JOB_TRANSITIONS: [from, to, who may make the step]
const JOB_STEPS = [['open', 'open', 'floor'], ['open', 'complete', 'floor'], ['open', 'overridden', 'owner'], ['open', 'done', 'manager'],
  ['complete', 'open', 'manager'], ['complete', 'complete', 'manager'], ['complete', 'overridden', 'owner'], ['complete', 'done', 'manager'],
  ['overridden', 'open', 'owner'], ['overridden', 'complete', 'owner'], ['overridden', 'overridden', 'owner'], ['overridden', 'done', 'owner']]
export function jobMoveWho(from, to) { for (const t of JOB_STEPS) if (t[0] === from && t[1] === to) return t[2]; return null }
/** phJobMoveProblem: null when `u` may make the step, else the refusal sentence. */
export function jobMoveProblem(from, to, u) {
  const w = jobMoveWho(from, to)
  if (from === 'done') return 'The cut job is done and is not changed again.'
  if (!w) return 'A cut job cannot go from ' + from + ' to ' + to + '.'
  if (w === 'owner' && !isOwner(u)) return from === 'overridden' ? 'Only an owner can change a cut job that was overridden.' : 'Only an owner can mark a cut job overridden.'
  if (w === 'manager' && !canManage(u)) return to === 'done' ? 'Only a manager can close a cut job (mark it done).' : from === 'complete' && to === 'open' ? 'Only a manager can reopen a completed cut job.' : 'Only a manager can change a cut job after it is complete.'
  if (w === 'floor' && !canSee(u)) return 'Production Ops drafts are for the Production Ops team.'
  return null
}
/** phqPlanProblem: why a job cannot be re-planned by this person (a descriptor or a sentence), or null. */
export function planProblem(job, u) {
  if (!job || typeof job !== 'object' || !job.status) return null
  const st = str(job.status)
  const p = jobMoveProblem(st, st, u)
  return p ? (st === 'overridden' ? d('queue.plan_overridden') : p) : null
}
const FT_MAX = 80
const cut = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : '')
const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x)
/** phCutJobChangeData: the structured from / to for the history row (null = nothing moved). */
export function planChangeData(prev, input) {
  const p = isObj(prev) ? prev : {}, i = isObj(input) ? input : {}
  const ch = []
  if ('plannedCutDate' in i) { const f = cut(p.plannedCutDate || '', FT_MAX), t = cut(i.plannedCutDate || '', FT_MAX); if (f !== t) ch.push({ field: 'plannedCutDate', from: f, to: t }) }
  if ('masterId' in i || 'masterName' in i) {
    const lab = (id, name) => cut([id || '', name || ''].join(' ').trim(), FT_MAX)
    const f = lab(p.masterId, p.masterName)
    const t = lab('masterId' in i ? i.masterId : p.masterId, 'masterName' in i ? i.masterName : p.masterName)
    if (f !== t) ch.push({ field: 'master', from: f, to: t })
  }
  if (!ch.length) return null
  if (ch.length === 1) return { field: ch[0].field, from: ch[0].from, to: ch[0].to }
  return { field: ch.map(c => c.field).join('+'), changes: ch }
}
/** phqSavePlan: the call. job = the job the dialog opened on, liveJob = the freshest loaded copy (or null). */
export function planCall(poId, input, job, liveJob, u) {
  if (!canPlan(u)) return { ok: false, code: 'forbidden', error: d('queue.planning_managers') }
  if (!PO_ID_RE.test(poId)) return { ok: false, code: 'invalid', error: d('queue.not_po_id', { id: poId }) }
  const live = liveJob || job
  const why = planProblem(live, u)
  if (why) return { ok: false, code: 'forbidden', error: why }
  const opts = {}
  const cd = planChangeData(live, input)
  if (cd) opts.data = cd
  if (job && typeof job.rev === 'number') opts.expectedRev = job.rev
  return { ok: true, fn: 'phSaveCutJob', args: [poId, input, opts] }
}

// ═══ Marks (js/ph-core.js phMarksClean, js/ph-mod-marks.js, js/ph-write.js phMarksSave) ═══
export const MARK_PRIORITIES = ['urgent', 'high']
export const MARK_COLOURS = ['amber', 'red', 'green', 'blue', 'purple', 'teal']
export const MARK_KEYS = ['priority', 'hold', 'highlight', 'label']
export const MARK_LABEL_MAX = 60, MARK_HOLD_MAX = 200, MARK_NOTE_MAX = 500
const mkS = v => (typeof v === 'string' ? v.trim() : '')
/** phMarksClean -> {value:{only the set keys}, problems:[text]}; a problem is a refusal. */
export function marksClean(input) {
  const inp = isObj(input) ? input : {}
  const out = {}, problems = []
  const pr = inp.priority
  if (pr !== undefined && pr !== null && pr !== '' && pr !== 'normal') {
    if (MARK_PRIORITIES.indexOf(pr) < 0) problems.push('Priority must be urgent, high or normal.'); else out.priority = pr
  }
  const h = inp.hold
  if (h !== undefined && h !== null && h !== false) {
    const r = mkS(h && typeof h === 'object' ? h.reason : h)
    if (h && typeof h === 'object' && h.on === false) { /* explicitly off */ }
    else if (!r) problems.push('A hold needs a reason.')
    else if (r.length > MARK_HOLD_MAX) problems.push('The hold reason is longer than ' + MARK_HOLD_MAX + ' characters.')
    else out.hold = { reason: r }
  }
  const hl = inp.highlight
  if (hl !== undefined && hl !== null && hl !== '') {
    if (MARK_COLOURS.indexOf(hl) < 0) problems.push('Highlight must be one of: ' + MARK_COLOURS.join(', ') + '.'); else out.highlight = hl
  }
  const lb = mkS(inp.label)
  if (lb) { if (lb.length > MARK_LABEL_MAX) problems.push('The text mark is longer than ' + MARK_LABEL_MAX + ' characters.'); else out.label = lb }
  return { value: out, problems }
}
export const marksEmpty = m => !m || typeof m !== 'object' || !MARK_KEYS.some(k => m[k] !== undefined && m[k] !== null)
/** phMarksDiff: which of the four marks differ between two cleaned maps. */
export function marksDiff(prev, next) {
  const a = prev && typeof prev === 'object' ? prev : {}, b = next && typeof next === 'object' ? next : {}
  return MARK_KEYS.filter(k => JSON.stringify(a[k] === undefined ? null : a[k]) !== JSON.stringify(b[k] === undefined ? null : b[k]))
}
/** phMarkNoteClean: a comment, 1..500 characters. */
export function noteClean(text) {
  const t = typeof text === 'string' ? text.trim() : ''
  if (!t) return { ok: false, text: '', problem: 'A comment cannot be empty.' }
  if (t.length > MARK_NOTE_MAX) return { ok: false, text: t, problem: 'A comment is at most ' + MARK_NOTE_MAX + ' characters.' }
  return { ok: true, text: t, problem: '' }
}
/** _phmkSeed: the form's start values from a PO's marks row. */
export function marksSeed(poId, row) {
  const m = row && row.marks && typeof row.marks === 'object' ? row.marks : {}
  return { po: poId, priority: m.priority || 'normal', holdOn: !!m.hold, holdReason: m.hold && m.hold.reason ? m.hold.reason : '', highlight: m.highlight || '', label: m.label || '', note: '' }
}
/** _phmkInput: what the form sends to the writer. */
export const marksInput = f => ({ priority: f.priority, hold: f.holdOn ? { reason: f.holdReason } : null, highlight: f.highlight || null, label: f.label })
/** phmkSave: the call. `readable` = the marks could be read; row = the PO's marks row (its rev is the expected one). */
export function marksCall(form, row, readable, u) {
  if (!canMark(u)) return { ok: false, code: 'forbidden', error: d('marks.not_managers') }
  if (!form) return { ok: false, code: 'invalid', error: 'No panel is open.' }
  if (!readable) return { ok: false, code: 'unread', error: d('marks.unread_cannot_edit') }
  const input = marksInput(form)
  const empty = marksEmpty(marksClean(input).value)
  return { ok: true, fn: 'phMarksSave', args: [form.po, input, row && typeof row.rev === 'number' ? { expectedRev: row.rev } : {}], emptyAfter: empty }
}
/** The result line after a save: the descriptor the host shows. */
export function marksResult(r, empty) { return r && r.ok ? d(empty ? 'marks.cleared' : 'marks.saved') : d('marks.fail', { why: (r && (r.error || r.code)) || '' }) }
/** phmkAddComment: the call (the writer cleans the text). */
export function commentCall(form, readable, u) {
  if (!canMark(u)) return { ok: false, code: 'forbidden', error: d('marks.not_managers') }
  if (!form) return { ok: false, code: 'invalid', error: 'No panel is open.' }
  if (!readable) return { ok: false, code: 'unread', error: d('marks.unread_cannot_edit') }
  return { ok: true, fn: 'phMarkComment', args: [form.po, form.note] }
}

// ═══ Instructions (js/ph-core.js phInstructionsClean, js/ph-mod-instructions.js) ═══
export const INSTR = { placements: 12, pantones: 16, embroidery: 16, text: 300, note: 1000 }
const instrS = (v, n) => String(v == null ? '' : v).trim().slice(0, n)
const hexOk = h => typeof h === 'string' && /^#[0-9A-Fa-f]{6}$/.test(h.trim())
const hexNorm = h => (hexOk(h) ? h.trim().toUpperCase() : '')
/** phPantoneParse: '485 C' / '485c' / '19-1664 TCX' -> {system, code}; empty -> null. */
export function pantoneParse(raw, system) {
  const t = instrS(raw, 40).toUpperCase().replace(/\s+/g, ' ')
  if (!t) return null
  let sys = ['C', 'TCX'].indexOf(system) > -1 ? system : null, code = t
  const m = /^(.*?)\s*(TCX|TPX|C)$/.exec(t)
  if (m && m[1]) { code = m[1].trim(); if (m[2] === 'TCX') sys = sys || 'TCX'; else if (m[2] === 'C') sys = sys || 'C' }
  if (!sys) sys = /^\d\d-\d{4}$/.test(code) ? 'TCX' : 'C'
  return { system: sys, code }
}
/** phInstructionsClean: {value:{placements,pantones,embroidery,notes}, problems}. Never throws. */
export function instructionsClean(input) {
  const inp = isObj(input) ? input : {}
  const problems = []
  const arr = x => (Array.isArray(x) ? x : [])
  const plc = []
  arr(inp.placements).forEach(r => {
    if (!isObj(r)) return
    const o = { en: instrS(r.en, INSTR.text), ur: instrS(r.ur, INSTR.text), side: instrS(r.side, 40), templateId: instrS(r.templateId, 60) }
    if (!o.en && !o.ur) return
    plc.push(o)
  })
  const pan = []
  arr(inp.pantones).forEach(r => {
    if (!isObj(r)) return
    const p = pantoneParse(r.code, r.system)
    if (!p) return
    let hex = ''
    if (r.hex != null && String(r.hex).trim() !== '') { hex = hexNorm(String(r.hex)); if (!hex) problems.push('Pantone ' + p.code + ' ' + p.system + ': "' + instrS(r.hex, 12) + '" is not a #RRGGBB colour - left blank.') }
    pan.push({ system: p.system, code: p.code, name: instrS(r.name, 80), hex, use: instrS(r.use, 60) })
  })
  const emb = []
  arr(inp.embroidery).forEach(r => {
    if (!isObj(r)) return
    const o = { code: instrS(r.code, 40), candle: instrS(r.candle, 80), shade: instrS(r.shade, 80), position: instrS(r.position, 80), note: instrS(r.note, 200) }
    if (!o.code && !o.candle && !o.shade && !o.position && !o.note) return
    emb.push(o)
  })
  if (plc.length > INSTR.placements) problems.push('At most ' + INSTR.placements + ' placements (' + plc.length + ' given).')
  if (pan.length > INSTR.pantones) problems.push('At most ' + INSTR.pantones + ' Pantone colours (' + pan.length + ' given).')
  if (emb.length > INSTR.embroidery) problems.push('At most ' + INSTR.embroidery + ' embroidery rows (' + emb.length + ' given).')
  const nt = isObj(inp.notes) ? inp.notes : {}
  return { value: { placements: plc.slice(0, INSTR.placements), pantones: pan.slice(0, INSTR.pantones), embroidery: emb.slice(0, INSTR.embroidery), notes: { en: instrS(nt.en, INSTR.note), ur: instrS(nt.ur, INSTR.note) } }, problems }
}
export const instructionsEmpty = v => !v || (!(v.placements || []).length && !(v.pantones || []).length && !(v.embroidery || []).length && !(v.notes && (v.notes.en || v.notes.ur)))
/** _phiFormFrom / _phiInputOf: the editor's form from a saved row, and what it sends. */
export function instructionsForm(code, row) {
  const v = row ? instructionsClean(row).value : { placements: [], pantones: [], embroidery: [], notes: { en: '', ur: '' } }
  const cp = a => a.map(x => Object.assign({}, x))
  return { code, existing: !!row, rev: row ? row.rev : 0, placements: cp(v.placements), pantones: cp(v.pantones), embroidery: cp(v.embroidery), notesEn: v.notes.en, notesUr: v.notes.ur, reason: '' }
}
export const instructionsInput = f => ({ placements: f.placements, pantones: f.pantones, embroidery: f.embroidery, notes: { en: f.notesEn, ur: f.notesUr }, reason: f.reason })
/** phiArticleMatches: the article picker's search over the catalog (code or name), at most `max` (18). */
export function articleMatches(q, catalog, max) {
  const t = String(q == null ? '' : q).trim().toLowerCase()
  if (!t || !Array.isArray(catalog)) return []
  return catalog.filter(p => p && (String(p.code || '').toLowerCase().includes(t) || String(p.name || '').toLowerCase().includes(t))).slice(0, max || 18)
}
/** The Save button of the Instructions editor: the refusals it shows before the writer, then the call. The input must already carry its swatch hexes (phiResolveHexes). */
export function instructionsCall(f, input, u) {
  if (f.existing && !String(f.reason || '').trim()) return { ok: false, code: 'invalid', error: 'A reason is required for a new revision.' }
  const cl = instructionsClean(input)
  if (cl.problems.length) return { ok: false, code: 'invalid', error: cl.problems.join(' ') }
  if (!canManage(u)) return { ok: false, code: 'forbidden', error: 'This is for the Production Ops managers (Afnan, Ammar, Mustafa).' }
  return { ok: true, fn: 'phInstructionsSave', args: [f.code, input, { expectedRev: f.existing ? f.rev : null }] }
}

// ═══ Masters (js/ph-write.js, js/ph-mod-admin.js) ═══
export const MASTER_KINDS = ['inhouse', 'outsource', 'unset']
/** _phMasterNameCheck: the name is normalised and must not be in the registry already (by key or alias). list = the master rows or null (not read). */
export function masterNameCheck(name, list, exceptId) {
  const n = normName(name)
  if (!n) return { error: 'A master needs a name.' }
  if (list === null || list === undefined) return { error: 'The master list has not been read, so a duplicate cannot be ruled out. Load it first.', code: 'unread' }
  const key = masterKey(n)
  for (const m of list) {
    if (m.fbKey === exceptId) continue
    if ((m.nameKey || masterKey(m.name)) === key || (Array.isArray(m.aliases) && m.aliases.indexOf(key) > -1))
      return { error: '"' + n + '" is already in the registry as ' + m.name + ' (' + m.fbKey + ')' + (m.active === false ? ' (retired).' : '.'), code: 'exists' }
  }
  return { name: n }
}
/** The Add master button: its own check, then phMasterAdd(name, {kind}). */
export function masterAddCall(rawName, kind, list, u) {
  const name = normName(rawName)
  if (!name) return { ok: false, code: 'invalid', error: 'A master needs a name.' }
  if (!canManage(u)) return { ok: false, code: 'forbidden', error: 'This is for the Production Ops managers (Afnan, Ammar, Mustafa).' }
  const chk = masterNameCheck(name, list, null)
  if (chk.error) return { ok: false, code: chk.code || 'invalid', error: chk.error }
  return { ok: true, fn: 'phMasterAdd', args: [name, { kind }] }
}
/** phBuildMaster: the cutting_masters document (the id comes from the counter inside the writer's transaction). */
export function buildMaster(name, id, ctx, opts) {
  const o = opts || {}
  const kind = MASTER_KINDS.indexOf(o.kind) > -1 ? o.kind : 'unset'
  return { id, data: { id, name: normName(name), nameKey: masterKey(name), kind, active: true, aliases: [], notes: instrS(o.notes, 300), createdAt: ctx.now, createdBy: ctx.u, createdByName: ctx.name || ctx.u, updatedAt: ctx.now, updatedBy: ctx.u, retiredAt: null, retiredBy: null, retiredReason: '' } }
}
/** Rename: the check against the others (except itself) comes BEFORE the manager gate, as in phMasterRename; then phMasterRename(id, text). */
export function masterRenameCall(id, text, list, u) {
  const chk = masterNameCheck(text, list, id)
  if (chk.error) return { ok: false, code: chk.code || 'invalid', error: chk.error }
  if (!canManage(u)) return { ok: false, code: 'forbidden', error: 'This is for the Production Ops managers (Afnan, Ammar, Mustafa).' }
  return { ok: true, fn: 'phMasterRename', args: [id, text] }
}
/** Retire (a reason is needed) or reactivate: phMasterSetActive(id, active, reason). */
export function masterActiveCall(id, active, reason, u) {
  if (active !== true && active !== false) return { ok: false, code: 'invalid', error: 'active must be true or false.' }
  if (active === false && !instrS(reason, 300)) return { ok: false, code: 'invalid', error: 'A reason is needed to retire a master.' }
  if (!canManage(u)) return { ok: false, code: 'forbidden', error: 'This is for the Production Ops managers (Afnan, Ammar, Mustafa).' }
  return { ok: true, fn: 'phMasterSetActive', args: [id, active, reason] }
}
/** phMasterSetKind: inhouse | outsource | unset. */
export function masterKindCall(id, kind, u) {
  if (MASTER_KINDS.indexOf(kind) < 0) return { ok: false, code: 'invalid', error: 'The kind must be inhouse, outsource or unset.' }
  if (!canManage(u)) return { ok: false, code: 'forbidden', error: 'This is for the Production Ops managers (Afnan, Ammar, Mustafa).' }
  return { ok: true, fn: 'phMasterSetKind', args: [id, kind] }
}
