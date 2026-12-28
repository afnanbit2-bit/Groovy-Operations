// Small shared pieces for the hiring screens: a labelled plain list row cell, the "mark" for money, and the status pill with the logic module's theme.
import type { ReactNode } from 'react'
import { Pill } from '~/ui/Pill'
import { OP_THEME, CH_THEME, STAGE_THEME } from '@hrm/logic/recruitment'

export const OpPill = ({ s, ...r }: { s: string } & React.HTMLAttributes<HTMLSpanElement>) => <Pill tone={OP_THEME[s]} {...r}>{s}</Pill>
export const ChPill = ({ s }: { s: string }) => <Pill tone={CH_THEME[s]}>{s}</Pill>
export const StagePill = ({ s, ...r }: { s: string } & React.HTMLAttributes<HTMLSpanElement>) => <Pill tone={STAGE_THEME[s]} {...r}>{s}</Pill>
/** A cell that shows its own caption on a phone (the Vue rows do the same with .hr-lbl). */
export const Cell = ({ label, className, children }: { label: string; className?: string; children: ReactNode }) => (
  <div className={'min-w-0 ' + (className ?? '')}><span className="mb-0.5 block text-xs text-muted-foreground md:hidden">{label}</span>{children}</div>
)
export const DENIED_NEEDS = 'Owners and managers only.'

import { NeedsRules } from '~/ui/Empty'
import { Banner } from '~/ui/Banner'
import { Loading } from '~/ui/Loading'

/** The three states every recruitment screen shares (not staff, loading, denied, error). Returns null when the screen should draw its content. */
export function recruitGate(rs: { isStaff: boolean; status: string }, what: string, testid: string): React.ReactElement | null {
  if (!rs.isStaff) return <div className="mx-auto max-w-5xl" data-testid="recruit-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something here." /></div>
  if (rs.status === 'idle' || rs.status === 'loading') return <div className="mx-auto max-w-5xl" data-testid={testid}><Loading label={'Loading ' + what} /></div>
  if (rs.status === 'denied') return <div className="mx-auto max-w-5xl" data-testid={testid}><NeedsRules title="Recruitment is not switched on on the server yet" text="The server refused the read: the recruitment collections have no published rules yet, or this login is not allowed. Nothing was loaded or saved." flag="VITE_RECRUITMENT_WRITE" /></div>
  if (rs.status === 'error') return <div className="mx-auto max-w-5xl" data-testid={testid}><Banner tone="red">Could not load the {what}. Check your connection and try again.</Banner></div>
  return null
}
