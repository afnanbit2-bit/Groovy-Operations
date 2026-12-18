import { describe, it, expect } from 'vitest'
// @ts-expect-error plain .mjs helper shared with the generator script
import { extractUserDefs } from '../scripts/userdefs-extract.mjs'
import { USER_DEFS } from '@/auth/userDefs'

// The portal derives a role from the email until custom claims exist. This fails if js/auth.js USER_DEFS and the
// committed src/auth/userDefs.ts ever differ. Fix: `npm run gen:userdefs` in hrm-portal/ and commit the result.
describe('USER_DEFS parity with js/auth.js', () => {
  it('has the same accounts, emails, names, roles and titles', () => {
    const src = (extractUserDefs() as any[]).map((d) => ({ u: d.u, email: String(d.email).toLowerCase(), name: d.name, role: d.role, title: d.title }))
    expect(USER_DEFS).toEqual(src)
  })
})
