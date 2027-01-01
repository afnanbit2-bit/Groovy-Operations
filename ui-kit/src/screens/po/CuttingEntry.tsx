import { useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { X } from 'lucide-react'
import { HoldToConfirmButton } from '@/components/HoldToConfirmButton'
import { StatusChip, type StatusTone } from '@/components/StatusChip'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ToggleButton } from '@/components/ui/toggle-button'
import { cn } from '@/lib/utils'
import { gateLine, guideRows, liveState, pctLine, rollTone, sumChip } from '@/logic/cutting.js'
import { Note, Notices, NotesCard, ReadOnly, TALL, TopBar, type Base, type Common } from '@/screens/po/cutting-parts'

// The entry of the cut, Kashif's screen on a PC (read-only on a phone and for everybody else): a VIEW. js/po-entry.js makes the model (_pcuKitVm) from today's own checks (poeCheck, poePart,
// poeEntryClean); ui-kit/src/logic/cutting.js decides what is shown of them (sum-check chips, the guide, the allowed range, what the buttons may do). What is typed goes to type(), every press
// to one action, which calls today's function (save, make live, ask for a variance). The ids are the ones of today's screen: js/po-entry.js puts the focus on them.
type Roll = { i: number; code: string; fabric: string; full: string; used: string; err: string; left: string; state: { text: string; cls: string }; odd: string }
type Size = { z: string; ord: number; orderedText: string; cut: string; split: string; n: { text: string; bad: boolean; sum: number; count: number; q: number | null } }
type Day = { i: number; day: string; vals: (string | number)[]; sum: number; by: string }
type Gate = { open: boolean; inside: boolean; min: number; max: number | null } | null
type Totals = { pieces: number; used: number; unit: string; ordered: number; avgG: number | null; avgM: number | null; pct: number | null; bundles: number; gate: Gate }
type Summary = { title: string; tiles: [string, string][]; rows: [string, string, string][]; odd: { head: string; text: string } | null; yes: string; confirm: string }
type Vm = Base & {
  cutHead: string; info: [string, string][]; rolls: Roll[]; usedText: string; rollsText: string; scan: string; fabs: { k: string; t: string }[]; pickKey: string; avail: { code: string; w: string; on: boolean }[]
  master: string; masters: string[]; days: Day[]; sizes: Size[]; byDay: boolean; ordTotal: number; pieces: number; T: Totals; fields: Record<string, { ok: boolean; togo?: number; missing?: string[] }>
  complete: boolean; part: number; held: boolean; dirty: boolean; msg: { kind: string; text: string } | null; dropped: string; problem: string; jobs: string[]; variance: boolean; summary: number
  sum: Summary | null; mgr: { note: string; var: string; ph: string; btn: string } | null
}
type Actions = Common & {
  type: (d: { k: string; i?: number; z?: string }, v: string) => void; scanInput: (el: HTMLInputElement) => void; scanKey: (ev: unknown, el: HTMLInputElement) => void; scanBlur: () => void; add: () => void
  pickFabric: (k: string) => void; pickRoll: (code: string, on: boolean) => void; addPicked: () => void; removeRoll: (i: number) => void; dayAdd: () => void; dayRemove: (i: number) => void
  enter: (ev: unknown, pre: string, z: string) => void; splitFocus: (z: string, el: HTMLInputElement) => void; splitPaste: (ev: unknown, z: string, el: HTMLInputElement) => void; lastOff: (z: string) => void
  save: () => void; openSummary: () => void; closeSummary: () => void; live: () => void; ask: () => void; approve: (reason: string) => void
}
type Part = { s: Vm; a: Actions }
const TONE = (c: string): StatusTone => rollTone(c)

function Sec({ no, title, children, id }: { no: string; title: string; children: React.ReactNode; id?: string }) {
  return (
    <section id={id} className="flex flex-col gap-3" aria-label={title}>
      <h3 className="font-semibold"><span className="mr-2 rounded-full bg-muted px-2 py-0.5 text-sm">{no}</span>{title}</h3>
      {children}
    </section>
  )
}
const small = (t: string) => <span className="text-sm text-muted-foreground">{t}</span>

