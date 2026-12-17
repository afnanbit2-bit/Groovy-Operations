// Profile field rules. Mirrors js/profile.js so a value the portal writes is one the main app would also have written:
//  - about: whitespace collapsed, trimmed, max 240 (js/profile.js:72 _profTrim, :601)
//  - photoUrl: only an https://res.cloudinary.com/... URL (js/profile.js:132 _profPhotoUrl)
// Additive fields (written by the portal only; the main app ignores them): banner {a,b} two #rrggbb colours, askMe up to 5 chips.
export const ABOUT_MAX = 240
export const ASK_MAX = 5
export const ASK_LEN = 28

export function trimField(v: unknown, max: number): string {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max)
}

const HEX = /^#[0-9a-f]{6}$/i
export function validHex(v: unknown): string {
  const s = String(v ?? '').trim()
  return HEX.test(s) ? s.toLowerCase() : ''
}

/** js/profile.js:132 */
export function photoUrlOk(u: unknown): string {
  const s = String(u ?? '').trim()
  return /^https:\/\/res\.cloudinary\.com\/[A-Za-z0-9_\-./%,:]+$/.test(s) ? s : ''
}

export interface Banner {
  a: string
  b: string
}
export function sanitizeBanner(g: unknown): Banner | null {
  if (!g || typeof g !== 'object') return null
  const a = validHex((g as Banner).a)
  const b = validHex((g as Banner).b)
  return a && b ? { a, b } : null
}

export function bannerCss(g: Banner | null | undefined): string {
  const ok = sanitizeBanner(g)
  return ok ? `linear-gradient(135deg,${ok.a},${ok.b})` : ''
}

export function sanitizeAsk(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  const out: string[] = []
  for (const x of list) {
    const t = trimField(x, ASK_LEN)
    if (t && !out.some((o) => o.toLowerCase() === t.toLowerCase())) out.push(t)
    if (out.length >= ASK_MAX) break
  }
  return out
}

/** The mock's eight banner presets (portal-mock/views-core.js GRADS): [name, colour a, colour b]. */
export const BANNER_PRESETS: Array<[string, string, string]> = [
  ['Sunset', '#f97316', '#ec4899'],
  ['Ocean', '#0ea5e9', '#6366f1'],
  ['Lagoon', '#10b981', '#0ea5e9'],
  ['Meadow', '#22c55e', '#a3e635'],
  ['Orchid', '#8b5cf6', '#ec4899'],
  ['Ember', '#f59e0b', '#ef4444'],
  ['Slate', '#475569', '#0f172a'],
  ['Berry', '#e11d48', '#7c3aed'],
]
export function presetBanner(i: number): Banner {
  const x = BANNER_PRESETS[((i % 8) + 8) % 8]
  return { a: x[1], b: x[2] }
}
