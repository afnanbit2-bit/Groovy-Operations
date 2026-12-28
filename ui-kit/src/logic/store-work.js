// Store work screens of the new kit (Receive, Issue, Templates, PO issue fulfil, Edit inbox): the plain logic. No React, no DOM, no Firebase
// (tests/kit-store-work.test.js imports this under node and compares it with what today's js/store.js handlers say and send on the same data).
// This file builds VIEW MODELS only: form state, validation (same words as today's toasts), list filters and counts, and the payloads
// today's writers send. It does NOT save stock: how stock is saved belongs to the stock transaction in js/store.js (_storeStockTx), which
// stays the only writer. Every builder takes `by`, `ts`, `today` as arguments, so nothing here reads a clock or a session.

/** Same rounding as today's _storeNum. */
export const num = (v) => Math.round((parseFloat(v) || 0) * 1e6) / 1e6
const sizedOf = (t) => !!(t && t.bySize && Object.keys(t.bySize).length)   // today's trimSized
/** Total stock of an item (today's getBalance: the sizes added up for a sized item). */
export const balanceOf = (it) => it.sizeSpecific ? num(Object.values(it.sizes || {}).reduce((a, v) => a + num(v), 0)) : num(it.balance)

// ───────────────────────── Receive ─────────────────────────
/** Today's submitReceive for an EXISTING item. form = {supplier,date,notes,flat,sizeQtys:{size:text},anyNegative}. Returns {ok:false,error} or {ok:true,add,qty}. */
export function receiveCheck(item, form) {
  if (form.anyNegative) return { ok: false, error: 'A received quantity cannot be less than 0. To correct the stock, edit the item in Inventory.' }
  if (!item) return { ok: false, error: 'Select an item.' }
  const add = {}
  if (item.sizeSpecific) {
    for (const sz of Object.keys(item.sizes || {})) { const v = num((form.sizeQtys || {})[sz]); if (v) add[sz] = v }
    if (!Object.keys(add).length) return { ok: false, error: 'Enter qty for at least one size.' }
  } else {
    add[''] = num(form.flat)
    if (!add['']) return { ok: false, error: 'Enter quantity received.' }
  }
  return { ok: true, add, qty: num(Object.values(add).reduce((a, b) => a + b, 0)) }
}
/** The one movement a receive sends (today's `move`). `more` is {firstReceipt:true} for a brand new item. */
export function receiveMove(item, qty, form, by, ts, today, more) {
  return { type: 'received', itemCode: item.code, itemName: item.name, supplier: (form.supplier || '').trim(), date: form.date || today, notes: (form.notes || '').trim(), by, ts, qty, unit: item.unit, ...(more || {}) }
}
/** What the receive screen shows after the entry: the stock the item will have (display only; the save is the stock transaction's). */
export function receivePreview(item, add) {
  if (!item) return null
  if (item.sizeSpecific) { const sizes = { ...(item.sizes || {}) }; Object.entries(add).forEach(([z, v]) => { sizes[z] = num(num(sizes[z]) + v) }); return { sizes, total: balanceOf({ sizeSpecific: true, sizes }) } }
  return { balance: num(num(item.balance) + (add[''] || 0)) }
}

