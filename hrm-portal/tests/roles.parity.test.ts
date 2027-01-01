import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
// @ts-expect-error plain .mjs generator script
import { roleCopies } from '../scripts/gen-roles.mjs'
import * as T from '@/auth/rolesTable'

// The portal reads the same role table as the main app and the functions. Fix a failure with `npm run gen:roles` and commit the result.
const ROOT = path.resolve(__dirname, '../..')
const R = createRequire(import.meta.url)(path.join(ROOT, 'js/roles-core.js'))

describe('role table parity with js/roles-core.js', () => {
  it('the committed file is what the generator makes', () => {
    const want = (roleCopies() as { file: string; text: string }[]).find((c) => c.file.endsWith('rolesTable.ts'))!
    expect(readFileSync(path.join(ROOT, want.file), 'utf8').replace(/\r\n/g, '\n')).toBe(want.text)
  })
  it('has the same table and conflicts', () => {
    expect(T.ROL_TABLE).toEqual(R.ROL_TABLE)
    expect(T.ROL_CONFLICTS).toEqual(R.ROL_CONFLICTS)
  })
  it('answers the same for every role', () => {
    const codes = T.ROL_TABLE.map((x) => x.code)
    for (const a of codes) {
      expect(T.rolByCode(a)).toEqual(R.rolByCode(a))
      for (const b of codes) {
        expect(T.rolConflict([a, b])).toEqual(R.rolConflict([a, b]))
        expect(T.rolHas([a], b)).toBe(a === b && !T.rolIsLabel(a))
        for (const self of [true, false]) expect(T.rolCanGrant([a], b, { self })).toBe(R.rolCanGrant([a], b, { self }))
      }
    }
  })
  it('leaves labels out of every check', () => {
    expect(T.ROL_TABLE.filter((x) => x.kind === 'label').map((x) => x.code)).toEqual(['bnd', 'fac'])
    expect(T.rolCodes({ r: ['bnd', 'fac', 'str'] })).toEqual(['str'])
  })
  it('reads damaged claims as no role', () => {
    for (const c of [null, undefined, 'own', { r: 'own' }, { r: [1, 'zzz'] }]) expect(T.rolCodes(c)).toEqual([])
    expect(T.rolCodes({ r: ['qcc', 'own', 'qcc'] })).toEqual(['own', 'qcc'])
  })
})
