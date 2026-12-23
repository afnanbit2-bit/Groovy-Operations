import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { EMULATOR_ON, EMULATOR_CONFIG, emulatorAuth, emulatorFirestore, emulatorDatabase } from '@/auth/emulator'

describe('the simulation-rig emulator switch (build-time only)', () => {
  it('is OFF by default: VITE_USE_EMULATOR is not set in a normal build or test run', () => {
    expect(import.meta.env.VITE_USE_EMULATOR).toBeUndefined()
    expect(EMULATOR_ON).toBe(false)
  })
  it('only ever points at a demo- project with a fake key', () => {
    expect(EMULATOR_CONFIG.projectId.startsWith('demo-')).toBe(true)
    expect(EMULATOR_CONFIG.apiKey).toBe('demo-emulator-key')
  })
  it('refuses to connect on a host that is not localhost', () => {
    const real = window.location
    Object.defineProperty(window, 'location', { value: { ...real, hostname: 'groovyoperations.netlify.app' }, configurable: true })
    try {
      expect(() => emulatorAuth({} as never)).toThrow(/localhost only/)
      expect(() => emulatorFirestore({} as never)).toThrow(/localhost only/)
      expect(() => emulatorDatabase({} as never)).toThrow(/localhost only/)
    } finally {
      Object.defineProperty(window, 'location', { value: real, configurable: true })
    }
  })
  it('is read from the build variable only: no URL or storage switch in the module', () => {
    const src = readFileSync(join(process.cwd(), 'src/auth/emulator.ts'), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
    expect(src).not.toMatch(/location\.search|URLSearchParams|localStorage|sessionStorage/)
  })
})
