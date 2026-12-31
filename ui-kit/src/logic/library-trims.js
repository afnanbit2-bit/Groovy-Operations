// Product Library, Trims tab: the plain logic. No React, no DOM, no Firebase (tests/kit-library-trims.test.js imports this under node).
// js/product-library-trims.js (_pltKit...) hands over what today's tab already worked out (the products, the trims each one uses, the names) and
// every rule of today's tab is repeated here in the same order: which products show, which come first, the counts, the items on the side.
// The editor's boxes (a Store item typed, a number typed, a size) are turned into the list the old page keeps as a draft, by the same rules as _plibTrimEdit.

/** @typedef {{id:string,text:string,use:string[],sized:boolean}} Base */

export const num = n => (n == null ? 'Not known' : Number(n).toLocaleString('en-US'))
export const words = (n, w) => num(n) + ' ' + w + (n === 1 ? '' : 's')

/** The list, its counts and the items beside it. `vm.base` is in the model's order (best sellers first); products with no trims come first, the order inside stays.
 * @param {{base:Base[],names:Record<string,string>,q?:string,show?:string,item?:string,shown:number}} vm */
export function trimsView(vm) {
  const q = String(vm.q || '').trim().toLowerCase(), show = vm.show || '', item = vm.item || '', names = vm.names || {}
  const all = vm.base || [], has = i => i.use.length > 0, use = {}
  all.forEach(i => { new Set(i.use).forEach(c => { use[c] = (use[c] || 0) + 1 }) })
  const L = all.filter(i => (!item || i.use.includes(item)) && (show !== 'no' || !has(i)) && (show !== 'size' || (has(i) && i.sized))
    && (!q || i.text.includes(q) || i.use.some(c => (c + ' ' + names[c]).toLowerCase().includes(q))))
  L.sort((a, b) => Number(has(a)) - Number(has(b)))
  const none = all.filter(i => !has(i)).length
  const codes = Object.keys(use).sort((a, b) => use[b] - use[a] || (a < b ? -1 : 1))
  if (item && !use[item]) codes.unshift(item)
  return {
    rows: L.slice(0, vm.shown), total: L.length, left: Math.max(0, L.length - vm.shown), none,
    items: codes.map(c => ({ c, name: names[c] || c, n: use[c] || 0, on: c === item })),
    count: `${words(L.length, 'product')}. ${none ? words(none, 'product') + (none === 1 ? ' has' : ' have') + ' no trims yet, shown first.' : 'Every product has its trims.'}`,
  }
}

/** "Show 30 more": today's button says how many come next. */
export const moreSay = (left, page) => `Show ${Math.min(page, left)} more`

// ── the editor ──
/** @typedef {{code:string,name:string}} StoreItem */
/** @typedef {{i?:number,x?:object,hasQ?:boolean,hasP?:boolean,q0?:string,p0?:string,item:string,code:string,name:string,qty:string,price:string,zs?:string[],by:null|Record<string,{item:string,code:string,name:string,qty:string,price:string}>}} Line */

export const itemLabel = i => (i.itemCode ? i.itemCode + (i.itemName && i.itemName !== i.itemCode ? ' ' + i.itemName : '') : i.itemName || '')

/** What a number box says, as the old page read it: "1,500" is 1500, "1,5" is 1.5, three decimals at most. null when it is empty or not a number. */
export function parseNum(x) {
  x = String(x == null ? '' : x).trim()
  if (x === '') return null
  const n = Math.round(Number(/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(x) ? x.replace(/,/g, '') : x.replace(',', '.')) * 1000) / 1000
  return isNaN(n) ? null : n
}

/** The Store item a typed text names: its label, its code, or its name when only one item has it. null when it names none. */
export function matchItem(items, text) {
  const q = String(text || '').trim().toLowerCase(), all = items || []
  const same = all.filter(k => k.name.toLowerCase() === q)
  return all.find(k => itemLabel({ itemCode: k.code, itemName: k.name }).toLowerCase() === q) || all.find(k => k.code.toLowerCase() === q) || (same.length === 1 ? same[0] : null)
}

/** One Store item box was typed in. Choosing another item brings the last price typed for it (priceOf), as the old page does. A text that is exactly a label is shown as the label.
 * @param {{code:string,name:string,price:string,item:string}} o  the box's line or size, before
 * @param {(c:string)=>number} priceOf */
export function setItem(o, text, items, priceOf) {
  const x = String(text || '').trim(), hit = matchItem(items, x), r = { ...o, item: text }
  if (!hit || hit.code !== o.code) Object.assign(r, { code: hit ? hit.code : '', name: hit ? hit.name : x, price: hit ? String(priceOf(hit.code) || '') : '' })
  if (hit && x.toLowerCase() === itemLabel({ itemCode: hit.code, itemName: hit.name }).toLowerCase()) r.item = itemLabel({ itemCode: hit.code, itemName: hit.name })
  return r
}

/** The boxes of the editor as the old page's draft list: {itemCode,itemName,qtyPerPiece,pricePerUnit,bySize?} (what _plibSet and _plibTrimBad read).
 * A size holds only what it fills in: a Store item (then its price too) and/or how many. Nothing the person did not touch is added to a line.
 * @param {Line[]} lines */
export function toDraft(lines) {
  return (lines || []).map(l => {
    const o = Object.assign({}, l.x || {})
    delete o.bySize
    o.itemCode = l.code; o.itemName = l.code ? l.name : String(l.item || '').trim()
    if (l.hasQ !== false || l.qty !== l.q0) o.qtyPerPiece = parseNum(l.qty)
    if (l.hasP !== false || l.price !== l.p0) o.pricePerUnit = parseNum(l.price)
    if (l.by) {
      const b = {}
      Object.entries(l.by).forEach(([z, s]) => {
        const e = {}
        if (String(s.item || '').trim() || s.code) Object.assign(e, { itemCode: s.code, itemName: s.code ? s.name : String(s.item).trim(), pricePerUnit: parseNum(s.price) })
        if (String(s.qty || '').trim() !== '') e.qtyPerPiece = parseNum(s.qty)
        if (Object.keys(e).length) b[z] = e
      })
      o.bySize = b
    }
    return o
  })
}

/** A new, empty line (the old "Add a trim": one piece, no item, no price). */
export const newLine = () => ({ i: -1, x: {}, hasQ: true, hasP: true, q0: '1', p0: '', item: '', code: '', name: '', qty: '1', price: '', by: null })
