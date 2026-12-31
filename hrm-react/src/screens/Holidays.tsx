// Holidays (views/Holidays.vue), ported 1:1: year tabs, list / calendar, the draft editor (suggest, add, rename, date, moon confirm and shift, remove),
// Save with the reason dialog. Every read and write goes through the portal's holidays store (stores/holidays.ts) and logic (logic/holidays.ts); nothing is re-implemented here.
import { useEffect, useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import * as H from '@hrm/logic/holidays'
import { fmtDate } from '@hrm/logic/format'
import { whyOff } from '@hrm/data/offReasons'
import { useHolidaysStore } from '@hrm/stores/holidays'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@kit/components/ui/table'
import { cn } from '@kit/lib/utils'
import { useStore, useStoreState } from '~/bridge'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { Segmented } from '~/ui/Segmented'
import { toast } from '~/ui/toast'

const SOURCE_TXT: Record<H.Source, [string, string]> = { confirmed: ['Confirmed by HR', 'green'], suggested: ['Suggested', 'blue'], manual: ['Added by hand', 'gray'] }
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export function Holidays() {
  const hs = useStore(useHolidaysStore)
  const status = useStoreState(useHolidaysStore, (s) => s.status)
  const list = useStoreState(useHolidaysStore, (s) => s.list)
  const today = useStoreState(useHolidaysStore, (s) => s.today)
  const isOwner = useStoreState(useHolidaysStore, (s) => s.isOwner)
  const isStaff = useStoreState(useHolidaysStore, (s) => s.isStaff)
  const templatesOn = useStoreState(useHolidaysStore, (s) => s.templatesOn)
  const writeOn = useStoreState(useHolidaysStore, (s) => s.writeOn)
  const shared = useStoreState(useHolidaysStore, (s) => s.shared)

  const [year, setYear] = useState('')
  const [view, setView] = useState<'list' | 'calendar'>('list')
  const [calMonth, setCalMonth] = useState('')
  const [draft, setDraft] = useState<H.Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [askReason, setAskReason] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    let live = true
    void hs.load().then(() => { if (live) { setYear((y) => y || hs.today.slice(0, 4)); setCalMonth((m) => m || hs.today.slice(0, 7)) } })
    return () => { live = false }
  }, [hs])

  const years = useMemo(() => H.yearsOf(list, today), [list, today])
  const countOf = (y: string) => list.filter((h) => h.date.slice(0, 4) === y).length
  const rows = list.filter((h) => h.date.slice(0, 4) === year)
  const canEdit = isOwner
  const pending = draft ? H.unconfirmed(draft) : []

  function pickYear(y: string) {
    setYear(y)
    if (draft && draft.year !== y) setDraft(null)
    if (y && calMonth.slice(0, 4) !== y) setCalMonth(y + '-' + (today.slice(0, 4) === y ? today.slice(5, 7) : '01'))
  }
  async function suggest() {
    setErr('')
    setBusy(true)
    try {
      setDraft(await hs.suggest(year))
      toast('Suggested from the date-holidays package, from today on. Confirm the moon dates, then save.')
    } catch {
      toast('Could not load the holiday suggestions. Add the days by hand, or try again.')
    } finally {
      setBusy(false)
    }
  }
  // A new draft starts from the saved list of this year (like Suggest does), never empty: an empty draft would remove every saved holiday on Save.
  const addRow = () => setDraft((d) => { const base = d ?? H.startDraft(year, list, []); return { ...base, rows: [...base.rows, H.blankRow()] } })
  function edit(id: string, f: (r: H.DraftRow) => H.DraftRow) {
    setDraft((d) => (d ? { ...d, rows: d.rows.map((r) => (r.id === id ? f(r) : r)) } : d))
    setErr('')
  }
  const remove = (id: string) => setDraft((d) => (d ? { ...d, rows: d.rows.filter((r) => r.id !== id) } : d))
  const rename = (id: string, name: string) => edit(id, (r) => ({ ...r, name, moon: r.source === 'manual' ? H.isMoonName(name) || r.moon : r.moon }))
  const discard = () => { setDraft(null); setErr('') }
  function save() {
    if (!draft) return
    setErr('')
    const p = H.planSave(list, draft, today)
    if (!p.ok) return void setErr(p.errors[0])
    if (!p.changed) return void toast('No change.')
    setReason('')
    setAskReason(true)
  }
  const plan = draft ? H.planSave(list, draft, today) : null
  async function confirmSave() {
    if (!draft) return
    setBusy(true)
    const r = await hs.save(draft, reason)
    setBusy(false)
    if (r.ok) { setAskReason(false); setDraft(null); toast(r.message) } else setErr(r.message)
  }

  function moveMonth(by: number) {
    const [y, m] = calMonth.split('-').map(Number)
    const next = new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)
    setYear(next.slice(0, 4))
    setCalMonth(next)
  }
  const cells = useMemo(() => {
    if (!calMonth) return []
    const [y, m] = calMonth.split('-').map(Number)
    const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7 // Monday first
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const hol: Record<string, string> = {}
    list.forEach((h) => (hol[h.date] = h.name))
    const out: Array<{ iso: string; n: number; sun: boolean; hol?: string } | null> = Array(lead).fill(null)
    for (let d = 1; d <= days; d++) { const iso = calMonth + '-' + String(d).padStart(2, '0'); out.push({ iso, n: d, sun: H.isSunday(iso), hol: hol[iso] }) }
    return out
  }, [calMonth, list])
  const calTitle = calMonth ? MONTHS[+calMonth.slice(5, 7) - 1] + ' ' + calMonth.slice(0, 4) : ''

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4" data-testid="holidays">
      {canEdit && status === 'ready' ? (
        <PageActions>
          <Button variant="outline" data-testid="add-holiday" onClick={addRow}>Add holiday</Button>
          <Button data-testid="suggest" disabled={busy} onClick={() => void suggest()}>Suggest holidays for {year}</Button>
        </PageActions>
      ) : null}

      {status === 'loading' || status === 'idle' ? <Loading label="Loading holidays" />
        : status === 'denied' ? <NeedsRules title="This login cannot read the holiday list" text="The list is shared from hrm_public/holidays, which needs the worker-read rules published first. Ask an owner to check your access." />
        : status === 'error' ? <Banner tone="red">Could not load the holidays. Check your connection and try again. <Button size="sm" variant="outline" className="ml-auto" data-testid="hol-retry" onClick={() => void hs.load(true)}>Try again</Button></Banner>
        : (
          <>
            {isStaff && !templatesOn ? <Banner tone="amber" role="status" data-testid="templates-off">Shift templates are OFF, so the saved holidays are not applied yet: they only count on the days the department shift templates are in force (Shift Timings).</Banner> : null}

            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1"><Segmented tabs label="Year" attr="data-tab" value={year} onChange={pickYear} options={years.map((y) => ({ value: y, label: <>{y}<span className="ml-1 rounded-full bg-background/20 px-1.5 text-xs">{countOf(y)}</span></> }))} /></div>
              <Segmented label="View" attr="data-view" value={view} onChange={setView} options={[{ value: 'list', label: 'List' }, { value: 'calendar', label: 'Calendar' }]} />
            </div>

            {draft && canEdit ? (
              <Card data-testid="draft">
                <CardHeader><CardTitle>Draft holiday list for {draft.year}</CardTitle></CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {draft.rows.map((r) => (
                    <div key={r.id} data-row={r.id} data-moon={r.moon ? '1' : '0'} className="grid gap-2 rounded-lg border p-2 md:grid-cols-[minmax(0,1fr)_11rem_minmax(0,1.4fr)_auto] md:items-start">
                      <Input aria-label="Holiday name" placeholder="Holiday name" maxLength={80} value={r.name} onChange={(e) => rename(r.id, e.target.value)} />
                      <Input type="date" aria-label={'Date for ' + (r.name || 'new holiday')} value={r.date} onChange={(e) => edit(r.id, (x) => H.setRowDate(x, e.target.value))} />
                      <div className="flex min-w-0 flex-col gap-1">
                        <div className="flex flex-wrap gap-1">
                          <Pill tone={SOURCE_TXT[r.source][1]} data-source>{SOURCE_TXT[r.source][0]}</Pill>
                          {r.moon && !r.confirmed ? <Pill tone="amber" data-moon-flag>Date depends on moon sighting: HR confirms</Pill> : r.moon ? <Pill tone="gray">Moon date confirmed</Pill> : null}
                        </div>
                        {r.moon ? (
                          <div className="flex flex-wrap gap-1" role="group" aria-label={'Confirm ' + r.name}>
                            <Button size="sm" variant="outline" data-shift="-1" aria-label={'Move ' + r.name + ' one day earlier'} onClick={() => edit(r.id, (x) => H.shiftRow(x, -1))}>-1 day</Button>
                            <Button size="sm" variant="outline" data-confirm aria-label={'Confirm ' + r.name + ' on ' + fmtDate(r.date)} disabled={!r.date} onClick={() => edit(r.id, H.confirmRow)}>Confirm</Button>
                            <Button size="sm" variant="outline" data-shift="1" aria-label={'Move ' + r.name + ' one day later'} onClick={() => edit(r.id, (x) => H.shiftRow(x, 1))}>+1 day</Button>
                          </div>
                        ) : null}
                        {r.moon && r.suggestedDate ? <small className="text-xs text-muted-foreground">Usual date {fmtDate(r.suggestedDate)}{r.date !== r.suggestedDate && r.date ? ', now ' + H.dayName(r.date) + ' ' + fmtDate(r.date) : ''}</small>
                          : r.date ? <small className="text-xs text-muted-foreground">{H.dayName(r.date)}{H.isSunday(r.date) ? ', already a Sunday off' : ''}</small> : null}
                      </div>
                      <Button size="sm" variant="outline" data-remove aria-label={'Remove ' + (r.name || 'row')} onClick={() => remove(r.id)}><X />Remove</Button>
                    </div>
                  ))}
                  {!draft.rows.length ? <Empty title="No rows">Add a row to start.</Empty> : null}
                  <div role="alert" data-testid="draft-error" className="min-h-4 text-sm text-destructive">{err}</div>
                  {pending.length ? <div className="text-xs text-muted-foreground" data-testid="pending">{pending.length} moon-dependent {pending.length === 1 ? 'date is' : 'dates are'} still to confirm: {pending.map((p) => p.name).join(', ')}.</div> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" onClick={addRow}><Plus />Add row</Button>
                    <span className="flex-1" />
                    <Button variant="outline" data-testid="discard" onClick={discard}>Discard</Button>
                    <Button data-testid="save" disabled={!!pending.length || busy} title={whyOff({ off: !writeOn })} onClick={save}>Save holidays</Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}

            {view === 'list' ? (
              rows.length ? (
                <>
                <ul className="m-0 flex list-none flex-col gap-2 p-0 sm:hidden" data-testid="holiday-cards" aria-label={`Holidays ${year}`}>
                  {rows.map((h) => (
                    <li key={h.date} data-card-date={h.date}><Card className="gap-1.5 p-3">
                      <b className="text-sm">{h.name}</b>
                      <span className="text-sm text-muted-foreground">{fmtDate(h.date)}, {H.dayName(h.date)}{H.isSunday(h.date) ? ' (Sunday off anyway)' : ''}</span>
                      <span className="flex flex-wrap items-center gap-1.5"><Pill tone={H.isMoonName(h.name) ? 'amber' : 'gray'}>{H.isMoonName(h.name) ? 'Moon sighting' : 'Fixed date'}</Pill><span className="text-xs text-muted-foreground">{H.whenLabel(h.date, today)}</span></span>
                    </Card></li>
                  ))}
                </ul>
                <Card className="max-sm:hidden"><CardContent className="px-0">
                  <Table data-testid="holiday-table" className="min-w-[640px]">
                    <TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Day</TableHead><TableHead>Holiday</TableHead><TableHead>Type</TableHead><TableHead>Source</TableHead><TableHead>When</TableHead></TableRow></TableHeader>
                    <TableBody>
                      {rows.map((h) => (
                        <TableRow key={h.date} data-date={h.date}>
                          <TableCell className="whitespace-nowrap">{fmtDate(h.date)}</TableCell>
                          <TableCell>{H.dayName(h.date)}{H.isSunday(h.date) ? ' (Sunday off anyway)' : ''}</TableCell>
                          <TableCell className="whitespace-normal">{h.name}</TableCell>
                          <TableCell><Pill tone={H.isMoonName(h.name) ? 'amber' : 'gray'}>{H.isMoonName(h.name) ? 'Moon sighting' : 'Fixed date'}</Pill></TableCell>
                          <TableCell><Pill tone="green" data-source>Confirmed by HR</Pill></TableCell>
                          <TableCell className="whitespace-nowrap">{H.whenLabel(h.date, today)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent></Card>
                </>
              ) : (
                <Card><CardContent><Empty title={`No holidays for ${year} yet`}>{canEdit ? `Press "Suggest holidays for ${year}" to propose the public holidays. You confirm the moon dates before anything is saved.` : shared ? 'HR has not set them yet.' : 'HR has not shared the list yet.'}</Empty></CardContent></Card>
              )
            ) : (
              <Card data-testid="calendar">
                <CardHeader><CardTitle>{calTitle}</CardTitle><div className="flex gap-1.5"><Button size="sm" variant="outline" data-testid="cal-prev" onClick={() => moveMonth(-1)}>Previous</Button><Button size="sm" variant="outline" data-testid="cal-next" onClick={() => moveMonth(1)}>Next</Button></div></CardHeader>
                <CardContent>
                  <div role="grid" aria-label={calTitle} className="grid grid-cols-7 gap-1">
                    {WEEK.map((d) => <span key={d} role="columnheader" className="px-1 text-center text-xs font-medium text-muted-foreground">{d}</span>)}
                    {cells.map((c, i) => c ? (
                      <span key={i} role="gridcell" data-day={c.iso} className={cn('flex min-h-14 flex-col gap-0.5 rounded-md border p-1 text-xs sm:min-h-16', c.sun && 'bg-muted/60', c.hol && 'hol border-success/40 bg-success-soft text-success-soft-foreground', c.sun && 'sun', c.iso === today && 'today ring-2 ring-ring')}>
                        <b>{c.n}</b>{c.hol ? <small className="break-words leading-tight">{c.hol}</small> : c.sun ? <small className="text-muted-foreground">Off</small> : null}
                      </span>
                    ) : <span key={i} role="gridcell" className="blank" />)}
                  </div>
                </CardContent>
              </Card>
            )}

            <p className="m-0 text-xs text-muted-foreground">Holidays are paid days off. They do not use leave and are not marked absent. Sunday is already the weekly off.</p>
            <p className="m-0 text-xs text-muted-foreground" data-testid="attribution">Suggestions use the <a className="underline" href="https://github.com/commenthol/date-holidays" target="_blank" rel="noopener noreferrer">date-holidays</a> package (code under the ISC licence; holiday data under CC BY-SA 4.0).</p>
          </>
        )}

      {askReason ? (
        <Dialog title="Change the public holidays?" onClose={() => setAskReason(false)} footer={<>
          <Button variant="outline" data-close onClick={() => setAskReason(false)}>Back</Button>
          <Button disabled={busy} data-testid="save-ok" title={whyOff({ off: !writeOn })} onClick={() => void confirmSave()}>Save holidays</Button>
        </>}>
          <p className="mb-2 text-sm" data-testid="summary">{plan && plan.ok ? plan.summary : ''}.</p>
          <p className="mb-2 text-sm" data-testid="notify-note">Saving adds a notice to the Notifications list of every employee, with this summary and your reason. Write why.</p>
          <Field id="hol-reason" label="Reason"><Textarea id="hol-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          {err ? <div role="alert" data-testid="save-error" className="mt-2 text-sm text-destructive">{err}</div> : null}
        </Dialog>
      ) : null}
    </div>
  )
}
