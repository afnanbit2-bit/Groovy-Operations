import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { Menu, Moon, Sun, X, UserRound } from 'lucide-react'
import { groupsFor, itemLabel, visibleWorkspaces, findItem, WORKSPACES, type NavItem } from '@hrm/nav'
import type { PortalRole } from '@hrm/auth/roles'
import { useThemeStore } from '@hrm/stores/theme'
import { Button } from '@kit/components/ui/button'
import { Badge } from '@kit/components/ui/badge'
import { ToggleButton } from '@kit/components/ui/toggle-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@kit/components/ui/dropdown-menu'
import { cn } from '@kit/lib/utils'
import { useStore, useStoreState, useVue } from '~/bridge'
import { ROUTES, HOME_PATH } from '~/routes'
import { NavIcon } from './NavIcon'
import { session } from './session'
import { Toaster } from '~/ui/toast'

/** Pages whose server answers only an owner (signup-admin 403s a manager); the portal's nav lists them for managers too, so they would open to an error. */
const OWNER_ONLY_NAV = ['signup-requests']

const navIdForPath = (path: string): string | undefined => {
  const hit = ROUTES.find((r) => r.path === path) ?? ROUTES.find((r) => r.path.includes(':') && path.startsWith(r.path.split(':')[0]))
  return hit?.navId
}

function SidebarContent({ role, wsId, onWs, onNavigate, currentNav }: { role: PortalRole; wsId: string; onWs: (id: string) => void; onNavigate: () => void; currentNav?: string }) {
  const spaces = useMemo(() => visibleWorkspaces(role), [role])
  const groups = useMemo(() => groupsFor(wsId, role).map((g) => ({ ...g, items: g.items.filter((i) => !OWNER_ONLY_NAV.includes(i.id) || role === 'owner') })).filter((g) => g.items.length), [wsId, role])
  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Workspace">
        {spaces.map((w) => (
          <ToggleButton key={w.id} pressed={w.id === wsId} size="sm" onClick={() => onWs(w.id)}>
            <NavIcon name={w.icon} className="size-3.5" />
            {w.label}
          </ToggleButton>
        ))}
      </div>
      <nav aria-label="Pages" className="flex flex-col gap-4">
        {groups.map((g) => (
          <div key={g.label}>
            <div className="px-2 pb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">{g.label}</div>
            <ul className="flex flex-col gap-0.5">
              {g.items.map((it: NavItem) => (
                <li key={it.id}>
                  <NavLink
                    to={'/' + it.id}
                    onClick={onNavigate}
                    aria-current={currentNav === it.id ? 'page' : undefined}
                    className={cn(
                      'flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent',
                      currentNav === it.id && 'bg-sidebar-accent font-semibold',
                    )}
                  >
                    <NavIcon name={it.icon} />
                    <span className="truncate">{itemLabel(it, role)}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  )
}

export function Shell() {
  const role = useVue(session.role)
  const name = useVue(session.name)
  const isDev = useVue(session.isDev)
  const themeStore = useStore(useThemeStore)
  const theme = useStoreState(useThemeStore, (s) => s.theme)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const navId = navIdForPath(pathname)
  const [wsId, setWsId] = useState(() => (navId && findItem(navId)?.ws) || WORKSPACES[0].id)
  const [open, setOpen] = useState(false)

  // The route's workspace wins when it changes (a link, back/forward). Closing the drawer on every navigation keeps a phone from being left behind it.
  useEffect(() => {
    const ws = navId && findItem(navId)?.ws
    if (ws) setWsId(ws)
    setOpen(false)
  }, [navId, pathname])

  const title = (navId && findItem(navId)?.title) || 'GRVY HR'

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-card px-3">
        <Button variant="ghost" size="icon" className="md:hidden" aria-label={open ? 'Close menu' : 'Open menu'} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? <X /> : <Menu />}
        </Button>
        <button type="button" className="text-left text-sm font-semibold" onClick={() => navigate(HOME_PATH)}>GRVY HR</button>
        <span className="hidden text-muted-foreground md:inline">/</span>
        <h1 className="hidden truncate text-sm md:block">{title}</h1>
        <div className="ml-auto flex items-center gap-2">
          <div id="page-actions" className="hidden items-center gap-2 md:flex empty:hidden" />
          {isDev ? <Badge variant="outline">Simulated</Badge> : null}
          <Button variant="ghost" size="icon" aria-label={theme === 'dark' ? 'Switch to light' : 'Switch to dark'} onClick={() => themeStore.toggle()}>
            {theme === 'dark' ? <Sun /> : <Moon />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-label="Profile menu" />}>
              <UserRound />
              <span className="hidden max-w-32 truncate sm:inline">{name}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>{name} ({role})</DropdownMenuLabel>
              {isDev ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuLabel>Simulate role</DropdownMenuLabel>
                  {(['owner', 'manager', 'worker', 'qa'] as const).map((r) => (
                    <DropdownMenuItem key={r} onClick={() => session.setDevRole(r)}>{r}</DropdownMenuItem>
                  ))}
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-64 shrink-0 border-r bg-sidebar md:block" aria-label="Sidebar">
          <div className="sticky top-14 h-[calc(100dvh-3.5rem)]">
            <SidebarContent role={role} wsId={wsId} onWs={setWsId} onNavigate={() => {}} currentNav={navId} />
          </div>
        </aside>
        {open ? (
          <div className="fixed inset-x-0 bottom-0 top-14 z-20 md:hidden" role="dialog" aria-label="Menu">
            <button type="button" aria-label="Close menu" className="absolute inset-0 bg-foreground/40" onClick={() => setOpen(false)} />
            <div className="relative h-full w-[min(20rem,86vw)] border-r bg-sidebar shadow-lg">
              <SidebarContent role={role} wsId={wsId} onWs={setWsId} onNavigate={() => setOpen(false)} currentNav={navId} />
            </div>
          </div>
        ) : null}
        <main className="min-w-0 flex-1 p-4 md:p-6">
          <h1 className="mb-4 text-lg font-semibold md:hidden">{title}</h1>
          <Outlet />
        </main>
        <Toaster />
      </div>
    </div>
  )
}
