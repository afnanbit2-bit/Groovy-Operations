// PAYSLIP DOCUMENT MODEL: a renderer-agnostic description of the bilingual payslip PDF, built from ONE stored payslip. Pure: no
// jsPDF, no fonts, no DOM, no Firestore. A thin drawing layer (pending Ammar's approval of a PDF library) walks this object and draws it.
// Nothing is recalculated: every figure is the stored one (like slipView in logic/payslip.ts). ACCESS CONTROL IS NOT HERE: the caller must
// only hand a worker their OWN slip (the payslips rules/store already scope it); this function trusts what it is given.
//
// Section -> legacy renderer (line numbers of the files at the time of writing):
//   header         js/print-engine.js _renderPayslip 2006-2018 (_renderHeader doc type, number, issued date, issued by) + 2020-2024 title block;
//                  js/hrm.js downloadPayslipPDF 4082-4089 (the plain-jsPDF fallback band "PAYSLIP · سلپ")
//   employee       print-engine 2026-2036 (_renderInfoTable: name, id, department, designation [grade], pay grade, pay period)
//   earnings       print-engine 2041-2043 + 2074-2134 (side-by-side table, left half) and 2142-2186 ("Earnings Summary" + Gross Pay);
//                  rows built in js/hrm.js 4037-4040 (Basic Salary always; Overtime only when > 0)
//   deductions     print-engine 2160-2175 (right half); rows built in hrm.js 4041-4054: Absent, Advance, Loan, "Other / Purchasing" (purchasing +
//                  other joined), each ONLY when non-zero; an empty list is the single row "None" 0
//   net            print-engine 2197-2209 (NET PAYABLE band; hrm.js 4107-4112 in the fallback with the Urdu label)
//   attendance     print-engine 2112-2134 (four tiles Present / Late / Late->Abs / Absent); a piece payslip swaps them for a text block (the
//                  _psPieceTimeBlock "Paid by piece - not paid for time"), a slip paid outside the app for the payment-record block
//   balances       NEW (no legacy line): advance and loan left after this slip, only when the caller passes them (stored deductionDetail)
//   paidLine       print-engine 2211-2228 ("Paid on <date> by <name>", only when status paid and paid_on set)
//   footer         print-engine 2230-2240 (computer-generated disclaimer) + hrm.js 4114-4117 (signature line, fallback only, not carried over)
//   filename       hrm.js 4023 `Payslip-<name with spaces -> '-'>-<_payFileKey>.pdf` (js/hrm.js 2247: month for monthly, else `<cycle>-<start>`)
// The legacy engine draws NO draft marker; `draft` here is NEW, so the drawing layer can print a DRAFT / مسودہ watermark on an unapproved slip.
import { simplePriceText, slipCapNote, slipPieceAdj, slipUnpaid, type SlipRecord } from '@/logic/payslip'

export interface Bi { en: string; ur: string }

/* LABELS: the single table of every printed word. The Urdu strings are a first draft by a non-native writer and NEED A NATIVE-SPEAKER
   REVIEW before the first real payslip is printed (same status as the shift notice). Change wording here only; nothing else holds Urdu. */
