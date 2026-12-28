// Notifications inbox (views/Notifications.vue), ported 1:1. Only what is addressed to the signed-in person. "Mark read" writes only readBy with the person's own name added.
// A notice whose page is built in the portal links there; the others say so.
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { portalRoute, timeAgo } from '@hrm/logic/notifications'
import { useNotificationsStore } from '@hrm/stores/notifications'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { cn } from '@kit/lib/utils'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'
import { useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'

export function Notifications() {
  const n = useLive(useNotificationsStore, (s) => [s.all, s.unread, s.status])
  const navigate = useNavigate()
  const role = useVue(session.role)
  const username = useVue(session.username)
  const isQa = useVue(session.isQa)
  useEffect(() => { void n.load(true) }, [n])
  const isRead = (readBy: string[] | undefined) => (readBy || []).includes(username || '')
  async function read(id: string | undefined) { if (id && !(await n.dismiss(id))) toast('Could not mark it as read. Try again.') }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3" data-testid="notifications">
      {n.status === 'loading' || n.status === 'idle' ? <Loading label="Loading notifications" />
        : n.status === 'denied' ? <NeedsRules title="Notifications could not be read" text="The server refused the request. Sign out and in again." />
        : n.status === 'error' ? <Banner tone="red">Could not load notifications. Check your connection and try again.</Banner>
        : (
          <>
            <p className="m-0 text-xs text-muted-foreground" data-testid="unread-count">{n.unread.length} unread</p>
            <div className="flex flex-col gap-2.5">
              {n.all.map((x) => {
                const route = portalRoute(x.actionUrl, role)
                return (
                  <Card key={x._id} role="article" data-nid={x._id} className={cn('gap-1.5 p-3.5', isRead(x.readBy) && 'opacity-75')}>
                    <div className="flex flex-wrap items-center gap-2"><b>{x.title}</b>{x.actionRequired && !isRead(x.readBy) ? <Pill tone="amber">Action needed</Pill> : null}{!isRead(x.readBy) ? <Pill tone="blue" data-testid="unread">New</Pill> : null}<span className="ml-auto text-xs text-muted-foreground">{timeAgo(x.createdAt)}</span></div>
                    <p className="m-0 text-sm">{x.message}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {route ? <Button size="sm" variant="outline" onClick={() => navigate(route)}>Open</Button> : x.actionUrl ? <span className="text-xs text-muted-foreground">Opens in GRVY Ops.</span> : null}
                      {!isRead(x.readBy) && !isQa ? <Button size="sm" variant="outline" data-act="read" onClick={() => void read(x._id)}>Mark read</Button> : null}
                    </div>
                  </Card>
                )
              })}
              {!n.all.length ? <Empty title="You are all caught up">New notices addressed to you show here.</Empty> : null}
            </div>
          </>
        )}
    </div>
  )
}
