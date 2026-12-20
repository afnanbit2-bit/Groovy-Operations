// Create new department (hiring request form): the pure name rules and the merge into one list.
import { describe, it, expect } from 'vitest'
import * as D from '@/logic/departments'

describe('checkNewDept', () => {
  const list = ['Cutting', 'Stitching', 'Store Room']
  it('rejects a blank or spaces-only name', () => {
    expect(D.checkNewDept('', list)).toEqual({ ok: false, error: 'Enter a department name.' })
    expect(D.checkNewDept('   ', list)).toEqual({ ok: false, error: 'Enter a department name.' })
  })
  it('rejects a duplicate in any letter case, naming the spelling already in the list', () => {
    expect(D.checkNewDept('  stitching ', list)).toEqual({ ok: false, error: 'Stitching is already in the list. Pick it from the dropdown.' })
    expect(D.checkNewDept('STORE   room', list)).toEqual({ ok: false, error: 'Store Room is already in the list. Pick it from the dropdown.' })
  })
  it('accepts a new name and tidies the spaces', () => {
    expect(D.checkNewDept('  Embroidery   Unit ', list)).toEqual({ ok: true, name: 'Embroidery Unit' })
  })
  it('keeps names to 40 characters', () => {
    expect(D.checkNewDept('x'.repeat(41), list).ok).toBe(false)
    expect(D.checkNewDept('x'.repeat(40), list).ok).toBe(true)
  })
  it('no copy uses a dash', () => {
    for (const r of [D.checkNewDept('', list), D.checkNewDept('cutting', list), D.checkNewDept('x'.repeat(41), list)]) expect(JSON.stringify(r)).not.toMatch(/[\u2013\u2014]/)
  })
})

describe('mergeDepts', () => {
  it('joins lists, drops the same name in another case (first spelling wins), sorts A to Z', () => {
    expect(D.mergeDepts(['Stitching', 'Cutting'], ['stitching', 'Embroidery', '', '  '], ['CUTTING'])).toEqual(['Cutting', 'Embroidery', 'Stitching'])
  })
})

describe('stored document', () => {
  it('namesOf ignores anything that is not a list of text', () => {
    expect(D.namesOf(null)).toEqual([])
    expect(D.namesOf({ names: 'x' })).toEqual([])
    expect(D.namesOf({ names: ['A', 3, 'B'] })).toEqual(['A', 'B'])
  })
  it('buildDeptDoc sorts, de-duplicates and stamps', () => {
    expect(D.buildDeptDoc(['b', 'A', 'B'], 'afnan', 5)).toEqual({ names: ['A', 'b'], updatedBy: 'afnan', updatedAt: 5 })
  })
})