// ───────────────────────── Issue (manual) ─────────────────────────
/** Today's PO number tidy-up in submitIssueManual and lookupManualPO: "12", "po 12", "PO-0012" all become "PO-12". */
export function normPoRef(raw) {
  const r = String(raw == null ? '' : raw).trim().toUpperCase()
  return r.replace(/^PO[\s\-]?0*(\d+)$/, 'PO-$1').replace(/^0*(\d+)$/, 'PO-$1') || r
}
/** A new issue row, shaped like today's: sized items take sizeQtys, others a flat qty. */
export function issueRow(item) { return item && item.sizeSpecific ? { itemCode: item.code, sizeQtys: {} } : { itemCode: item ? item.code : '', qty: '' } }
export function issueLineQty(l, items) {
  if (!l.itemCode) return 0
  const it = items.find((i) => i.code === l.itemCode)
  if (it && it.sizeSpecific) return num(Object.values(l.sizeQtys || {}).reduce((s, v) => s + num(v), 0))
  return num(l.qty)
}
/** The submit button's words (today's _miSubmitLabel). */
export function issueSubmitLabel(lines, items) {
  const valid = lines.filter((l) => l.itemCode && issueLineQty(l, items) > 0)
  if (!valid.length) return 'Issue Stock'
  const total = valid.reduce((s, l) => s + issueLineQty(l, items), 0)
  return `Issue ${valid.length} item${valid.length > 1 ? 's' : ''} (${total} pcs)`
}
/** Today's checks, in today's order, refusing on short stock. Returns {ok:false,error,focusPo?} or {ok:true,poRef,plan}. */
export function issueCheck({ poRefRaw, lines, items }) {
  const poRef = normPoRef(poRefRaw)
  if (!poRef) return { ok: false, error: 'PO Number is required.', focusPo: true }
  const codes = new Set(), plan = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!l.itemCode) return { ok: false, error: `Row ${i + 1}: select an item.` }
    const it = items.find((x) => x.code === l.itemCode)
    if (!it) return { ok: false, error: `Row ${i + 1}: item ${l.itemCode} not found.` }
    if (codes.has(l.itemCode)) return { ok: false, error: `Row ${i + 1}: ${l.itemCode} is on another row \u2014 put all its sizes in one row.` }
    codes.add(l.itemCode)
    if (it.sizeSpecific) {
      const entries = Object.entries(l.sizeQtys || {}).map(([size, v]) => ({ size, qty: num(v) })).filter((e) => e.qty > 0)
      if (!entries.length) return { ok: false, error: `Row ${i + 1}: enter a quantity for at least one size of ${l.itemCode}.` }
      for (const e of entries) {
        const av = num((it.sizes || {})[e.size])
        if (e.qty > av) return { ok: false, error: `Row ${i + 1}: ${l.itemCode} ${e.size} short \u2014 have ${av}, need ${e.qty}.` }
      }
      plan.push({ item: it, entries })
    } else {
      const qty = num(l.qty)
      if (!(qty > 0)) return { ok: false, error: `Row ${i + 1}: quantity must be > 0.` }
      if (qty > balanceOf(it)) return { ok: false, error: `Row ${i + 1}: insufficient stock for ${l.itemCode} (have ${balanceOf(it)}).` }
      plan.push({ item: it, flatQty: qty })
    }
  }
  return { ok: true, poRef, plan }
}
/** The movements a manual issue sends: one per size for a sized item, one for a flat item (today's `move`). form = {issuedTo,purpose,date}. */
export function issueMoves(plan, poRef, form, by, ts, today) {
  const issuedTo = (form.issuedTo || '').trim(), purpose = (form.purpose || '').trim(), date = form.date || today
  const moves = []
  for (const p of plan) {
    const mv = (qty, more) => moves.push({ type: 'issued', itemCode: p.item.code, itemName: p.item.name, issuedTo, purpose, date, by, ts, qty, unit: p.item.unit, poRef, ...more })
    if (p.item.sizeSpecific) p.entries.forEach((e) => mv(e.qty, { size: e.size }))
    else mv(p.flatQty)
  }
  return moves
}

// ───────────────────────── PO issue fulfil ─────────────────────────
/** Today's submitPoIssue first check: at least one ticked line. */
export function poIssueCheck(lines, ticked) {
  const sel = lines.filter((l) => ticked[l.itemCode])
  return sel.length ? { ok: true, lines: sel } : { ok: false, error: 'No items selected.' }
}
/** The movement one fulfilled line sends (today's submitPoIssue). */
export function poIssueMove(item, needed, po, by, ts, today) {
  return { type: 'issued', itemCode: item.code, itemName: item.name, issuedTo: 'Production', purpose: `PO ${po.id}`, date: today, by, ts, qty: needed, unit: item.unit, poId: po.id }
}
/** An issue request still has something to give (today's _pirOpen). `cancelled` = the PO is cancelled. */
export function requestOpen(r, cancelled) { return (r.snapshot ? r.snapshot.some((l) => l.issued < l.required) : r.status !== 'fully_issued') && !cancelled }
/** The open requests and how many lines are left on each. @param {Array} reqs @param {(poId:string)=>boolean} isCancelled */
export function openRequests(reqs, isCancelled) {
  return reqs.filter((r) => requestOpen(r, isCancelled(r.poId))).map((r) => ({ id: r.id, poId: r.poId, poName: r.poName || '', linesLeft: (r.snapshot || []).filter((l) => l.issued < l.required).length }))
}

