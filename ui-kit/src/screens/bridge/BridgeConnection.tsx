import { AlertTriangle, CircleHelp, FlaskConical, PlugZap } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { StatusChip } from '@/components/StatusChip'
import { Portal } from '@/screens/bridge/parts/Portal'
import { Facts, Section } from '@/screens/courier/parts/blocks'

// Courier Settings, the Bridge card. It only shows what the server reports; the booking switch is set in Netlify and cannot be changed from the app.
type Vm = { look: boolean; status: string; checking: boolean; hasCreds: boolean | null; bookingLive: boolean | null; syncWrite: boolean | null; detail: string; busy: boolean; out: string; portal: string; lastSync: string; lastTest: string }
const onOff = (v: boolean | null) => (v == null ? <Badge variant="outline" className="h-auto py-1">Unknown</Badge> : v ? <StatusChip tone="cleared" label="Live" /> : <Badge variant="outline" className="h-auto py-1">Off</Badge>)
const HEAD: Record<string, { t: string; x: string }> = {
  connected: { t: 'Connected, booking is live', x: 'Booking makes real parcels with real COD.' },
  standin: { t: 'Stand-in mode', x: 'Booking makes test numbers only.' },
  none: { t: 'Not set up', x: 'The client ID or token is missing in Netlify. Live booking is blocked. Stand-in booking still works for practice.' },
}

export default function BridgeConnection({ vm, actions: a }: { vm: Vm; actions: { act: (n: string) => void } }) {
  const h = HEAD[vm.status] || (vm.checking ? { t: 'Checking the connection', x: 'One moment.' } : { t: 'Could not read the connection status', x: vm.detail || 'The server did not answer. Try Test connection.' })
  const warn = vm.status === 'standin' || vm.status === 'none', Icon = vm.status === 'connected' ? PlugZap : vm.status === 'standin' ? FlaskConical : vm.status === 'none' ? AlertTriangle : CircleHelp
  return (
    <div data-testid="kit-brg-conn" data-status={vm.status} className="text-foreground">
      <Section title="Bridge connection">
        {vm.look ? <p role="status" className="text-[15px] text-muted-foreground">Look only: the connection is checked by the people who can book. This login does not call Bridge.</p>
          : <Alert className={warn ? 'border-transparent bg-warning-soft text-warning-soft-foreground *:data-[slot=alert-description]:text-warning-soft-foreground' : ''}><Icon aria-hidden /><AlertTitle>{h.t}</AlertTitle><AlertDescription>{h.x}</AlertDescription></Alert>}
        <Facts rows={vm.look ? [['Last sync', vm.lastSync]] : [
          ['Client ID and token', vm.hasCreds == null ? 'Not reported' : vm.hasCreds ? 'Set in Netlify. Never shown here.' : 'Missing in Netlify'],
          ['Booking', onOff(vm.bookingLive)], ['Status sync', onOff(vm.syncWrite)], ['Last sync', vm.lastSync], ['Last test', vm.lastTest]]} />
        {vm.look ? null : <><p className="text-sm text-muted-foreground">Both switches are set in Netlify and can only be read here.</p>
          <Button variant="outline" className="h-11 sm:h-10 self-start" data-testid="test-conn" disabled={vm.busy} onClick={() => a.act('testConn')}>{vm.busy ? 'Testing...' : 'Test connection'}</Button></>}
        {vm.out ? <p role="status" data-testid="test-out" className="text-[15px]">{vm.out}</p> : null}
        <p className="text-[15px] text-muted-foreground">Complaints, COD settlement and invoices: <Portal href={vm.portal}>Bridge portal</Portal></p>
      </Section>
    </div>
  )
}
