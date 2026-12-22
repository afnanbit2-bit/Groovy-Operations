import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join } from 'node:path'

// 18 Dec 2026: a PAID payslip must never be deletable (firestore.rules refuses it; this keeps the code honest too).
// Source checks: nothing in hrm-portal/src deletes a Firestore document at all, and the one legacy delete of payslips in js/hrm.js
// (the deprecated _payWriteRun) skips paid slips.
const root = resolve(__dirname, '../..')
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|vue|js)$/.test(n) ? [p] : []
  })
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')

describe('no portal code path deletes a payslip', () => {
  const files = walk(resolve(root, 'hrm-portal/src'))
  it('scans a real source tree', () => {
    expect(files.length).toBeGreaterThan(20)
  })
  it('no deleteDoc import or call anywhere in hrm-portal/src except the Firestore adapter\'s one remove()', () => {
    const hits = files.filter((f) => /\bdeleteDoc\b/.test(strip(readFileSync(f, 'utf8')))).map((f) => f.slice(root.length + 1))
    expect(hits).toEqual(['hrm-portal/src/data/firestoreAdapter.ts'])
  })
  it('that remove() deletes loan_requests and nothing else (a worker withdrawing their own loan request), and is called only by ScopedStore.deleteOwnDoc', () => {
    const a = strip(readFileSync(resolve(root, 'hrm-portal/src/data/firestoreAdapter.ts'), 'utf8'))
    expect(a.match(/\bdeleteDoc\s*\(/g)).toHaveLength(1)
    expect(a).toMatch(/if \(col !== 'loan_requests'\) throw/)
    const callers = files.filter((f) => /\.remove\(\s*(?:def\.collection|['"])/.test(strip(readFileSync(f, 'utf8')))).map((f) => f.slice(root.length + 1))
    expect(callers).toEqual(['hrm-portal/src/data/scope.ts'])
  })
  it('no batch / transaction delete of a document', () => {
    const hits = files.filter((f) => {
      const c = strip(readFileSync(f, 'utf8'))
      return /\b(?:batch|b|tx|transaction|wb)\.delete\s*\(\s*(?:doc|ref)/.test(c)
    })
    expect(hits).toEqual([])
  })
  it('payslip writers only use setDoc / updateDoc / tx.set / tx.update', () => {
    const c = strip(readFileSync(resolve(root, 'hrm-portal/src/stores/payrollWriter.ts'), 'utf8'))
    expect(/doc\([^)]*['"]payslips['"][^)]*\)\s*\)?\s*\.delete|\.delete\(\s*doc\([^)]*payslips/.test(c)).toBe(false)
  })
})

describe('legacy js/hrm.js: the deprecated _payWriteRun deletes only unpaid stray payslips', () => {
  const src = readFileSync(resolve(root, 'js/hrm.js'), 'utf8')
  const deletes = [...src.matchAll(/tx\.delete\(\s*doc\(db,\s*'payslips'/g)]
  it('there is exactly one payslip delete', () => {
    expect(deletes.length).toBe(1)
  })
  it('it is reached only after the live slip is found and a paid slip is kept', () => {
    const at = deletes[0].index as number
    const before = src.slice(Math.max(0, at - 260), at)
    expect(before).toMatch(/if\(!sSnaps\[i\]\.exists\(\)\)return;/)
    expect(before).toMatch(/if\(live\.status==='paid'\)\{kept\.push\(\{\.\.\.live,_id:s\._id\}\);return;\}/)
  })
})
