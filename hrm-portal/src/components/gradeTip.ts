// The grade tooltip, a singleton on <body>, behaviour from the mock (portal-mock/kit.js). It shows ONLY on focal badges (profile hero,
// profile menu chip, public profile header: the badge carries data-focal="1"). Heading: "You are a P{n} level GRVYIAN." for yourself,
// "A P{n} level GRVYIAN." for someone else, then the grade's one-line strength typed out (instant with reduced motion).
import { gradeNumber, gradeHeading, GRADE_TIPS } from '@/logic/grade'

export function installGradeTip(doc: Document = document): () => void {
  const tip = doc.createElement('div')
  tip.id = 'gbtip'
  tip.setAttribute('role', 'tooltip')
  const b = doc.createElement('b')
  const sp = doc.createElement('span')
  tip.append(b, sp)
  doc.body.appendChild(tip)
  const reduce = !!doc.defaultView?.matchMedia?.('(prefers-reduced-motion:reduce)').matches
  let timer: ReturnType<typeof setInterval> | null = null
  let cur: Element | null = null

  const badgeOf = (t: EventTarget | null) => (t instanceof Element ? (t.closest('.gb[data-g]') as HTMLElement | null) : null)
  function show(el: HTMLElement) {
    const n = gradeNumber(el.getAttribute('data-g'))
    if (!n) return
    cur = el
    if (timer) clearInterval(timer)
    b.textContent = gradeHeading(n, el.getAttribute('data-self') === '1')
    sp.textContent = ''
    tip.className = 'on'
    const r = el.getBoundingClientRect()
    const w = tip.offsetWidth
    const h = tip.offsetHeight
    const win = doc.defaultView!
    const x = Math.max(8, Math.min(win.innerWidth - w - 8, r.left + r.width / 2 - w / 2))
    let y = r.top - h - 8
    if (y < 8) y = r.bottom + 8
    tip.style.left = x + 'px'
    tip.style.top = y + 'px'
    const full = GRADE_TIPS[n][1]
    if (reduce) {
      sp.textContent = full
      return
    }
    let i = 0
    timer = setInterval(() => {
      i += 2
      sp.textContent = full.slice(0, i)
      if (i >= full.length && timer) clearInterval(timer)
    }, 16)
  }
  function hide() {
    if (timer) clearInterval(timer)
    cur = null
    tip.className = ''
  }
  const focal = (el: HTMLElement) => el.getAttribute('data-focal') === '1'
  const over = (e: Event) => {
    const el = badgeOf(e.target)
    if (el && focal(el) && el !== cur) show(el)
  }
  const out = (e: Event) => {
    const el = badgeOf(e.target)
    const rel = (e as MouseEvent).relatedTarget as Node | null
    if (el && !(rel && el.contains(rel))) hide()
  }
  const fin = (e: Event) => {
    const el = badgeOf(e.target)
    if (el && focal(el)) show(el)
  }
  const key = (e: Event) => {
    if ((e as KeyboardEvent).key === 'Escape') hide()
  }
  doc.addEventListener('mouseover', over)
  doc.addEventListener('mouseout', out)
  doc.addEventListener('focusin', fin)
  doc.addEventListener('focusout', hide)
  doc.addEventListener('keydown', key)
  return () => {
    hide()
    doc.removeEventListener('mouseover', over)
    doc.removeEventListener('mouseout', out)
    doc.removeEventListener('focusin', fin)
    doc.removeEventListener('focusout', hide)
    doc.removeEventListener('keydown', key)
    tip.remove()
  }
}
