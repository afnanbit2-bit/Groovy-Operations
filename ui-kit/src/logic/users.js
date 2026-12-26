// Users screen: the plain logic. No React, no DOM, no Firebase (tests/kit-users.test.js imports this under node).
// js/auth.js decides who may see the page (owner only) and hands over USER_DEFS / STAGES as they are today; this file only
// shapes them for the screen and filters them for the search box. Read-only: nothing here writes anything.

/** @typedef {{u:string,name:string,title:string,role:string,roleLabel:string,canPO:boolean,initial:string}} UserRow */

/** One row per account, in USER_DEFS order (the order the old page listed them).
 * @param {{u:string,name:string,title?:string,role:string,canPO?:boolean}[]} defs
 * @param {(role:string)=>string} roleLabel */
export function userRows(defs, roleLabel) {
  return (defs || []).map(d => ({
    u: String(d.u || ''),
    name: String(d.name || ''),
    title: String(d.title || ''),
    role: String(d.role || ''),
    roleLabel: roleLabel ? roleLabel(d.role) : String(d.role || ''),
    canPO: !!d.canPO,
    initial: String(d.name || '?').charAt(0).toUpperCase(),
  }))
}

/** [{label, owner}] from STAGES, order kept. */
export function stageRows(stages) {
  return (stages || []).map(s => ({ label: String(s.label || ''), owner: String(s.owner || '') }))
}

/** Search over name, login and title (the mockup's search box). Empty search = everyone. */
export function filterUsers(rows, q) {
  const n = String(q || '').trim().toLowerCase()
  if (!n) return rows
  return rows.filter(r => (r.name + ' ' + r.u + ' ' + r.title + ' ' + r.roleLabel).toLowerCase().indexOf(n) > -1)
}

/** "13 accounts" / "1 account"; with a search: "3 of 13 accounts". */
export function countText(shown, total) {
  const w = total === 1 ? 'account' : 'accounts'
  return shown === total ? total + ' ' + w : shown + ' of ' + total + ' ' + w
}
