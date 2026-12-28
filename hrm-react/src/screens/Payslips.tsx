// Payslip History (views/Payslips.vue): the signed-in person's OWN payslips (every role), one query by employeeId in the portal store. Tap a row for the slip: earnings, time, deductions, net, as stored.
// Display only. "Download PDF" prints the bilingual payslip page through the browser (the portal's components/printPayslip.ts, imported as is): the slip is one the person already loaded, so no read is widened.
import { useEffect, useState } from 'react'
import { printPayslip } from '@hrm/components/printPayslip'
import { whenText } from '@hrm/logic/dates'
import { pkr, slipPeriod, slipStatus, slipView, type SlipRecord } from '@hrm/logic/payslip'
import { usePayslipsStore } from '@hrm/stores/payslips'
import { Button } from '@kit/components/ui/button'
import { Banner } from '~/ui/Banner'
import { Dialog } from '~/ui/Dialog'
import { Empty, NeedsRules } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { Pill } from '~/ui/Pill'
import { useIsPhone, useLive } from '~/ui/hooks'
import { KV } from './money/parts'

// Studio colours through the portal's own theme names: slipStatus gives amber for Draft, green for Paid, and (as in Vue) blue for Approved: shown green here.
const tone = (t: string) => (t === 'blue' ? 'green' : t)

export function Payslips() {
  const ps = useLive(usePayslipsStore, (s) => [s.rows, s.status])
  const phone = useIsPhone()
  const [open, setOpen] = useState<SlipRecord | null>(null)
  const [pdfErr, setPdfErr] = useState('')
  useEffect(() => { void ps.load() }, [ps])
  const v = open ? slipView(open) : null
  async function downloadPdf() {
    if (!open) return
    setPdfErr('')
    try { await printPayslip(open) } catch { setPdfErr('The PDF could not be opened. Allow pop-ups and printing for this site, then try again.') }
  }
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-4" data-testid="payslips">
      {ps.status === 'loading' || ps.status === 'idle' ? <Loading label="Loading your payslips" />
        : ps.status === 'unlinked' ? <NeedsRules title="No payslips linked to this login" text="Your login is not linked to an employee record yet, so there is nothing to look up. Ask HR." />
        : ps.status === 'denied' ? <NeedsRules title="Payslips could not be read" text="The server refused the request. Sign out and in again, then ask HR if it stays this way." />
        : ps.status === 'error' ? <Banner tone="red"><span>Could not load your payslips. Check your connection and try again.</span></Banner>
        : !ps.rows.length ? <div data-testid="no-payslips"><Empty title="No payslips yet">Your payslips show here once payroll has run.</Empty></div>
        : phone ? (
          <div className="flex flex-col gap-2">
            {ps.rows.map((r) => (
              <button key={r.name} type="button" data-slip={r.name} className="flex flex-col gap-1.5 rounded-xl border bg-card p-3 text-left text-sm" onClick={() => setOpen(r)}>
                <span className="flex items-center justify-between gap-2"><b>{slipPeriod(r)}</b><Pill tone={tone(slipStatus(r.status).theme)}>{slipStatus(r.status).label}</Pill></span>
                <span className="text-xs text-muted-foreground">Pay day {r.pay_day ? whenText(r.pay_day) : '-'}</span>
                <span className="grid grid-cols-3 gap-2"><KV k="Gross"><span>{pkr(r.gross_pay || 0)}</span></KV><KV k="Deductions"><span>{pkr(r.total_deduction || 0)}</span></KV><KV k="Net"><b>{pkr(r.net_pay || 0)}</b></KV></span>
              </button>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border"><table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th scope="col" className="p-2">Period</th><th scope="col" className="p-2">Pay day</th><th scope="col" className="p-2">Status</th><th scope="col" className="p-2 text-right">Gross</th><th scope="col" className="p-2 text-right">Deductions</th><th scope="col" className="p-2 text-right">Net</th></tr></thead>
            <tbody>
              {ps.rows.map((r) => (
                <tr key={r.name} tabIndex={0} data-slip={r.name} className="cursor-pointer border-t hover:bg-muted/50" onClick={() => setOpen(r)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setOpen(r) } }}>
                  <td className="p-2"><b>{slipPeriod(r)}</b></td><td className="p-2">{r.pay_day ? whenText(r.pay_day) : '-'}</td>
                  <td className="p-2"><Pill tone={tone(slipStatus(r.status).theme)}>{slipStatus(r.status).label}</Pill></td>
                  <td className="p-2 text-right">{pkr(r.gross_pay || 0)}</td><td className="p-2 text-right">{pkr(r.total_deduction || 0)}</td><td className="p-2 text-right"><b>{pkr(r.net_pay || 0)}</b></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}

      {open && v ? (
        <Dialog title={`Payslip, ${slipPeriod(open)}`} onClose={() => setOpen(null)} footer={<>
          <Button variant="outline" title="Opens the print dialog; choose Save as PDF" data-testid="slip-pdf" onClick={() => void downloadPdf()}>Download PDF</Button>
          {pdfErr ? <span className="min-w-0 flex-1 text-xs text-muted-foreground" role="alert">{pdfErr}</span> : <span className="flex-1" />}
          <Button data-close onClick={() => setOpen(null)}>Close</Button>
        </>}>
          <div data-testid="slip-detail" className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-2"><KV k="Status"><span>{slipStatus(open.status).label}</span></KV><KV k="Pay day"><span>{open.pay_day ? whenText(open.pay_day) : '-'}</span></KV></div>
            <table className="w-full text-sm"><tbody>
              {v.lines.map((l) => <tr key={l.label} className="border-t"><td className="py-1.5">{l.label}{l.sub ? <><br /><small className="text-muted-foreground">{l.sub}</small></> : null}</td><td className="py-1.5 text-right">{l.neg ? '-' : ''}{pkr(l.amount)}</td></tr>)}
              <tr className="border-t"><td className="py-1.5"><b>Gross pay</b></td><td className="py-1.5 text-right"><b>{pkr(v.gross)}</b></td></tr>
              <tr className="border-t"><td className="py-1.5"><b>Total deductions</b></td><td className="py-1.5 text-right"><b>-{pkr(v.deductions)}</b></td></tr>
              <tr className="border-t-2"><td className="py-1.5"><b>Net payable</b></td><td className="py-1.5 text-right"><b>{pkr(v.net)}</b></td></tr>
            </tbody></table>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{v.time.map((t) => <KV key={t.label} k={t.label}><b>{t.value}</b></KV>)}</div>
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
