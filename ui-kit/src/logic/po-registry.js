// PO Registry in the new look (screen 'PORegistry'): the plain logic. No React, no DOM, no Firebase (tests/kit-po-registry.test.js imports this under node).
// js/por-screens.js (the model, near its end) hands over plain rows, one per live PO, already in the order js/por-core.js gives them, and today's table of whom to ask (PRS_ASK).
// This file only counts, groups, filters and words them, with the same rules as today's three screens (prsGroups, prsTabs, prsWalk, the floor, the place). It decides nothing new.
//
// A row: { fb, id, name, mile, stuck, days, pieces, priority, cap }
//   mile = the place id ('draft', 'cutting', 'cut', ...), stuck = '' | 'stuck' | any other word for "waiting long" (as f.stuck), days = whole days there or null,
//   pieces = porPieces(f), priority = 'urgent' | 'high' | ..., cap = the pieces line under a tile (today's _prsCap).

export const LOTS = 20   // over 20 stuck: the 10 worst first (PRS_LOTS)
export const BIG = 24    // over 24 in one place: rows, in pages (PRS_BIG)
export const WORST = 10

/** 12,345 for a number, '-' for anything else (today's _porNum). */
export const num = n => (typeof n === 'number' && isFinite(n) ? n.toLocaleString('en-US') : '-')
/** "1 PO", "2 POs" (today's _porCount). */
export const count = (n, one) => num(n) + ' ' + one + (n === 1 ? '' : 's')
/** The age under a tile and on the PO: "Today", "3 days", or "Day not known" (today's _prsDays). */
export const ageWords = d => (d === null || d === undefined ? 'Day not known' : d === 0 ? 'Today' : count(d, 'day'))

export const isStuck = r => r.stuck === 'stuck'
export const pieces = rows => rows.reduce((t, r) => t + r.pieces, 0)

/** The stuck POs by place, the most stuck pieces first. ask = the table of places (its key order is the tie order). */
export function groups(rows, ask) {
  return Object.keys(ask).map(id => ({ id, l: rows.filter(r => isStuck(r) && r.mile === id) })).filter(g => g.l.length).sort((a, b) => pieces(b.l) - pieces(a.l))
}

/** More than 20 stuck: the button says "10 worst" and walks the 10 worst. */
export const lots = rows => rows.filter(isStuck).length > LOTS

/** The filter buttons of a full place (over 24 POs). Empty ones are not there. */
export function tabs(place, l) {
  const late = l.filter(r => r.stuck), dr = place === 'draft'
  return [
    ['late', dr ? 'Waiting' : 'All stuck', late],
    ['urgent', 'Urgent', l.filter(r => r.priority === 'urgent')],
    ['old', 'Over 14 days', late.filter(r => r.days > 14)],
    ['mid', '8 to 14 days', late.filter(r => r.days > 7 && r.days <= 14)],
    ['new', 'Up to 7 days', late.filter(r => r.days <= 7)],
    ['ok', dr ? 'New' : 'Not stuck', l.filter(r => !r.stuck)],
  ].filter(x => x[2].length).map(x => ({ id: x[0], label: x[1], l: x[2] }))
}

/** The strip of places: one cell per place, with its count and one line in words. none = what "no PO" says (a date range is on). Unknown only when something is there. */
export function strip(rows, ask, labels, ranged) {
  const out = []
  for (const id of Object.keys(ask)) {
    const l = rows.filter(r => r.mile === id)
    if (id === 'unknown' && !l.length) continue
    const late = l.filter(r => r.stuck).length, urg = l.filter(r => r.priority === 'urgent').length, dr = id === 'draft'
    out.push({
      id, label: labels[id] || id, n: l.length, late, urgent: urg,
      tone: !l.length ? 'nil' : late ? (dr ? 'wait' : 'stuck') : 'ok',
      say: !l.length ? (ranged ? 'None in these dates' : 'None reported') : (late ? late + (dr ? ' waiting' : ' stuck') : 'None stuck') + (urg ? ', ' + urg + ' urgent' : ''),
    })
  }
  return out
}

/** The first line and its words. */
export function headline(rows, ranged) {
  const red = rows.filter(isStuck), n = red.length
  return {
    n, title: (n || 'No') + ' ' + (n === 1 ? 'PO is' : 'POs are') + ' stuck',
    sub: n ? num(pieces(red)) + ' of ' + num(pieces(rows)) + ' pieces are not moving' : ranged ? 'Nothing from these dates is stuck' : 'Nothing past the draft stage is waiting too long',
  }
}

