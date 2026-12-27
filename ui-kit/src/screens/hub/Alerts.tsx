import { useSyncExternalStore } from 'react'
import { BellIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'

// The quiet "alerts on this phone" line of Hub (js/hub-push.js decides when it shows; nothing here asks the browser for anything). The browser's own permission
// question appears only after the person taps "Turn on". With no push key in the app the controller says 'hidden' and this renders nothing at all.
export type AlertState = { status: 'hidden' | 'ask' | 'ios' | 'busy' | 'on' | 'blocked' | 'error' }
export type Alerts = { getState: () => AlertState; subscribe: (fn: () => void) => () => void; enable: () => void; disable: () => void; dismiss: () => void }

export default function AlertsBar({ alerts }: { alerts: Alerts }) {
  const s = useSyncExternalStore(alerts.subscribe, alerts.getState)
  const st = s.status
  if (st === 'hidden') return null
  const text = st === 'ask' ? 'Turn on alerts on this phone' : st === 'busy' ? 'Turning on alerts…' : st === 'on' ? 'Alerts are on for this phone' : st === 'blocked' ? 'Alerts are blocked in this browser’s settings' : st === 'error' ? 'Alerts could not be turned on' : 'To get alerts on an iPhone, add Hub to your Home Screen first: tap Share, then Add to Home Screen'
  return (
    <div role="status" data-testid="hub-alerts" data-state={st} className="flex shrink-0 items-center gap-2 border-b bg-muted/50 px-3 py-1.5 text-sm lg:px-4">
      <BellIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 text-muted-foreground">{text}</span>
      {st === 'ask' ? <><Button size="sm" data-testid="hub-alerts-on" onClick={alerts.enable}>Turn on</Button><Button size="sm" variant="ghost" data-testid="hub-alerts-later" onClick={alerts.dismiss}>Not now</Button></> : null}
      {st === 'error' ? <Button size="sm" data-testid="hub-alerts-on" onClick={alerts.enable}>Try again</Button> : null}
      {st === 'on' ? <Button size="sm" variant="ghost" data-testid="hub-alerts-off" onClick={alerts.disable}>Turn off</Button> : null}
      {st === 'ios' || st === 'blocked' || st === 'error' ? <Button size="sm" variant="ghost" data-testid="hub-alerts-later" onClick={alerts.dismiss}>OK</Button> : null}
    </div>
  )
}
