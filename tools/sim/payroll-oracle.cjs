#!/usr/bin/env node
// tools/sim/payroll-oracle.cjs: an INDEPENDENT payslip calculator for the simulation rig (emulators only, synthetic data), written from the documented rules, NOT from the portal code:
//   /mnt/project-files/notes/cap-deductions-at-50-of-pay.md, docs/claude/payroll.md (shift timings Phases 1-4, overtime, holidays, leave rules v2), the policy keys' own descriptions
//   (hrm-portal/src/logic/policy.ts POLICY_DEFS) and the on-screen wording ("Every 3 of these cost 1 day's pay").
//   node tools/sim/payroll-oracle.cjs [--sample 100] [--seed 20261223] [--from 2026-12-01] [--to YYYY-MM-DD] [--sundays 12] [--out payroll-oracle.json] [--portal payroll-portal.json]
// For a deterministic sample of employees it reads punches (RTDB), policy, holidays, approved leave, corrections, excuses, overtime approvals from the EMULATOR and works out, day by day:
//   present / late / early leave / missing punch-out / absent, the leave auto-deduct (annual after the service months, then casual), the absence dock, overtime minutes and pay, the Sunday rule,
//   gross, and (for a synthetic set of balances) the 50% cap on advance + loan + purchases with carry-over. With --portal <file> it compares with the numbers the portal engine produced
//   for the same people (tools/sim/payroll-portal-run.mjs) and prints every mismatch. `--sundays N` writes synthetic Sunday punches for N sampled people first (the seed has none): emulator only.
// Honesty note: where a rule is ambiguous in the documents the oracle picks one reading and marks the field `uncertain` (see UNCERTAIN below); a mismatch there is a question, not a verdict.
const fs = require('fs'), path = require('path')
const OUT = path.join(__dirname, 'out')
const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080', DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000'
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(FS_HOST) || !/^(127\.0\.0\.1|localhost):\d+$/.test(DB_HOST)) throw new Error('refusing non-loopback emulator host')
process.env.FIRESTORE_EMULATOR_HOST = FS_HOST; process.env.FIREBASE_DATABASE_EMULATOR_HOST = DB_HOST
const admin = require('firebase-admin')
admin.initializeApp({ projectId: 'demo-grvy-sim', databaseURL: `http://${DB_HOST}?ns=demo-grvy-sim` })
const fsdb = admin.firestore(), rtdb = admin.database()

