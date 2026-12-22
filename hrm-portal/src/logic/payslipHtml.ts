// PAYSLIP PRINT PAGE: PayslipDoc -> one self-contained, escaped HTML string, styled for A4 (@page size A4, margin 0) and printed to PDF by
// the browser's own print engine (see components/printPayslip.ts). No PDF library: jsPDF cannot shape Urdu (Arabic script), a browser can.
// Pure: no DOM, no network. Every value that came from data goes through esc(). Matches the approved mock (grey palette only, English
// plus Urdu on each line, logotype image, DRAFT watermark on an unapproved slip). No external URLs: the logo is a data URI, fonts are
// local-font stacks.
import { PAYSLIP_LABELS, type Bi, type PayslipDoc } from '@/logic/payslipDoc'
import { PAYSLIP_LOGO_DATA_URI } from '@/logic/payslipLogo'

export const PAYSLIP_URDU_FONTS = '"Jameel Noori Nastaleeq","Noto Nastaliq Urdu","Urdu Typesetting","Noto Naskh Arabic","Segoe UI",Tahoma,serif'
export const PAYSLIP_LATIN_FONTS = 'Aptos,Calibri,"Segoe UI",Arial,sans-serif'

export function esc(v: unknown): string {
  return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
const ur = (t: string) => `<span class="ur">${esc(t)}</span>`
const bi = (b: Bi) => `${esc(b.en)} ${ur(b.ur)}`
const lb = (b: Bi) => `<span class="lb">${esc(b.en)}${ur(b.ur)}</span>`

const CSS = `@page{size:A4;margin:0}
*{box-sizing:border-box;letter-spacing:0}
html,body{margin:0;padding:0;background:#fff}
body{font-family:${PAYSLIP_LATIN_FONTS};font-size:12.5px;color:#2b2b2b;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.ur{font-family:${PAYSLIP_URDU_FONTS};direction:rtl;unicode-bidi:isolate;color:#6a6a6a;font-size:12px}
.pg{position:relative;width:210mm;height:296mm;padding:28px 30px;background:#fff;overflow:hidden;page-break-after:avoid}
.hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #4a4a4a;padding-bottom:10px}
.logoimg{height:38px;width:auto;display:block}
h3{margin:0;font-size:17px;text-align:right;line-height:1.3}
h3 .ur{font-size:16px;color:#444}
.sub{margin-top:6px;color:#6a6a6a;font-size:11.5px}
.box{display:grid;grid-template-columns:1fr 1fr;border:1px solid #cfcfcf;margin-top:14px}
.box>div{display:flex;justify-content:space-between;gap:8px;padding:6px 10px;border-bottom:1px solid #e2e2e2;align-items:baseline}
.box>div:nth-child(odd){border-right:1px solid #e2e2e2}
.box b{font-weight:600;text-align:right}
.lb{display:flex;flex-direction:column;line-height:1.35;align-items:flex-start}
table{width:100%;border-collapse:collapse;margin-top:14px}
th{background:#ececec;color:#3a3a3a;font-size:12px;padding:6px 10px;border-bottom:1px solid #cfcfcf;text-align:left;font-weight:600}
td{padding:5px 10px;border-bottom:1px solid #e6e6e6;font-size:12.5px;vertical-align:top}
td.num,th.num{text-align:right;white-space:nowrap}
td.u,th.u{text-align:right;width:34%}
td small{display:block;color:#6a6a6a;font-size:11px}
tr.ph td{color:#8a8a8a}
.netb{margin-top:14px;background:#3a3a3a;color:#fff;display:flex;justify-content:space-between;align-items:center;padding:12px 14px}
.netb .ur{color:#ddd;font-size:13px}.netb b{font-size:21px}
.sec{margin-top:16px;font-weight:600;font-size:12px;color:#4a4a4a;display:flex;justify-content:space-between;text-transform:uppercase}
.att{display:grid;grid-template-columns:repeat(4,1fr);border:1px solid #cfcfcf;margin-top:6px}
.att>div{padding:8px 6px;text-align:center;border-right:1px solid #e2e2e2}.att>div:last-child{border:0}
.att b{display:block;font-size:16px}.att .ur{display:block;font-size:11px}
.msg{border:1px solid #cfcfcf;margin-top:6px;padding:10px 12px;display:flex;justify-content:space-between;gap:10px}
.capn{margin-top:6px;font-size:11.5px;color:#4a4a4a;display:flex;justify-content:space-between;gap:10px}
.paid{margin-top:12px;font-size:12px;color:#4a4a4a}
.ft{position:absolute;left:30px;right:30px;bottom:24px;font-size:11px;color:#6a6a6a;border-top:1px solid #cfcfcf;padding-top:8px}
.ft .fu{display:block;margin-top:2px;font-size:11px}
.ft .gen{margin-top:6px}
.wm{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;pointer-events:none}
.wm span{font-size:150px;font-weight:700;color:rgba(0,0,0,.08);transform:rotate(-32deg);letter-spacing:6px}
.wm .ur{display:none}`

function rows(rs: PayslipDoc['earnings']['rows']): string {
  return rs.map((r) => `<tr${r.placeholder ? ' class="ph"' : ''}><td>${esc(r.label.en)}${r.note ? `<small>${esc(r.note)}</small>` : ''}</td><td class="num">${esc(r.text)}</td><td class="u">${ur(r.label.ur)}</td></tr>`).join('')
}

export function buildPayslipHtml(doc: PayslipDoc): string {
  const L = PAYSLIP_LABELS
  const emp = doc.employee.map((e) => `<div>${lb(e.label)}<b>${esc(e.value)}</b></div>`).join('')
  const att = doc.attendance.kind === 'tiles'
    ? `<div class="att">${doc.attendance.tiles.map((t) => `<div><b>${esc(t.value)}</b>${esc(t.label.en)}${ur(t.label.ur)}</div>`).join('')}</div>`
    : `<div class="msg"><span>${esc(doc.attendance.message?.en)}${doc.attendance.note ? `<br><small>${esc(doc.attendance.note)}</small>` : ''}</span>${ur(doc.attendance.message?.ur || '')}</div>`
  const bal = doc.balances
    ? `<div class="sec"><span>${esc(doc.balances.title.en)}</span>${ur(doc.balances.title.ur)}</div><table style="margin-top:6px"><tbody>${doc.balances.rows.map((r) => `<tr><td>${esc(r.label.en)}</td><td class="num">${esc(r.text)}</td><td class="u">${ur(r.label.ur)}</td></tr>`).join('')}</tbody></table>`
    : ''
  const wm = doc.draft ? `<div class="wm" data-draft="1"><span>${esc(L.draft.en)}</span></div>` : ''
  const sub = esc(doc.header.subtitle)
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(doc.filename.replace(/\.pdf$/i, ''))}</title><style>${CSS}</style></head><body>` +
    `<div class="pg">${wm}` +
    `<div class="hd"><img class="logoimg" alt="groovy" src="${PAYSLIP_LOGO_DATA_URI}"><h3>${esc(doc.header.title.en)} ${ur(doc.header.title.ur)}</h3></div>` +
    (sub ? `<div class="sub">${sub}</div>` : '') +
    `<div class="box">${emp}</div>` +
    `<table><thead><tr><th>${esc(L.earnings.en)}</th><th class="num">${esc(L.amount.en)}</th><th class="u">${ur(L.earnings.ur)}</th></tr></thead><tbody>${rows(doc.earnings.rows)}` +
    `<tr><td><b>${esc(L.grossPay.en)}</b></td><td class="num"><b>${esc(doc.earnings.grossText)}</b></td><td class="u">${ur(L.grossPay.ur)}</td></tr></tbody></table>` +
    `<table><thead><tr><th>${esc(L.deductions.en)}</th><th class="num">${esc(L.amount.en)}</th><th class="u">${ur(L.deductions.ur)}</th></tr></thead><tbody>${rows(doc.deductions.rows)}` +
    `<tr><td><b>${esc(L.totalDed.en)}</b></td><td class="num"><b>${esc(doc.deductions.totalText)}</b></td><td class="u">${ur(L.totalDed.ur)}</td></tr></tbody></table>` +
    (doc.capNote ? `<div class="capn" data-cap="1"><span>${esc(doc.capNote.en)}</span>${ur(doc.capNote.ur)}</div>` : '') +
    `<div class="netb"><div>${bi(doc.net.label)}</div><b>${esc(doc.net.text)}</b></div>` +
    `<div class="sec"><span>${esc(L.attendance.en)}</span>${ur(L.attendance.ur)}</div>${att}` +
    bal +
    (doc.paidLine ? `<div class="paid">${esc(doc.paidLine)}</div>` : '') +
    `<div class="ft"><div>${esc(doc.footer.en)}</div><span class="ur fu">${esc(doc.footer.ur)}</span><div class="gen">${esc(L.generated.en)} ${esc(doc.header.issuedDate)} ${ur(L.generated.ur)}${doc.draft ? ` &middot; <b>${esc(L.draft.en)}</b> ${ur(L.draft.ur)}` : ''}</div></div>` +
    `</div></body></html>`
}
