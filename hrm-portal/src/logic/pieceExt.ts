// @ts-nocheck
// The mark-paid extension for PIECE payslips: a port of PIND_PIECE_EXT, _pindPassRow, _pindPoTag and _pindPieceLines of js/payroll-individual.js (read in full; the
// original lives in the browser file and cannot be loaded alone because it reads the page's `db`). Changes from the original, and only these:
//   - the employees it re-reads come from `emps` (the page list the store passes in, the original reads the `allEmployees` global);
//   - a lock is created with tx.set on the transaction handed to writes(), exactly as the original does with `tx.set(doc(db,'piece_paid',id), ...)`;
//   - `session.u` is `actorU`.
// A document snapshot is {id, exists(), data()}. tests/payroll.writer.write.test.ts drives it against the fake adapter and checks every refusal.
import { PCORE_PIECE_TEXT } from './payrollCore'
import { PIND_PIECE_TEXT } from './payIndividual'
import { ppieceKey, ppiecePoKey, ppieceDayOf, ppieceQty, ppieceArticleKey, ppieceAliasEligible, ppieceAliasMap, ppieceSlipProblems } from './pieceCore'

export const PIND_PIECE_MAX_PASSES = 150
export function _pindPassRow(data, id) { return Object.assign({}, data, { id: id, _id: id }) }
export function _pindPoTag(x) { const k = ppiecePoKey(x); return k !== null ? k : String(x == null ? '' : x).trim() }
function _pindPieceLines(live) { return Array.isArray(live && live.pieceLines) ? live.pieceLines.filter((l) => l && typeof l === 'object') : [] }

export function pindPieceExt(getEmps, actorU) {
  return {
    id: 'piece',
    wants(live) { return !!live && typeof live === 'object' && live.payType === 'piece' && Array.isArray(live.piecePassIds) },
    preIds(live) {
      const uniq = (a) => a.filter((x, i) => a.indexOf(x) === i)
      const lines = _pindPieceLines(live)
      const ids = uniq(live.piecePassIds.map(String))
      const poKeys = []
      lines.forEach((l) => (Array.isArray(l.passes) ? l.passes : []).forEach((p) => { const k = p && ppiecePoKey(p.poId); if (k && poKeys.indexOf(k) < 0) poKeys.push(k) }))
      const emps = [String(live.employeeId || '')].concat((getEmps() || []).filter((e) => e && e._id && (e.payType === 'piece' || e.cutMasterAlias)).map((e) => String(e._id)))
      return { gatepasses: ids, piece_paid: ids, pay_rates: uniq(lines.map((l) => String(l.rateId || '')).filter(Boolean)), pos: poKeys, employees: uniq(emps).slice(0, 190) }
    },
    check(live, snaps, ctx) {
      const refuse = (code, message, short) => ({ code, message: message || PIND_PIECE_TEXT[code] || code, short: short || message || PIND_PIECE_TEXT[code] || code })
      const ex = snaps.employees[live.employeeId]
      if (!ex || !ex.exists()) return refuse('passes-changed', "This payslip's employee record is gone. Nothing was paid.")
      const emp = Object.assign({}, ex.data(), { _id: live.employeeId })
      const list = []
      Object.keys(snaps.employees).forEach((id) => {
        const s = snaps.employees[id]
        if (s && s.exists() && id !== live.employeeId) { const d = Object.assign({}, s.data(), { _id: id }); if (ppieceAliasEligible(d)) list.push(d) }
      })
      list.push(Object.assign({}, emp, { status: 'active', payType: 'piece' }))
      const aliasMap = ppieceAliasMap(list)
      const pr = ppieceSlipProblems(live, emp, { periodStart: ctx.period.periodStart, periodEnd: ctx.period.periodEnd }, { aliasMap })
      if (pr.refuse.length) return refuse(pr.refuse[0], (PCORE_PIECE_TEXT[pr.refuse[0]] || pr.refuse[0]) + ' Nothing was paid. Set it back to a draft, recalculate it and approve it again.')
      const ids = live.piecePassIds.map(String)
      for (const id of ids) {
        const lk = snaps.piece_paid[id]
        if (lk && lk.exists()) return refuse('piece-already-paid', 'Gate pass ' + id + ' was already paid on payslip ' + String((lk.data() || {}).slipId || 'another payslip') + '. Nothing was paid.', 'a gate pass was already paid on another payslip')
      }
      const key = live.pieceAliasKey
      for (const l of _pindPieceLines(live)) {
        const rs = snaps.pay_rates[l.rateId]
        const rd = rs && rs.exists() ? rs.data() : null
        if (!rd || rd.status !== 'active' || rd.ratePaisa !== l.ratePaisa || rd.unit !== l.unit) return refuse('passes-changed', PIND_PIECE_TEXT['passes-changed'] + ' (the rate was voided or changed)', 'a rate on this payslip changed — recalculate')
        for (const p of l.passes) {
          const gs = snaps.gatepasses[p.gpId]
          const g = gs && gs.exists() ? _pindPassRow(gs.data(), gs.id) : null
          const q = g ? ppieceQty(g) : { qty: null }
          if (!g || g.gpType !== 'fabric' || ppieceKey(g.cutMaster) !== key || ppieceDayOf(g) !== p.day || q.qty !== p.qty || ppieceArticleKey(g.articleCode) !== ppieceArticleKey(l.articleCode) || _pindPoTag(g.poId) !== _pindPoTag(p.poId))
            return refuse('passes-changed', PIND_PIECE_TEXT['passes-changed'], 'a gate pass was edited since the payslip was made — recalculate')
          const pk = ppiecePoKey(g.poId), ps = pk ? snaps.pos[pk] : null
          if (ps && ps.exists() && String((ps.data() || {}).poStatus == null ? '' : ps.data().poStatus).trim() === 'cancelled')
            return refuse('passes-changed', PIND_PIECE_TEXT['passes-changed'] + ' (PO ' + pk + ' was cancelled)', 'a purchase order was cancelled — recalculate')
        }
      }
      return null
    },
    writes(tx, live, snaps, ctx) {
      const qty = {}
      _pindPieceLines(live).forEach((l) => l.passes.forEach((p) => { qty[p.gpId] = p.qty }))
      live.piecePassIds.map(String).forEach((id) => {
        tx.set('Piece Paid', id, { gpId: id, slipId: ctx.slipId, employeeId: live.employeeId, qty: qty[id] === undefined ? 0 : qty[id], paidAt: ctx.now, by: actorU || '' })
      })
      return []
    },
  }
}