export const PAYSLIP_LABELS = {
  title: { en: 'Payslip', ur: 'تنخواہ سلپ' },
  draft: { en: 'DRAFT', ur: 'مسودہ' },
  employeeName: { en: 'Employee name', ur: 'ملازم کا نام' },
  employeeId: { en: 'Employee ID', ur: 'ملازم نمبر' },
  department: { en: 'Department', ur: 'شعبہ' },
  designation: { en: 'Designation', ur: 'عہدہ' },
  payGrade: { en: 'Pay grade', ur: 'گریڈ' },
  payPeriod: { en: 'Pay period', ur: 'ادائیگی کی مدت' },
  earnings: { en: 'Earnings', ur: 'آمدنی' },
  deductions: { en: 'Deductions', ur: 'کٹوتیاں' },
  amount: { en: 'Amount (PKR)', ur: 'رقم (روپے)' },
  basic: { en: 'Basic Salary', ur: 'بنیادی تنخواہ' },
  basicPiece: { en: 'Basic Salary (paid by piece)', ur: 'بنیادی تنخواہ (فی پیس ادائیگی)' },
  overtime: { en: 'Overtime', ur: 'اوور ٹائم' },
  pieceEarnings: { en: 'Piece earnings', ur: 'پیس ورک کی آمدنی' },
  absentDed: { en: 'Absent Deduction', ur: 'غیر حاضری کی کٹوتی' },
  unpaidDays: { en: 'Unpaid days', ur: 'بلا تنخواہ دن' },
  pieceAdj: { en: 'Piece adjustment', ur: 'پیس ورک ایڈجسٹمنٹ' },
  advanceDed: { en: 'Advance Deduction', ur: 'ایڈوانس کی کٹوتی' },
  loanDed: { en: 'Loan Deduction', ur: 'قرض کی کٹوتی' },
  otherDed: { en: 'Other / Purchasing', ur: 'دیگر / خریداری' },
  none: { en: 'None', ur: 'کوئی نہیں' },
  grossPay: { en: 'Gross Pay', ur: 'کل تنخواہ' },
  totalDed: { en: 'Total Deductions', ur: 'کل کٹوتیاں' },
  net: { en: 'NET PAYABLE', ur: 'صافی قابل ادائیگی' },
  attendance: { en: 'ATTENDANCE SUMMARY', ur: 'حاضری کا خلاصہ' },
  present: { en: 'Present', ur: 'حاضر' },
  late: { en: 'Late', ur: 'تاخیر' },
  lateToAbsent: { en: 'Late→Abs', ur: 'تاخیر سے غیر حاضری' },
  absent: { en: 'Absent', ur: 'غیر حاضر' },
  pieceTime: { en: 'Paid by piece - not paid for time', ur: 'فی پیس ادائیگی، وقت کی بنیاد پر نہیں' },
  outside: { en: 'Paid outside the app', ur: 'ایپ سے باہر ادا کیا گیا' },
  balances: { en: 'BALANCES AFTER THIS PAYSLIP', ur: 'اس سلپ کے بعد باقی رقم' },
  advanceLeft: { en: 'Advance balance', ur: 'باقی ایڈوانس' },
  loanLeft: { en: 'Loan balance', ur: 'باقی قرض' },
  paidOn: { en: 'Paid on', ur: 'ادائیگی کی تاریخ' },
  paidBy: { en: 'by', ur: 'بذریعہ' },
  payDay: { en: 'Pay day', ur: 'تنخواہ کا دن' },
  footer: { en: 'This is a computer-generated payslip and does not require a signature. For queries, contact management.', ur: 'یہ کمپیوٹر سے تیار کردہ تنخواہ سلپ ہے اور اس پر دستخط ضروری نہیں۔ کسی سوال کے لیے انتظامیہ سے رابطہ کریں۔' },
  generated: { en: 'Generated on', ur: 'تیار کرنے کی تاریخ' },
} satisfies Record<string, Bi>

export interface PayslipEmployee { id?: string; name?: string; department?: string; designation?: string; paygrade?: string }
export interface PayslipDocInput {
  slip: SlipRecord
  employee?: PayslipEmployee
  /** advance / loan left after this slip (stored deductionDetail.advance.balanceAfter / loan.balanceAfter); omit and the section is absent */
  balances?: { advance?: number; loan?: number }
  /** epoch ms for the "generated on" date; defaults to now. Rendered as a Karachi calendar day. */
  now?: number
  issuedBy?: string
}
export interface DocRow { label: Bi; amount: number; text: string; note?: string; placeholder?: boolean }
export interface PayslipDoc {
  filename: string
  draft: boolean
  header: { title: Bi; subtitle: string; period: string; documentNumber: string; issuedDate: string; issuedBy: string; statusLabel: string }
  employee: Array<{ label: Bi; value: string }>
  earnings: { rows: DocRow[]; gross: number; grossText: string }
  deductions: { rows: DocRow[]; total: number; totalText: string }
  /** the deduction cap line, only on a payslip where the cap cut something */
  capNote: Bi | null
  net: { label: Bi; amount: number; text: string }
  attendance: { kind: 'tiles' | 'piece' | 'outside'; tiles: Array<{ label: Bi; value: number }>; message?: Bi; note?: string }
  balances: null | { title: Bi; rows: Array<{ label: Bi; amount: number; text: string }> }
  paidLine: string
  footer: Bi
}

