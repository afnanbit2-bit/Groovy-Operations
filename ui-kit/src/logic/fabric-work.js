// Fabric In and Returns screens of the new kit: the plain logic. No React, no DOM, no Firebase
// (tests/kit-fabric-work.test.js imports this under node and compares it with what today's js/fabric.js submitFabricIn and submitFabRetSupplier say and send).
// View models only: form state, the checks (same words as today's toasts), and the records those writers build. It does not allocate a lot or a FAB number,
// and it does not save stock: _allocFabLot / _fabInvUpsert in js/fabric.js stay the only writers. `by`, `ts` are arguments; nothing here reads a clock or a session.

/** Today's _fabUnitForSupplier: Daniyal Twill is bought by the metre, everyone else by the kilo. */
export const unitForSupplier = (supplier) => ((supplier || '').toLowerCase().includes('daniyal twill') ? 'm' : 'kg')


/** Today's submitFabricIn header and roll checks, in today's order. form = {supplier,date,fabType,gsmText,color,notes}; rows = [{weightText,gsmText,qcPassed}].
 * Returns {ok:false,error} or {ok:true,header,unit,rows:[{weight,gsm,qcPassed}]}. */
export function fabricInCheck(form, rows) {
  const supplier = (form.supplier || '').trim()
  const date = form.date || ''
  const fabType = form.fabType || ''
  const gsm = parseInt(form.gsmText) || 0
  const color = (form.color || '').trim()
  const notes = (form.notes || '').trim()
  if (!supplier || !fabType || !gsm || !color) return { ok: false, error: 'Supplier, fabric type, GSM and color are required.' }
  const clean = rows.map((r) => ({ weight: parseFloat(r.weightText) || 0, gsm: parseInt(r.gsmText) || gsm, qcPassed: !!r.qcPassed }))
  if (!clean.length) return { ok: false, error: 'Add at least one roll.' }
  if (clean.some((r) => !(r.weight > 0))) return { ok: false, error: 'Every roll needs a weight above 0.' }
  if (clean.some((r) => !(r.gsm > 0))) return { ok: false, error: 'Every roll needs a GSM.' }
  return { ok: true, header: { supplier, date, fabType, gsm, color, notes }, unit: unitForSupplier(supplier), rows: clean }
}
/** The roll records of a receipt once the lot (so fabCode) is known: codes FABCODE-R01, R02... */
export function fabricInRolls(fabCode, rows, unit, by, ts) {
  return rows.map((r, i) => {
    const rollCode = `${fabCode}-R${String(i + 1).padStart(2, '0')}`
    return { rollCode, rollNumber: rollCode, weight: r.weight, gsm: r.gsm, unit, qcPassed: r.qcPassed, qcBy: r.qcPassed ? by : '', qcAt: r.qcPassed ? ts : null }
  })
}
export const totalWeightOf = (rolls) => parseFloat(rolls.reduce((s, r) => s + r.weight, 0).toFixed(2))
/** The receipt record (today's buildReceipt). `fabId` is the minted FAB number. */
export function fabricInReceipt({ fabId, fabCode, ts, header, by, unit, rolls }) {
  return { id: fabId, fabCode, ts, supplier: header.supplier, date: header.date, fabType: header.fabType, gsm: header.gsm, color: header.color, receivedBy: by, notes: header.notes, unit, totalWeight: totalWeightOf(rolls), rollsCount: rolls.length, rolls }
}
/** The stock update asked for (today's _fabInvUpsert call, without the mintDoc functions). */
export function fabricInUpsertArgs(header, unit, rolls) {
  return { fabType: header.fabType, gsm: header.gsm, color: header.color, unit, addRolls: rolls.map((r) => ({ rollCode: r.rollCode, weight: r.weight, gsm: r.gsm, unit: r.unit })), sourceCol: 'fabricin', note: `Receipt from ${header.supplier}` }
}
/** What the Fabric In screen shows while typing: roll count and total. rows = checked rows. */
export function fabricInSummary(rows) { return { rolls: rows.length, total: totalWeightOf(rows.map((r) => ({ weight: parseFloat(r.weightText) || 0 }))) } }

/** Today's submitFabRetSupplier: refuse without a reason or a ticked roll, then group by stock key. ticked = [{key,roll,supplier}]. */
export function supplierReturnCheck({ reason, note, ticked }) {
  if (!reason) return { ok: false, error: 'Select a reason.' }
  if (!ticked.length) return { ok: false, error: 'Tick at least one roll.' }
  const n = (note || '').trim()
  const fullReason = n ? `${reason} \u2014 ${n}` : reason
  const byKey = {}
  ticked.forEach((t) => {
    byKey[t.key] = byKey[t.key] || { codes: [], suppliers: [] }
    byKey[t.key].codes.push(t.roll)
    if (t.supplier && byKey[t.key].suppliers.indexOf(t.supplier) < 0) byKey[t.key].suppliers.push(t.supplier)
  })
  return { ok: true, fullReason, byKey, count: ticked.length }
}
/** One stock update per group (today's _fabInvUpsert call). stocks = the inventory rows; groups without a stock are skipped, as today. */
export function supplierReturnCalls(check, stocks, by) {
  const out = []
  for (const key of Object.keys(check.byKey)) {
    const s = stocks.find((x) => x._id === key || x.id === key)
    if (!s) continue
    const sup = check.byKey[key].suppliers.join(', ') || 'unknown supplier'
    out.push({ fabType: s.fabType, gsm: s.gsm, color: s.color, unit: s.unit || 'kg', supplierReturnRollCodes: check.byKey[key].codes, reason: check.fullReason, note: `Returned to ${sup} \u2014 ${check.fullReason} \u00b7 by ${by}`, sourceCol: 'fabric_returns', sourceId: 'supplier-return' })
  }
  return out
}
