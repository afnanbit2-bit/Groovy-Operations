// PAvatar, GradeBadge, PersonLink, DeltaLine: the small shared pieces of the Vue views.
import { useNavigate } from 'react-router'
import { findItem, itemAllowed } from '@hrm/nav'
import { gradeNumber, GRADE_TIPS } from '@hrm/logic/grade'
import { monthRangeLink, personReportLocation, deltaOf, type Stat2 } from '@hrm/logic/reports'
import { FMT } from '@hrm/logic/charts'
import { useAttendanceStore } from '@hrm/stores/attendance'
import { cn } from '@kit/lib/utils'
import { useStoreState, useVue } from '~/bridge'
import { session } from '~/shell/session'

const HUES = ['#4f6d8f', '#7a5c8f', '#8f6a4f', '#4f8f7a', '#8f4f64', '#6b8f4f', '#5a5fa8']
/** The avatar: initials on a hashed colour (PAvatar.vue; the photo branch is the same cloudinary-only rule). */
export function PAvatar({ name, size = 32, photo = '' }: { name: string; size?: number; photo?: string }) {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const p = (name || '?').split(' ')
  const initials = ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase()
  if (/^https:\/\/res\.cloudinary\.com\/|^blob:/.test(photo)) return <img src={photo} alt={name} width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  return <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white" style={{ width: size, height: size, fontSize: Math.round(size * 0.38), background: HUES[h % HUES.length] }}>{initials}</span>
}

const GRADE_CLASS: Record<number, string> = {
  1: 'bg-muted text-foreground border-border',
  2: 'bg-warning-soft text-warning-soft-foreground border-warning/40',
  3: 'bg-warning text-warning-foreground border-warning',
  4: 'bg-accent text-accent-foreground border-ring',
  5: 'bg-primary text-primary-foreground border-primary',
}
/** A person with no readable stored grade gets NO badge (never a guessed one). The Vue shield art is a sprite in the old shell; here it is a small shield-shaped chip. */
export function GradeBadge({ grade, size = 24, focal = false, self = false }: { grade: unknown; size?: number; focal?: boolean; self?: boolean }) {
  const n = gradeNumber(grade)
  if (!n) return null
  return <span role="img" tabIndex={0} data-testid="grade-badge" data-g={n} data-focal={focal ? '1' : '0'} data-self={self ? '1' : '0'} aria-label={`Grade P${n}: ${GRADE_TIPS[n][1]}`} title={`Grade P${n}: ${GRADE_TIPS[n][1]}`} className={cn('inline-flex shrink-0 items-center justify-center rounded-md border font-semibold', GRADE_CLASS[n])} style={{ minWidth: size, height: size, fontSize: Math.max(10, Math.round(size * 0.46)) }}>P{n}</span>
}

/** A name that opens the Reports attendance report for that person, for people who may open Reports; the plain bold name otherwise. */
export function PersonLink({ id, name, month }: { id: string; name: string; month?: string }) {
  const navigate = useNavigate()
  const role = useVue(session.role)
  const today = useStoreState(useAttendanceStore, (a) => a.today)
  const item = findItem('reports')
  const can = !!item && itemAllowed(item, role)
  if (!can) return <b>{name}</b>
  return (
    <button type="button" data-testid="person-link" title={'Open ' + name + ' in Reports'} className="min-h-6 cursor-pointer text-left font-semibold underline-offset-2 hover:underline" onClick={() => {
      const loc = personReportLocation(id, month ? monthRangeLink(month, today) : 'this')
      navigate({ pathname: loc.path, search: '?' + new URLSearchParams(loc.query as Record<string, string>).toString() })
    }}>{name}</button>
  )
}

/** "Up 5% vs 1 Nov to 17 Nov" (DeltaLine.vue). Nothing is drawn when there is no earlier period to compare with. */
export function DeltaLine({ stat, vs }: { stat: Stat2; vs?: string }) {
  const d = deltaOf(stat, (f, v) => FMT[f](v))
  if (d.kind === 'none') return <span className="text-xs text-muted-foreground">No earlier period</span>
  const up = d.text.startsWith('Up')
  const tone = d.kind === 'good' ? 'text-success-soft-foreground' : d.kind === 'bad' ? 'text-destructive' : 'text-muted-foreground'
  return (
    <>
      <span data-testid="delta" className={cn('inline-flex items-center gap-1 text-xs font-medium', tone)}>
        {d.kind !== 'flat' || d.text !== 'No change' ? <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d={up ? 'M5 1.5 9 7.5H1z' : 'M5 8.5 1 2.5h8z'} fill="currentColor" /></svg> : null}{d.text}
      </span>
      {vs ? <span className="text-xs text-muted-foreground"> {vs}</span> : null}
    </>
  )
}
