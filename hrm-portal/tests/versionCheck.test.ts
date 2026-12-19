import { describe, it, expect } from 'vitest'
import { decideSwap, isForced, parseVersion } from '@/logic/versionCheck'

const A = '1760000000-aaaaaaa'
const B = '1760000500-bbbbbbb'
const served = (build: string, min = '0') => ({ build, min })
const idle = { dirty: false, dialog: false, busy: false }

describe('parseVersion', () => {
  it('reads the marker', () => expect(parseVersion('{"build":"1-abc","min":"0"}')).toEqual({ build: '1-abc', min: '0' }))
  it('accepts a numeric min', () => expect(parseVersion('{"build":"x","min":5}')?.min).toBe('5'))
  it.each(['', 'not json', '<html></html>', '{}', '{"build":""}', '{"build":7}', 'null', '[]', '{"build":"a b"}'])('garbage %j is no information', (t) => {
    expect(parseVersion(t)).toBeNull()
  })
})

describe('isForced', () => {
  it('blank / 0 never forces', () => {
    expect(isForced(A, '')).toBe(false)
    expect(isForced(A, '0')).toBe(false)
  })
  it('forces only when the running number is below min', () => {
    expect(isForced(A, '1760000001')).toBe(true)
    expect(isForced(B, '1760000001')).toBe(false)
    expect(isForced('dev', '1760000001')).toBe(false)
  })
})

describe('decideSwap', () => {
  it('same build is a no-op', () => expect(decideSwap({ running: A, served: served(A), ...idle })).toEqual({ pending: false, forced: false, swap: false }))
  it('no information (offline, 403, garbage) is a no-op', () => expect(decideSwap({ running: A, served: null, ...idle }).pending).toBe(false))
  it('unknown running build is a no-op', () => expect(decideSwap({ running: null, served: served(B), ...idle }).pending).toBe(false))
  it('a different build is pending, and swaps at once when idle', () => expect(decideSwap({ running: A, served: served(B), ...idle })).toEqual({ pending: true, forced: false, swap: true }))
  it('a dirty form blocks the idle swap', () => expect(decideSwap({ running: A, served: served(B), ...idle, dirty: true })).toEqual({ pending: true, forced: false, swap: false }))
  it('an open dialog blocks the idle swap', () => expect(decideSwap({ running: A, served: served(B), ...idle, dialog: true }).swap).toBe(false))
  it('a busy save blocks the idle swap', () => expect(decideSwap({ running: A, served: served(B), ...idle, busy: true }).swap).toBe(false))
  it('navigation swaps even when dirty or in a dialog', () => {
    expect(decideSwap({ running: A, served: served(B), dirty: true, dialog: true, busy: true, navigating: true }).swap).toBe(true)
  })
  it('navigation with no new build does nothing', () => expect(decideSwap({ running: A, served: served(A), dirty: false, dialog: false, navigating: true }).swap).toBe(false))
  it('min forces, with the same safety rules', () => {
    expect(decideSwap({ running: A, served: served(B, '1760000100'), ...idle })).toEqual({ pending: true, forced: true, swap: true })
    expect(decideSwap({ running: A, served: served(B, '1760000100'), ...idle, dirty: true }).swap).toBe(false)
  })
  it('a rollback (older build served) swaps too, and the new running id ends it', () => {
    expect(decideSwap({ running: B, served: served(A), ...idle }).swap).toBe(true)
    expect(decideSwap({ running: A, served: served(A), ...idle }).pending).toBe(false)
  })
  it('not ready blocks every swap', () => expect(decideSwap({ running: A, served: served(B), ...idle, navigating: true, ready: false }).swap).toBe(false))
})
