// Prints one payslip to PDF with the browser's print engine (no PDF library; jsPDF cannot shape Urdu). A hidden same-origin iframe holds the
// page from logic/payslipHtml.ts; its document.title is the suggested file name, then print() opens the system dialog (choose "Save as PDF").
import { buildPayslipDoc, type PayslipEmployee } from '@/logic/payslipDoc'
import { buildPayslipHtml } from '@/logic/payslipHtml'
import type { SlipRecord } from '@/logic/payslip'

/** advance / loan left after this slip, only when the stored slip carries them */
export function slipBalances(s: SlipRecord): { advance?: number; loan?: number } | undefined {
  const a = s.deduction_detail?.advance?.balanceAfter, l = s.deduction_detail?.loan?.balanceAfter
  const out: { advance?: number; loan?: number } = {}
  if (typeof a === 'number' && isFinite(a)) out.advance = a
  if (typeof l === 'number' && isFinite(l)) out.loan = l
  return out.advance !== undefined || out.loan !== undefined ? out : undefined
}

/** Writes `html` into a hidden iframe, titles it `title` and calls print(). Resolves once print() was called; the frame is removed afterwards. */
export async function printHtmlInFrame(html: string, title: string): Promise<void> {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.setAttribute('data-testid', 'payslip-print-frame')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(frame)
  const win = frame.contentWindow
  const d = frame.contentDocument
  if (!win || !d) { frame.remove(); throw new Error('print frame unavailable') }
  d.open(); d.write(html); d.close()
  d.title = title
  try { await (d as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready } catch { /* fonts API missing or failed: print anyway */ }
  const cleanup = () => { setTimeout(() => frame.remove(), 500) }
  win.addEventListener('afterprint', cleanup)
  win.focus()
  win.print()
  setTimeout(cleanup, 60000)
}

/** Builds the payslip page for a slip the caller is already allowed to see, and prints it. */
export function printPayslip(slip: SlipRecord, employee?: PayslipEmployee): Promise<void> {
  const doc = buildPayslipDoc({ slip, employee, balances: slipBalances(slip) })
  return printHtmlInFrame(buildPayslipHtml(doc), doc.filename.replace(/\.pdf$/i, ''))
}
