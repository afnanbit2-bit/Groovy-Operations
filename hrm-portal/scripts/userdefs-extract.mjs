// Reads the USER_DEFS array out of ../js/auth.js (the main app's account table) WITHOUT running that file.
// Used by gen-userdefs.mjs (writes src/auth/userDefs.ts) and by tests/userdefs.parity.test.ts (fails if the
// committed table ever differs from js/auth.js). js/auth.js is read-only here: the portal never edits it.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export const AUTH_JS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../js/auth.js')

export function extractUserDefs(src = readFileSync(AUTH_JS, 'utf8')) {
  const start = src.indexOf('const USER_DEFS=[')
  if (start < 0) throw new Error('USER_DEFS not found in js/auth.js')
  const open = src.indexOf('[', start)
  const end = src.indexOf('\n];', open)
  if (end < 0) throw new Error('end of USER_DEFS not found in js/auth.js')
  const literal = src.slice(open, end + 2)
  // The literal is plain data (no calls, no identifiers); comments inside it are valid JS.
  return new Function('return ' + literal)()
}
