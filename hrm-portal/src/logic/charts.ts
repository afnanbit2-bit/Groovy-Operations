// In-house SVG chart builders for Reports (no chart library). A faithful port of the approved mock (portal-mock/screens-c.js rpBars, rpLine,
// hdStack, hdDonut, hdCols, hdFlow, hdHeat, rpNice, rpTicks). They return SVG/HTML STRINGS (rendered with v-html); every label that comes from data
// goes through esc(). Tooltips are `data-tip="line|line|line"` read by the report view's pointer handler.
import { pkr } from './payslip'

export const esc = (s: unknown): string =>
  String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const r1 = (v: number) => Math.round(v * 10) / 10
export const rpN = (v: number) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export type FmtKey = 'int' | 'cnt' | 'dec' | 'pct' | 'pkr' | 'h' | 'min'
export const FMT: Record<FmtKey, (v: number) => string> = {
  int: (v) => rpN(v),
  cnt: (v) => (v ? rpN(v) : '-'),
  dec: (v) => String(r1(v)),
  pct: (v) => r1(v) + '%',
  pkr: (v) => pkr(v),
  h: (v) => r1(v) + ' h',
  min: (v) => {
    v = Math.round(v)
    return v >= 60 ? Math.floor(v / 60) + ' h ' + (v % 60) + ' min' : v + ' min'
  },
}
export const COL = ['var(--b-fg)', 'var(--g-fg)', 'var(--a-fg)', 'var(--v-fg)', 'var(--r-fg)']

export function rpNice(mx: number, n: number): number[] {
  if (!(mx > 0)) return [0, 1]
  const raw = mx / n,
    pw = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)),
    fr = raw / pw,
    s = fr <= 1 ? 1 : fr <= 2 ? 2 : fr <= 2.5 ? 2.5 : fr <= 5 ? 5 : 10
  const st = s * pw,
    t: number[] = []
  let v = 0
  while (v < mx - 1e-9) {
    t.push(Math.round(v * 100) / 100)
    v += st
  }
  t.push(Math.round(v * 100) / 100)
  t.unshift(0)
  return t.filter((x, i, a) => a.indexOf(x) === i)
}
function tickFn(fmt: FmtKey, mx: number): (v: number) => string {
  if (fmt === 'pct') return (v) => v + '%'
  if (fmt === 'pkr') return (v) => (v >= 1e6 ? r1(v / 1e6) + 'M' : v >= 1000 ? Math.round(v / 1000) + 'k' : String(v))
  if (fmt === 'h') return (v) => v + ' h'
  if (fmt === 'min') return mx >= 180 ? (v) => r1(v / 60) + ' h' : (v) => v + ' min'
  return (v) => rpN(v)
}
export function rpTicks(fmt: FmtKey, mx: number, n: number): number[] {
  if (fmt === 'min' && mx >= 180) return rpNice(mx / 60, n).map((v) => v * 60)
  return rpNice(mx, n)
}
const tipAttr = (lines: string[]) => ' data-tip="' + esc(lines.join('|')) + '"'
const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '...' : s)
const num = (v: number) => (Math.round(v * 100) / 100).toString()

