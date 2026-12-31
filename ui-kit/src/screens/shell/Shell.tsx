import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import {
  Activity, BadgeCheck, Banknote, Bell, BookOpen, Boxes, Bug, Building2, CalendarDays, ChartColumn, ChevronRight, CircleAlert, CircleDot, ClipboardCheck, ClipboardList, DoorOpen,
  ExternalLink, Eye, Factory, FilePen, FilePlus, FileText, House, Images, Inbox, KanbanSquare, KeyRound, Layers, LayoutDashboard, List, Lock, LogOut, Megaphone, Menu,
  Moon, Package, PackageCheck, PackageMinus, PackagePlus, PackageSearch, PackageX, Palette, Printer, Receipt, RefreshCw, RotateCcw, Scale, ScrollText, Search, Shirt, ShoppingBag,
  Store, Sun, Tags, Truck, User, Users, Wallet, WifiOff, X, type LucideIcon,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarMenuSkeleton,
  SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, SidebarProvider, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { countText, initials, searchNav, shellModel } from '@/logic/shell.js'

// The new menu: a VIEW. js/app-shell.js reads today's menu, bell and name off the page (`store`) and owns `actions`: every entry presses the entry
// buildNav() drew, so who can open what is decided where it always was. Nothing is fetched or written from this file.
export type ShellSnapshot = {
  nav: string | null; bar: string; more: { id: string; label: string }[]; page: string; pageLabel: string
  user: { name: string; title: string; photo: string }
  bell: string | null; bug: boolean; lock: boolean; dark: boolean; rail: boolean; offline: boolean; update: boolean; denied: string; menuOpen: boolean
}
type Actions = {
  nav: (id: string) => void; bar: (id: string) => void; bell: () => void; bug: () => void; theme: () => void; lock: () => void; password: () => void; profile: () => void
  signOut: () => void; today: () => void; rail: (v: boolean) => void; menuClosed: () => void; dismissDenied: () => void; visible: () => boolean
}
type Item = { id: string; label: string; badge: string; on: boolean; extra?: boolean }
type Group = { key: string; label: string; flat: boolean; link: boolean; items: Item[] }

const GROUP_ICON: Record<string, LucideIcon> = { work: LayoutDashboard, production: Factory, embellishments: Palette, store: Store, sales: Megaphone, accounts: Wallet, hr: Users, admin: Building2 }
const ICON: Record<string, LucideIcon> = {
  'tb-dash': KanbanSquare, dashboard: LayoutDashboard, 'my-work': House, 'creative-hub': Images, gatepass: DoorOpen, 'qc-dept': ClipboardCheck, 'qc-disposition': BadgeCheck, bstock: PackageX,
  packing: Package, 'po-create': FilePlus, 'po-registry': FileText, library: BookOpen, 'prod-ops': Factory, 'project-denim': Shirt, 'fabric-inventory': Layers,
  'recipe-directory': ScrollText, 'printing-jobs': Printer, 'observer-tower': Eye, 'color-library': Palette,
  'store-dashboard': LayoutDashboard, 'acct-ledger': Wallet, 'store-inventory': Boxes, 'store-receive': PackagePlus, 'store-issue': PackageMinus, 'store-log': List, 'store-analytics': ChartColumn,
  'store-templates': Tags, 'po-issue-list': ClipboardList, 'po-edit-inbox': Inbox, fulfillment: Truck, 'fulfillment-accounts': Banknote, 'fulfillment-purchases': ShoppingBag,
  'fulfillment-returns': RotateCcw, 'fulfillment-log': List, 'fulfillment-entry': FilePen, 'order-lookup': PackageSearch, 'shopify-intel': ChartColumn, 'mkt-creators': Users, 'mkt-dispatches': PackageCheck, 'mkt-paid-pr': Banknote,
  'mkt-reports': ChartColumn, 'ma-overview': CalendarDays, 'ma-money': Banknote, 'ma-in': PackagePlus, 'ma-out': PackageMinus, 'ma-parties': Users, 'ma-ledger': Receipt, 'ma-close': Scale,
  'hrm-link': Users, 'bug-tracker': Bug, activity: Activity, monitor: Eye, users: User,
  // phone bar only
  po: FileText, hrm: Users, me: User, menu: Menu, 'tb-calendar': CalendarDays, 'tb-lists': List, 'tb-inbox': Inbox,
}
function PageIcon({ id, className }: { id: string; className?: string }) {
  const I = ICON[id] || CircleDot
  return <I aria-hidden className={className} />
}

function Count({ text, className }: { text: string; className?: string }) {
  const t = countText(text)
  return t ? <span data-testid="count" className={cn('ml-auto rounded-full bg-primary px-1.5 text-xs leading-5 font-medium text-primary-foreground tabular-nums', className)}>{t}</span> : null
}

function Row({ i, active, go, sub }: { i: Item; active: boolean; go: (i: Item) => void; sub?: boolean }) {
  const inner = <><PageIcon id={i.id} /><span className="truncate group-data-[collapsible=icon]:hidden">{i.label}</span><Count text={i.badge} className="group-data-[collapsible=icon]:hidden" /></>
  if (sub) return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton isActive={active} data-nav={i.id} render={<button type="button" />} className="w-full cursor-pointer text-left data-active:font-medium" aria-current={active ? 'page' : undefined} onClick={() => go(i)}>{inner}</SidebarMenuSubButton>
    </SidebarMenuSubItem>
  )
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={active} data-nav={i.id} tooltip={i.label} className="cursor-pointer" aria-current={active ? 'page' : undefined} onClick={() => go(i)}>{inner}</SidebarMenuButton>
    </SidebarMenuItem>
  )
}

