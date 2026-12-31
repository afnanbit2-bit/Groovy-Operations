// Store Room screens (Dashboard, Inventory, Log) of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-store.test.js imports this under node and compares it with today's js/store.js pages on the same data).
// js/store.js still reads everything and decides each item's stock level with its own getStatus / getBalance; this file filters, sorts,
// groups, counts and cuts the lists with the same rules as the old renderInventory / refreshIssueLog / renderStoreDashboard.
// Read-only: nothing here writes anything.

/** @typedef {{code:string,name:string,category:string,unit:string,balance:number,min:number,level:'green'|'amber'|'red',sizes:string,imageUrl:string,createdAt:number}} Item */
/** @typedef {{id:string,type:string,qty:number,unit:string,itemCode:string,itemName:string,size:string,poRef:string,supplier:string,issuedTo:string,purpose:string,notes:string,date:string,by:string}} Tx */

export const INV_SORTS = [
  ['category', 'By category'],
  ['az', 'A to Z'],
  ['za', 'Z to A'],
  ['low', 'Stock low to high'],
  ['recent', 'Recently added'],
]
export const LEVEL_WORD = { green: 'In stock', amber: 'Low stock', red: 'Out of stock' }
export const INV_PART = 30        // inventory cards drawn per part
export const LOG_PER = 15         // today's Log page size
export const DASH_LOW_CAP = 10    // today's Dashboard low list
export const DASH_RECENT = 10     // today's "last 10"

/** Items below their threshold (amber or red), in the order given: today's "Low / Out of Stock" list. @param {Item[]} items */
export function lowOf(items) { return items.filter(i => i.level !== 'green') }

/** Category chips: All, then every category (in the given order) that has at least one item, with counts. Same rule as today's chips.
 * @param {Item[]} items @param {Array<{key:string,label:string}>} cats */
export function catChips(items, cats) {
  const counts = {}
  cats.forEach(c => { counts[c.key] = 0 })
  items.forEach(i => { if (i.category && counts[i.category] != null) counts[i.category]++ })
  return [{ key: 'all', label: 'All', count: items.length }].concat(cats.filter(c => counts[c.key]).map(c => ({ key: c.key, label: c.label, count: counts[c.key] })))
}

/** The filtered, sorted list. Same filters and sorts as today's page (search is not trimmed, as today); lowOnly is the mockup's "low or out only" switch (off = today's list). @param {Item[]} items */
export function inventoryList(items, { cat = 'all', q = '', sort = 'category', lowOnly = false } = {}) {
  let list = items.slice()
  if (lowOnly) list = list.filter(i => i.level !== 'green')
  if (cat !== 'all') list = list.filter(i => i.category === cat)
  if (q) { const s = q.toLowerCase(); list = list.filter(i => (i.code || '').toLowerCase().includes(s) || (i.name || '').toLowerCase().includes(s)) }
  if (sort === 'az') list.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
  else if (sort === 'za') list.sort((a, b) => (b.name || '').localeCompare(a.name || ''))
  else if (sort === 'low') list.sort((a, b) => a.balance - b.balance)
  else if (sort === 'recent') list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
  return list
}

/** Sections to draw: by category (in the category order, then "Uncategorised") or one flat section. */
export function inventorySections(list, cats, sort) {
  if (!list.length) return []
  if (sort !== 'category') return [{ key: '', label: '', items: list }]
  const out = []
  cats.forEach(c => { const it = list.filter(i => i.category === c.key); if (it.length) out.push({ key: c.key, label: c.label, items: it }) })
  const keys = cats.map(c => c.key)
  const orphans = list.filter(i => keys.indexOf(i.category) < 0)
  if (orphans.length) out.push({ key: '_none', label: 'Uncategorised', items: orphans })
  return out
}

/** The first `shown` items of the sections (headings kept for the sections that still have items). */
export function cutSections(sections, shown) {
  const out = []
  let left = Math.max(0, shown)
  for (const s of sections) {
    if (left <= 0) break
    const items = s.items.slice(0, left)
    out.push({ key: s.key, label: s.label, items })
    left -= items.length
  }
  return out
}
export function nextShown(shown, total, size) { return Math.min(total, Math.max(0, shown) + size) }

/** A PO reference with spaces and dashes removed, lower case (same as today's normPO). */
export function normPO(s) { return String(s == null ? '' : s).replace(/[\s-]/g, '').toLowerCase() }

/** How a movement reads. A Store Accounts correction is a `received` row with a NEGATIVE qty: it reads as going out (same as today). */
export function txKind(tx) {
  const q = Number(tx.qty) || 0
  const corr = tx.type === 'received' && q < 0
  const back = tx.type === 'issued' && q < 0 // trims of a PO that came back to the shelf
  const isIn = (tx.type === 'received' && !corr) || back
  return { corr, isIn, word: corr ? 'Correction' : back ? 'Put back' : isIn ? 'Inbound' : 'Outbound', sign: isIn ? '+' : '\u2212', qtyText: String(corr || back ? Math.abs(q) : (tx.qty || 0)) }
}

/** Movement filters of today's Log: direction ('' | 'received' | 'issued'), text (item, code, issued to, supplier), PO. @param {Tx[]} txs */
export function filterTx(txs, { dir = '', q = '', po = '' } = {}) {
  const ql = q.toLowerCase(), poq = normPO(po)
  let list = txs
  if (dir) list = list.filter(t => t.type === dir)
  if (ql) list = list.filter(t => (t.itemName || '').toLowerCase().includes(ql) || (t.itemCode || '').toLowerCase().includes(ql) || (t.issuedTo || '').toLowerCase().includes(ql) || (t.supplier || '').toLowerCase().includes(ql))
  if (poq) list = list.filter(t => normPO(t.poRef || '').includes(poq))
  return list
}
export function pageCount(total, per = LOG_PER) { return Math.max(1, Math.ceil(total / per) || 1) }
export function pageSlice(list, page, per = LOG_PER) { return list.slice((page - 1) * per, page * per) }

/** Which "from / to" line a movement shows (same as today: From supplier for inbound rows, To person for the rest). */
export function txParty(tx) {
  const a = tx.type === 'received' ? 'From: ' + (tx.supplier || '\u2014') : 'To: ' + (tx.issuedTo || '\u2014')
  return a + (tx.purpose ? ' \u00b7 ' + tx.purpose : '') + (tx.notes ? ' \u00b7 ' + tx.notes : '')
}