export interface BarSpec {
  title: string
  fmt: FmtKey
  cats: Array<{ label: string }>
  series: Array<{ name: string; color: string; vals: number[] }>
  stacked: boolean
}
export function rpBars(spec: BarSpec, W: number): string {
  const phone = W < 480,
    lw = phone ? 108 : 150,
    rpad = phone ? 54 : 70,
    top = 6,
    axH = 24,
    ns = spec.series.length,
    st = spec.stacked,
    rh = st ? 30 : ns > 1 ? 38 : 30,
    H = top + spec.cats.length * rh + axH
  let mx = 0
  spec.cats.forEach((_, i) => {
    let t = 0,
      m = 0
    spec.series.forEach((s) => {
      t += s.vals[i]
      m = Math.max(m, s.vals[i])
    })
    mx = Math.max(mx, st ? t : m)
  })
  const ticks = rpTicks(spec.fmt, mx, phone ? 3 : 5),
    ax = ticks[ticks.length - 1] || 1,
    pw = W - lw - rpad,
    tf = tickFn(spec.fmt, ax),
    F = FMT[spec.fmt]
  const X = (v: number) => num(lw + (v / ax) * pw)
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(spec.title)}">`
  ticks.forEach((t) => {
    s += `<line class="gl" x1="${X(t)}" x2="${X(t)}" y1="${top}" y2="${H - axH}"/><text x="${X(t)}" y="${H - 8}" text-anchor="middle">${esc(tf(t))}</text>`
  })
  s += `<line class="axl" x1="${lw}" x2="${lw}" y1="${top}" y2="${H - axH}"/>`
  spec.cats.forEach((c, i) => {
    const y0 = top + i * rh,
      tip = [c.label]
    let tot = 0
    spec.series.forEach((se) => {
      tip.push(se.name + ': ' + F(se.vals[i]))
      tot += se.vals[i]
    })
    if (st) tip.push('Total: ' + F(tot))
    s += `<g class="hr"><rect class="rowhl" x="0" y="${y0}" width="${W}" height="${rh}" rx="6"/><text x="${lw - 8}" y="${y0 + rh / 2 + 4}" text-anchor="end">${esc(trunc(c.label, Math.floor((lw - 10) / 6.1)))}</text>`
    let end = 0
    if (st) {
      let cum = 0
      spec.series.forEach((se) => {
        const v = se.vals[i]
        if (v > 0) s += `<rect x="${X(cum)}" y="${y0 + 7}" width="${Math.max(0, +X(cum + v) - +X(cum) - (cum + v < tot ? 1 : 0))}" height="${rh - 14}" fill="${se.color}"/>`
        cum += v
      })
      end = tot
    } else {
      const cur = spec.series[0].vals[i]
      s += `<rect x="${lw}" y="${y0 + (ns > 1 ? 6 : 8)}" width="${Math.max(cur > 0 ? 2 : 0, +X(cur) - lw)}" height="${ns > 1 ? 13 : rh - 16}" rx="3" fill="${spec.series[0].color}"/>`
      end = cur
      if (ns > 1) {
        const pv = spec.series[1].vals[i]
        s += `<rect x="${lw}" y="${y0 + 21}" width="${Math.max(pv > 0 ? 2 : 0, +X(pv) - lw)}" height="9" rx="2" fill="${spec.series[1].color}" opacity=".55"/>`
      }
    }
    s += `<text class="vl" x="${+X(end) + 6}" y="${y0 + (ns > 1 && !st ? 19 : rh / 2 + 4)}">${esc(F(end))}</text><rect class="hit" x="0" y="${y0}" width="${W}" height="${rh}"${tipAttr(tip)}/></g>`
  })
  return s + '</svg>'
}

