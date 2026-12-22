import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { resolve } from 'node:path'
import { checkNewPassword } from '@/logic/password'

// The original: js/auth.js window.authCheckNewPassword, sliced out of the source and run on its own.
const src = readFileSync(resolve(__dirname, '../../js/auth.js'), 'utf8')
const a = src.indexOf('window.authCheckNewPassword=function')
const b = src.indexOf('\n};\n', a) + 4
const win: { authCheckNewPassword?: (p: unknown, c?: unknown) => string | null } = {}
runInNewContext(src.slice(a, b), { window: win })
const original = win.authCheckNewPassword!

describe('new-password policy: parity with js/auth.js authCheckNewPassword', () => {
  const ctx = { username: 'sara.ahmed', name: 'Sara Ahmed' }
  const pws: unknown[] = [
    '', 'short', 'elevenchars', 'twelvechars1', 'password1234', 'Password12345', 'groovy123456', 'GROOVY-2026-xx', 'sara.ahmed-9988', 'sara-ahmed-0000', 'aaaaaaaaaaaa', 'abababababab', 'abcabcabcabc',
    '123456789012', '210987654321', 'abcdefghijkl', 'zyxwvutsrqpo', 'correct horse battery staple', 'Tr0ub4dor&3-long', 'qwertyuiop12', 'ilovepakistan!!', 'x'.repeat(30), null, undefined, 12345678901234, 'pakistan1234',
    'kjhgfdsapoiu', 'kjhgfd7sapo2', 'KjhgfdSapoiu', 'kjhgfd!sapo#', 'KjhgfdSapo72', 'kjhgfd7sapo#', 'KJHGFD7SAPO#', 'correct horse battery staple 9',
  ]
  it('returns the same message (or null) for every candidate', () => {
    for (const p of pws) expect(checkNewPassword(p, ctx), String(p)).toBe(original(p, ctx))
  })
  it('same with no context', () => {
    for (const p of pws) expect(checkNewPassword(p), String(p)).toBe(original(p))
  })
  it('accepts a good long passphrase', () => {
    expect(checkNewPassword('river-lantern-45-mango', ctx)).toBeNull()
  })
  it('needs at least 3 of: capital letter, small letter, number, symbol', () => {
    const msg = 'Use at least 3 of: capital letter, small letter, number, symbol.'
    expect(checkNewPassword('kjhgfdsapoiu', ctx)).toBe(msg)
    expect(checkNewPassword('kjhgfd7sapo2', ctx)).toBe(msg)
    expect(checkNewPassword('KjhgfdSapo72', ctx)).toBeNull()
    expect(checkNewPassword('kjhgfd7sapo#', ctx)).toBeNull()
  })
})
