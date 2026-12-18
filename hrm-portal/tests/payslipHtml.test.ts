// payslipHtml: the printable page is escaped, A4, bilingual, grey, self-contained; the Download PDF button prints it through a hidden iframe.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { buildPayslipDoc, PAYSLIP_LABELS, type Bi } from '@/logic/payslipDoc'
import { buildPayslipHtml, esc } from '@/logic/payslipHtml'
import type { SlipRecord } from '@/logic/payslip'
import { devFixtureAdapter } from '@/data/devFixtures'
import { boot } from './helpers'

const slip = (o: Partial<SlipRecord> = {}): SlipRecord => ({
  name: 's1', employee: 'EMP-1', employee_name: 'Ali Raza', designation: 'Operator', department: 'Stitching', month: '2026-11', cycle: 'monthly', status: 'approved', pay_type: 'fixed',
  basic_salary: 50000, overtime_pay: 2000, gross_pay: 52000, absent_days: 1, absent_deduction: 1500, daily_rate: 1500, advance_deduction: 1000, total_deduction: 2500, net_pay: 49500,
  present_days: 25, late_days: 2, late_absent_equivalent: 0, ...o,
})
const html = (o: Partial<SlipRecord> = {}, extra: Record<string, unknown> = {}) => buildPayslipHtml(buildPayslipDoc({ slip: slip(o), now: Date.UTC(2026, 11, 1), ...extra }))

describe('buildPayslipHtml', () => {
  it('escapes hostile names and notes everywhere', () => {
    const h = html({ employee_name: '<script>alert(1)</script>"&\'', department: '<img src=x onerror=alert(1)>', other_deductions: 5, other_note: '<b>x</b>', total_deduction: 2505 })
    expect(h).not.toContain('<script>alert')
    expect(h).not.toContain('<img src=x')
    expect(h).not.toContain('<b>x</b>')
    expect(h).toContain('&lt;script&gt;alert(1)&lt;/script&gt;&quot;&amp;&#39;')
    expect(esc(null)).toBe('')
  })
  it('has the A4 @page rule and no external URLs', () => {
    const h = html()
    expect(h).toContain('@page{size:A4;margin:0}')
    expect(h.replace(/data:image\/png;base64,[A-Za-z0-9+/=]+/g, '')).not.toMatch(/https?:|\/\/|url\(/)
    expect(h).not.toMatch(/<link|<script|@import/)
  })
  it('the logo is an inline data URI image', () => {
    expect(html()).toMatch(/<img class="logoimg" alt="groovy" src="data:image\/png;base64,[A-Za-z0-9+/=]{500,}">/)
  })
  it('DRAFT watermark only when the slip is not approved or paid', () => {
    expect(html({ status: 'draft' })).toContain('data-draft="1"')
    expect(html({ status: 'approved' })).not.toContain('data-draft')
    expect(html({ status: 'paid', paid_on: '2026-12-01', paid_by: 'Hina' })).not.toContain('data-draft')
    expect(html({ status: 'paid', paid_on: '2026-12-01', paid_by: 'Hina' })).toContain('Paid on 2026-12-01')
  })
  it('every Urdu label of the document appears', () => {
    const h = html({}, { balances: { advance: 500, loan: 1000 } })
    const used = ['title', 'employeeName', 'employeeId', 'department', 'designation', 'payGrade', 'payPeriod', 'earnings', 'deductions', 'grossPay', 'totalDed', 'net', 'attendance', 'present', 'late', 'lateToAbsent', 'absent', 'advanceDed', 'balances', 'advanceLeft', 'loanLeft', 'footer', 'generated', 'overtime'] as const
    for (const k of used) expect(h, k).toContain((PAYSLIP_LABELS[k] as Bi).ur)
  })
  it('omits the balances block when none are given, shows it when given', () => {
    expect(html()).not.toContain(PAYSLIP_LABELS.balances.ur)
    expect(html({}, { balances: { loan: 9 } })).toContain(PAYSLIP_LABELS.loanLeft.ur)
  })
  it('uses the Urdu and Latin font stacks and grey only', () => {
    const h = html()
    expect(h).toContain('"Jameel Noori Nastaleeq","Noto Nastaliq Urdu","Urdu Typesetting","Noto Naskh Arabic","Segoe UI",Tahoma')
    expect(h).toContain('Aptos,Calibri,"Segoe UI",Arial,sans-serif')
    for (const c of h.match(/#[0-9a-fA-F]{3,6}\b/g) || []) { const x = c.slice(1); const f = x.length === 3 ? x.replace(/./g, '$&$&') : x; expect(f.slice(0, 2) === f.slice(2, 4) && f.slice(2, 4) === f.slice(4, 6), c).toBe(true) }
    expect(h).not.toContain('—')
  })
})

describe('Download PDF button', () => {
  afterEach(() => { vi.restoreAllMocks(); document.querySelectorAll('iframe').forEach((f) => f.remove()) })
  it('is enabled on the worker slip and prints the page through a hidden iframe titled with the file name', async () => {
    const printed: Array<{ title: string; text: string }> = []
    const orig = document.body.appendChild.bind(document.body)
    vi.spyOn(document.body, 'appendChild').mockImplementation(((n: Node) => {
      const r = orig(n)
      if (n instanceof HTMLIFrameElement && n.contentWindow) n.contentWindow.print = () => { printed.push({ title: n.contentDocument!.title, text: n.contentDocument!.body.textContent || '' }) }
      return r
    }) as typeof document.body.appendChild)
    await boot({ role: 'worker', path: '/payslips', adapter: devFixtureAdapter() })
    document.querySelector<HTMLElement>('[data-slip=ps1]')!.click()
    await flushPromises()
    const b = document.querySelector<HTMLButtonElement>('[data-testid=slip-pdf]')!
    expect(b.disabled).toBe(false)
    b.click()
    await flushPromises(); await flushPromises()
    expect(printed).toHaveLength(1)
    expect(printed[0].title).toMatch(/^Payslip-.+/)
    expect(printed[0].text).toContain(PAYSLIP_LABELS.net.ur)
  })
})
