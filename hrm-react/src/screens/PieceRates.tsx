// Piece Rates (views/PieceRates.vue): the rate card. Rates are whole paisa per piece or per dozen, from a day, for one article or all articles. A change is a NEW rate with a later day; an old rate is
// never edited, only voided (with a reason). Owners and the payroll approver read it; only owners add or void. Writes are the store's (stores/pieceRates.ts add / voidRate). On a phone each rate is a small card.
import { useEffect, useState } from 'react'
import { whyOff } from '@hrm/data/offReasons'
import { fmtDate } from '@hrm/logic/format'
import { ppieceRatePaisaText } from '@hrm/logic/pieceRates'
import { usePieceRatesStore } from '@hrm/stores/pieceRates'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Field } from '~/ui/Field'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { useIsPhone, useLive } from '~/ui/hooks'
import { toast } from '~/ui/toast'
import { ErrLine, Muted } from './money/parts'

// Studio colours: green In force, yellow Scheduled, grey Earlier, red Void (Vue draws Scheduled blue).
const STATE: Record<string, [string, string]> = { inforce: ['In force', 'green'], scheduled: ['Scheduled', 'amber'], earlier: ['Earlier', 'gray'], void: ['Void', 'red'] }

export function PieceRates() {
  const rs = useLive(usePieceRatesStore, (s) => [s.status, s.rows, s.busy, s.writeOn, s.isOwner, s.canView, s.today, s.view])
  const phone = useIsPhone()
  const [dlg, setDlg] = useState<'' | 'add' | 'void'>('')
  const [target, setTarget] = useState('')
  const [why, setWhy] = useState('')
  const [err, setErr] = useState('')
  const [f, setF] = useState({ articleCode: '', unit: 'piece', rate: '', effectiveFrom: '', note: '' })
  useEffect(() => { void rs.load() }, [rs])
  const offTip = whyOff({ off: !rs.writeOn })

  function show(d: '' | 'add' | 'void', id = '') {
    setTarget(id); setWhy(''); setErr('')
    if (d === 'add') setF({ articleCode: '', unit: 'piece', rate: '', effectiveFrom: rs.today, note: '' })
    setDlg(d)
  }
  async function go() {
    const r = dlg === 'add' ? await rs.add(f) : await rs.voidRate(target, why)
    if (r.ok) { toast(r.message); setDlg('') } else setErr(r.message)
  }

  if (!rs.canView) return <div className="mx-auto max-w-4xl" data-testid="rates-denied"><NeedsRules title="Owners and the payroll approver only." text="The piece rate card is for owners and the payroll approver. Ask one of them if you need something here." /></div>
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="piece-rates">
      <PageActions>{rs.status === 'ready' && rs.isOwner ? <Button data-testid="add-rate" title={offTip} onClick={() => show('add')}>Add rate</Button> : null}</PageActions>
      {rs.status === 'idle' || rs.status === 'loading' ? <Loading label="Loading the rate card" /> : rs.status === 'denied' ? (
        <NeedsRules title="This login cannot read piece rates" text="The rules let owners and the payroll approver read the rate card. Nothing was loaded." />
      ) : rs.status === 'error' ? (
        <Banner tone="red"><span>Could not load the rate card. Check your connection and try again.</span></Banner>
      ) : (
        <>
          {rs.view.groups.map((g: { articleCode: string; label: string; items: Array<{ id: string; ratePaisa: number; unit: string; effectiveFrom: string; state: string; tie?: boolean; voidReason?: string; note?: string; status: string }> }) => (
            <Card key={g.articleCode} className="gap-2 p-4" data-article={g.articleCode || 'all'}>
              <div className="flex items-center justify-between gap-2"><b className="text-sm">{g.label}</b><Pill tone="gray">{g.items.length} rate{g.items.length === 1 ? '' : 's'}</Pill></div>
              {phone ? (
                <div className="flex flex-col gap-2">
                  {g.items.map((it) => (
                    <div key={it.id} data-rate={it.id} className="flex flex-col gap-1 rounded-lg border p-3 text-sm">
                      <div className="flex items-center justify-between gap-2"><b>{ppieceRatePaisaText(it.ratePaisa, it.unit)}</b><span><Pill tone={(STATE[it.state] || ['', 'gray'])[1]}>{(STATE[it.state] || [it.state])[0]}</Pill></span></div>
                      <Muted>From {fmtDate(it.effectiveFrom)}{it.tie ? ', same day as another' : ''}</Muted>
                      {it.voidReason || it.note ? <span>{it.voidReason ? 'Void: ' + it.voidReason : it.note}</span> : null}
                      {rs.isOwner && it.status === 'active' ? <div><Button size="sm" variant="outline" className="text-destructive" data-act="void" title={offTip} onClick={() => show('void', it.id)}>Void</Button></div> : null}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm"><thead><tr className="text-left text-xs text-muted-foreground"><th scope="col" className="py-1">Rate</th><th scope="col" className="py-1">From</th><th scope="col" className="py-1">State</th><th scope="col" className="py-1">Note</th><th scope="col" /></tr></thead><tbody>
                  {g.items.map((it) => (
                    <tr key={it.id} data-rate={it.id} className="border-t">
                      <td className="py-2">{ppieceRatePaisaText(it.ratePaisa, it.unit)}</td><td className="py-2">{fmtDate(it.effectiveFrom)}</td>
                      <td className="py-2"><Pill tone={(STATE[it.state] || ['', 'gray'])[1]}>{(STATE[it.state] || [it.state])[0]}</Pill>{it.tie ? <span className="text-muted-foreground"> same day as another</span> : null}</td>
                      <td className="py-2">{it.voidReason ? 'Void: ' + it.voidReason : it.note}</td>
                      <td className="py-2 text-right">{rs.isOwner && it.status === 'active' ? <Button size="sm" variant="outline" className="text-destructive" data-act="void" title={offTip} onClick={() => show('void', it.id)}>Void</Button> : null}</td>
                    </tr>
                  ))}
                </tbody></table></div>
              )}
            </Card>
          ))}
          {!rs.view.groups.length ? <Card><Empty title="No rates yet">{rs.isOwner ? 'Press Add rate to set the first one.' : 'An owner adds the first rate.'}</Empty></Card> : null}
        </>
      )}

      {dlg === 'add' ? (
        <Dialog title="Add rate" onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button data-testid="rate-go" disabled={rs.busy} title={offTip} onClick={() => void go()}>Add rate</Button></>}>
          <div className="grid gap-3 sm:grid-cols-2" data-testid="rate-form">
            <Field id="pr-a" label="Article code (blank = all articles)"><Input id="pr-a" maxLength={20} value={f.articleCode} onChange={(e) => setF({ ...f, articleCode: e.target.value })} /></Field>
            <Field id="pr-u" label="Per*"><NativeSelect id="pr-u" className="h-9" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}><option value="piece">Piece</option><option value="dozen">Dozen</option></NativeSelect></Field>
            <Field id="pr-r" label="Rate in rupees*"><Input id="pr-r" inputMode="decimal" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
            <Field id="pr-d" label="Effective from*"><Input id="pr-d" type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field>
            <Field id="pr-n" label="Note" className="sm:col-span-2"><Input id="pr-n" maxLength={200} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
          </div>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
      {dlg === 'void' ? (
        <Dialog title="Void rate" onClose={() => setDlg('')} footer={<><Button variant="outline" data-close onClick={() => setDlg('')}>Cancel</Button><Button variant="destructive" data-testid="rate-go" disabled={rs.busy} title={offTip} onClick={() => void go()}>Void rate</Button></>}>
          <Field id="pr-w" label="Reason*"><Input id="pr-w" maxLength={200} data-testid="void-reason" value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
          <ErrLine tid="dlg-error">{err}</ErrLine>
        </Dialog>
      ) : null}
    </div>
  )
}
