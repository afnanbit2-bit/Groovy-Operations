// The new menu (screen 'Shell'): the plain logic. No React, no DOM, no Firebase: tests/kit-shell.test.js imports this file under node.
// WHO SEES WHAT IS NOT DECIDED HERE. buildNav() in js/shared.js still draws today's menu for the signed-in person, js/app-shell.js hands its HTML over,
// and this file only reads the entries out of it and puts each one in a group ("Option B"). An entry today's menu does not have can never appear,
// and an entry nobody listed below still shows (first group), so nothing is ever dropped.

/** @typedef {{id:string,label:string,badge:string,on:boolean,extra?:boolean}} Entry */
/** @typedef {{key:string,label:string,flat:boolean,link:boolean,items:Entry[]}} Group */
/** @typedef {{id:string,label:string,badge:string,active:boolean}} BarButton */

/** Option B: group order and which entry goes where. Inside a group today's order is kept. */
export const GROUPS = [
  { key: 'work', label: 'Work', ids: ['tb-dash', 'dashboard', 'my-work', 'creative-hub'] },
  { key: 'production', label: 'Production', ids: ['gatepass', 'qc-dept', 'qc-disposition', 'bstock', 'packing', 'po-create', 'po-registry', 'library', 'prod-ops', 'project-denim', 'fabric-inventory'] },
  { key: 'embellishments', label: 'Embellishments Department', ids: ['recipe-directory', 'printing-jobs', 'observer-tower', 'color-library'] },
  { key: 'store', label: 'Store', ids: ['store-dashboard', 'acct-ledger', 'store-inventory', 'store-receive', 'store-issue', 'store-log', 'store-analytics', 'store-templates', 'po-issue-list', 'po-edit-inbox'] },
  { key: 'sales', label: 'Sales and support', ids: ['fulfillment', 'fulfillment-accounts', 'fulfillment-purchases', 'fulfillment-returns', 'fulfillment-fromqc', 'fulfillment-log', 'fulfillment-entry', 'order-lookup', 'shopify-intel', 'mkt-creators', 'mkt-dispatches', 'mkt-paid-pr', 'mkt-reports'] },
  { key: 'accounts', label: 'Master Accounts', prefix: 'ma-', ids: [] },
  { key: 'hr', label: 'Human Resources', ids: ['hrm-link'] },
  { key: 'admin', label: 'Admin', ids: ['bug-tracker', 'activity', 'monitor', 'users'] },
]

/** The group an entry belongs to; null = nobody listed it (it then shows in the first group). @param {string} id */
export function groupOf(id) {
  const g = GROUPS.find(x => x.ids.indexOf(id) > -1) || GROUPS.find(x => x.prefix && id.indexOf(x.prefix) === 0)
  return g ? g.key : null
}

/** Label HTML -> plain words: drawings, tags and a leading emoji go. @param {string} html */
export function plain(html) {
  return String(html || '')
    .replace(/<svg[\s\S]*?<\/svg>/g, '').replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s+/g, ' ').trim()
}

/** Today's menu, as drawn, -> its entries in order. The section headings ("Store ▾") are not pages and are left out. @param {string} html @returns {Entry[]} */
export function readNav(html) {
  /** @type {Entry[]} */
  const out = []
  const re = /<div class="(nav-item[^"]*)" id="nav-([\w-]+)"[^>]*>([\s\S]*?)<\/div>/g
  let m
  while ((m = re.exec(String(html || '')))) {
    if (/-toggle$/.test(m[2])) continue
    const b = /<span[^>]*id="tb-nav-badge"[^>]*>([^<]*)<\/span>/.exec(m[3])
    out.push({ id: m[2], label: plain(m[3].replace(/<span[^>]*id="tb-nav-badge"[^>]*>[^<]*<\/span>/, '')), badge: b ? b[1].trim() : '', on: /(^|\s)on(\s|$)/.test(m[1]) })
  }
  return out
}

/** Today's phone bar, as drawn, -> its buttons. @param {string} html @returns {BarButton[]} */
export function readBar(html) {
  /** @type {BarButton[]} */
  const out = []
  const re = /<button class="(mob-nav-btn[^"]*)"[^>]*data-mob-id="([\w-]+)"[^>]*>([\s\S]*?)<\/button>/g
  let m
  while ((m = re.exec(String(html || '')))) out.push({ id: m[2], label: plain(m[3]), badge: '', active: /\bactive\b/.test(m[1]) })
  return out
}

/** Every entry once, in Option B's groups; empty groups are left out. @param {Entry[]} items @returns {Group[]} */
export function groupNav(items) {
  return GROUPS.map((g, i) => ({
    key: g.key, label: g.label, flat: i === 0, link: g.key === 'hr',
    items: items.filter(x => (groupOf(x.id) || GROUPS[0].key) === g.key),
  })).filter(g => g.items.length)
}