const n = (x: unknown) => (typeof x === 'number' && isFinite(x) ? x : 0)
/** the legacy table figure: _hrmFmtPKR without the prefix (print-engine 2102: toLocaleString('en-PK')) */
export const fmtPlain = (v: unknown) => (Number(v) || 0).toLocaleString('en-PK')
/** js/hrm.js 182 _hrmFmtPKR */
export const fmtPKR = (v: unknown) => 'PKR ' + fmtPlain(v)
/** A calendar day (yyyy-mm-dd) in Karachi time (UTC+5, no DST) of an epoch ms. */
export function karachiDay(ms: number): string {
  const d = new Date((isFinite(ms) ? ms : Date.now()) + 5 * 3600000)
  return d.toISOString().slice(0, 10)
}
/** hrm.js 4023: spaces -> '-', and (new) anything a file system or header dislikes is dropped; Urdu letters are kept. */
export function safeFileName(name: string): string {
  const t = String(name || 'employee').trim().replace(/\s+/g, '-').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/-{2,}/g, '-').replace(/^[-.]+|[-.]+$/g, '')
  return t || 'employee'
}
/** js/hrm.js 2247 _payFileKey on the portal's slip shape. */
export function slipFileKey(s: SlipRecord): string {
  const cycle = String(s.cycle || 'monthly').trim().toLowerCase()
  if (cycle === 'monthly' || !cycle) return s.month || s.name
  return `${cycle}-${s.start_date || s.month || s.name}`
}
const row = (label: Bi, amount: number, note?: string): DocRow => ({ label, amount, text: fmtPlain(amount), ...(note ? { note } : {}) })
/** a row that may be negative: the printed figure carries its minus sign */
const signed = (label: Bi, amount: number, note?: string): DocRow => ({ ...row(label, amount, note), text: (amount < 0 ? '-' : '') + fmtPlain(Math.abs(amount)) })