function Groups({ groups, active, go }: { groups: Group[]; active: string; go: (i: Item) => void }) {
  const { state, isMobile, setOpen } = useSidebar()
  const [open, setOpenKeys] = useState<Record<string, boolean>>({})
  const home = groups.find((g) => g.items.some((i) => i.id === active))?.key || ''
  useEffect(() => { if (home) setOpenKeys((o) => (o[home] ? o : { ...o, [home]: true })) }, [home])
  const rail = state === 'collapsed' && !isMobile
  return (
    <>
      {groups.map((g) => {
        if (g.flat) return (
          <SidebarGroup key={g.key} data-group={g.key} className="pb-0">
            <SidebarGroupLabel>{g.label}</SidebarGroupLabel>
            <SidebarMenu>{g.items.map((i) => <Row key={i.id} i={i} active={i.id === active} go={go} />)}</SidebarMenu>
          </SidebarGroup>
        )
        const Icon = GROUP_ICON[g.key] || CircleDot
        if (g.link) return (
          <SidebarGroup key={g.key} data-group={g.key} className="py-0">
            <SidebarMenu><SidebarMenuItem>
              <SidebarMenuButton data-nav={g.items[0].id} tooltip={g.label} className="cursor-pointer" onClick={() => go(g.items[0])}><Icon aria-hidden /><span className="truncate group-data-[collapsible=icon]:hidden">{g.label}</span><ExternalLink aria-hidden className="ml-auto opacity-60 group-data-[collapsible=icon]:hidden" /></SidebarMenuButton>
            </SidebarMenuItem></SidebarMenu>
          </SidebarGroup>
        )
        const isOpen = !!open[g.key] && !rail
        return (
          <SidebarGroup key={g.key} data-group={g.key} className="py-0">
            <SidebarMenu>
              <Collapsible open={isOpen} onOpenChange={(v) => { if (rail) { setOpen(true); v = true } setOpenKeys((o) => ({ ...o, [g.key]: v })) }} render={<SidebarMenuItem />}>
                <CollapsibleTrigger render={<SidebarMenuButton data-toggle={g.key} tooltip={g.label} isActive={!isOpen && g.key === home} className="cursor-pointer" />}>
                  <Icon aria-hidden /><span className="truncate group-data-[collapsible=icon]:hidden">{g.label}</span>
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums group-data-[collapsible=icon]:hidden">{g.items.length}</span>
                  <ChevronRight aria-hidden className={cn('transition-transform motion-reduce:transition-none group-data-[collapsible=icon]:hidden', isOpen && 'rotate-90')} />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <SidebarMenuSub className="mr-0 gap-0 pr-0">{g.items.map((i) => <Row key={i.id} sub i={i} active={i.id === active} go={go} />)}</SidebarMenuSub>
                </CollapsibleContent>
              </Collapsible>
            </SidebarMenu>
          </SidebarGroup>
        )
      })}
    </>
  )
}