function Rolls({ s, a }: Part) {
  return (
    <Sec no="1" title={a.say('poe.fabric_used')} id="poe-sec-rolls">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>{['poe.th_code', 'poe.th_fabric', 'poe.th_full', 'poe.th_used', 'poe.th_left', 'poe.th_status'].map((k, i) => <TableHead key={k} className={i > 1 && i < 5 ? 'text-right' : ''}>{a.say(k)}</TableHead>)}<TableHead /></TableRow></TableHeader>
          <TableBody>
            {s.rolls.map(r => (
              <TableRow key={r.code} data-roll={r.code}>
                <TableCell className="font-medium">{r.code}</TableCell><TableCell className="whitespace-normal [overflow-wrap:anywhere]">{r.fabric}</TableCell><TableCell className="text-right tabular-nums">{r.full}</TableCell>
                <TableCell className="text-right">
                  {s.edit ? <><Input id={'poe-use-' + r.i} type="text" inputMode="decimal" aria-label={a.say('poe.th_used')} aria-invalid={!!r.err} value={r.used} onChange={e => a.type({ k: 'use', i: r.i }, e.currentTarget.value)} className="ml-auto h-10 w-24 text-right pointer-coarse:h-12" />
                    {r.err ? <p role="alert" className="mt-1 text-xs font-medium text-destructive-soft-foreground">{r.err}</p> : null}</> : r.used}
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.left}</TableCell>
                <TableCell><div className="flex flex-wrap gap-1"><StatusChip tone={TONE(r.state.cls)} label={r.state.text} />{r.odd ? <StatusChip tone="pending" label={r.odd} /> : null}</div></TableCell>
                <TableCell>{s.edit ? <Button size="icon-sm" variant="ghost" aria-label={a.say('poe.remove_roll', { code: r.code })} onClick={() => a.removeRoll(r.i)}><X aria-hidden /></Button> : null}</TableCell>
              </TableRow>
            ))}
            {!s.rolls.length ? <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">{a.say('poe.no_rolls')}</TableCell></TableRow> : null}
          </TableBody>
          <TableFooter><TableRow><TableCell colSpan={3}>{a.say('poe.total')}</TableCell><TableCell className="text-right tabular-nums" id="poe-total-used">{s.usedText}</TableCell><TableCell colSpan={3} id="poe-total-rolls" className="text-right text-muted-foreground">{s.rollsText}</TableCell></TableRow></TableFooter>
        </Table>
      </div>
      {s.edit ? <Picker s={s} a={a} /> : null}
    </Sec>
  )
}
function Picker({ s, a }: Part) {
  const items = [{ value: '', label: a.say('poe.pick_none') }, ...s.fabs.map(f => ({ value: f.k, label: f.t }))]
  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-end">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="poe-scan" className="text-sm font-medium">{a.say('poe.scan_label')}</label>
          <div className="flex gap-2">
            <Input id="poe-scan" type="text" autoComplete="off" value={s.scan} placeholder={a.say('poe.scan_ph')} className={TALL} onChange={e => a.scanInput(e.currentTarget)} onKeyDown={e => a.scanKey(e, e.currentTarget)} onBlur={a.scanBlur} />
            <Button className={TALL} onClick={a.add}>{a.say('poe.add')}</Button>
          </div>
        </div>
        <span className="hidden pb-2 text-center text-sm text-muted-foreground sm:block">…</span>
        <div className="flex flex-col gap-1.5">
          <span id="poe-fabsel-l" className="text-sm font-medium">{a.say('poe.pick_fabric')}</span>
          <Select value={s.pickKey} onValueChange={v => a.pickFabric(String(v))} items={items}>
            <SelectTrigger id="poe-fabsel" aria-labelledby="poe-fabsel-l" className={cn(TALL, 'w-full')}><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>{items.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      {s.pickKey ? (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">{s.avail.map(r => <ToggleButton key={r.code} pressed={r.on} className="h-auto min-h-10 px-2.5 py-1" onClick={() => a.pickRoll(r.code, !r.on)}>{r.code} <span className="font-normal opacity-80">{r.w}</span></ToggleButton>)}</div>
          <div><Button variant="outline" className={TALL} onClick={a.addPicked}>{a.say('poe.add_selected')}</Button></div>
        </div>
      ) : null}
    </div>
  )
}
function Master({ s, a }: Part) {
  const items = [{ value: '', label: a.say('poe.master_pick') }, ...s.masters.map(m => ({ value: m, label: m }))]
  return (
    <Sec no="2" title={a.say('poe.master')}>
      {s.edit ? (
        <div className="flex max-w-xs flex-col gap-1.5">
          <span id="poe-master-l" className="text-sm font-medium">{a.say('poe.master_label')}</span>
          <Select value={s.master} onValueChange={v => a.type({ k: 'master' }, String(v))} items={items}>
            <SelectTrigger id="poe-master" aria-labelledby="poe-master-l" className={cn(TALL, 'w-full')}><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false}>{items.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      ) : <p className="font-medium">{s.master || '—'}</p>}
    </Sec>
  )
}
function Chip({ s, a, z }: { s: Vm; a: Actions; z: string }) {
  const n = s.sizes.find(x => x.z === z)!.n, c = sumChip(n)
  const text = a.say(c.key, c.params)
  return <span id={'poe-check-' + z} className="block [&_*]:whitespace-normal [&_*]:h-auto">{c.tone === 'none' ? <span className="text-muted-foreground">{text}</span> : <StatusChip tone={c.tone as StatusTone} label={text} />}</span>
}
function Sizes({ s, a }: Part) {
  const pc = pctLine(s.T)
  const key = (pre: string, z: string) => (e: KeyboardEvent) => a.enter(e, pre, z)
  return (
    <Sec no="3" title={a.say('poe.pieces_by_size')}>
      {s.edit ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button id="poe-day-add" variant="outline" className={cn(TALL, 'poe-day-add')} onClick={a.dayAdd}>{a.say('poe.day_add')}</Button>
          {small(a.say('poe.split_hint'))}
        </div>
      ) : null}
      {s.byDay ? (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>{a.say('poe.day')}</TableHead>{s.sizes.map(z => <TableHead key={z.z} className="text-right">{z.z}</TableHead>)}<TableHead className="text-right">{a.say('poe.total')}</TableHead><TableHead>{a.say('poe.day_by')}</TableHead><TableHead /></TableRow></TableHeader>
            <TableBody>
              {s.days.map(d => (
                <TableRow key={d.i}>
                  <TableCell className="font-medium">{d.day}</TableCell>
                  {s.sizes.map((z, k) => <TableCell key={z.z} className="text-right">{s.edit
                    ? <Input id={`poe-day-${d.i}-${z.z}`} type="text" inputMode="numeric" aria-label={d.day + ', ' + a.say('poe.cut_aria', { size: z.z })} value={String(d.vals[k])} onChange={e => a.type({ k: 'day', i: d.i, z: z.z }, e.currentTarget.value)} onKeyDown={key(`poe-day-${d.i}-`, z.z)} className="ml-auto h-10 w-16 text-right pointer-coarse:h-12" />
                    : d.vals[k]}</TableCell>)}
                  <TableCell className="text-right font-medium tabular-nums">{d.sum}</TableCell><TableCell>{d.by}</TableCell>
                  <TableCell>{s.edit ? <Button size="icon-sm" variant="ghost" aria-label={a.say('poe.day_remove', { day: d.day })} onClick={() => a.dayRemove(d.i)}><X aria-hidden /></Button> : null}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader><TableRow>{['poe.th_size', 'poe.th_ordered', 'poe.th_cut', 'poe.th_bundles', 'poe.th_check'].map((k, i) => <TableHead key={k} className={i === 1 || i === 2 ? 'text-right' : ''}>{a.say(k)}</TableHead>)}</TableRow></TableHeader>
          <TableBody>
            {s.sizes.map(z => (
              <TableRow key={z.z} data-size={z.z}>
                <TableCell className="font-medium">{z.z}</TableCell><TableCell className="text-right tabular-nums">{z.orderedText}</TableCell>
                <TableCell id={'poe-cut-cell-' + z.z} className="text-right">
                  {s.edit && !s.byDay ? <Input id={'poe-cut-' + z.z} type="text" inputMode="numeric" aria-label={a.say('poe.cut_aria', { size: z.z })} value={z.cut} onChange={e => a.type({ k: 'cut', z: z.z }, e.currentTarget.value)} onKeyDown={key('poe-cut-', z.z)} className="ml-auto h-10 w-20 text-right pointer-coarse:h-12" /> : <span className="tabular-nums">{z.cut === '' ? '—' : z.cut}</span>}
                </TableCell>
                <TableCell>
                  {s.edit ? (
                    <div className="flex items-center gap-1.5">
                      <Input id={'poe-split-' + z.z} type="text" inputMode="numeric" autoComplete="off" aria-label={a.say('poe.split_aria', { size: z.z })} value={z.split} placeholder="20 20 15" className="h-10 w-40 pointer-coarse:h-12"
                        onChange={e => a.type({ k: 'split', z: z.z }, e.currentTarget.value)} onKeyDown={key('poe-split-', z.z)} onFocus={e => a.splitFocus(z.z, e.currentTarget)} onPaste={e => a.splitPaste(e, z.z, e.currentTarget)} />
                      <Button id={'poe-last-' + z.z} size="icon-sm" variant="ghost" disabled={!z.split.trim()} aria-label={a.say('poe.last_off_aria', { size: z.z })} title={a.say('poe.last_off')} onClick={() => a.lastOff(z.z)}><X aria-hidden /></Button>
                    </div>
                  ) : <span>{z.split === '' ? '—' : z.split}</span>}
                </TableCell>
                <TableCell><Chip s={s} a={a} z={z.z} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
          <TableFooter><TableRow><TableCell>{a.say('poe.total')}</TableCell><TableCell className="text-right tabular-nums">{s.ordTotal}</TableCell><TableCell id="poe-total-pieces" className="text-right tabular-nums">{s.pieces}</TableCell><TableCell colSpan={2} id="poe-total-pct" className="text-muted-foreground">{pc.key ? a.say(pc.key, pc.params) : '—'}</TableCell></TableRow></TableFooter>
        </Table>
      </div>
    </Sec>
  )
}
function Info({ s, a }: Part) {
  return (
    <Card className="gap-1 p-4 text-sm">
      <h3 className="mb-1 font-semibold">{a.say('poe.k_po')}</h3>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">{s.info.map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
    </Card>
  )
}

/* ── the right side: messages, the buttons, the guide, the totals ── */
function Actions({ s, a }: Part) {
  const [reason, setReason] = useState('')
  const part = s.part, live = liveState({ held: s.held, dirty: s.dirty, complete: s.complete, busy: s.busy, part, gate: s.T.gate })
  if (s.mgr) {
    return (
      <Card className="gap-3 p-4">
        <p className="text-sm">{s.mgr.note}</p>
        {s.mgr.var ? <><p className="text-sm font-semibold">{s.mgr.var}</p>
          <Input id="poe-var-reason" type="text" value={reason} placeholder={s.mgr.ph} onChange={e => setReason(e.currentTarget.value)} className={TALL} />
          <Button className={cn(TALL, 'poe-req')} variant="outline" onClick={() => a.approve(reason)}>{s.mgr.btn}</Button></> : null}
      </Card>
    )
  }
  if (!s.edit) return null
  return (
    <Card className="gap-3 p-4">
      {s.jobs.map(j => <Note key={j} tone="plain"><span>{j}</span></Note>)}
      <Button id="poe-save-btn" variant="outline" className={cn(TALL, 'poe-save-btn')} disabled={s.busy || !s.dirty} onClick={a.save}>{a.say('poe.save')}</Button>
      <Button id="poe-live-btn" className={cn(TALL, 'poe-live-btn')} disabled={!live.ready} onClick={a.openSummary}>{a.say('poe.make_live')}</Button>
      <p className="text-sm text-muted-foreground">{a.say(live.help, { a: s.T.pieces, b: s.T.ordered, n: part })}</p>
      {live.ask ? <Button className={cn(TALL, 'poe-req')} variant="outline" disabled={s.variance} onClick={a.ask}>{a.say(live.ask)}</Button> : null}
    </Card>
  )
}
function Rail({ s, a }: Part) {
  const g = guideRows(s.fields, s.part), line = gateLine(s.T, s.part), T = s.T
  const tile = (k: string, v: string) => <div key={k} className="flex flex-col"><small className="text-muted-foreground">{a.say(k)}</small><b className="tabular-nums">{v}</b></div>
  return (
    <div className="flex flex-col gap-3" id="poe-rail">
      {s.msg ? <Note tone={s.msg.kind === 'bad' ? 'bad' : s.msg.kind === 'warn' ? 'warn' : 'plain'} live={s.msg.kind === 'bad' ? 'alert' : 'status'}><span id="poe-msg">{s.msg.text}</span></Note> : null}
      {s.dropped ? <Note tone="warn" live="status"><span>{s.dropped}</span></Note> : null}
      {s.problem ? <Note tone="bad" live="alert"><span>{s.problem}</span></Note> : null}
      <div id="pcu-marks" className="empty:hidden" />
      <Actions s={s} a={a} />
      <Card className="gap-2 p-4">
        <h3 className="font-semibold">{a.say('poe.guide')}</h3>
        <ul className="flex flex-col gap-1.5 text-sm">
          {g.map(r => (
            <li key={r.k} className={cn('poe-check flex items-center justify-between gap-2', r.ok ? 'poe-done' : 'poe-todo')} data-guide={r.k}>
              <span>{r.no} {a.say(r.key)}{r.missing.length ? <span className="text-muted-foreground"> ({r.missing.join(', ')})</span> : null}</span>
              <StatusChip tone={r.tone as StatusTone} label={a.say(r.ok ? 'poe.done' : r.togo ? 'poe.togo' : 'poe.missing', { n: r.togo })} />
            </li>
          ))}
        </ul>
      </Card>
      <Card className="gap-2 p-4 text-sm">
        <div className="grid grid-cols-2 gap-3">{[tile('poe.t_ordered', String(T.ordered)), tile('poe.t_cut', String(T.pieces)), tile('poe.t_used', T.used ? T.used + ' ' + T.unit : '—'), tile('poe.t_avg', T.avgG !== null ? T.avgG + ' g' : T.avgM !== null ? T.avgM + ' m' : '—')]}</div>
        {line ? <div className={cn('rounded-md px-2 py-1.5 text-center font-medium', line.tone === 'cleared' ? 'bg-success-soft text-success-soft-foreground' : line.tone === 'pending' ? 'bg-warning-soft text-warning-soft-foreground' : 'bg-destructive-soft text-destructive-soft-foreground')} data-gate={line.kind}>{a.say(line.key, line.params)}</div> : null}
      </Card>
    </div>
  )
}

/* ── the question before going live ── */
function Summary({ s, a }: Part) {
  const m = s.sum
  return (
    <AlertDialog open={s.summary > 0 && !!m} onOpenChange={o => { if (!o) a.closeSummary() }}>
      <AlertDialogContent data-testid="kit-cutting-live" id="poe-summary" className="max-h-[92vh] overflow-auto sm:max-w-lg">
        <AlertDialogHeader><AlertDialogTitle>{m?.title}</AlertDialogTitle><AlertDialogDescription>{m?.confirm}</AlertDialogDescription></AlertDialogHeader>
        {m ? (
          <>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">{m.tiles.map(([k, v]) => <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>
            <Table><TableBody>{m.rows.map(r => <TableRow key={r[0]}><TableCell className="font-medium">{r[0]}</TableCell><TableCell className="text-right tabular-nums">{r[1]}</TableCell><TableCell>{r[2]}</TableCell></TableRow>)}</TableBody></Table>
            {m.odd ? <Alert role="alert" className="border-transparent bg-warning-soft text-warning-soft-foreground"><AlertDescription className="text-current"><b>{m.odd.head}</b> {m.odd.text}</AlertDescription></Alert> : null}
            <HoldToConfirmButton subject={s.key} disabled={s.busy} onConfirm={a.live}>{m.odd ? m.yes : 'Yes, make it live. This cannot be undone.'}</HoldToConfirmButton>
            <Button variant="outline" className={TALL} disabled={s.busy} data-act="cancel" onClick={a.closeSummary}>{a.say('poe.back_edit')}</Button>
          </>
        ) : null}
      </AlertDialogContent>
    </AlertDialog>
  )
}

export default function CuttingEntry({ store, actions: a }: { store: { get: () => Vm; subscribe: (f: () => void) => () => void }; actions: Actions }) {
  const s = useSyncExternalStore(store.subscribe, store.get)
  if (!s) return null
  return (
    <div data-testid="kit-cutting-entry" className="flex min-h-[calc(100dvh-52px)] flex-col gap-4 p-3 pb-32 sm:p-4 sm:pb-24">
      <TopBar b={s.bar} a={a} />
      <Notices list={s.notices} a={a} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <ReadOnly s={s} a={a} />
          <NotesCard n={s.notes} />
          <Card className="gap-5 border-l-4 border-l-destructive p-4">
            <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{s.cutHead}</div>
            <Rolls s={s} a={a} />
            <Master s={s} a={a} />
            <Sizes s={s} a={a} />
          </Card>
          <Info s={s} a={a} />
        </div>
        <Rail s={s} a={a} />
      </div>
      <Summary s={s} a={a} />
    </div>
  )
}
