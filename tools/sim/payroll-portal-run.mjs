// tools/sim/payroll-portal-run.mjs: what the PORTAL's own payroll engine says for the same people the oracle sampled (emulators only, synthetic data).
//   cd hrm-portal && ./node_modules/.bin/vite-node ../tools/sim/payroll-portal-run.mjs -- [--oracle payroll-oracle.json] [--out payroll-portal.json]
// It reads the emulator exactly as the portal's stores do (employees, hrm_policies/main, RTDB punches, approved leave, corrections, excuses, shift requests, leave adjustments),
// then calls the portal's real functions: logic/attendance.computeRange (the tally a payslip uses), payrollCore.pcoreComputeSlip (the pay), ppol.ppolCapLimit / ppolAllocate (the cap).
// No browser. Overtime pay is NOT produced here: the portal refuses to draft a payslip whose period has overtime ("ot-in-main", stores/payrollWriter.ts), so only the tally's overtime minutes exist.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.join(HERE, 'out')
const argv = process.argv.slice(2)
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d }
const FS_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080', DB_HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000'
if (!/^(127\.0\.0\.1|localhost):\d+$/.test(FS_HOST) || !/^(127\.0\.0\.1|localhost):\d+$/.test(DB_HOST)) throw new Error('refusing non-loopback emulator host')
process.env.FIRESTORE_EMULATOR_HOST = FS_HOST; process.env.FIREBASE_DATABASE_EMULATOR_HOST = DB_HOST
const { createRequire } = await import('node:module')
const req = createRequire(path.join(HERE, 'package.json'))
const admin = req('firebase-admin')
admin.initializeApp({ projectId: 'demo-grvy-sim', databaseURL: `http://${DB_HOST}?ns=demo-grvy-sim` })
const fsdb = admin.firestore(), rtdb = admin.database()

const A = await import('@/logic/attendance')
const Lv = await import('@/logic/leave')
const { pp, pc } = await import('@/logic/payAny')
const PP = await import('@/logic/ppol')

const oracle = JSON.parse(fs.readFileSync(path.join(OUT, arg('oracle', 'payroll-oracle.json')), 'utf8'))
const FROM = oracle.period.from, TO = oracle.period.to
const todayPkt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())
const withId = (d) => ({ _id: d.id, ...d.data() })
const pol = (await fsdb.collection('hrm_policies').doc('main').get()).data()
const emps = (await fsdb.collection('employees').get()).docs.map(withId)
const active = emps.filter((e) => e.status === 'active')
const leaveRows = (await fsdb.collection('leave_requests').get()).docs.map(withId)
const adjRows = (await fsdb.collection('leave_adjustments').get()).docs.map(withId)
const corrRows = (await fsdb.collection('attendance_corrections').get()).docs.map(withId)
const excRows = (await fsdb.collection('attendance_excuses').get()).docs.map(withId)
const srRows = (await fsdb.collection('shift_requests').where('status', '==', 'approved').get()).docs.map(withId)

const lpol = Lv.leavePolicy(pol)
const autoFrom = Lv.autoFromDay(lpol, FROM)
const loopFrom = autoFrom < FROM ? autoFrom : FROM
const data = {}
const days = []; for (let d = loopFrom; d <= TO; d = Lv.addDays(d, 1)) days.push(d)
await Promise.all(days.map(async (d) => { data[d] = (await rtdb.ref('attendance/' + d).get()).val() || null }))
// the same shapes the stores build (stores/attendance.ts): corrections / excuses keyed like the main app, leave as leaveMap
const C = await import('@/logic/corrections')
const S = await import('@/logic/shifts')
const corrMap = C.map ? C.map(corrRows.filter((r) => r.date >= loopFrom && r.date <= TO)) : {}
const excMap = S.excuseMap(excRows.filter((r) => r.date >= loopFrom && r.date <= TO))
const lmap = A.leaveMap(leaveRows, loopFrom, TO)
const range = A.computeRange({ employees: active, policies: pol, data, failed: [], corrMap, leave: lmap, excuses: excMap, shiftRequests: srRows, auto: { rows: leaveRows, adjustments: adjRows, from: autoFrom }, startDay: FROM, endDay: TO, today: todayPkt, collectAbsences: true })

pp.setLoadedPolicies(pol) // the portal's payroll stores do this on load (stores/payroll.ts:50): without it the early-leave / missing-out shims see no shift keys
const period = pp._payPeriodOf('monthly', FROM.slice(0, 8) + '01')
const rows = []
for (const o of oracle.rows) {
  const e = emps.find((x) => x._id === o.empId)
  const t = range.byEmp[o.empId] || {}
  let slip = null
  try { slip = pc.pcoreComputeSlip(e, t, pol, period, {}, { today: todayPkt }) } catch (err) { slip = { error: String(err && err.message) } }
  const ot = (t.otDays || [])
  rows.push({
    empId: o.empId, present: t.present, late: t.late, early: t.early, earlyDed: t.earlyDed, noOut: t.missingOut, noOutDed: t.missingOutDed, absentRaw: (t.absent || 0) + (t.leaveAuto || 0), leaveAuto: t.leaveAuto || 0, absent: t.absent,
    otWeekday: ot.filter((d) => d.k === 'weekday').reduce((a, d) => a + (d.m || 0), 0), sundayMinutes: ot.filter((d) => d.k !== 'weekday').reduce((a, d) => a + (d.m || 0), 0), otApprovedInTally: ot.reduce((a, d) => a + (d.a || 0), 0), otDays: ot.slice(0, 5),
    dock: slip && slip.absentDeduction, gross: slip && slip.grossSalary, net: slip && slip.netPayable, slipKeys: slip ? Object.keys(slip).slice(0, 60) : null, slipError: slip && slip.error,
  })
}
// cap: the REAL pcoreComputeSlip on synthetic employees (gross = basic, no absences), with the writer's context (_pindDedCtx: deductionPolicy, capDeductions, carryIn)
const polN = PP.ppolPolicy(pol)
const capPeriod = pp._payPeriodOf('monthly', '2026-11-01')
const cap = oracle.cap.map((c) => {
  const emp = { _id: 'EMP-CAP', name: 'Cap probe', basicSalary: c.gross, advanceBalance: c.adv, loanBalance: Math.max(c.due.loan * 3, 0), loanMonthlyDeduction: c.loanInst, status: 'active', payType: 'fixed', payCycle: 'monthly', joinDate: '2020-01-01' }
  let s = null
  try { s = pc.pcoreComputeSlip(emp, { present: 26, late: 0, absent: 0 }, pol, capPeriod, {}, { today: todayPkt, deductionPolicy: polN, capDeductions: true, carryIn: c.carry, purchasesDue: c.purch }) } catch (err) { s = { error: String(err && err.message) } }
  return { name: c.name, gross: s && s.grossSalary, limit: s && s.deductionDetail && s.deductionDetail.cap && s.deductionDetail.cap.limit, taken: { advance: s && s.advanceDeduction, loan: s && s.loanDeduction, purchases: s && s.purchasingDeduction }, error: s && s.error, problems: s && s.problems }
})
fs.writeFileSync(path.join(OUT, arg('out', 'payroll-portal.json')), JSON.stringify({ generatedAt: new Date().toISOString(), period: { from: FROM, to: TO }, rows, cap }, null, 1))
console.log(`portal engine: ${rows.length} employees -> out/${arg('out', 'payroll-portal.json')} (${rows.filter((r) => r.slipError).length} compute errors)`)
process.exit(0)