// ───────────────────────── Templates ─────────────────────────
/** Today's submitTemplate checks, in order. rows = [{itemCode,itemName,qtyPerPiece:text,pricePerUnit:text}] from the form, held = the saved template (or null). */
export function templateCheck({ prodCode, rows, held }) {
  if (!prodCode) return { ok: false, error: 'Select a product from the search.' }
  const bySize = ((held && held.items) || []).filter(sizedOf)
  if (!rows.length && !bySize.length) return { ok: false, error: 'Add at least one trim item.' }
  const items = []
  let missingPrice = false
  rows.forEach((r) => {
    const pricePerUnit = parseFloat(r.pricePerUnit) || 0
    if (!pricePerUnit) missingPrice = true
    if (r.itemCode) items.push({ itemCode: r.itemCode, itemName: r.itemName || r.itemCode, qtyPerPiece: parseFloat(r.qtyPerPiece) || 1, pricePerUnit })
  })
  if (missingPrice) return { ok: false, error: 'Price per unit is required for all items.' }
  const twice = bySize.find((t) => items.some((i) => i.itemCode === t.itemCode))
  if (twice) return { ok: false, error: `${twice.itemCode} is already on this product by size. Change it in the Product Library.` }
  return { ok: true, items, bySize }
}
/** The lines of today's "Save / Update trim template" question, one per item. */
export function templateLines(items) { return items.map((i) => `${i.itemCode} \u00d7 ${i.qtyPerPiece}/pc @ Rs.${i.pricePerUnit || '\u2014'}`) }
/** The saved list of items: each form line over what was saved, then the by-size lines as they were (today's trimTplWrite change). */
export function templateItems(items, was, bySize) {
  const old = ((was && was.items) || []).filter((t) => !sizedOf(t))
  return [...items.map((i) => ({ ...(old.find((t) => t.itemCode === i.itemCode) || {}), ...i })), ...bySize]
}
/** Templates list: search product code / name, newest-first not applied (today's page order is kept). */
export function templateList(templates, q = '') {
  const s = q.toLowerCase()
  return s ? templates.filter((t) => (t.productCode || '').toLowerCase().includes(s) || (t.productName || t.productType || '').toLowerCase().includes(s)) : templates.slice()
}

// ───────────────────────── Edit requests and the Edit inbox ─────────────────────────
export const EDIT_APPROVERS = ['ammar', 'arfat', 'mustafa']
export const canApproveEdits = (u) => EDIT_APPROVERS.includes(u)
/** Pending requests, newest first (today's renderPoEditInbox). */
export function pendingEdits(list) { return list.filter((r) => r.status === 'pending').sort((a, b) => b.createdAt - a.createdAt) }
export const EDIT_TYPE_WORD = { qty: 'quantity change', swap: 'item swap', remove: 'line removal', add: 'add line' }
/** Today's submitLineEditRequest. form = {type,reason,qtyText,swapCode}. hasOpenEdit = that line already waits for approval. */
export function lineEditCheck({ req, line, form, items, hasOpenEdit, by, ts }) {
  if (!line) return { ok: false, error: 'Line not found.' }
  const type = form.type || 'qty'
  const reason = (form.reason || '').trim()
  if (!reason) return { ok: false, error: 'Reason is required.' }
  if (hasOpenEdit) return { ok: false, error: 'This line already has an edit waiting for approval.' }
  const payload = { issueRequestId: req.id, poId: req.poId, lineId: line.lineId, type, reason, requestedBy: by, createdAt: ts, status: 'pending', currentItemCode: line.itemCode, currentItemName: line.itemName, currentRequired: line.required }
  if (type === 'qty') { const nq = parseInt(form.qtyText) || 0; if (nq < 1) return { ok: false, error: 'Enter a quantity of 1 or more. To take the line away, pick "Remove line".' }; payload.newQty = nq }
  if (type === 'swap') { const ni = form.swapCode; if (!ni) return { ok: false, error: 'Select item.' }; payload.newItemCode = ni; payload.newItemName = (items.find((i) => i.code === ni) || {}).name || ni }
  return { ok: true, payload }
}
/** Today's submitAddLineRequest. lineId is made by the caller (today: _lineId()). */
export function addLineCheck({ req, form, items, lineId, by, ts }) {
  if (!req) return { ok: false, error: 'Request not found.' }
  const qty = parseInt(form.qtyText) || 0
  const reason = (form.reason || '').trim()
  if (!form.code || qty < 1) return { ok: false, error: 'Pick an item and enter a quantity of 1 or more.' }
  if (!reason) return { ok: false, error: 'Reason is required.' }
  const item = items.find((i) => i.code === form.code)
  return { ok: true, payload: { issueRequestId: req.id, poId: req.poId, lineId, type: 'add', reason, requestedBy: by, createdAt: ts, status: 'pending', newItemCode: form.code, newItemName: (item && item.name) || form.code, newQty: qty } }
}
/** Today's rejectEditRequest: the record saved back. Refuses without a reason. */
export function rejectCheck(er, reason, by, ts) {
  if (!er) return { ok: false, error: 'Request not found.' }
  if (!reason) return { ok: false, error: 'A reason is required.' }
  return { ok: true, payload: { ...er, status: 'rejected', rejectedBy: by, rejectedAt: ts, rejectionReason: reason } }
}
