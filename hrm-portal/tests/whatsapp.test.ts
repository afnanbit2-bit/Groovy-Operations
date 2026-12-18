import { describe, it, expect } from 'vitest'
import { waNumber, waLink, waText, numbersDiffer } from '@/logic/whatsapp'

describe('WhatsApp hand-over uses the number ON FILE', () => {
  it('normalises a Pakistan mobile to wa.me digits', () => {
    expect(waNumber('0300 0000000')).toBe('923000000000')
    expect(waNumber('+92 300 0000000')).toBe('923000000000')
    expect(waNumber('0092 300 0000000')).toBe('923000000000')
  })
  it('refuses a number that is too short, and an empty one', () => {
    expect(waNumber('0300')).toBe('')
    expect(waNumber('')).toBe('')
    expect(waLink('', 'hi')).toBe('')
  })
  it('link carries the encoded message', () => {
    const t = waText('Worker A', 'worker.a', 'HR-4821-7Q')
    expect(t).toContain('HR-4821-7Q')
    expect(t).toContain('48 hours')
    expect(waLink('0300 0000000', t)).toBe('https://wa.me/923000000000?text=' + encodeURIComponent(t))
  })
  it('detects typed vs on-file difference, and says nothing when no number is on file', () => {
    expect(numbersDiffer('0300 0000000', '0300 0000000')).toBe(false)
    expect(numbersDiffer('0300 0000000', '0300 9999999')).toBe(true)
    expect(numbersDiffer('0300 0000000', '')).toBe(false)
  })
})
