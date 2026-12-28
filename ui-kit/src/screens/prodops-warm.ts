import type { ProdVm } from '@/screens/ProdOps'

// A made-up Overview, drawn once off-screen while the phone is idle (entry.tsx, warm()): the browser then has compiled every component the real
// Overview needs before the person opens it, so the real first draw is not the first run of that code. Nothing here is shown or sent anywhere;
// the names are invented. Typed as ProdVm so a change to the screen's data shape that forgets this file fails `npm run typecheck`.
const row = (i: number) => ({ id: 'PO-' + (9000 + i), fbKey: 'warm' + i, title: 'Sample item ' + i, stage: 'Stitching', stageKey: 'stitching', units: 120 + i, detail: 'Sample detail', kind: i % 2 ? 'late' : '', kindLabel: i % 2 ? 'Late' : '', mark: '' })
const tile = (id: string, i: number) => ({ id, label: 'Tile ' + id, scope: 'now', state: 'ok', value: String(10 + i), sub: 'sample', cap: '', count: 2, over: false, warn: '', lines: [{ text: 'line', flag: '' }], sum: 240, sumLabel: 'pieces', rows: [row(i), row(i + 1)], links: [] })
const chk = (id: string) => ({ id, label: 'Check ' + id, hint: '', note: '', state: 'ok', count: 0, unavailable: [], items: [] })

export const warmVm: ProdVm = {
  view: 'overview', title: 'Overview', blurb: '', viewChip: true,
  tabs: [{ id: 'overview', label: 'Overview' }, { id: 'monitor', label: 'Monitor' }, { id: 'calendar', label: 'Calendar' }, { id: 'reports', label: 'Reports' }, { id: 'health', label: 'Data health' }],
  healthCount: 0, loading: false, error: null, canOpenPO: true, canOpenQc: true, posError: null, legacy: null,
  tiles: ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => tile(id, i)),
  attention: { unavailable: null, rows: [row(1), row(2)], held: [], marked: [], note: '', noStart: 0, none: '', cap: '' },
  qc: { tol: 0, lotsVoided: 0, notes: [], canRetry: false, lines: [{ key: 'a', label: 'Line A', count: 1, lack: '', attention: false, rows: [row(1)] }, { key: 'b', label: 'Line B', count: 0, lack: '', attention: false, rows: [] }] },
  health: { loading: false, bad: [], notes: [], checks: [chk('a'), chk('b')], total: 0, anyUnavailable: false },
  quality: 'sample', sources: { failed: false, title: 'Sources', lines: [{ label: 'POs', name: 'pos', state: 'ok', text: 'read' }] },
}
