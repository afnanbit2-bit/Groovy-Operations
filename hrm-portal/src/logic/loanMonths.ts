// The months slider on New Loan: pure figures for the track. The plan itself (installment, limits, problems) always comes from ppolLoanPlan; nothing here changes it.
export const LM_TRACK_MAX = 12

export interface LoanMonthsView {
  /** Months shown (the typed one, else what the plan uses when blank), kept on the track 1..12. */
  value: number
  /** Allowed range on the track; allowed is false when no month fits (lo > hi). */
  lo: number
  hi: number
  allowed: boolean
  /** The fewest months the limits allow, or null when it cannot be worked out. */
  fewest: number | null
  /** The shown month is outside the allowed range. */
  blocked: boolean
  /** True while months is blank (the fewest is in force). */
  untouched: boolean
  /** Track fill, in percent of the track between the first and last month. */
  pct: { blockedLow: number; ok: number; blockedHigh: number }
}

/** `typed` = the stored months text ('' = untouched). `plan` = the ppolLoanPlan result for the current form. */
export function loanMonthsView(typed: string, plan: { months: number | null; minMonths: number | null; suggestedMonths: number | null; limits?: { ok?: boolean; maxMonths?: number } } | null | undefined): LoanMonthsView {
  const max = LM_TRACK_MAX
  const limOk = !!plan?.limits?.ok
  const maxM = limOk ? Math.min(max, Math.max(0, Math.floor(plan?.limits?.maxMonths || 0))) : 0
  const min = plan?.minMonths ?? null
  const lo = Math.max(1, min ?? 1)
  const hi = maxM
  const allowed = limOk && lo <= hi
  const untouched = typed.trim() === ''
  const n = Number(typed)
  const raw = untouched ? plan?.months ?? (allowed ? lo : 1) : Number.isFinite(n) ? n : 1
  const value = Math.min(max, Math.max(1, Math.round(raw)))
  const step = 100 / (max - 1)
  const pct = allowed
    ? { blockedLow: (lo - 1) * step, ok: (hi - lo) * step, blockedHigh: (max - hi) * step }
    : { blockedLow: 100, ok: 0, blockedHigh: 0 }
  return { value, lo, hi, allowed, fewest: plan?.suggestedMonths ?? null, blocked: !allowed || value < lo || value > hi, untouched, pct }
}

/** "6 months, PKR 3,334 a month"; the installment part is left out when it cannot be worked out. */
export function loanMonthsText(months: number, installment: number | null, fmt: (n: number) => string): string {
  const m = months + (months === 1 ? ' month' : ' months')
  return installment == null ? m : m + ', ' + fmt(installment) + ' a month'
}
