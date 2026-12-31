import { useMemo, useState } from 'react'
import { EyeOff, Target } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { approveOn, dayLine, greeting, hiddenText, isLookOnly, scopeLabel, tierLabel, viewFor } from '@/logic/dashboard.js'
import { DashCtx, NotAvailable } from './dashboard/parts'
import { CuttingView, DesignView, FulfilView, HelperView, MoneyExtra, OpsView, OwnerView, QcView, SalesView, StaffView, StoreView, SupportView, TeamView } from './dashboard/views'
import type { DashAction, DashModel } from './dashboard/types'

// The role dashboard: a read-only VIEW of the dash-summary response (docs/claude/dashboard-scope.md). It draws the view the response's
// scope picks (src/logic/dashboard.js), never decides who sees what, and writes nothing. Buttons ask the page through `onAction`.
const VIEW = { owner: OwnerView, ops: OpsView, qc: QcView, cutting: CuttingView, fulfil: FulfilView, support: SupportView, store: StoreView, sales: SalesView, design: DesignView, staff: StaffView, helper: HelperView, team: TeamView }

type SendApprove = (body: unknown) => Promise<{ status: number | null; body: unknown }>

// loanApprove (default off) switches the loan Approve button on, for rows whose response carries `approve`; sendApprove posts to the command, onRefresh reads the list again.
export default function Dashboard({ model, onAction, defaultNotes = false, loanApprove = false, sendApprove, onRefresh }: { model: DashModel; onAction?: (a: DashAction) => void; defaultNotes?: boolean; loanApprove?: boolean; sendApprove?: SendApprove; onRefresh?: () => void }) {
  const [notes, setNotes] = useState(defaultNotes)
  const ctx = useMemo(() => ({ notes, onAction: onAction || (() => {}), loan: { enabled: approveOn(model, loanApprove, typeof sendApprove === 'function'), send: sendApprove, refresh: onRefresh } }), [notes, onAction, loanApprove, sendApprove, onRefresh, model])
  if (!model || !model.scope) {
    return <div data-testid="kit-dashboard" className="@container mx-auto max-w-3xl p-1 text-foreground"><NotAvailable why="The dashboard could not be loaded." /></div>
  }
  const view = viewFor(model.scope, model.me) as keyof typeof VIEW
  const View = VIEW[view]
  const name = model.me?.name || ''
  return (
    <DashCtx.Provider value={ctx}>
      <div data-testid="kit-dashboard" data-view={view} className="@container mx-auto flex w-full min-w-0 max-w-[1400px] flex-col gap-4 p-1 pb-24 text-foreground sm:pb-16">
        <div className="flex min-w-0 flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold tracking-tight">{greeting(model.generatedAt, name)}</h2>
            <p className="text-sm text-muted-foreground">{dayLine(model.generatedAt, model.me?.designation)}</p>
          </div>
          {isLookOnly(model) ? <Badge variant="outline" className="h-auto whitespace-normal text-start" data-testid="look-only">Look only: nothing here can be saved or approved</Badge> : null}
          <label className="flex cursor-pointer items-center gap-2 whitespace-nowrap text-xs text-muted-foreground"><Switch size="sm" checked={notes} onCheckedChange={setNotes} aria-label="Review notes" data-testid="notes-switch" />Review notes</label>
        </div>
        {notes ? (
          <div className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-3 py-2.5 text-sm" data-testid="scope">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5"><Badge variant="outline" className="h-auto max-w-full gap-1 whitespace-normal text-start"><Target aria-hidden className="size-3" />Scope: {scopeLabel(model.scope, model)}</Badge><span className="text-xs text-muted-foreground">{tierLabel(model.scope.tier)}</span></div>
            <div className="flex items-start gap-2 text-xs text-muted-foreground"><EyeOff aria-hidden className="mt-0.5 size-3.5 shrink-0" /><span className="min-w-0"><b className="font-medium text-foreground">Hidden from you:</b> {hiddenText(view)}</span></div>
          </div>
        ) : null}
        <div key={view} className="flex min-w-0 flex-col gap-4"><View model={model} />{view !== 'owner' && view !== 'ops' ? <MoneyExtra model={model} /> : null}</div>
      </div>
    </DashCtx.Provider>
  )
}
