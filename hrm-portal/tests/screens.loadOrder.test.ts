// Load order on Overtime and Reports: independent reads are started together instead of one after the other (the 4 to 6 second screens).
// Result checks live in the existing suites; here a gated attendance feed proves the other reads do not wait for the day reads.
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { pinMidMonthDay } from './pinDay'
import { createPinia, setActivePinia } from 'pinia'
import { __setSessionForTest } from '@/auth/session'
import { __setAdapterForTest, __setAttendanceSourceForTest } from '@/data/provider'
import { devFixtureAdapter } from '@/data/devFixtures'
import { devAttendanceSource } from '@/data/devAttendance'
import type { FakeAdapter } from '@/data/fakeAdapter'
import type { AttendanceSource } from '@/data/attendanceSource'
import { useOvertimeStore } from '@/stores/overtime'

pinMidMonthDay()

function gated() {
  const inner = devAttendanceSource()
  let open!: () => void
  const gate = new Promise<void>((r) => (open = r))
  const src: AttendanceSource = {
    kind: inner.kind,
    getDay: async (d) => (await gate, inner.getDay(d)),
    getPerson: (d, k) => inner.getPerson(d, k),
    getLive: () => inner.getLive(),
    getMeta: () => inner.getMeta(),
  } as AttendanceSource
  return { src, open }
}
const flush = () => new Promise((r) => setTimeout(r, 30))

describe('Overtime load order', () => {
  let f: FakeAdapter
  beforeEach(() => {
    vi.unstubAllEnvs()
    f = devFixtureAdapter({ floor: true })
    __setAdapterForTest(f)
    setActivePinia(createPinia())
    __setSessionForTest({ status: 'signedIn', uid: 'u-afnan', username: 'afnan', email: 'afnan@groovy.op', name: 'Afnan', title: '', role: 'owner', rawRole: 'owner', empId: null, source: 'claims', devSim: false } as never)
  })
  it('reads the approvals and the paid payslips while the month of attendance is still loading, and ends with the same data', async () => {
    const g = gated()
    __setAttendanceSourceForTest(g.src)
    const o = useOvertimeStore()
    const done = o.load()
    await flush()
    expect(o.status).toBe('loading')
    const cols = f.calls.map((c) => c.collection)
    expect(cols).toContain('overtime_approvals')
    expect(cols).toContain('payslips')
    g.open()
    await done
    expect(o.status).toBe('ready')
    expect(o.spans).not.toBeNull()
    expect(o.items.length).toBeGreaterThan(0)
  })
})
