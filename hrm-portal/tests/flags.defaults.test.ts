// Every switch is ON by default; only an explicit off word turns one off; the read-only QA account never has a write switch on.
import { describe, it, expect } from 'vitest'
import { featureOn, envOn, FEATURE_ENV, WRITE_FEATURES, OFF_WORDS, DEFAULT_OFF_FEATURES, signupMode, type FeatureKey } from '@/config/flags'

const EVERY = Object.keys(FEATURE_ENV) as FeatureKey[]
const ALL = EVERY.filter((k) => !DEFAULT_OFF_FEATURES.includes(k)) // the default-off ones (the piece rate engine) have their own test below

describe('switches default ON', () => {
  it('every switch is on with nothing set (real build, not dev)', () => {
    for (const k of ALL) expect(featureOn(k, { dev: false, env: {} })).toBe(true)
    expect(signupMode({ devAllowed: false, env: undefined })).toBe('live')
  })
  it('live, on, 1, true, an empty string and any other value are ON', () => {
    for (const v of ['live', 'on', '1', 'true', '', 'yes', 'Live', ' LIVE ', 'enabled'])
      for (const k of ALL) expect(featureOn(k, { dev: false, env: { [FEATURE_ENV[k]]: v } })).toBe(true)
  })
  it('only off, 0, false, no, disabled (any case, spaces and quotes trimmed) turn a switch off', () => {
    expect(OFF_WORDS).toEqual(['off', '0', 'false', 'no', 'disabled'])
    for (const v of ['off', 'OFF', ' off ', '0', 'false', 'False', 'no', 'disabled', '"off"', "'0'"]) {
      expect(envOn(v)).toBe(false)
      for (const k of ALL) expect(featureOn(k, { dev: false, env: { [FEATURE_ENV[k]]: v } })).toBe(false)
      expect(signupMode({ devAllowed: false, env: v })).toBe('off')
    }
  })
  it('one switch off leaves every other one on', () => {
    const env = { VITE_HOLIDAYS_WRITE: 'off' }
    for (const k of ALL) expect(featureOn(k, { dev: false, env })).toBe(k !== 'holidaysWrite')
  })
  it('the 16 switch names are the documented ones', () => {
    expect(Object.values(FEATURE_ENV).sort()).toEqual([
      'VITE_ADVANCES_WRITE', 'VITE_ANNOUNCEMENTS', 'VITE_CORRECTIONS_WRITE', 'VITE_EMPLOYEES_WRITE', 'VITE_EXITS_WRITE', 'VITE_HOLIDAYS_WRITE',
      'VITE_KIOSK_REQUESTS', 'VITE_LOANS_WRITE', 'VITE_OVERTIME_WRITE', 'VITE_PAYROLL_WRITE', 'VITE_PIECE_RATES', 'VITE_POLICY_WRITE', 'VITE_RECRUITMENT_WRITE',
      'VITE_SELF_SERVICE', 'VITE_SHIFT_REQUESTS_WRITE', 'VITE_SHIFT_SETTINGS_WRITE',
    ])
  })
})

describe('the piece rate engine switch is the one that defaults OFF', () => {
  it('off with nothing set or any off word; on only with an explicit on word, or in the localhost simulation', () => {
    expect(DEFAULT_OFF_FEATURES).toEqual(['pieceRates'])
    for (const v of [undefined, '', 'off', '0', 'false', 'maybe']) expect(featureOn('pieceRates', { dev: false, env: v === undefined ? {} : { VITE_PIECE_RATES: v } })).toBe(false)
    for (const v of ['on', 'live', '1', 'true', ' ON ', '"on"']) expect(featureOn('pieceRates', { dev: false, env: { VITE_PIECE_RATES: v } })).toBe(true)
    expect(featureOn('pieceRates', { dev: true, env: {} })).toBe(true)
  })
})

describe('qa stays read-only whatever the build says', () => {
  it('no write switch is ever on for the read-only account (default, live, dev simulation)', () => {
    expect(WRITE_FEATURES.length).toBe(12)
    for (const k of WRITE_FEATURES) {
      expect(featureOn(k, { dev: false, env: {}, readOnly: true })).toBe(false)
      expect(featureOn(k, { dev: false, env: { [FEATURE_ENV[k]]: 'live' }, readOnly: true })).toBe(false)
      expect(featureOn(k, { dev: true, env: {}, readOnly: true })).toBe(false)
    }
  })
})
