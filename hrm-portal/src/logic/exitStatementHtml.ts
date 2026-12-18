// EXIT SETTLEMENT STATEMENT PAGE: the saved settlement figures -> one self-contained, escaped A4 HTML string, printed by the browser's own print engine
// (components/printPayslip.ts printHtmlInFrame). Same grey bilingual style as logic/payslipHtml.ts. The lines are exactly hexitSettlementLines(figures); nothing is
// recomputed here. DRAFT watermark until the settlement is approved. Pure: no DOM, no network. Every value goes through esc().
import { hexitSettlementLines } from '@/logic/exits'
import { PAYSLIP_LATIN_FONTS, PAYSLIP_URDU_FONTS, esc } from '@/logic/payslipHtml'
import { PAYSLIP_LOGO_DATA_URI } from '@/logic/payslipLogo'
import { pkr } from '@/logic/payslip'

export interface ExitStatementInput {
  employeeName: string
  employeeId?: string
  typeLabel: string
  lastWorkingDay: string
  /** the settlement figures (hexitSettle().figures) */
  figures: Record<string, any>
  /** 'approved' prints as final; anything else prints DRAFT */
  state: string
  preparedByName?: string
  approvedByName?: string
  issuedDate?: string
}

const ur = (t: string) => `<span class="ur">${esc(t)}</span>`
const CSS = `@page{size:A4;margin:0}
*{box-sizing:border-box;letter-spacing:0}
html,body{margin:0;padding:0;background:#fff}
body{font-family:${PAYSLIP_LATIN_FONTS};font-size:12.5px;color:#2b2b2b;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.ur{font-family:${PAYSLIP_URDU_FONTS};direction:rtl;unicode-bidi:isolate;color:#6a6a6a;font-size:12px}
.pg{position:relative;width:210mm;height:296mm;padding:28px 30px;background:#fff;overflow:hidden}
.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #4a4a4a;padding-bottom:10px}
.logoimg{height:38px;width:auto;display:block}
h3{margin:0;font-size:17px;text-align:right;line-height:1.3}
.box{display:grid;grid-template-columns:1fr 1fr;border:1px solid #cfcfcf;margin-top:14px}
.box>div{display:flex;justify-content:space-between;gap:8px;padding:6px 10px;border-bottom:1px solid #e2e2e2}
.box b{font-weight:600;text-align:right}
table{width:100%;border-collapse:collapse;margin-top:14px}
th{background:#ececec;color:#3a3a3a;font-size:12px;padding:6px 10px;border-bottom:1px solid #cfcfcf;text-align:left;font-weight:600}
td{padding:5px 10px;border-bottom:1px solid #e6e6e6;vertical-align:top}
td.num,th.num{text-align:right;white-space:nowrap}
td small{display:block;color:#6a6a6a;font-size:11px}
tr.sub td{font-weight:600;background:#f6f6f6}
tr.total td{font-weight:700;background:#3a3a3a;color:#fff;font-size:14px}
.note{margin-top:12px;font-size:11.5px;color:#4a4a4a}
.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:24px;margin-top:46px}
.sig div{border-top:1px solid #4a4a4a;padding-top:6px;font-size:11.5px;color:#4a4a4a}
.ft{position:absolute;left:30px;right:30px;bottom:24px;font-size:11px;color:#6a6a6a;border-top:1px solid #cfcfcf;padding-top:8px}
.wm{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;pointer-events:none}
.wm span{font-size:150px;font-weight:700;color:rgba(0,0,0,.08);transform:rotate(-32deg);letter-spacing:6px}`

const money = (n: number) => (n < 0 ? '- ' + pkr(-n) : pkr(n))

export function buildExitStatementHtml(i: ExitStatementInput): string {
  const f = i.figures || {}
  const draft = i.state !== 'approved'
  const lines = hexitSettlementLines(f)
  const body = lines.map((l: { label: string; detail: string; amount: number; kind: string }) => {
    const cls = l.kind === 'total' ? 'total' : l.kind === 'sub' ? 'sub' : ''
    return `<tr${cls ? ` class="${cls}"` : ''}><td>${esc(l.label)}${l.detail ? `<small>${esc(l.detail)}</small>` : ''}</td><td class="num">${esc(money(Number(l.amount) || 0))}</td></tr>`
  }).join('')
  const out = Number(f.advance?.outstanding || 0) + Number(f.loan?.outstanding || 0)
  const title = `Final settlement ${i.employeeName}`.trim()
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>` +
    `<div class="pg">${draft ? '<div class="wm" data-draft="1"><span>DRAFT</span></div>' : ''}` +
    `<div class="hd"><img class="logoimg" alt="groovy" src="${PAYSLIP_LOGO_DATA_URI}"><h3>Final settlement statement ${ur('حتمی تصفیہ کا گوشوارہ')}</h3></div>` +
    `<div class="box"><div><span>Employee</span><b>${esc(i.employeeName)}</b></div><div><span>Employee ID</span><b>${esc(i.employeeId || '-')}</b></div>` +
    `<div><span>Exit type</span><b>${esc(i.typeLabel)}</b></div><div><span>Last working day</span><b>${esc(i.lastWorkingDay)}</b></div>` +
    `<div><span>Pays from</span><b>${esc(f.payFrom || '-')}</b></div><div><span>Status</span><b>${draft ? 'DRAFT, not approved' : 'Approved'}</b></div></div>` +
    `<table><thead><tr><th>Item ${ur('تفصیل')}</th><th class="num">Amount ${ur('رقم')}</th></tr></thead><tbody>${body}</tbody></table>` +
    (out > 0 ? `<div class="note">Outstanding, not recoverable from this settlement: ${esc(pkr(out))}. It is written off, not carried.</div>` : '') +
    `<div class="note">Prepared by ${esc(i.preparedByName || '-')}${i.approvedByName ? `. Approved by ${esc(i.approvedByName)}` : ''}.</div>` +
    `<div class="sig"><div>Employee signature ${ur('ملازم کے دستخط')}</div><div>Prepared by</div><div>Approved by</div></div>` +
    `<div class="ft">${draft ? '<b>DRAFT</b> ' : ''}Generated ${esc(i.issuedDate || '')}. Figures follow the policy tables only.</div>` +
    `</div></body></html>`
}