/** The up to three groups on the first screen: up to 7 tiles each, then "+N more here" or "+N not stuck". narrow: three columns on a phone. */
export function floorGroups(rows, ask, narrow) {
  return groups(rows, ask).slice(0, 3).map(g => {
    const show = g.l.slice(0, 7), rest = rows.filter(r => r.mile === g.id).length - show.length, A = ask[g.id]
    return {
      id: g.id, q: A.q, ask: A.ask, n: g.l.length, pieces: pieces(g.l), show, rest,
      restWord: g.l.length > show.length ? 'more here' : 'not stuck',
      cols: narrow ? 3 : Math.min(4, Math.ceil((show.length + (rest ? 1 : 0)) / 2)),
    }
  })
}

/** The button under the headline: what it says and which POs it walks (lots: the 10 worst, ordered by `worst`, today's porFirst; else group by group). */
export function walk(rows, ask, worst) {
  const red = rows.filter(isStuck), many = red.length > LOTS, u = r => (r.priority === 'urgent' ? 1 : 0)
  return { lots: many, label: many ? 'Start with the ' + WORST + ' worst' : 'Go through them one by one', l: many ? red.slice().sort((a, b) => u(b) - u(a) || worst(a, b)).slice(0, WORST) : groups(rows, ask).flatMap(g => g.l) }
}

/** One place. chip/page: the filter and page of a full place; narrow: 12 a page instead of 24. */
export function place(rows, id, ask, { chip = '', page = 0, narrow = false } = {}) {
  const A = ask[id] || ask.unknown, l = rows.filter(r => r.mile === id), late = l.filter(r => r.stuck), ok = l.filter(r => !r.stuck), dr = id === 'draft', many = late.length > LOTS
  const out = /** @type {any} */ ({
    id, n: l.length, pieces: pieces(l), askLine: late.length ? 'Ask ' + A.ask.replace('Whoever', 'whoever') + ': ' + askQuestion(A, 'they') : '',
    walkHere: late.length > 1 ? { label: many ? 'Start with the ' + WORST + ' longest' : 'Go through these ' + late.length, lots: many } : null,
    full: l.length > BIG, tabs: [], on: '', rows: [], page: 0, pages: 0, from: 0, to: 0, total: 0, sections: [],
  })
  if (out.full) {
    const T = tabs(id, l), on = T.find(t => t.id === chip) || T[0] || { id: '', l: [] }, per = narrow ? 12 : 24
    const pg = Math.max(0, Math.min(page, Math.ceil(on.l.length / per) - 1)), to = Math.min(on.l.length, pg * per + per)
    Object.assign(out, { tabs: T.map(t => ({ id: t.id, label: t.label, n: t.l.length })), on: on.id, rows: on.l.slice(pg * per, to), page: pg, pages: Math.ceil(on.l.length / per), from: pg * per + 1, to, total: on.l.length })
  } else {
    out.sections = [[late, dr ? ' waiting 7 days or more' : ' stuck', dr ? 'wait' : 'stuck', 'late'], [ok, dr ? ' new' : ' not stuck', 'ok', 'ok']].filter(x => x[0].length).map(x => ({ title: x[0].length + x[1], tone: x[2], list: x[3], rows: x[0] }))
  }
  return out
}
/** "where did they go?" for a group of POs, "where did it go?" for one (today's _prsQ). */
export function askQuestion(A, one) {
  const q = A.q.toLowerCase()
  return one === 'it' ? q.replace('did these', 'did it') : q.replace('these', one)
}

/** The POs a list key stands for (today's _prsListOf): 'walk', 'tab' (the open filter of a full place), 'late' / 'ok' (a place), or a place id (its stuck ones). */
export function listOf(key, rows, ask, { place: at = '', chip = '', worst } = {}) {
  if (key === 'walk') return walk(rows, ask, worst).l
  const here = rows.filter(r => r.mile === at)
  if (key === 'tab') { const T = tabs(at, here); return (T.find(t => t.id === chip) || T[0] || { l: [] }).l }
  if (key === 'late' || key === 'ok') return here.filter(r => !!r.stuck === (key === 'late'))
  return rows.filter(r => isStuck(r) && r.mile === key)
}

/** The ready spans of the date box (today's prsSpans): both ends count. d(n) = the day n days from today, m = the 1st of this month, end = the last day of last month. */
export function spans(today, day, ms) {
  const d = n => day(ms(today) + n * 86400000), m = today.slice(0, 8) + '01', end = day(ms(m) - 86400000)
  return [['Last 7 days', d(-6), today], ['Last 30 days', d(-29), today], ['This month', m, today], ['Last month', end.slice(0, 8) + '01', end]]
}
