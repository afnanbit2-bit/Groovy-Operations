import { describe, expect, it } from 'vitest'
import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { COVERED_VIEWS, ROUTES } from '~/routes'
import { NAV_ITEMS } from '@hrm/nav'

describe('routes', () => {
  const views = readdirSync(resolve(__dirname, '../../hrm-portal/src/views')).filter((f) => f.endsWith('.vue')).map((f) => f.replace(/\.vue$/, ''))
  it('every hrm-portal view is accounted for', () => {
    expect(views.length).toBe(37)
    expect(views.filter((v) => !COVERED_VIEWS.has(v))).toEqual([])
  })
  it('every sidebar entry has a route and a view', () => {
    for (const i of NAV_ITEMS) expect(ROUTES.find((r) => r.path === '/' + i.id)?.view, i.id).toBeTruthy()
  })
  it('paths are unique', () => {
    const p = ROUTES.map((r) => r.path)
    expect(new Set(p).size).toBe(p.length)
  })
})