export interface LineSpec {
  title: string
  fmt: FmtKey
  labels: string[]
  full: string[]
  pfull: string[]
  series: Array<{ name: string; color: string; vals: Array<number | null> }>
}
export function rpLine(spec: LineSpec, W: number): string {
  const phone = W < 480,
    padL = phone ? 44 : 54,
    padR = 18,
    padT = 16,
    padB = 28,
    H = phone ? 200 : 240,
    n = spec.labels.length,
    F = FMT[spec.fmt]
  let mx = 0
  spec.series.forEach((se) => se.vals.forEach((v) => v != null && (mx = Math.max(mx, v))))
  const ticks = rpTicks(spec.fmt, mx, 4),
    ax = ticks[ticks.length - 1] || 1,
    tf = tickFn(spec.fmt, ax),
    ph = H - padT - padB,
    pw = W - padL - padR
  const X = (i: number) => (n > 1 ? padL + (i * pw) / (n - 1) : padL + pw / 2)
  const Y = (v: number) => padT + (1 - v / ax) * ph
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(spec.title)}">`
  ticks.forEach((t) => {
    s += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${padL - 8}" y="${Y(t) + 4}" text-anchor="end">${esc(tf(t))}</text>`
  })
  const step = Math.max(1, Math.ceil(n / (phone ? 5 : 10)))
  spec.labels.forEach((l, i) => {
    if (i % step === 0) s += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`
  })
  const path = (vals: Array<number | null>) => {
    let d = '',
      on = false
    vals.forEach((v, i) => {
      if (v == null) {
        on = false
        return
      }
      d += (on ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)
      on = true
    })
    return d
  }
  const cur = spec.series[0],
    pv = spec.series[1]
  if (pv) s += `<path d="${path(pv.vals)}" fill="none" stroke="${pv.color}" stroke-width="1.75" stroke-dasharray="5 4" opacity=".8"/>`
  const cd = path(cur.vals)
  s += `<path d="${cd}L${X(n - 1).toFixed(1)} ${Y(0)}L${X(0).toFixed(1)} ${Y(0)}Z" fill="${cur.color}" opacity=".09"/><path d="${cd}" fill="none" stroke="${cur.color}" stroke-width="2" stroke-linejoin="round"/>`
  const cv = (i: number) => cur.vals[i] ?? 0
  let maxI = 0
  for (let i = 0; i < n; i++) if (cv(i) > cv(maxI)) maxI = i
  for (let i = 0; i < n; i++) {
    const showDot = n <= 31,
      lab = n <= 8 || i === maxI || i === n - 1
    if (showDot) s += `<circle cx="${X(i)}" cy="${Y(cv(i))}" r="${n > 16 ? 2.2 : 3.2}" fill="var(--surface)" stroke="${cur.color}" stroke-width="1.6"/>`
    if (lab) s += `<text class="vl" x="${Math.min(W - padR - 4, Math.max(padL + 4, X(i)))}" y="${Y(cv(i)) - 9}" text-anchor="middle">${esc(F(cv(i)))}</text>`
  }
  const bw = n > 1 ? pw / (n - 1) : pw
  for (let i = 0; i < n; i++) {
    const tip = [spec.full[i], cur.name + ': ' + F(cv(i))]
    if (pv && pv.vals[i] != null) tip.push(pv.name + ': ' + F(pv.vals[i] as number) + (spec.pfull[i] ? ' (' + spec.pfull[i] + ')' : ''))
    s += `<g class="hr"><line class="gl2" x1="${X(i)}" x2="${X(i)}" y1="${padT}" y2="${H - padB}"/><circle class="pt" cx="${X(i)}" cy="${Y(cv(i))}" r="5" fill="${cur.color}"/><rect class="hit" x="${X(i) - bw / 2}" y="${padT}" width="${bw}" height="${ph}"${tipAttr(tip)}/></g>`
  }
  return s + '</svg>'
}
export const legendHtml = (items: Array<{ name: string; color: string; dash?: boolean }>) =>
  '<div class="sc-lg">' + items.map((x) => `<span><i style="background:${x.color}${x.dash ? ';opacity:.6' : ''}"></i>${esc(x.name)}</span>`).join('') + '</div>'

// ---------------- headcount dashboard parts ----------------
const SHORT = (v: number) => Math.round(v / 1000) + 'k'
export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function intTicks(mx: number, n: number): number[] {
  const st = Math.max(1, Math.ceil(mx / n)),
    t: number[] = []
  for (let v = 0; ; v += st) {
    t.push(v)
    if (v >= mx) break
  }
  return t
}
export interface StackCat {
  label: string
  vals: number[]
  tot: number
  avg: number
}
export function hdStack(cats: StackCat[], W: number, gcol: string[]): string {
  const phone = W < 480,
    lw = phone ? 104 : 132,
    rp = phone ? 36 : 48,
    top = 6,
    axH = 26,
    rh = 34,
    H = top + cats.length * rh + axH
  let mx = 0
  cats.forEach((c) => (mx = Math.max(mx, c.tot)))
  const ticks = intTicks(mx, phone ? 3 : 5),
    A = ticks[ticks.length - 1] || 1,
    pw = W - lw - rp
  const X = (v: number) => lw + (v / A) * pw
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`
  ticks.forEach((t) => {
    s += `<line class="gl" x1="${X(t)}" x2="${X(t)}" y1="${top}" y2="${H - axH}"/><text x="${X(t)}" y="${H - 9}" text-anchor="middle">${t}</text>`
  })
  s += `<line class="axl" x1="${lw}" x2="${lw}" y1="${top}" y2="${H - axH}"/>`
  cats.forEach((c, i) => {
    const y0 = top + i * rh,
      tip = [c.label]
    let cum = 0
    s += `<g class="hr"><rect class="rowhl" x="0" y="${y0}" width="${W}" height="${rh}" rx="6"/><text x="${lw - 8}" y="${y0 + rh / 2 + 4}" text-anchor="end">${esc(trunc(c.label, Math.floor((lw - 10) / 6.1)))}</text>`
    c.vals.forEach((v, g) => {
      if (v > 0) {
        const x1 = X(cum),
          x2 = X(cum + v)
        tip.push('P' + (g + 1) + ': ' + v + (v === 1 ? ' person' : ' people'))
        s += `<rect x="${x1.toFixed(1)}" y="${y0 + 6}" width="${Math.max(0, x2 - x1 - 1).toFixed(1)}" height="${rh - 12}" fill="${gcol[g]}"/>`
        if (x2 - x1 >= 17) s += `<text class="sg" x="${((x1 + x2) / 2).toFixed(1)}" y="${y0 + rh / 2 + 4}" text-anchor="middle">${v}</text>`
      }
      cum += v
    })
    tip.push('Total: ' + c.tot, 'Average basic: ' + pkr(c.avg))
    s += `<text class="vl" x="${X(c.tot) + 6}" y="${y0 + rh / 2 + 4}">${c.tot}</text><rect class="hit" x="0" y="${y0}" width="${W}" height="${rh}"${tipAttr(tip)}/></g>`
  })
  return s + '</svg>'
}
export function hdDonut(items: Array<{ label: string; v: number; color: string }>, total: number, unit: string): string {
  const R = 70,
    Cc = 2 * Math.PI * R,
    n = items.filter((x) => x.v > 0).length
  let cum = 0,
    s = '<svg viewBox="0 0 200 200" width="200" height="200" style="flex:none"><g transform="rotate(-90 100 100)">'
  s += `<circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--surface2)" stroke-width="28"/>`
  items.forEach((it) => {
    if (!(it.v > 0)) return
    const len = (it.v / total) * Cc,
      gap = n > 1 ? 1.5 : 0
    s += `<circle cx="100" cy="100" r="${R}" fill="none" stroke="${it.color}" stroke-width="28" stroke-dasharray="${Math.max(0, len - gap).toFixed(2)} ${(Cc - Math.max(0, len - gap)).toFixed(2)}" stroke-dashoffset="${(-cum).toFixed(2)}" class="hit" style="fill:none;pointer-events:stroke"${tipAttr([it.label, it.v + (it.v === 1 ? ' person' : ' people'), Math.round((it.v / total) * 100) + '% of ' + total])}/>`
    cum += len
  })
  s += `</g><text class="vl" x="100" y="102" text-anchor="middle" style="font-size:30px;font-weight:700">${total}</text><text x="100" y="122" text-anchor="middle" style="font-size:12px">${esc(unit)}</text></svg>`
  const lg = '<ul class="sc-dnl">' + items.map((it) => `<li${it.v ? '' : ' class="z"'}><i style="background:${it.color}"></i><span>${esc(it.label)}</span><b>${it.v}</b><small>${total ? Math.round((it.v / total) * 100) : 0}%</small></li>`).join('') + '</ul>'
  return '<div class="sc-dn">' + s + lg + '</div>'
}
export function hdCols(items: Array<{ label: string; v: number; n: number }>, W: number, avgLine: number): string {
  const phone = W < 480,
    padL = phone ? 40 : 48,
    padR = 10,
    padT = 20,
    padB = 78,
    H = (phone ? 190 : 210) + padB - 60,
    n = items.length
  let mx = avgLine || 0
  items.forEach((x) => (mx = Math.max(mx, x.v)))
  const ticks = rpNice(mx, 4),
    ax = ticks[ticks.length - 1] || 1,
    ph = H - padT - padB,
    pw = W - padL - padR,
    slot = pw / n,
    bw = Math.min(38, slot * 0.62)
  const Y = (v: number) => padT + (1 - v / ax) * ph
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`
  ticks.forEach((t) => {
    s += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${padL - 6}" y="${Y(t) + 4}" text-anchor="end">${SHORT(t)}</text>`
  })
  items.forEach((x, i) => {
    const cx = padL + slot * i + slot / 2,
      bh = Math.max(2, Y(0) - Y(x.v))
    s += `<g class="hr"><rect x="${(cx - bw / 2).toFixed(1)}" y="${Y(x.v).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="var(--b-fg)"/>`
      + `<text class="vl" x="${cx.toFixed(1)}" y="${(Y(x.v) - 6).toFixed(1)}" text-anchor="middle">${SHORT(x.v)}</text>`
      + `<text x="${(cx + 4).toFixed(1)}" y="${H - padB + 16}" text-anchor="end" transform="rotate(-35 ${(cx + 4).toFixed(1)} ${H - padB + 16})">${esc(x.label)}</text>`
      + `<rect class="hit" x="${(cx - slot / 2).toFixed(1)}" y="${padT}" width="${slot.toFixed(1)}" height="${H - padT}"${tipAttr([x.label, 'Average basic: ' + pkr(x.v), x.n + (x.n === 1 ? ' person' : ' people')])}/></g>`
  })
  s += `<line class="axl" x1="${padL}" x2="${W - padR}" y1="${Y(0)}" y2="${Y(0)}"/>`
  if (avgLine) s += `<line x1="${padL}" x2="${W - padR}" y1="${Y(avgLine).toFixed(1)}" y2="${Y(avgLine).toFixed(1)}" stroke="var(--a-fg)" stroke-width="1.5" stroke-dasharray="5 4"/>`
  return s + '</svg>'
}
/** Joiners by month for the last 12 months (leavers are not stored on the employee record: a series of zeros is NOT drawn as "no one left"). */
export function hdFlow(j: number[], monLabels: string[], W: number): string {
  const phone = W < 480,
    padL = phone ? 26 : 32,
    padR = 6,
    padT = 18,
    padB = 26,
    H = phone ? 200 : 220,
    pw = W - padL - padR,
    ph = H - padT - padB,
    slot = pw / 12,
    bw = Math.min(15, slot * 0.5)
  const mx = Math.max(1, ...j),
    ticks = intTicks(mx, 4),
    ax = ticks[ticks.length - 1] || 1
  const Y = (v: number) => padT + (1 - v / ax) * ph
  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`
  ticks.forEach((t) => {
    s += `<line class="gl" x1="${padL}" x2="${W - padR}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${padL - 6}" y="${Y(t) + 4}" text-anchor="end">${t}</text>`
  })
  for (let i = 0; i < 12; i++) {
    const cx = padL + slot * i + slot / 2,
      hj = Y(0) - Y(j[i])
    s += '<g class="hr">'
    if (j[i]) s += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${Y(j[i]).toFixed(1)}" width="${bw.toFixed(1)}" height="${hj.toFixed(1)}" rx="2" fill="var(--g-fg)"/><text class="vl" style="font-size:10px" x="${cx.toFixed(1)}" y="${(Y(j[i]) - 4).toFixed(1)}" text-anchor="middle">${j[i]}</text>`
    s += `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" style="font-size:${phone ? 9.5 : 11}px">${esc(monLabels[i])}</text>`
    s += `<rect class="hit" x="${(cx - slot / 2).toFixed(1)}" y="${padT}" width="${slot.toFixed(1)}" height="${(H - padT).toFixed(1)}"${tipAttr([monLabels[i], 'Joiners: ' + j[i]])}/></g>`
  }
  s += `<line class="axl" x1="${padL}" x2="${W - padR}" y1="${Y(0)}" y2="${Y(0)}"/>`
  return s + '</svg>'
}
export function hdHeat(depts: string[], grid: Record<string, number[]>, gtot: number[], total: number): string {
  let mx = 1
  depts.forEach((d) => grid[d].forEach((v) => (mx = Math.max(mx, v))))
  let h = '<table class="sc-hm"><thead><tr><th scope="col">Department</th>' + [1, 2, 3, 4, 5].map((g) => `<th scope="col" class="n">P${g}</th>`).join('') + '<th scope="col" class="n">All</th></tr></thead><tbody>'
  depts.forEach((d) => {
    const sum = grid[d].reduce((a, b) => a + b, 0)
    h += `<tr><th scope="row">${esc(d)}</th>` + grid[d].map((v, g) => {
      const a = v ? Math.round(12 + (v / mx) * 34) : 0
      return `<td class="n${v ? '' : ' z'}" style="${v ? 'background:color-mix(in srgb,var(--b-fg) ' + a + '%,transparent)' : ''}" data-tip="${esc(d + '|P' + (g + 1) + ': ' + v + (v === 1 ? ' person' : ' people'))}">${v || '-'}</td>`
    }).join('') + `<td class="n t">${sum}</td></tr>`
  })
  h += '</tbody><tfoot><tr><th scope="row">All departments</th>' + gtot.map((v) => `<td class="n t">${v}</td>`).join('') + `<td class="n t">${total}</td></tr></tfoot></table>`
  return h
}

// ---------------- report tile visuals ----------------
/** rpMiniBars: the little bars on a hub tile. */
export function miniBars(v: number[]): string {
  const mx = Math.max(1, ...v),
    n = Math.max(1, v.length),
    W = 120,
    H = 34,
    bw = W / n
  let s = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">`
  v.forEach((x, i) => {
    const h = Math.max(2, (x / mx) * (H - 4))
    s += `<rect x="${(i * bw + 1.5).toFixed(1)}" y="${(H - h).toFixed(1)}" width="${Math.max(1, bw - 3).toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="var(--b-fg)" opacity=".75"/>`
  })
  return s + '</svg>'
}
