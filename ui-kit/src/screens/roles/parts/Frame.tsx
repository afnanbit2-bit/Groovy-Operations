import type { ReactNode } from 'react'
import { ArrowRightLeft, CircleAlert, Info, LogOut, RefreshCw, ScrollText, UserPlus, WifiOff } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ToggleButton } from '@/components/ui/toggle-button'
import { warn, type FrameActions, type Vm } from '@/screens/roles/parts/types'

const ICONS: Record<string, typeof Info> = { people: UserPlus, cover: ArrowRightLeft, leaver: LogOut, log: ScrollText }

// The page around every tab: title, who you are giving as, the tabs whose flag is on, and the states before there is a list to draw.
export function Frame<B>({ vm, actions: a, children }: { vm: Vm<B>; actions: FrameActions; children: (body: B) => ReactNode }) {
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-1 pb-32 text-foreground sm:pb-24" data-testid="kit-roles" data-tab={vm.tab} data-state={vm.state} aria-busy={vm.loading}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold sm:text-2xl">Roles: give, remove, cover</h1>
          {vm.who ? <p className="text-sm text-muted-foreground">Giving as {vm.who}</p> : null}
        </div>
        <Button variant="outline" disabled={vm.loading || !!vm.busy} onClick={a.retry} data-testid="refresh"><RefreshCw aria-hidden className={vm.loading ? 'animate-spin motion-reduce:animate-none' : ''} />Refresh</Button>
      </header>
      {vm.tabs.length > 1 ? (
        <nav aria-label="Roles" className="flex gap-1.5 overflow-x-auto p-1">
          {vm.tabs.map(t => { const Icon = ICONS[t.id] || Info; return <ToggleButton key={t.id} pressed={t.id === vm.tab} onClick={() => a.tab(t.id)} data-testid={'tab-' + t.id}><Icon aria-hidden />{t.label}</ToggleButton> })}
        </nav>
      ) : null}
      {vm.look ? <Alert data-testid="look"><Info aria-hidden /><AlertTitle>Look only</AlertTitle><AlertDescription>This login can open every tab. It cannot give, remove or cover a role.</AlertDescription></Alert> : null}
      {vm.state === 'loading' ? <Card data-testid="loading"><CardHeader><Skeleton className="h-5 w-32" /></CardHeader><CardContent className="space-y-3" role="status" aria-label="Loading">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-9 w-full" />)}</CardContent></Card>
        : vm.state === 'off' ? <Alert data-testid="off"><Info aria-hidden /><AlertTitle>Roles are not switched on yet</AlertTitle><AlertDescription>Nothing can be given or removed here until they are. Access works as before.</AlertDescription></Alert>
        : vm.state !== 'ready' || !vm.body ? <Failed offline={vm.state === 'offline'} text={vm.error} busy={vm.loading} retry={a.retry} />
        : <>
          {vm.error ? <Alert className={warn} data-testid="old"><CircleAlert aria-hidden /><AlertTitle>This list may be old</AlertTitle><AlertDescription>{vm.error} The last list is shown. Press Refresh to read it again.</AlertDescription></Alert> : null}
          {children(vm.body)}
        </>}
    </div>
  )
}

export function Failed({ offline, text, busy, retry }: { offline?: boolean; text: string; busy?: boolean; retry: () => void }) {
  return (
    <Alert variant="destructive" data-testid="failed">{offline ? <WifiOff aria-hidden /> : <CircleAlert aria-hidden />}<AlertTitle>{offline ? 'You are offline' : 'The list could not be read'}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-2">{offline ? 'Connect to the internet and try again.' : text}<Button variant="outline" className="text-foreground" disabled={busy} onClick={retry} data-testid="retry">Try again</Button></AlertDescription></Alert>
  )
}

// What a save answered when it was refused: the server's own words, inside the dialog that asked.
export function Refused({ text }: { text: string }) {
  return text ? <Alert variant="destructive" data-testid="refused"><CircleAlert aria-hidden /><AlertTitle>Not saved</AlertTitle><AlertDescription>{text}</AlertDescription></Alert> : null
}