/** Pages that open from another page: page id -> the menu entry they belong to. Only these get a path above the page ("PO Registry / PO Detail"). */
export const PARENTS = {
  'po-detail': 'po-registry', 'po-edit': 'po-registry', 'stage-work': 'po-registry', 'po-issue-detail': 'po-issue-list',
  'recipe-create': 'recipe-directory', 'recipe-detail': 'recipe-directory', 'recipe-draft': 'recipe-directory', 'recipe-draft-review': 'recipe-directory',
  'printing-job-detail': 'printing-jobs', 'qc-report-page': 'printing-jobs', 'billing-detail': 'printing-jobs',
  'acct-vendors': 'acct-ledger', 'acct-vendor': 'acct-ledger', 'acct-category': 'acct-ledger', 'acct-runner': 'acct-ledger', 'acct-consumables': 'acct-ledger', 'acct-review': 'acct-ledger',
  'ma-holder': 'ma-money', 'ma-party': 'ma-parties', 'mkt-import': 'mkt-creators',
  'notes': 'creative-hub', 'note-detail': 'creative-hub', 'board-canvas': 'creative-hub', 'boards-all': 'creative-hub',
  'tb-calendar': 'tb-dash', 'tb-lists': 'tb-dash', 'tb-inbox': 'tb-dash',
}
const SAME = { boards: 'creative-hub' }   // one page under two ids: showPage turns the Milanote entry into 'boards'

/** The entry to mark as open: the page itself, else the one today's menu marked, else the entry it belongs to. '' = none. @param {Entry[]} items @param {string} page */
export function activeId(items, page) {
  const has = id => !!id && items.some(x => x.id === id)
  if (has(page)) { const on = items.find(x => x.on); return on && on.id.indexOf(page + '-') === 0 ? on.id : page }
  if (has(SAME[page])) return SAME[page]
  const on = items.find(x => x.on)
  if (on) return on.id
  return has(PARENTS[page]) ? PARENTS[page] : ''
}

/** The path above a page that has levels, [] for every other page. The parent is a link only when the person has that entry. @param {Entry[]} items @param {string} page @param {string} pageLabel */
export function crumbs(items, page, pageLabel) {
  const parent = items.find(x => x.id === PARENTS[page])
  if (!parent) return []
  const label = plain(pageLabel).replace(/^.*(?:·|—)\s*/, '')
  return [{ id: parent.id, label: parent.label }, { id: '', label: label || 'Details' }]
}

/** The phone bar: today's buttons (five at most) and always a way into the whole menu. A bar without "More" gets "Menu" added; when that makes six, the
 * buttons whose page is in the menu anyway leave the bar, last one first. @param {BarButton[]} bar @param {Entry[]} items @param {string} active */
export function phoneBar(bar, items, active) {
  const inMenu = id => items.some(x => x.id === (id === 'hrm' ? 'hrm-link' : id))
  const more = bar.find(b => b.id === 'more')
  let rest = bar.filter(b => b.id !== 'more')
  while (rest.length > 4) {
    const drop = [...rest].reverse().find(b => inMenu(b.id))
    if (!drop) break
    rest = rest.filter(b => b !== drop)
  }
  const lit = rest.some(b => b.active)
  return [...rest, { id: 'menu', label: more ? 'More' : 'Menu', badge: '', active: !lit && !!((more && more.active) || active) }]
}

/** The entries a phone's "More" list has and today's side menu does not (Umair's Log). @param {Entry[]} items @param {Array<{id:string,label:string}>} more @returns {Entry[]} */
export function extras(items, more) {
  return (more || []).filter(x => x.id && !items.some(i => i.id === x.id)).map(x => ({ id: x.id, label: plain(x.label), badge: '', on: false, extra: true }))
}

/** Search by page or group name; every typed word must be found. An empty search lists everything. @param {Group[]} groups @param {string} q @returns {Group[]} */
export function searchNav(groups, q) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
  return groups.map(g => ({ ...g, items: g.items.filter(i => words.every(w => (i.label + ' ' + g.label).toLowerCase().indexOf(w) > -1)) })).filter(g => g.items.length)
}

/** "9+" as today's bell shows it stays as it is; nothing for zero. @param {string} t */
export function countText(t) { const s = String(t == null ? '' : t).trim(); return s === '0' ? '' : s }

/** "Sample Owner" -> "SO". @param {string} name */
export function initials(name) {
  const w = String(name || '').trim().split(/\s+/).filter(Boolean)
  return w.length ? (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase() : '?'
}

/** Everything the screen draws, from what js/app-shell.js read off the page. nav null = today's menu is not drawn yet.
 * @param {{nav:string|null,bar:string,more:Array<{id:string,label:string}>,page:string,pageLabel:string}} s */
export function shellModel(s) {
  if (s.nav === null || s.nav === undefined) return { state: 'loading', items: [], groups: [], phoneGroups: [], bar: [], active: '', crumbs: [] }
  const items = readNav(s.nav), more = extras(items, s.more), active = activeId(items, s.page)
  return {
    state: items.length ? 'ready' : 'empty', items, active,
    groups: groupNav(items), phoneGroups: groupNav([...items, ...more]),
    bar: phoneBar(readBar(s.bar), items, active), crumbs: crumbs(items, s.page, s.pageLabel),
  }
}
