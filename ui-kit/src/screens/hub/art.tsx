import type { CSSProperties } from 'react'
import { isAgentKey, personOf } from './data'

// Placeholder art: flat garment silhouettes instead of product photos, coloured initials instead of face photos.
export type Kind = 'hoodie' | 'tee' | 'cargo' | 'jacket' | 'generic'   // generic = an order whose lines are not known: a folded garment
const TONE: Record<string, [string, string]> = { black: ['#1d1d1f', '#e9e9ea'], navy: ['#22305a', '#e4e8f3'], grey: ['#8b8e95', '#eceef0'], olive: ['#5c6340', '#eaecdf'], white: ['#f6f6f4', '#dcdcd8'] }
export const ART: Record<string, [Kind, string]> = {
  '48213': ['hoodie', 'black'], '48190': ['hoodie', 'navy'], '48177': ['cargo', 'grey'], '48102': ['jacket', 'olive'], '48061': ['tee', 'white'], '47955': ['hoodie', 'black'],
  '48044': ['tee', 'white'], '48031': ['cargo', 'grey'], '47988': ['hoodie', 'navy'], '47971': ['jacket', 'olive'], '47950': ['tee', 'white'], '47902': ['hoodie', 'black'], '47889': ['cargo', 'grey'],
}

export function Garment({ kind, tone, size = 48, className = '' }: { kind: Kind; tone: string; size?: number; className?: string }) {
  const [c, bg] = TONE[tone] ?? TONE.black
  const sh = 'rgba(255,255,255,.18)'
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={`shrink-0 rounded-xl ${className}`} style={{ background: bg }} role="img" aria-label={`${tone} ${kind}, placeholder`}>
      {kind === 'tee' && <path d="M30 20 L42 15 Q50 24 58 15 L70 20 L90 36 L80 48 L70 42 L70 86 L30 86 L30 42 L20 48 L10 36 Z" fill={c} stroke="#0002" />}
      {kind === 'hoodie' && <><path d="M32 26 Q50 14 68 26 L92 62 L80 70 L70 54 L70 88 L30 88 L30 54 L20 70 L8 62 Z" fill={c} stroke="#0002" /><path d="M38 24 Q50 38 62 24 Q50 8 38 24Z" fill={sh} /><rect x="40" y="62" width="20" height="12" rx="3" fill={sh} /></>}
      {kind === 'cargo' && <><path d="M30 12 L70 12 L75 90 L56 90 L50 44 L44 90 L25 90 Z" fill={c} stroke="#0002" /><rect x="31" y="52" width="10" height="12" rx="2" fill={sh} /><rect x="59" y="52" width="10" height="12" rx="2" fill={sh} /></>}
      {kind === 'generic' && <><rect x="22" y="30" width="56" height="44" rx="7" fill={c} stroke="#0002" /><path d="M22 42 L78 42" stroke={sh} strokeWidth="2" /><rect x="40" y="22" width="20" height="10" rx="4" fill={c} stroke="#0002" /></>}
      {kind === 'jacket' && <><path d="M30 16 L44 12 L50 22 L56 12 L70 16 L90 58 L78 64 L70 48 L70 88 L30 88 L30 48 L22 64 L10 58 Z" fill={c} stroke="#0002" /><path d="M50 22 L50 88" stroke={sh} strokeWidth="2" /></>}
    </svg>
  )
}
export function Tile({ id, size = 48 }: { id: string; size?: number }) {
  const a = ART[id] ?? ART['48213']
  return <Garment kind={a[0]} tone={a[1]} size={size} />
}

// Group identity: a hue per group. Never used for status, and none of them is red.
export const GH: Record<string, number> = { csr: 305, perf: 235, ops: 275, own: 70 }
export const gv = (id: string) => ({ '--gh': GH[id] ?? 70 }) as CSSProperties

// A person's name colour: hashed into 60..300 so no name is ever red.
export const hue = (k: string) => { let n = 0; for (const ch of k) n = (n * 31 + ch.charCodeAt(0)) % 240; return 60 + n }
export function Face({ k, size = 36, here = false }: { k: string; size?: number; here?: boolean }) {
  const p = personOf(k); const ag = isAgentKey(k)
  return (
    <span className="relative inline-grid shrink-0 place-items-center rounded-full font-semibold" style={{ width: size, height: size, fontSize: size * 0.34, background: ag ? 'var(--hub-accent)' : `oklch(0.9 0.07 ${hue(k)})`, color: ag ? 'oklch(0.15 0 0)' : `oklch(0.32 0.09 ${hue(k)})` }} title={p.n}>
      {ag ? 'AI' : p.i}
      {here ? <span className="absolute -end-0.5 -bottom-0.5 size-3 rounded-full border-2 border-card bg-success" /> : null}
    </span>
  )
}
