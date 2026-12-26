import { useState } from 'react'
import { DatabaseBackup, Search, Shield } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { countText, filterUsers } from '@/logic/users.js'

// The Users screen (owners only): a VIEW. js/auth.js builds `vm` from USER_DEFS / STAGES and owns `actions`: "Reset password" is
// window.openOwnerResetModal (today's dialog, today's checks, today's server call) and the backup button is window.pbOpen.
// Nothing is written from this file.
type Row = { u: string; name: string; title: string; role: string; roleLabel: string; canPO: boolean; initial: string }
export type UsersVm = { rows: Row[]; stages: { label: string; owner: string }[]; backup: boolean }
type Actions = { resetPassword: (u: string) => void; backup: () => void }

function UserRow({ r, a }: { r: Row; a: Actions }) {
  return (
    <div data-testid="user-row" data-user={r.u} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
      <Avatar className="size-9"><AvatarFallback>{r.initial}</AvatarFallback></Avatar>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium"><span className="truncate">{r.name}</span><span className="text-xs font-normal text-muted-foreground">@{r.u}</span></div>
        <div className="truncate text-xs text-muted-foreground">{r.title}</div>
      </div>
      <div className="flex items-center gap-3 max-sm:w-full max-sm:justify-between">
        <div className="flex flex-col items-start text-xs sm:items-end">
          <Badge variant={r.role === 'owner' ? 'default' : 'secondary'}>{r.roleLabel}</Badge>
          <div className="mt-1 text-muted-foreground">{r.canPO ? 'Can create PO' : 'View only'}</div>
        </div>
        <Button size="sm" variant="outline" data-testid="user-reset" aria-label={'Reset password for ' + r.name} onClick={() => a.resetPassword(r.u)}>Reset password</Button>
      </div>
    </div>
  )
}

export default function Users({ vm, actions }: { vm: UsersVm; actions: Actions }) {
  const [q, setQ] = useState('')
  const list = filterUsers(vm.rows, q)
  return (
    <div data-testid="kit-users" className="mx-auto flex max-w-4xl flex-col gap-4 p-1 pb-32 text-foreground sm:pb-24">
      <Alert><Shield /><AlertTitle>Owners only</AlertTitle><AlertDescription>{vm.rows.length} accounts. Access follows the role, not the person.</AlertDescription></Alert>
      <Card>
        <CardHeader><CardTitle>User accounts</CardTitle><CardDescription>Reset a password if someone is locked out. The reset is logged.</CardDescription></CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="relative max-w-xs">
            <Search aria-hidden="true" className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search name, login or title" placeholder="Search name, login or title" value={q} onChange={e => setQ(e.target.value)} className="ps-8" data-testid="users-search" />
          </div>
          <p className="text-xs text-muted-foreground" data-testid="users-count" aria-live="polite">{countText(list.length, vm.rows.length)}</p>
          <div className="flex flex-col gap-2">
            {list.map((r: Row) => <UserRow key={r.u} r={r} a={actions} />)}
            {list.length === 0 ? (
              <div data-testid="users-empty" className="flex flex-col items-center gap-2 py-6 text-center text-sm text-muted-foreground">
                {vm.rows.length === 0 ? 'No accounts.' : 'No account matches.'}
                {vm.rows.length > 0 ? <Button size="sm" variant="outline" onClick={() => setQ('')}>Clear search</Button> : null}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Stage assignments</CardTitle><CardDescription>Who owns each production stage.</CardDescription></CardHeader>
        <CardContent data-testid="users-stages">
          {vm.stages.map((s, i) => (
            <div key={s.label} className={'flex justify-between py-2.5 text-sm ' + (i ? 'border-t border-border' : '')}><span className="font-medium">{s.label}</span><span>{s.owner}</span></div>
          ))}
          {vm.stages.length === 0 ? <p className="text-sm text-muted-foreground">No stages set up.</p> : null}
        </CardContent>
      </Card>
      {vm.backup ? (
        <Card data-testid="users-backup">
          <CardHeader><CardTitle>Production data</CardTitle><CardDescription>A read-only copy of every job record, saved to this device. Take one before any production change.</CardDescription></CardHeader>
          <CardContent><Button variant="outline" onClick={actions.backup}><DatabaseBackup />Back up production data</Button></CardContent>
        </Card>
      ) : null}
    </div>
  )
}
