import { AlertTriangle, RefreshCw, Zap } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { segmentTabClass } from '@/components/ui/toggle-button'
import { num } from '@/logic/courier.js'

// The frame every PostEx view shares: the sync bar, the five tabs, and the states "could not be read" and "no parcels". Moved out of Postex.tsx unchanged.
export type FrameVm = { error: string; parcels: number; syncedAgo: string; syncing: boolean; wrote: number }
export type FrameActions = { sync: () => void; retry: () => void; tab: (t: string) => void }
const TABS = [['overview', 'Overview'], ['pipeline', 'Pipeline'], ['cohort', 'Return rate'], ['cod', 'COD'], ['cpr', 'CPR']] as const

function SyncBar({ vm, a }: { vm: FrameVm; a: FrameActions }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-primary px-4 py-3 text-primary-foreground" data-testid="px-sync">
      <div className="flex min-w-0 items-center gap-3"><Zap aria-hidden className="size-5 shrink-0" /><div><div className="font-semibold">PostEx courier data</div><div className="text-sm" data-testid="px-sync-text">{num(vm.parcels)} parcels cached · synced {vm.syncedAgo}</div></div></div>
      <Button size="sm" variant="secondary" className="h-11 sm:h-10" disabled={vm.syncing} onClick={a.sync} data-testid="px-sync-btn"><RefreshCw aria-hidden className={vm.syncing ? 'animate-spin' : ''} />{vm.syncing ? 'Syncing...' : 'Sync now'}</Button>
    </div>
  )
}

export function PostexFrame({ vm, actions, tab, onTab, testid, children }: { vm: FrameVm; actions: FrameActions; tab: string; onTab: (t: string) => void; testid: string; children: React.ReactNode }) {
  return (
    <div data-testid={testid} className="flex flex-col gap-4 pb-32 text-foreground sm:pb-24">
      <SyncBar vm={vm} a={actions} />
      {vm.error ? (
        <Alert variant="destructive" data-testid="px-error"><AlertTriangle aria-hidden /><AlertTitle>The courier data could not be read</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">({vm.error}). This is not an empty list. If this mentions permissions, the postex_orders read rule needs publishing. <Button size="sm" variant="outline" className="h-11 sm:h-10 text-foreground" onClick={actions.retry} data-testid="px-retry"><RefreshCw aria-hidden />Try again</Button></AlertDescription></Alert>
      ) : vm.parcels === 0 ? (
        <div role="status" data-testid="px-empty" className="flex flex-col items-center gap-2 py-8 text-center text-sm text-muted-foreground">
          <span className="font-medium text-foreground">{vm.wrote ? 'Synced ' + num(vm.wrote) + ' parcels, but this account cannot read them yet.' : 'No PostEx parcels synced yet.'}</span>
          {vm.wrote ? 'The last sync wrote ' + num(vm.wrote) + ' parcels but the app read back 0: the postex_orders read rule needs publishing. Then press Sync now or reload.' : 'Press Sync now, or the scheduled sync will pull them within a few hours.'}
        </div>
      ) : (
        <>
          <div role="tablist" aria-label="PostEx views" className="flex w-full gap-1 overflow-x-auto rounded-lg bg-muted p-1 sm:w-fit">
            {TABS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} data-tab={k} className={segmentTabClass(tab === k)} onClick={() => { if (k !== tab) onTab(k) }}>{l}</button>)}
          </div>
          {children}
        </>
      )}
    </div>
  )
}
