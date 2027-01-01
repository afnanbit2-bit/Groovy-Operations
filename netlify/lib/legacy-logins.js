// ── Legacy logins: the usernames that already have a sign-in (Dec 2026) ──
// The hardcoded USER_DEFS in js/auth.js are real logins that have NO user_accounts doc. An employee record whose
// `username` equals one of these is linked to a real login. A `username` that is NOT in this list and has no
// user_accounts doc is only a pre-filled link, not a login. tests/signup-core.test.js parses js/auth.js and fails
// if this list drifts from USER_DEFS: change both together.
'use strict';
const LEGACY_LOGIN_USERNAMES = [
  'afnan', 'ammar', 'mustafa', 'arfat', 'raees', 'haris', 'abbas', 'waqas',
  'asghar', 'zohaib', 'uzaib', 'faizan', 'umair', 'daniyal', 'sami', 'saim',
  'babar', 'takhlique', 'denim_accounts', 'denim_restock', 'claude',
  // the two shared QC-flow station logins (1 Jan 2027; js/auth.js USER_DEFS)
  'qcteam', 'packing'
];
const LEGACY_SET = new Set(LEGACY_LOGIN_USERNAMES);
function isLegacyLoginUsername(u) { return LEGACY_SET.has(String(u == null ? '' : u).trim().toLowerCase()); }

module.exports = { LEGACY_LOGIN_USERNAMES, isLegacyLoginUsername };
