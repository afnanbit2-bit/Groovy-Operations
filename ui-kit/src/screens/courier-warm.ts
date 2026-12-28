import type { CourierVm } from '@/screens/CourierReports'

// A made-up Analytics tab, drawn once off-screen while the phone is idle (entry.tsx, warm()): the browser then has compiled every component the real
// Analytics tab needs before the person opens it. Nothing here is shown or sent anywhere; the names and numbers are invented. Typed as CourierVm so a
// change to the screen's data shape that forgets this file fails `npm run typecheck`.
const bucket = (i: number) => ({ label: 'Day ' + i, chart: 'D' + i, days: 1, dShip: 100 + i, dAmt: 250000 + i * 100, rShip: 8 + (i % 5), rAmt: 20000, net: 230000 + i * 100, rate: 8 + (i % 6), delta: i % 3 ? { pct: i, good: true } : { isNew: true } })
const rank = (n: string, i: number) => ({ name: n, dShip: 900 - i * 100, dAmt: 2000000 - i * 10000, rShip: 70 - i * 5, rate: 6 + i })

export const warmCourierVm: CourierVm = {
  tab: 'analytics', error: '', canExport: true, canEdit: true, page: 25, today: '2026-01-31',
  analytics: {
    rangeKey: '30d', from: '2026-01-01', to: '2026-01-31', mode: 'daily', empty: '', label: 'Jan 1 → Jan 31 · 31 days', cmp: 'vs Dec 1 → Dec 31', unit: '31 days',
    tiles: { dShip: 3000, dAmt: 7000000, rShip: 300, rAmt: 600000, net: 6400000, rate: 10, naDays: 0, rateDiff: 1, avg: 100, days: 31, bestVal: 150, bestDate: 'Jan 5', dDelta: { pct: 3, good: true }, rDelta: { pct: -2, good: true }, nDelta: { isNew: true } },
    buckets: Array.from({ length: 31 }, (_, i) => bucket(i)), brand: [rank('Brand A', 0), rank('Brand B', 1), rank('Brand C', 2)], courier: [rank('Courier A', 0), rank('Courier B', 1), rank('Courier C', 2)],
  },
}
