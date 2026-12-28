// My Team (views/MyTeam.vue): the org chart, filling the whole area. Built from `reportsTo` only; with no hierarchy data the screen says so instead of inventing one.
import { useEffect } from 'react'
import { Users } from 'lucide-react'
import { useDirectoryStore } from '@hrm/stores/directory'
import { useMeStore } from '@hrm/stores/me'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent } from '@kit/components/ui/card'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Loading } from '~/ui/Loading'
import { useAll } from '~/ui/live'
import { OrgChart } from './profile/OrgChart'

export function MyTeam() {
  const dir = useAll(useDirectoryStore)
  const me = useAll(useMeStore)
  const uid = useVue(session.uid), username = useVue(session.username)
  useEffect(() => { void me.load(); void dir.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const meIds = [uid || '', me.employee?.name || '', username || '']
  return (
    <div className="mx-auto flex h-[calc(100dvh-8rem)] min-h-[460px] max-w-6xl flex-col" data-testid="my-team">
      {dir.status === 'loading' || dir.status === 'idle' ? <div className="m-auto w-full max-w-md"><Loading label="Loading the team" /></div>
        : dir.status === 'error' ? <div className="m-auto flex max-w-md flex-col items-center gap-3" data-testid="team-error"><Banner tone="red"><span>{dir.error}</span></Banner><Button variant="outline" onClick={() => void dir.load(true)}>Try again</Button></div>
        : !dir.org.hasHierarchy ? (
          <div className="m-auto max-w-md" data-testid="no-hierarchy"><Card><CardContent><div className="flex flex-col items-center gap-1 px-4 py-6 text-center"><Users className="size-5 text-muted-foreground" aria-hidden /><b className="text-sm">Hierarchy not set up yet</b><p className="m-0 text-sm text-muted-foreground">Nobody has a reporting line recorded, so there is no org chart to draw. The master hierarchy is built with HR, and it will appear here when it is.</p></div></CardContent></Card></div>
        ) : <OrgChart layout={dir.org} meId={meIds} />}
    </div>
  )
}
