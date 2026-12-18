import { describe, it, expect } from 'vitest'
import { checkUsername, USERNAME_MSG } from '@/logic/username'

describe('username rules (auth-plan 19 + approved mock)', () => {
  it('accepts 3 to 20 of a-z 0-9 . _', () => {
    for (const u of ['abc', 'worker.a', 'worker_b', 'a1.b2_c3', 'x'.repeat(20), '123']) expect(checkUsername(u).ok, u).toBe(true)
  })
  it('too short or too long', () => {
    for (const u of ['a', 'ab', 'x'.repeat(21)]) expect(checkUsername(u)).toEqual({ ok: false, msg: USERNAME_MSG.len })
  })
  it('bad characters (uppercase, space, dash, symbols, non-ASCII)', () => {
    for (const u of ['Worker', 'work er', 'work-er', 'work@er', 'wörker', 'work/er', 'سارہ123']) expect(checkUsername(u), u).toEqual({ ok: false, msg: USERNAME_MSG.chars })
  })
  it('taken, ignoring case, wins over bad characters like the mock', () => {
    expect(checkUsername('ammar', ['Ammar'])).toEqual({ ok: false, msg: USERNAME_MSG.taken })
    expect(checkUsername('Ammar', ['ammar'])).toEqual({ ok: false, msg: USERNAME_MSG.taken })
  })
  it('empty gives no message', () => {
    expect(checkUsername('')).toEqual({ ok: false, msg: '' })
  })
})