function SearchPages({ open, setOpen, groups, go, extra }: { open: boolean; setOpen: (v: boolean) => void; groups: Group[]; go: (i: Item) => void; extra: { id: string; label: string; Icon: LucideIcon; run: () => void }[] }) {
  const [q, setQ] = useState('')
  const found = searchNav(groups, q) as Group[]
  const acts = searchNav([{ key: 'do', label: 'Actions', flat: true, link: false, items: extra.map((e) => ({ id: e.id, label: e.label, badge: '', on: false })) }], q)
  const close = (run: () => void) => { setOpen(false); setQ(''); run() }
  return (
    <CommandDialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQ('') }} title="Search pages" description="Type a page or a group. Only pages on your menu are listed." className="sm:max-w-lg">
      <Command shouldFilter={false}>
        <CommandInput value={q} onValueChange={setQ} placeholder="Search pages" className="h-10 text-[15px]" />
        <CommandList className="max-h-[min(26rem,60vh)]">
          <CommandEmpty>No page with that name on your menu.</CommandEmpty>
          {found.map((g) => (
            <CommandGroup key={g.key} heading={g.label}>
              {g.items.map((i) => <CommandItem key={i.id} value={i.id} data-find={i.id} className="min-h-10 cursor-pointer text-[15px]" onSelect={() => close(() => go(i))}><PageIcon id={i.id} />{i.label}</CommandItem>)}
            </CommandGroup>
          ))}
          {acts.map((g) => (
            <CommandGroup key={g.key} heading={g.label}>
              {g.items.map((i) => { const e = extra.find((x) => x.id === i.id)!; return <CommandItem key={i.id} value={'do-' + i.id} data-find={'do-' + i.id} className="min-h-10 cursor-pointer text-[15px]" onSelect={() => close(e.run)}><e.Icon aria-hidden />{i.label}</CommandItem> })}
            </CommandGroup>
          ))}
        </CommandList>
      </Command>
    </CommandDialog>
  )
}

function Note({ Icon, tone, children, onClose, id }: { Icon: LucideIcon; tone: string; children: string; onClose?: () => void; id: string }) {
  return (
    <div role="status" data-banner={id} className={cn('flex min-h-10 items-center gap-2 px-4 py-1.5 text-[15px]', tone)}>
      <Icon aria-hidden className="size-4 shrink-0" /><span className="min-w-0 flex-1">{children}</span>
      {onClose && <Button variant="ghost" size="icon" className="size-10" aria-label="Close this note" onClick={onClose}><X /></Button>}
    </div>
  )
}

