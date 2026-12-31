// Hiring request detail (components/HiringDetail.vue): the request, "Where it is posted" with one row per channel, then the plain text ad to copy.
// A request that is not approved yet shows its Approval card (HiringApproval.tsx) and stays locked: no status change, no channels, no ad text, until both owners have said yes.
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Lock, Pencil, Plus, X } from 'lucide-react'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import * as R from '@hrm/logic/recruitment'
import { fmtDate } from '@hrm/logic/format'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@kit/components/ui/card'
import { Switch } from '@kit/components/ui/switch'
import { Pill } from '~/ui/Pill'
import { NativeSelect } from '~/ui/NativeSelect'
import { toast } from '~/ui/toast'
import { useAll } from '~/ui/live'
import { ChannelDialog } from './ChannelDialog'
import { HiringApproval } from './HiringApproval'
import { ChPill, Cell } from './parts'

const GRID = 'md:grid md:grid-cols-[1.4fr_.8fr_1.4fr_.6fr_.9fr_.8fr_auto] md:items-center md:gap-3'

export function HiringDetail({ id, onBack, onEdit, onRefile }: { id: string; onBack: () => void; onEdit: (o: R.OpeningDoc) => void; onRefile: (o: R.OpeningDoc) => void }) {
  const rs = useAll(useRecruitmentStore)
  const o = rs.openingOf(id)
  const canChange = rs.isOwner && rs.writeOn
  const saving = rs.pendingIds.has(id)
  const candidates = rs.cands.filter((c) => c.opening === id).length
  const rows = o ? R.channelsOf(o) : []
  const moves = o ? R.STATUS_MOVES[o.status] || [] : []
  const moveLabel = (to: string) => (o?.status === 'Draft' && to === 'Open' ? 'Mark open' : o?.status === 'Filled' && to === 'Open' ? 'Reopen' : to)
  const [dlg, setDlg] = useState<{ index: number | null; seenRev: number } | null>(null)
  const [confirm, setConfirm] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [withSalary, setWithSalary] = useState(false)
  const [copied, setCopied] = useState<'' | 'yes' | 'no'>('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function onStatus(e: React.ChangeEvent<HTMLSelectElement>) {
    const sel = e.target
    const to = sel.value as R.OpeningStatus
    if (!o || to === o.status) return
    const r = await rs.moveOpening(id, to)
    toast(r.message)
    sel.value = rs.openingOf(id)?.status ?? o.status // the select always shows what the request is now
  }
  const addDisabled = !o || o.status === 'Draft' || rows.length >= R.LIMITS.channels || saving
  function openAdd() {
    if (!o) return
    if (rows.length >= R.LIMITS.channels) return void toast(`A request can list up to ${R.LIMITS.channels} channels. Remove one first.`)
    setDlg({ index: null, seenRev: o.rev })
  }
  async function remove(i: number) {
    if (!o) return
    setBusy(true)
    const r = await rs.removeChannel(id, i, o.rev)
    setBusy(false); setConfirm(null)
    toast(r.message)
  }
  const isLink = (l: string) => /^https?:\/\//i.test(l)
  const shown = (l: string) => l.replace(/^https?:\/\/(www\.)?/i, '')
  const ad = o ? R.adText(o, withSalary) : ''
  async function copy() {
    let ok = false
    try { await navigator.clipboard.writeText(ad); ok = true } catch { ok = legacyCopy(ad) }
    setCopied(ok ? 'yes' : 'no')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(''), ok ? 1600 : 6000)
  }
  function legacyCopy(text: string): boolean {
    try {
      const ta = document.createElement('textarea')
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
      document.body.appendChild(ta); ta.select()
      const done = document.execCommand('copy')
      ta.remove()
      return done
    } catch { return false }
  }

  if (!o) return <div className="mx-auto max-w-5xl text-sm text-muted-foreground" data-testid="hr-missing">That hiring request is not here. <Button size="sm" variant="outline" onClick={onBack}>Back to hiring requests</Button></div>
  const approved = R.isApproved(o)
  const head = R.headPill(o)
  const legacyDraft = R.isLegacy(o) && o.status === 'Draft'
  const fact = (label: React.ReactNode, v: string, cls = '') => <div className={cls}><small className="block text-xs text-muted-foreground">{label}</small><span className="text-sm">{v}</span></div>
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3" data-testid="hr-detail">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" data-testid="hr-back" onClick={onBack}>Back</Button>
        <h2 className="m-0 text-lg font-semibold" data-testid="hr-title">{o.title}</h2>
        <Pill tone={head.c} data-testid="hr-status">{head.t}</Pill>
        <span className="flex-1" />
        {!approved ? <NativeSelect aria-label="Status" data-testid="hr-move" className="w-auto" disabled><option>Status: {head.t}</option></NativeSelect> : canChange && moves.length ? (
          <NativeSelect aria-label="Status" data-testid="hr-move" className="w-auto" value={o.status} disabled={saving} onChange={(e) => void onStatus(e)}>
            <option value={o.status}>Status: {o.status}</option>{moves.map((m) => <option key={m} value={m}>{moveLabel(m)}</option>)}
          </NativeSelect>
        ) : null}
        {canChange && legacyDraft ? <Button size="sm" variant="outline" data-testid="edit-draft" onClick={() => onEdit(o)}>Edit draft</Button> : null}
      </div>
      {legacyDraft ? <div className="rounded-lg border bg-muted px-3 py-2 text-sm" data-testid="hr-draft-note">This request is a draft. {R.openBlocker(o) || 'It is ready: mark it open to start tracking where it is posted.'}</div> : null}
      <Card><CardContent>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="hr-facts">
          {fact('Department', o.dept || 'Not set')}
          {fact('Openings', String(o.vacancies))}
          {fact('Grade / level', R.gradeOf(o) || 'Not set')}
          {fact('Experience', R.expText(o.expMin, o.expMax))}
          {fact('Skills wanted', R.skillsOf(o).join(', ') || 'None listed', 'col-span-2')}
          {fact(<>Salary range <span className="inline-flex items-center gap-0.5 text-warning-soft-foreground"><Lock className="size-3" aria-hidden />Internal</span></>, R.salaryShort(o.salaryMin, o.salaryMax))}
          {fact('Needed by', R.neededOf(o) ? fmtDate(R.neededOf(o)) : 'Not set')}
          {fact('Notes', R.notesOf(o) || 'None', 'col-span-2 md:col-span-4')}
        </div>
      </CardContent></Card>

      <HiringApproval o={o} onEdit={onEdit} onRefile={onRefile} />
      {!approved ? (
        <Card data-testid="hr-channels">
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Where it is posted</CardTitle><Pill tone="gray">Locked</Pill></CardHeader>
          <CardContent><p className="m-0 text-sm text-muted-foreground" data-testid="hr-locked">Posting channels unlock when both owners have said yes.</p></CardContent>
        </Card>
      ) : null}
      {approved ? <Card className="gap-0 overflow-hidden py-0" data-testid="hr-channels">
        <CardHeader className="flex flex-row items-center justify-between border-b py-3"><CardTitle>Where it is posted</CardTitle>
          {canChange ? <Button size="sm" data-testid="add-channel" disabled={addDisabled} onClick={openAdd}><Plus />Add channel</Button> : null}
        </CardHeader>
        {o.status === 'Draft' ? <div className="px-4 py-6 text-sm text-muted-foreground">Mark the request open first. Then add each place you post the ad.</div>
          : !rows.length ? <div className="px-4 py-6 text-sm text-muted-foreground" data-testid="hr-no-channels">Not posted anywhere yet.{canChange ? ' Press Add channel when you post the ad.' : ''}</div>
          : (
            <div>
              <div className={`hidden border-b bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground ${GRID}`}><span>Channel</span><span>Posted on</span><span>Link</span><span className="text-right">Responses</span><span>Posted by</span><span>Status</span>{canChange ? <span /> : null}</div>
              {rows.map((c, i) => (
                <div key={i} data-testid="ch-row" data-ch={c.channel} className={`flex flex-col gap-2 border-b px-4 py-3 text-sm ${GRID}`}>
                  <div className="min-w-0"><b>{c.channel}</b>{c.name ? <span className="block text-xs text-muted-foreground">{c.name}</span> : null}{c.note ? <span className="block text-xs text-muted-foreground">{c.note}</span> : null}</div>
                  <Cell label="Posted on">{c.status === 'Not posted yet' ? <span className="text-muted-foreground">Not yet</span> : fmtDate(c.postedOn)}</Cell>
                  <Cell label="Link">{c.link && isLink(c.link) ? <a className="break-all underline underline-offset-2" href={c.link} target="_blank" rel="noopener noreferrer">{shown(c.link)}</a> : c.link ? <span className="break-all text-xs text-muted-foreground">{c.link}</span> : <span className="text-muted-foreground">No link</span>}</Cell>
                  <Cell label="Responses" className="md:text-right"><span data-testid="ch-resp-n">{c.responses}</span></Cell>
                  <Cell label="Posted by">{c.postedBy ? c.postedBy : <span className="text-muted-foreground">Nobody yet</span>}</Cell>
                  <div><ChPill s={c.status} /></div>
                  {canChange ? (
                    <div>
                      {confirm === i ? (
                        <div className="flex flex-wrap items-center gap-1.5"><span className="text-xs">Remove this channel?</span><Button size="sm" variant="destructive" data-testid="ch-remove-yes" disabled={busy} onClick={() => void remove(i)}>Remove</Button><Button size="sm" variant="outline" onClick={() => setConfirm(null)}>Keep</Button></div>
                      ) : (
                        <div className="flex gap-1.5"><Button size="sm" variant="outline" aria-label={'Edit ' + R.channelLabel(c)} data-testid="ch-edit" disabled={saving} onClick={() => setDlg({ index: i, seenRev: o.rev })}><Pencil /></Button><Button size="sm" variant="outline" aria-label={'Remove ' + R.channelLabel(c)} data-testid="ch-remove" disabled={saving} onClick={() => setConfirm(i)}><X /></Button></div>
                      )}
                    </div>
                  ) : null}
                </div>
              ))}
              <div className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm" data-testid="ch-total"><span>{R.channelsInUse(o)} of {rows.length} {rows.length === 1 ? 'channel' : 'channels'} in use</span><span><b>{R.totalResponses(o)}</b> responses so far, {candidates} {candidates === 1 ? 'candidate' : 'candidates'}</span></div>
            </div>
          )}
      </Card> : null}

      {approved ? <Card data-testid="hr-ad">
        <CardHeader className="flex flex-row items-center justify-between"><CardTitle>Copy ad text</CardTitle><Pill tone="gray">Plain text</Pill></CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          <pre className="m-0 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 text-sm" data-testid="ad-text">{ad}</pre>
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant={copied === 'yes' ? 'secondary' : 'default'} data-testid="copy-ad" onClick={() => void copy()}>{copied === 'yes' ? <Check /> : <Copy />}{copied === 'yes' ? 'Copied' : 'Copy ad text'}</Button>
            <label className="flex items-center gap-2 text-sm"><Switch size="sm" aria-label="Include salary range" data-testid="ad-salary" disabled={!o.salaryMin && !o.salaryMax} checked={withSalary} onCheckedChange={setWithSalary} />Include salary range</label>
          </div>
          {copied === 'no' ? <div role="alert" data-testid="copy-failed" className="text-sm text-destructive">This browser did not allow copying. Select the text above and copy it by hand.</div> : null}
          <p className="m-0 text-xs text-muted-foreground">Built from this request. Paste it into LinkedIn, Rozee, groups or WhatsApp, then add your own contact line. Salary stays off unless you switch it on. Notes are never included.</p>
        </CardContent>
      </Card> : null}
      {dlg ? <ChannelDialog id={id} index={dlg.index} seenRev={dlg.seenRev} onClose={() => setDlg(null)} /> : null}
    </div>
  )
}
