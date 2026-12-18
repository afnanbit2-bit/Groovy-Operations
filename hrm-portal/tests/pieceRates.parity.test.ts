// src/logic/pieceRates.ts against the ORIGINAL js/piece-core.js + js/piece-rates.js (one vm context, as the browser shares one scope).
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext, createContext } from 'node:vm'
import { resolve } from 'node:path'
import * as P from '@/logic/pieceRates'

const root = resolve(__dirname, '../..')
const ctx: any = { module: { exports: {} }, console, Date, Math, JSON, Object, Array, String, Number, isNaN, parseInt, parseFloat, RegExp, Set, Map, Promise, navigator: { onLine: true }, window: {}, Symbol, Infinity, Error }
createContext(ctx)
for (const f of ['js/piece-core.js', 'js/piece-rates.js']) runInNewContext(readFileSync(resolve(root, f), 'utf8'), ctx)
const j = (x: unknown) => JSON.parse(JSON.stringify(x === undefined ? null : x))

const RATES: any[] = [
  { id: 'a', operation: 'cutting', articleCode: '', unit: 'piece', ratePaisa: 250, effectiveFrom: '2026-11-01', status: 'active', createdAt: 1 },
  { id: 'b', operation: 'cutting', articleCode: 'JK-01', unit: 'dozen', ratePaisa: 3000, effectiveFrom: '2026-12-01', status: 'active', createdAt: 2 },
  { id: 'c', operation: 'cutting', articleCode: 'JK-01', unit: 'dozen', ratePaisa: 3200, effectiveFrom: '2027-01-01', status: 'active', createdAt: 3 },
  { id: 'd', operation: 'cutting', articleCode: '', unit: 'piece', ratePaisa: 200, effectiveFrom: '2026-11-01', status: 'void', voidReason: 'typo', createdAt: 4 },
  { id: 'e', operation: 'cutting', articleCode: '', unit: 'piece', ratePaisa: 260, effectiveFrom: '2026-11-01', status: 'active', createdAt: 5 },
  { id: 'f', operation: 'cutting', articleCode: 'X', unit: 'bad', ratePaisa: 1.5, effectiveFrom: 'nope', status: 'active', createdAt: 6 },
  { id: 'g', operation: 'sewing', articleCode: '', unit: 'piece', ratePaisa: 10, effectiveFrom: '2026-01-01', status: 'active' },
]
describe('piece rates parity', () => {
  it('parse and text', () => {
    for (const t of ['2.5', '2.50', '2', '0', '0.00', '0.01', '2.555', '-1', '1e3', '', ' 3 ', 'abc', '100000', '100000.01', '99999.99', 2.5, NaN, null, undefined, {}, '1,000']) expect(j(P.ppieceRateParseRupees(t))).toEqual(j(ctx.ppieceRateParseRupees(t)))
    for (const [v, u] of [[250, 'piece'], [250, 'dozen'], [1234567, undefined], [5, ''], [-1, 'piece'], [1.5, 'piece'], ['x', 'piece'], [0, 'piece']] as any) expect(P.ppieceRatePaisaText(v, u)).toBe(ctx.ppieceRatePaisaText(v, u))
  })
  it('clean, duplicate, alias', () => {
    const ins: any[] = [undefined, {}, { articleCode: 'jk-01', unit: 'piece', rate: '2.5', effectiveFrom: '2026-12-17', note: ' hi ' }, { articleCode: 'a', unit: 'piece', rate: '2' }, { unit: 'x', rate: '2', effectiveFrom: '2026-12-17' },
      { unit: 'dozen', ratePaisa: 300, effectiveFrom: '2026-12-17' }, { unit: 'dozen', ratePaisa: 0, effectiveFrom: '2026-12-17' }, { unit: 'dozen', rate: '2', effectiveFrom: '2026-02-30' }, { unit: 'dozen', rate: '2', effectiveFrom: '2026-12-17', note: 'n'.repeat(201) }]
    for (const i of ins) expect(j(P.ppieceRateClean(i, { now: 5, by: 'afnan', byName: 'Afnan' }))).toEqual(j(ctx.ppieceRateClean(i, { now: 5, by: 'afnan', byName: 'Afnan' })))
    for (const d of [{ operation: 'cutting', articleCode: '', effectiveFrom: '2026-11-01' }, { operation: 'cutting', articleCode: 'Z', effectiveFrom: '2026-11-01' }]) expect(j(P.ppieceRatesDuplicate(RATES, d))).toEqual(j(ctx.ppieceRatesDuplicate(RATES, d)))
    for (const t of ['', '  Ali   Raza ', 'x'.repeat(41), 'Ali']) expect(j(P.ppieceAliasClean(t))).toEqual(j(ctx.ppieceAliasClean(t)))
  })
  it('view and lookup', () => {
    for (const today of ['2026-10-01', '2026-11-15', '2026-12-17', '2027-02-01']) {
      expect(j(P.ppieceRatesView(RATES, today))).toEqual(j(ctx.ppieceRatesView(RATES, today)))
      for (const art of ['', 'JK-01', 'jk-01', 'ZZ']) expect(j(P.ppieceRateFor(RATES, 'cutting', art, today))).toEqual(j(ctx.ppieceRateFor(RATES, 'cutting', art, today)))
    }
    expect(j(P.ppieceRatesView([], '2026-12-17'))).toEqual(j(ctx.ppieceRatesView([], '2026-12-17')))
  })
})