function Inside({ s, a }: { s: ShellSnapshot; a: Actions }) {
  const m = useMemo(() => shellModel(s), [s])
  const { isMobile, openMobile, setOpenMobile } = useSidebar()
  const [find, setFind] = useState(false)
  const go = (i: Item) => { setOpenMobile(false); a.nav(i.id) }
  const groups = (isMobile ? m.phoneGroups : m.groups) as Group[]
  const themeWord = s.dark ? 'Light theme' : 'Dark theme'
  const ThemeIcon = s.dark ? Sun : Moon
  const count = countText(s.bell || '')

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.defaultPrevented || !a.visible()) return
      if ((e.target as HTMLElement | null)?.isContentEditable) return
      e.preventDefault(); setFind((v) => !v)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [a])
  // A full-screen page (PO Registry) has its own button that brings the menu up; on a phone that is this sheet.
  useEffect(() => { if (s.menuOpen && isMobile) setOpenMobile(true) }, [s.menuOpen, isMobile, setOpenMobile])
  useEffect(() => { if (s.menuOpen && isMobile && !openMobile) { const t = setTimeout(() => a.menuClosed(), 60); return () => clearTimeout(t) } }, [openMobile, s.menuOpen, isMobile, a])

  const own = [
    { id: 'profile', label: 'Profile', Icon: User, run: a.profile },
    ...(s.lock ? [{ id: 'lock', label: 'Lock the app', Icon: Lock, run: a.lock }] : []),
    ...(s.bug ? [{ id: 'bug', label: 'Report a bug', Icon: Bug, run: a.bug }] : []),
    { id: 'theme', label: themeWord, Icon: ThemeIcon, run: a.theme },
    { id: 'password', label: 'Change password', Icon: KeyRound, run: a.password },
  ]
  const leave = [{ id: 'today', label: "Switch to today's menu", Icon: RefreshCw, run: a.today }, { id: 'signout', label: 'Sign out', Icon: LogOut, run: a.signOut }]

  return (
    <>
      <Sidebar collapsible="icon" data-testid="shell-side">
        <SidebarHeader className="h-13 shrink-0 flex-row items-center gap-2 border-b border-sidebar-border px-4 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-brand" />
          <span className="truncate group-data-[collapsible=icon]:hidden"><b className="font-semibold">GROOVY</b> Operations</span>
          {isMobile && <Button variant="ghost" size="icon" className="ml-auto size-10" aria-label="Close the menu" onClick={() => setOpenMobile(false)}><X /></Button>}
        </SidebarHeader>
        <SidebarContent className="gap-0 pb-2 group-data-[collapsible=icon]:overflow-y-auto">
          {isMobile && m.state === 'ready' && (
            <div className="px-2 pt-2"><Button variant="outline" className="w-full justify-start font-normal text-muted-foreground" onClick={() => { setOpenMobile(false); setFind(true) }}><Search />Search pages</Button></div>
          )}
          {m.state === 'loading' && (
            <SidebarGroup data-testid="shell-loading" role="status" aria-label="Loading the menu">{[0, 1, 2, 3, 4, 5].map((n) => <SidebarMenuSkeleton key={n} showIcon className="h-10" />)}</SidebarGroup>
          )}
          {m.state === 'empty' && (
            <div data-testid="shell-empty" className="p-3 group-data-[collapsible=icon]:hidden"><Alert><CircleAlert /><AlertTitle>No pages on this menu</AlertTitle><AlertDescription>This account has no pages set up. Ask an owner to check the role.</AlertDescription></Alert></div>
          )}
          {m.state === 'ready' && <Groups groups={groups} active={m.active} go={go} />}
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border">
          <SidebarMenu>
            {isMobile && own.filter((e) => e.id !== 'profile').map((e) => (
              <SidebarMenuItem key={e.id}><SidebarMenuButton data-own={e.id} className="cursor-pointer" onClick={() => { setOpenMobile(false); e.run() }}><e.Icon aria-hidden /><span className="group-data-[collapsible=icon]:hidden">{e.label}</span></SidebarMenuButton></SidebarMenuItem>
            ))}
            {(isMobile ? leave : leave.slice(0, 1)).map((e) => (
              <SidebarMenuItem key={e.id}><SidebarMenuButton data-own={e.id} tooltip={e.label} className="cursor-pointer" onClick={() => { setOpenMobile(false); e.run() }}><e.Icon aria-hidden /><span className="group-data-[collapsible=icon]:hidden">{e.label}</span></SidebarMenuButton></SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarFooter>
      </Sidebar>

      <header data-testid="shell-top" className="fixed top-(--shell-top,0px) right-0 left-(--shell-left,0px) z-(--shell-z,100) flex h-13 items-center gap-1 border-b border-border bg-card px-2 text-card-foreground transition-[left] duration-200 ease-linear motion-reduce:transition-none sm:px-3">
        <SidebarTrigger size="icon" className="size-10 max-sm:hidden" aria-label="Make the menu narrow or wide (Ctrl B)" />
        <button type="button" className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md px-2 sm:hidden" onClick={() => a.nav('')}><span aria-hidden className="size-2.5 rounded-full bg-brand" /><b className="font-semibold">GROOVY</b></button>
        {m.crumbs.length > 0 && (
          <Breadcrumb className="ml-1 min-w-0 border-l border-border pl-3 max-md:hidden"><BreadcrumbList className="flex-nowrap text-[15px]">
            <BreadcrumbItem><BreadcrumbLink render={<button type="button" />} className="min-h-10 cursor-pointer whitespace-nowrap" onClick={() => a.nav(m.crumbs[0].id)}>{m.crumbs[0].label}</BreadcrumbLink></BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem className="min-w-0"><BreadcrumbPage className="truncate">{m.crumbs[1].label}</BreadcrumbPage></BreadcrumbItem>
          </BreadcrumbList></Breadcrumb>
        )}
        <span className="flex-1" />
        {m.state === 'ready' && <>
          <Button variant="outline" data-testid="shell-search" className="w-64 justify-start font-normal text-muted-foreground max-lg:hidden" onClick={() => setFind(true)}><Search />Search pages<kbd className="ml-auto rounded bg-muted px-1.5 text-xs">Ctrl K</kbd></Button>
          <Button variant="ghost" size="icon" className="size-10 lg:hidden" aria-label="Search pages" onClick={() => setFind(true)}><Search /></Button>
        </>}
        {s.bug && <Button variant="ghost" size="icon" className="size-10 max-sm:hidden" aria-label="Report a bug" title="Report a bug" data-testid="shell-bug" onClick={a.bug}><Bug /></Button>}
        {s.bell !== null && (
          <Button variant="ghost" size="icon" className="relative size-10" data-testid="shell-bell" aria-label={count ? 'Notifications, ' + count + ' new' : 'Notifications'} title="Notifications" onClick={a.bell}>
            <Bell /><Count text={count} className="absolute top-0 right-0 px-1 leading-4" />
          </Button>
        )}
        <Button variant="ghost" size="icon" className="size-10 max-sm:hidden" aria-label={themeWord} title={themeWord} data-testid="shell-theme" onClick={a.theme}><ThemeIcon /></Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" data-testid="shell-user" aria-label={'Your menu, ' + s.user.name} className="h-10 gap-2 px-1.5" />}>
            <Avatar className="size-8">{s.user.photo && <AvatarImage src={s.user.photo} alt="" referrerPolicy="no-referrer" />}<AvatarFallback>{initials(s.user.name)}</AvatarFallback></Avatar>
            <span className="grid text-left leading-tight max-lg:hidden"><span className="max-w-40 truncate text-sm font-medium">{s.user.name}</span><span className="max-w-40 truncate text-xs font-normal text-muted-foreground">{s.user.title}</span></span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <div className="px-2 py-1.5"><div className="truncate text-sm font-medium">{s.user.name}</div><div className="truncate text-xs text-muted-foreground">{s.user.title}</div></div>
            <DropdownMenuSeparator />
            {own.map((e) => <DropdownMenuItem key={e.id} data-own={e.id} className="min-h-10 cursor-pointer text-[15px]" onClick={e.run}><e.Icon aria-hidden />{e.label}</DropdownMenuItem>)}
            <DropdownMenuSeparator />
            {leave.map((e) => <DropdownMenuItem key={e.id} data-own={e.id} className="min-h-10 cursor-pointer text-[15px]" onClick={e.run}><e.Icon aria-hidden />{e.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <div className="pt-13 pl-(--shell-left,0px)">
        {s.offline && <Note id="offline" Icon={WifiOff} tone="bg-warning-soft text-warning-soft-foreground">You are offline. What you see may be old.</Note>}
        {s.update && <Note id="update" Icon={RefreshCw} tone="bg-muted text-foreground">A new version is ready. It loads when you open another page.</Note>}
        {s.denied && <Note id="denied" Icon={Lock} tone="bg-warning-soft text-warning-soft-foreground" onClose={a.dismissDenied}>{s.denied + ' is not open to this account. Ask an owner if you need it.'}</Note>}
      </div>

      {m.bar.length > 0 && (
        <nav data-testid="shell-bar" aria-label="Main pages" className="fixed inset-x-0 bottom-0 z-(--shell-z,100) grid border-t border-border bg-card pb-[env(safe-area-inset-bottom,0px)] text-card-foreground sm:hidden" style={{ gridTemplateColumns: `repeat(${m.bar.length}, minmax(0, 1fr))` }}>
          {m.bar.map((b) => (
            <button key={b.id} type="button" data-bar={b.id} aria-current={b.active ? 'true' : undefined} onClick={() => (b.id === 'menu' ? setOpenMobile(true) : a.bar(b.id))}
              className={cn('flex min-h-15 cursor-pointer flex-col items-center justify-center gap-0.5 px-0.5 text-center text-xs leading-tight text-muted-foreground', b.active && 'font-semibold text-foreground')}>
              <span className={cn('rounded-full px-3 py-0.5', b.active && 'bg-accent')}><PageIcon id={b.id} className="size-5" /></span><span>{b.label}</span>
            </button>
          ))}
        </nav>
      )}

      <SearchPages open={find} setOpen={setFind} groups={groups} go={go} extra={own} />
    </>
  )
}

export default function Shell({ store, actions }: { store: { get: () => ShellSnapshot; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  return (
    <TooltipProvider>
      <SidebarProvider open={!s.rail} onOpenChange={(o) => actions.rail(!o)} className="block min-h-0">
        <Inside s={s} a={actions} />
      </SidebarProvider>
    </TooltipProvider>
  )
}