export function buildPayslipDoc(inp: PayslipDocInput): PayslipDoc {
  const s = inp.slip, e = inp.employee || {}, L = PAYSLIP_LABELS
  const name = e.name || s.employee_name || '-'
  const piece = s.pay_type === 'piece' || s.pay_type === 'piecesimple', outside = !!s.paid_via && /outside|external/i.test(s.paid_via)
  const period = s.period_label || (s.start_date && s.end_date ? `${s.start_date} to ${s.end_date}` : s.month || s.name)
  const status = String(s.status || 'draft')

  const earn: DocRow[] = [row(piece ? L.basicPiece : L.basic, piece ? 0 : n(s.basic_salary))]
  if (n(s.overtime_pay) > 0) earn.push(row(L.overtime, n(s.overtime_pay)))
  if (n(s.piece_pay) > 0) earn.push(row(L.pieceEarnings, n(s.piece_pay)))
  // simple piece pay: EVERY typed line, each with its full name, pieces and price (the rows add up to the gross); a slip stored without lines keeps the single total row
  const simpleLines = Array.isArray(s.piece_simple_lines) ? s.piece_simple_lines.filter((l) => l && typeof l === 'object') : []
  if (simpleLines.length) {
    simpleLines.forEach((l, i) => {
      const name = String(l.variant || '').trim() || `Variant ${i + 1}`
      const txt = `${name} · ${n(l.qty).toLocaleString('en-US')} × ${simplePriceText(l)}`
      earn.push(row({ en: txt, ur: txt }, n(l.amount)))
    })
  } else if (n(s.piece_simple_gross) > 0) earn.push(row(L.pieceEarnings, n(s.piece_simple_gross)))
  if (typeof s.zero_pay_reason === 'string' && s.zero_pay_reason.trim()) earn.push(row({ en: 'Reason for PKR 0', ur: 'صفر ادائیگی کی وجہ' }, 0, s.zero_pay_reason.trim()))

  // Absence and unpaid days are already taken off the gross (js/payroll-core.js:736-740), and totalDeductions never holds them (:850). They are printed as
  // reductions of the EARNINGS, so the earnings rows add up to Gross Pay and the deduction rows add up to Total Deductions. (The legacy print, js/hrm.js 4050-4056,
  // lists absence among the deductions while its total leaves it out, so its rows do not add up; this is the one deliberate difference, and it also adds the unpaid
  // days and the piece adjustment the legacy earnings list omits.)
  const adj = slipPieceAdj(s)
  if (adj) earn.push(signed(L.pieceAdj, adj, (s.piece_adjustment && s.piece_adjustment.reason) || undefined))
  if (n(s.absent_deduction)) {
    const d = n(s.absent_days), r = n(s.daily_rate)
    earn.push(signed({ en: `${L.absentDed.en} (${d} days × ${fmtPKR(r)})`, ur: `${L.absentDed.ur} (${d} دن × ${fmtPKR(r)})` }, -n(s.absent_deduction)))
  }
  const up = slipUnpaid(s)
  if (up.amount > 0) earn.push(signed({ en: `${L.unpaidDays.en} (${up.days})`, ur: `${L.unpaidDays.ur} (${up.days})` }, -up.amount))
  const ded: DocRow[] = []
  if (n(s.advance_deduction)) ded.push(row(L.advanceDed, n(s.advance_deduction)))
  if (n(s.loan_deduction)) ded.push(row(L.loanDed, n(s.loan_deduction)))
  const other = n(s.purchase_deduction) + n(s.other_deductions)
  if (other) ded.push(row(L.otherDed, other, s.other_note || undefined))
  if (!ded.length) ded.push({ ...row(L.none, 0), placeholder: true })

  const gross = n(s.gross_pay) || earn.reduce((a, r) => a + r.amount, 0)
  const total = n(s.total_deduction)
  const tiles = [
    { label: L.present, value: n(s.present_days) }, { label: L.late, value: n(s.late_days) },
    { label: L.lateToAbsent, value: n(s.late_absent_equivalent) }, { label: L.absent, value: n(s.absent_days) },
  ]
  const bal: Array<{ label: Bi; amount: number; text: string }> = []
  if (inp.balances) {
    if (inp.balances.advance !== undefined) bal.push({ label: L.advanceLeft, amount: n(inp.balances.advance), text: fmtPKR(n(inp.balances.advance)) })
    if (inp.balances.loan !== undefined) bal.push({ label: L.loanLeft, amount: n(inp.balances.loan), text: fmtPKR(n(inp.balances.loan)) })
  }
  const paidLine = status === 'paid' && s.paid_on ? `${L.paidOn.en} ${s.paid_on}${s.paid_by && !outside ? ` ${L.paidBy.en} ${s.paid_by}` : ''}` : ''
  return {
    filename: `Payslip-${safeFileName(name)}-${slipFileKey(s)}.pdf`,
    draft: status === 'draft',
    header: {
      title: L.title, subtitle: [e.designation || s.designation, e.department || s.department, period].filter(Boolean).join(' · '), period,
      documentNumber: e.id || s.employee || '', issuedDate: karachiDay(inp.now ?? Date.now()), issuedBy: inp.issuedBy || 'system', statusLabel: status,
    },
    employee: [
      { label: L.employeeName, value: name }, { label: L.employeeId, value: e.id || s.employee || '-' },
      { label: L.department, value: e.department || s.department || '-' }, { label: L.designation, value: e.designation || s.designation || '-' },
      { label: L.payGrade, value: e.paygrade || '-' }, { label: L.payPeriod, value: period },
    ],
    earnings: { rows: earn, gross, grossText: fmtPKR(gross) },
    deductions: { rows: ded, total, totalText: fmtPKR(total) },
    capNote: slipCapNote(s),
    net: { label: L.net, amount: n(s.net_pay), text: fmtPKR(n(s.net_pay)) },
    attendance: outside ? { kind: 'outside', tiles: [], message: L.outside, note: s.paid_on ? `${s.paid_on}${s.paid_by ? ` / ${s.paid_by}` : ''}` : undefined }
      : piece ? { kind: 'piece', tiles: [], message: L.pieceTime } : { kind: 'tiles', tiles },
    balances: bal.length ? { title: L.balances, rows: bal } : null,
    paidLine,
    footer: L.footer,
  }
}