const SAMPLE = +arg('sample', 100), SEED = +arg('seed', 20261223), SUNDAYS = +arg('sundays', 0)
const todayPkt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())
const addD = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const FROM = arg('from', todayPkt.slice(0, 8) + '01'), TO = arg('to', addD(todayPkt, -1)) // today is never judged
const dow = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay()
const toMin = (hm) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || '')); return m ? +m[1] * 60 + +m[2] : null }
const GRADE = { P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 }
let _s = SEED >>> 0
const rnd = () => { _s = (_s + 0x6d2b79f5) >>> 0; let t = _s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const monthsBetween = (a, b) => { const x = new Date(a + 'T12:00:00Z'), y = new Date(b + 'T12:00:00Z'); return (y.getUTCFullYear() - x.getUTCFullYear()) * 12 + (y.getUTCMonth() - x.getUTCMonth()) - (y.getUTCDate() < x.getUTCDate() ? 1 : 0) }

// the one choice per ambiguous rule. Each is named so a mismatch can be traced to it.
const UNCERTAIN = {
  lateBoundary: 'late = punch-in STRICTLY after shift start + grace (UI: "Punch-in after (Shift Start + grace) is marked late")',
  combinedDays: 'dock days = floor(late/3) + floor(early/3) + floor(missingOut/3) (UI shows three separate counters "N of 3"; monthly table has "combined days"). Whether the three share one pool is not documented',
  earlyMax: 'earlyLeaveMaxMinutes (240): an early leave longer than this is still counted as one early leave here (the document does not say what a longer one is)',
  absentRound: 'absence dock = round(days x basic / workingDays) (D3: rate unrounded, dock rounded once)',
  otRound: 'overtime minutes after the threshold, rounded DOWN to 15, capped at the daily cap; pay needs an approved overtime_approvals day; pay rounded once',
  leaveOrder: 'auto-deduct walks absences oldest first from leaveFrom (this year), annual first (only after the service months), then casual; sick never',
}


// ---- probe employees: designed boundary cases written into the EMULATOR (never anywhere else) so the oracle and the portal are compared where rules bite ----
async function writeProbes() {
  const hh = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
  const T = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m }
  const mk = (id, over) => ({ name: 'Probe ' + id.slice(-1), username: 'probe.' + id.slice(-1).toLowerCase(), designation: 'Probe', department: 'Cutting', joinDate: '2020-01-06', shiftStart: '09:00', shiftEnd: '19:00', paygrade: 'P1', status: 'active', basicSalary: 26000, advanceBalance: 0, loanBalance: 0, loanMonthlyDeduction: 0, payCycle: 'monthly', payType: 'fixed', onPayroll: true, createdBy: 'sim-probe', createdAt: 1, updatedAt: 1, ...over })
  // scenario = list of [date, in, out|null, extraPunches?]
  const P = {
    A: { what: 'late boundary: 09:30 not late, 09:31 late x3 -> 1 dock day', days: [['2026-12-01', '09:30', '19:00'], ['2026-12-02', '09:31', '19:05'], ['2026-12-03', '09:31', '19:00'], ['2026-12-04', '09:45', '19:00']] },
    B: { what: 'early boundary: 19:00 fine, 18:59 / 18:30 / 18:00 early x3 -> 1 dock day', days: [['2026-12-01', '09:00', '18:59'], ['2026-12-02', '09:00', '18:30'], ['2026-12-03', '09:00', '19:00'], ['2026-12-04', '09:00', '18:00']] },
    C: { what: 'punch-out interpretation: 1 punch = missing out; 2 punches 29 min apart = missing out; 30 min apart = has out (and early)', days: [['2026-12-01', '09:00', null], ['2026-12-02', '09:00', '09:29'], ['2026-12-03', '09:00', '09:30'], ['2026-12-04', '09:00', null]] },
    D: { what: 'overtime: 20:00 none, 20:01 none (rounds to 0), 20:15 = 15, 20:14 = 0, 23:30 = capped 180 (210 over)', days: [['2026-12-01', '09:00', '20:00'], ['2026-12-02', '09:00', '20:01'], ['2026-12-03', '09:00', '20:15'], ['2026-12-04', '09:00', '20:14'], ['2026-12-05', '09:00', '23:30']] },
    E: { what: 'Sunday work 10:00-14:07 (247 min, rounds to 240); no late/early/absent on Sunday', days: [['2026-12-06', '10:00', '14:07'], ['2026-12-07', '09:00', '19:00']] },
    F: { what: 'new joiner (31 Nov): 3 absences on 2-4 Dec come off casual (annual not earned yet), nothing docked', over: { joinDate: '2026-11-30' }, days: [['2026-12-01', '09:00', '19:00'], ['2026-12-07', '09:00', '19:00']] },
    G: { what: 'managerial grade P4: 3 lates + 3 early + exempt from docks, no OT', over: { paygrade: 'P4', basicSalary: 78000 }, days: [['2026-12-01', '09:40', '18:00'], ['2026-12-02', '09:40', '18:00'], ['2026-12-03', '09:40', '18:00'], ['2026-12-04', '09:00', '21:30']] },
    H: { what: 'P3 overtime-eligible with 20:45 out (counted 45) and a rejected approval', over: { paygrade: 'P3', basicSalary: 52000 }, days: [['2026-12-01', '09:00', '20:45'], ['2026-12-02', '09:00', '19:30']] },
    I: { what: 'own shift 10:00-18:00 (not the dept template): 10:31 late, 17:59 early, OT after 19:00', over: { shiftStart: '10:00', shiftEnd: '18:00' }, days: [['2026-12-01', '10:31', '17:59'], ['2026-12-02', '10:30', '18:00'], ['2026-12-03', '10:00', '19:20']] },
    J: { what: 'long-service (2020) with punches every working day since leaveFrom so only Dec absences count: 12 absent days -> annual 10 then casual 2', full: true, absent: ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-14'], days: [] },
  }
  const ids = []
  const polDoc = (await fsdb.collection('hrm_policies').doc('main').get()).data()
  const holidays = new Set((polDoc.holidays || []).map((h) => h.date))
  const dAll = []; for (let d = polDoc.leaveFrom || FROM; d <= TO; d = addD(d, 1)) dAll.push(d)
  let k = 9000
  for (const [key, sc] of Object.entries(P)) {
    const id = 'EMP-PRB-' + key; ids.push(id); k++
    const emp = mk(id, { ...(sc.over || {}), k40UserId: String(k), name: 'Probe ' + key, username: 'probe.' + key.toLowerCase(), probe: sc.what })
    await fsdb.collection('employees').doc(id).set(emp)
    // wipe this probe's old punches over the range, then write the scenario
    const days = sc.full ? dAll : [...new Set([...sc.days.map((x) => x[0])])]
    for (const d of (sc.full ? dAll : days)) await rtdb.ref(`attendance/${d}/${k}`).remove()
    const writeDay = async (d, i, o) => { const ref = rtdb.ref(`attendance/${d}/${k}`); await ref.child('-Nprb' + key + 'I').set({ userId: String(k), name: emp.name, date: d, time: i, type: 'in', timestamp: `${d}T${i}:00+05:00`, synced: true }); if (o) await ref.child('-Nprb' + key + 'O').set({ userId: String(k), name: emp.name, date: d, time: o, type: 'out', timestamp: `${d}T${o}:00+05:00`, synced: true }) }
    if (sc.full) { for (const d of dAll) { const wd = dow(d); if (wd === 0 || holidays.has(d) || sc.absent.includes(d) || d < '2020-01-06') continue; await writeDay(d, '09:00', '19:00') } }
    else for (const [d, i, o] of sc.days) await writeDay(d, i, o)
  }
  // an approved and a rejected overtime day (the approval needs a matching computed figure)
  await fsdb.collection('overtime_approvals').doc('EMP-PRB-H_2026-12-01').set({ employeeId: 'EMP-PRB-H', employeeName: 'Probe H', date: '2026-12-01', kind: 'weekday', computedMinutes: 45, approvedMinutes: 30, status: 'approved', by: 'mustafa', byName: 'Mustafa', at: Date.now(), edits: [] })
  await fsdb.collection('overtime_approvals').doc('EMP-PRB-D_2026-12-03').set({ employeeId: 'EMP-PRB-D', employeeName: 'Probe D', date: '2026-12-03', kind: 'weekday', computedMinutes: 15, approvedMinutes: 15, status: 'approved', by: 'mustafa', byName: 'Mustafa', at: Date.now(), edits: [] })
  return { ids, what: Object.fromEntries(Object.entries(P).map(([k2, v]) => ['EMP-PRB-' + k2, v.what])) }
}

async function main() {
  const PROBES = argv.includes('--probes') ? await writeProbes() : null
  const pol = (await fsdb.collection('hrm_policies').doc('main').get()).data()
  const emps = (await fsdb.collection('employees').get()).docs.map((d) => ({ _id: d.id, ...d.data() }))
  const probeEmps = emps.filter((e) => e._id.startsWith('EMP-PRB-'))
  const active = emps.filter((e) => e.status === 'active' && e.onPayroll !== false && !e._id.startsWith('EMP-PRB-'))
  // deterministic sample, stratified by grade and including every pay type
  const byG = {}; for (const e of active) (byG[e.paygrade || '?'] ||= []).push(e)
  const pick = []
  const ids = Object.keys(byG).sort()
  for (const g of ids) { const arr = byG[g].slice().sort((a, b) => (a._id < b._id ? -1 : 1)); const k = Math.max(1, Math.round(SAMPLE * (arr.length / active.length))); for (let i = 0; i < k && arr.length; i++) pick.push(arr.splice(Math.floor(rnd() * arr.length), 1)[0]) }
  for (const e of active.filter((x) => x.payType === 'piece').slice(0, 3)) if (!pick.includes(e)) pick.push(e)
  const sample = [...pick.slice(0, SAMPLE + 3), ...probeEmps]
  const sampleIds = new Set(sample.map((e) => e._id))

  // synthetic Sunday punches (the seed has none; the Sunday rule needs some data): emulator only
  const sundayEmps = []
  if (SUNDAYS > 0) {
    const sundays = []; for (let d = FROM; d <= TO; d = addD(d, 1)) if (dow(d) === 0) sundays.push(d)
    for (const e of sample.filter((x) => x.payType !== 'piece').slice(0, SUNDAYS)) {
      const d = sundays[Math.floor(rnd() * sundays.length)]; if (!d || d < (e.joinDate || '')) continue
      const inM = 10 * 60 + Math.floor(rnd() * 60), outM = inM + 240 + Math.floor(rnd() * 300), hh = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
      const ref = rtdb.ref(`attendance/${d}/${e.k40UserId}`)
      await ref.child('-NsimSundayI').set({ userId: e.k40UserId, name: e.name, date: d, time: hh(inM), type: 'in', timestamp: `${d}T${hh(inM)}:00+05:00`, synced: true })
      await ref.child('-NsimSundayO').set({ userId: e.k40UserId, name: e.name, date: d, time: hh(outM), type: 'out', timestamp: `${d}T${hh(outM)}:00+05:00`, synced: true })
      sundayEmps.push({ empId: e._id, date: d, inM, outM })
    }
  }

  // ---- inputs ----
  const days = []; for (let d = FROM; d <= TO; d = addD(d, 1)) days.push(d)
  const punchDays = {}
  await Promise.all(days.map(async (d) => { punchDays[d] = (await rtdb.ref('attendance/' + d).get()).val() || {} }))
  const holidays = new Map((pol.holidays || []).map((h) => [h.date, h.name]))
  const leaveAll = (await fsdb.collection('leave_requests').get()).docs.map((d) => d.data())
  const corr = (await fsdb.collection('attendance_corrections').where('date', '>=', FROM).where('date', '<=', TO).get()).docs.map((d) => d.data())
  const exc = (await fsdb.collection('attendance_excuses').where('date', '>=', FROM).where('date', '<=', TO).get()).docs.map((d) => d.data())
  const otAppr = new Map((await fsdb.collection('overtime_approvals').where('date', '>=', FROM).where('date', '<=', TO).get()).docs.map((d) => [d.id, d.data()]))
  const shiftReq = (await fsdb.collection('shift_requests').where('status', '==', 'approved').get()).docs.map((d) => d.data())
  const adjust = (await fsdb.collection('leave_adjustments').get().catch(() => ({ docs: [] }))).docs.map((d) => d.data())
  const tpl = pol.shiftTemplates || {}
  const tplByDept = (dept) => { const key = String(dept || '').trim().toLowerCase().replace(/[ &]+/g, '_'); return tpl[key] || tpl[Object.keys(tpl).find((k) => (tpl[k].label || '').toLowerCase() === String(dept || '').trim().toLowerCase())] || null }
  const WD = +pol.workingDaysPerMonth || 26
  const grace = +(pol.lateGraceMinutes ?? 30), needLate = +pol.lateCountBeforeAbsent || 3, needEarly = +pol.earlyLeaveCountBeforeAbsent || 3, needMiss = +pol.missingOutCountBeforeAbsent || 3
  const otOn = pol.overtimeActive === true && !!pol.overtimeFrom, otFrom = pol.overtimeFrom || '9999-12-31', otThr = +pol.otThresholdMinutes, otRound = +pol.otRoundMinutes || 15, otCap = +pol.otDailyCapMinutes, otOffCap = +pol.otOffDayCapMinutes, otMult = +pol.otMultiplier, otMinG = GRADE[pol.otMinGrade] || 4
  const earlyFrom = pol.earlyLeaveDeductFrom || '9999-12-31'

  const rows = []
  for (const e of sample) {
    const piece = e.payType === 'piece'
    const t = tplByDept(e.department) || {}
    const start = toMin(e.shiftStart) ?? toMin(t.start) ?? toMin(pol.defaultShiftStart), end = toMin(e.shiftEnd) ?? toMin(t.end) ?? toMin(pol.defaultShiftEnd)
    const lunch = t.lunchMinutes ?? pol.lunchMinutes ?? 60, workDays = t.workDays || [1, 2, 3, 4, 5, 6], gLate = t.graceLate ?? grace, gEarly = t.graceEarly ?? 0
    const g = GRADE[e.paygrade] || 0
    const basic = +e.basicSalary || 0
    const myLeave = leaveAll.filter((r) => r.employeeId === e._id)
    const leaveDay = new Map(); for (const r of myLeave) if (r.status === 'approved') for (const d of r.dates || []) leaveDay.set(d, r)
    const myCorr = corr.filter((c) => c.employeeId === e._id), myExc = exc.filter((c) => c.employeeId === e._id)
    const mySR = shiftReq.filter((s) => s.employeeId === e._id && (s.fromDate || '0000') <= TO && (s.toDate || '9999') >= FROM)
    const uncertain = []
    if (myCorr.length) uncertain.push('has attendance correction(s) in the period: oracle does not apply corrections')
    if (mySR.length) uncertain.push('has an approved shift request touching the period: oracle does not apply shift requests')
    if (piece) uncertain.push('piece-rate: attendance is not used for pay (portal still tallies it); weekly piece pay is not seeded')
    const r = { empId: e._id, name: e.name, grade: e.paygrade, dept: e.department, payType: e.payType, basic, join: e.joinDate, shift: [e.shiftStart, e.shiftEnd], present: 0, late: 0, early: 0, earlyDed: 0, noOut: 0, noOutDed: 0, absentRaw: 0, leaveAuto: 0, absent: 0, onLeave: 0, otMinutes: 0, otWeekday: 0, otPay: 0, sundayMinutes: 0, sundayDays: 0, uncertain, piece, lateDays: [], earlyDays: [], noOutDays: [], absentDays: [], otDays: [], flags: [] }
    const exempt = pol.managerialExemptFromDeductions === true && g >= otMinG
    const absList = []
    for (const d of days) {
      if (d < (e.joinDate || '0000')) continue
      const wd = dow(d), isHol = holidays.has(d), work = workDays.includes(wd) && !isHol
      const punches = Object.values((punchDays[d] || {})[e.k40UserId] || {}).map((p) => ({ m: toMin(p.time), type: p.type })).filter((p) => p.m != null).sort((a, b) => a.m - b.m)
      if (piece) continue
      if (!work) { // Sunday / holiday: not a working day. Punches make a present day and (for eligible people) an off-day overtime request; no late/early/absent
        if (punches.length >= 2) { const span = punches[punches.length - 1].m - punches[0].m; r.sundayDays++; r.sundayMinutes += Math.min(Math.floor(span / otRound) * otRound, otOffCap); r.flags.push(`${d} ${isHol ? 'holiday' : 'sunday'} work ${span}min`) ; r.present++ }
        else if (punches.length === 1) r.present++
        continue
      }
      if (leaveDay.has(d)) { r.onLeave += leaveDay.get(d).halfDay ? 0.5 : 1; if (!punches.length) continue }
      if (!punches.length) { r.absentRaw++; absList.push(d); r.absentDays.push(d); continue }
      r.present++
      const first = punches[0].m, last = punches[punches.length - 1].m
      if (first > start + gLate) { r.late++; r.lateDays.push(d) }
      const hasOut = punches.some((p) => p.type === 'out') || (punches.length >= 2 && last - first >= 30)
      if (!hasOut) { if (!myExc.some((x) => x.date === d && x.kind === 'missingOut')) { r.noOut++; r.noOutDays.push(d); if (d >= earlyFrom) r.noOutDed++ } continue }
      if (last < end - gEarly) { if (!myExc.some((x) => x.date === d && x.kind === 'early')) { r.early++; r.earlyDays.push(d); if (d >= earlyFrom) r.earlyDed++ } }
      // overtime (weekday): last punch-out MORE than the threshold after shift end; minutes beyond the threshold, rounded down, capped
      if (otOn && d >= otFrom && g > 0 && g < otMinG && last > end + otThr) {
        const m = Math.min(Math.floor((last - (end + otThr)) / otRound) * otRound, otCap)
        if (m > 0) { const a = otAppr.get(e._id + '_' + d); const ap = a && a.status === 'approved' ? Math.min(a.approvedMinutes, m) : 0; r.otDays.push({ d, computed: m, approved: ap, hadApproval: !!a }); r.otMinutes += ap; r.otWeekday += m }
      }
    }
    // leave auto-deduct: absences with no request come off annual (after the service months) then casual. Walk the leave year from leaveFrom.
    const yStart = String(pol.leaveYearStart || '01-01'), year = TO.slice(0, 4), yFrom = year + '-' + yStart
    const autoFrom = pol.leaveFrom > yFrom ? pol.leaveFrom : yFrom
    if (pol.leaveActive && pol.leaveAutoDeduct && !piece) {
      const used = { annual: 0, casual: 0, sick: 0 }
      for (const q of myLeave) if (q.status === 'approved') for (const d of q.dates || []) if (d >= yFrom) used[q.type] = (used[q.type] || 0) + (q.halfDay ? +pol.leaveHalfDayValue || 0.5 : 1)
      for (const a of adjust) if (a.employeeId === e._id && a.date >= yFrom) used[a.type] = (used[a.type] || 0) - (+a.days || 0)
      // every earlier absence in the year (from autoFrom, up to FROM-1) also consumed balance: count them the same way
      const prior = []
      for (let d = autoFrom; d < FROM; d = addD(d, 1)) {
        if (d < (e.joinDate || '0000') || !workDays.includes(dow(d)) || holidays.has(d) || leaveDay.has(d)) continue
        const pd = await dayPunches(d, e.k40UserId); if (!pd.length) prior.push(d)
      }
      const allowed = { annual: +pol.leaveDaysAnnual, casual: +pol.leaveDaysCasual }
      let left = { annual: allowed.annual - used.annual, casual: allowed.casual - used.casual }
      for (const d of [...prior, ...absList]) {
        const annualOk = monthsBetween(e.joinDate || '2000-01-01', d) >= (+pol.leaveAnnualAfterMonths || 0)
        let took = 0
        if (annualOk && left.annual >= 1) { left.annual -= 1; took = 1 } else if (left.casual >= 1) { left.casual -= 1; took = 1 }
        if (took && d >= FROM) r.leaveAuto++
      }
      r.leaveLeft = left
    }
    r.absent = r.absentRaw - r.leaveAuto
    const dockLate = exempt ? 0 : Math.floor(r.late / needLate), dockEarly = exempt ? 0 : Math.floor(r.earlyDed / needEarly), dockMiss = exempt ? 0 : Math.floor(r.noOutDed / needMiss)
    r.dockDays = r.absent + dockLate + dockEarly + dockMiss
    const rate = basic / WD
    r.dock = piece ? 0 : Math.min(Math.round(r.dockDays * rate), basic)
    const paidHours = Math.max(0.0001, ((end - start) - lunch) / 60)
    r.otPay = Math.round((r.otMinutes / 60) * (rate / paidHours) * otMult)
    r.grossBeforeOt = piece ? null : Math.max(0, Math.round(basic - r.dock))
    r.gross = piece ? null : r.grossBeforeOt + r.otPay
    r.rate = rate; r.paidHours = paidHours; r.otEligible = otOn && g > 0 && g < otMinG && !piece
    rows.push(r)
  }
  async function dayPunches(d, k40) { if (!punchDays[d]) punchDays[d] = (await rtdb.ref('attendance/' + d).get()).val() || {}; return Object.values(punchDays[d][k40] || {}) }

  // ---- 50% cap check on synthetic balances (advance + loan + purchases, carry-over) ----
  const cap = capCases(pol)
  const result = { generatedAt: new Date().toISOString(), period: { from: FROM, to: TO }, policy: Object.fromEntries(['workingDaysPerMonth', 'lateGraceMinutes', 'lateCountBeforeAbsent', 'earlyLeaveCountBeforeAbsent', 'missingOutCountBeforeAbsent', 'otThresholdMinutes', 'otCountFrom', 'otRoundMinutes', 'otDailyCapMinutes', 'otOffDayCapMinutes', 'otMultiplier', 'otMinGrade', 'leaveDaysAnnual', 'leaveDaysCasual', 'leaveDaysSick', 'leaveAnnualAfterMonths', 'deductionCapOn', 'deductionCapPct', 'overtimeFrom', 'earlyLeaveDeductFrom', 'managerialExemptFromDeductions'].map((k) => [k, pol[k]])), uncertain: UNCERTAIN, sundays: sundayEmps, sampleSize: rows.length, probes: PROBES, rows, cap }
  fs.mkdirSync(OUT, { recursive: true })
  const outFile = path.join(OUT, arg('out', 'payroll-oracle.json'))
  fs.writeFileSync(outFile, JSON.stringify(result, null, 1))
  console.log(`oracle: ${rows.length} employees, ${FROM}..${TO}, ${sundayEmps.length} synthetic Sunday punches -> ${outFile}`)
  const pf = arg('portal', '')
  if (pf) compare(result, JSON.parse(fs.readFileSync(path.isAbsolute(pf) ? pf : path.join(OUT, pf), 'utf8')))
  process.exit(0)
}

// The cap rule (cap-deductions-at-50-of-pay.md): limit = floor(gross x pct / 100); advance + loan + purchases together never exceed it; "other" and absence docks are outside it;
// what the cap cuts goes to carry (loan.short, purchases.short, advance stays as a balance); cut order = the policy's deductionOrder, the LAST line is cut first;
// loan due = installment + carried shortfall, capped by balance; purchases due = carry + this period's purchases.
function capCases(pol) {
  const pct = pol.deductionCapOn === false ? null : +pol.deductionCapPct || 50, order = pol.deductionOrder || ['advance', 'loan', 'purchases']
  const run = (gross, due) => {
    const limit = pct == null ? Infinity : Math.floor(gross * pct / 100)
    let room = Math.min(limit, gross), taken = {}, short = {}
    for (const k of order) { const t = Math.min(due[k] || 0, room); taken[k] = t; short[k] = (due[k] || 0) - t; room -= t }
    return { limit: pct == null ? null : limit, taken, short, total: Object.values(taken).reduce((a, b) => a + b, 0) }
  }
  // each case: gross (= basic, no absences), advance balance, loan installment, carry from the last PAID payslip, purchases due this period
  const cases = [
    { name: 'advance only, under the cap', gross: 40000, adv: 10000, loanInst: 0, carry: { loan: 0, purchases: 0 }, purch: 0 },
    { name: 'advance + loan over the cap', gross: 30000, adv: 10000, loanInst: 8000, carry: { loan: 0, purchases: 0 }, purch: 0 },
    { name: 'all three over the cap', gross: 26000, adv: 9000, loanInst: 6000, carry: { loan: 0, purchases: 0 }, purch: 5000 },
    { name: 'purchases cut first (last in the order)', gross: 20000, adv: 4000, loanInst: 4000, carry: { loan: 0, purchases: 0 }, purch: 9000 },
    { name: 'carry-over: installment 5000 + carried 3000', gross: 24000, adv: 0, loanInst: 5000, carry: { loan: 3000, purchases: 0 }, purch: 2000 },
    { name: 'carry-over of purchases plus new purchases', gross: 20000, adv: 0, loanInst: 0, carry: { loan: 0, purchases: 7000 }, purch: 6000 },
    { name: 'odd gross (floor of 50%)', gross: 25001, adv: 20000, loanInst: 0, carry: { loan: 0, purchases: 0 }, purch: 0 },
    { name: 'gross 1 rupee (floor)', gross: 1, adv: 1, loanInst: 0, carry: { loan: 0, purchases: 0 }, purch: 0 },
  ].map((c) => ({ ...c, due: { advance: c.adv, loan: c.loanInst + c.carry.loan, purchases: c.purch + c.carry.purchases } }))
  return cases.map((c) => ({ ...c, expected: run(c.gross, c.due) }))
}

function compare(o, p) {
  const mm = []
  const pr = new Map((p.rows || []).map((r) => [r.empId, r]))
  let compared = 0, uncertainSkipped = 0
  const F = [['present', 'present'], ['late', 'late'], ['early', 'early'], ['earlyDed', 'earlyDed'], ['noOut', 'noOut'], ['noOutDed', 'noOutDed'], ['absentRaw', 'absentRaw'], ['leaveAuto', 'leaveAuto'], ['absent', 'absent'], ['otWeekday', 'otWeekday'], ['sundayMinutes', 'sundayMinutes'], ['dock', 'dock'], ['grossBeforeOt', 'gross']]
  for (const r of o.rows) {
    const q = pr.get(r.empId); if (!q) { mm.push({ empId: r.empId, field: '(missing in portal output)', expected: '', actual: '' }); continue }
    if (r.uncertain.length) { uncertainSkipped++; continue }
    compared++
    for (const [a, b] of F) {
      const x = r[a], y = q[b]
      if (x == null || y == null) continue
      if (Math.abs(+x - +y) > (a === 'dock' || a === 'gross' ? 1 : 0)) mm.push({ empId: r.empId, name: r.name, grade: r.grade, field: a, expected: x, actual: y, days: a === 'late' ? r.lateDays : a === 'early' ? r.earlyDays : a === 'noOut' ? r.noOutDays : a === 'absent' || a === 'absentRaw' ? r.absentDays : undefined })
    }
  }
  const capMm = []
  for (const c of o.cap) { const q = (p.cap || []).find((x) => x.name === c.name); if (!q) continue; for (const k of ['advance', 'loan', 'purchases']) if (q.taken[k] !== c.expected.taken[k]) capMm.push({ case: c.name, line: k, expected: c.expected.taken[k], actual: q.taken[k] }) }
  const outFile = path.join(OUT, 'payroll-compare.json')
  fs.writeFileSync(outFile, JSON.stringify({ compared, uncertainSkipped, mismatches: mm, capMismatches: capMm }, null, 1))
  const byField = {}; for (const m of mm) byField[m.field] = (byField[m.field] || 0) + 1
  console.log(`compared ${compared} employees (${uncertainSkipped} skipped as uncertain): ${mm.length} mismatches ${JSON.stringify(byField)}, ${capMm.length} cap mismatches -> ${outFile}`)
}

main().catch((e) => { console.error(e); process.exit(1) })
