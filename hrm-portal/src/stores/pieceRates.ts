// Piece rates, the rate card (Phase 6): pay_rates, integer paisa, created by an owner, never edited or deleted, a change is a NEW document with a later day, the only update is a void.
// Mirrors js/piece-rates.js ppieceRateAdd / ppieceRateVoid; the pure parts are logic/pieceRates.ts (parity-tested). The cutting master name and the reference income are on the
// employee form (owner-only keys). Reading is for owners and Mustafa (rules: pay_rates read). Writes run only with VITE_POLICY_WRITE (default ON, =off turns it off; the gate refuses it too).
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { todayKarachi } from '@/logic/leave'
import * as P from '@/logic/pieceRates'
import { fail, ok, refused, useActor, logActivity } from './p6'
import type { Done } from './leave'

export const usePieceRatesStore = defineStore('pieceRates', () => {
  const store = useStore()
  const who = useActor()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const rows = ref<Array<Record<string, any>>>([])
  const busy = ref(false)
  const writeOn = computed(() => who.on('policyWrite'))
  const isOwner = computed(() => who.isOwner.value && !who.readOnly.value)
  const canView = computed(() => who.isStaff.value && (who.isOwner.value || who.u.value === 'mustafa' || who.session.has('opm', 'ppr', 'pcl')))
  const dayTick = ref(0)
  const today = computed(() => (dayTick.value, todayKarachi())) // re-read on every load; the writes call todayKarachi() when they run
  const view = computed(() => P.ppieceRatesView(rows.value, today.value))

  async function load(force = false) {
    if (!force && status.value === 'ready') return
    status.value = 'loading'
    dayTick.value++
    try {
      rows.value = (await store.value.listRaw<Record<string, any>>('Pay Rate', {}, { fresh: true })).map((r) => ({ ...r, id: r._id }))
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
    }
  }
  const guard = (): Done | null => {
    if (!isOwner.value) return fail('Only an owner can change the rate card.')
    if (!writeOn.value) return fail('Saving here needs the switch turned on first (VITE_POLICY_WRITE). Nothing was changed. Use GRVY Ops, Policy Engine, for now.')
    return null
  }
  async function add(input: Record<string, unknown>): Promise<Done> {
    const g = guard()
    if (g) return g
    const now = Date.now()
    const c: { ok: boolean; error?: string; data: Record<string, any> } = P.ppieceRateClean(input, { now, by: who.u.value, byName: who.name.value }) as any
    if (!c.ok) return fail(c.error || 'Not saved.')
    busy.value = true
    try {
      const fresh = (await store.value.listRaw<Record<string, any>>('Pay Rate', {}, { fresh: true })).map((r) => ({ ...r, id: r._id }))
      const dup = P.ppieceRatesDuplicate(fresh, c.data)
      if (dup) return fail('There is already a rate for ' + (c.data.articleCode || 'all articles') + ' from ' + c.data.effectiveFrom + '. To change it, add a new rate with a later date, or void the old one first.')
      const id = await store.value.addStaff('Pay Rate', () => ({ ...c.data, createdAt: now }))
      rows.value = [...fresh, { ...c.data, createdAt: now, id, _id: id }]
      await logActivity('Piece rate added', (c.data.articleCode || 'all articles') + ' · per ' + c.data.unit + ' · from ' + c.data.effectiveFrom, who.actor.value, who.session.title.value)
      return ok('Rate added.')
    } catch (e) {
      return refused(e)
    } finally {
      busy.value = false
    }
  }
  async function voidRate(id: string, reasonRaw: string): Promise<Done> {
    const g = guard()
    if (g) return g
    const why = String(reasonRaw || '').replace(/\s+/g, ' ').trim()
    if (!why) return fail('A reason is required.')
    if (why.length > P.PRATE_REASON_MAX) return fail('The reason must be ' + P.PRATE_REASON_MAX + ' characters or fewer.')
    busy.value = true
    try {
      const patch = { status: 'void', voidReason: why, voidedBy: who.u.value, voidedAt: Date.now() }
      let was: Record<string, any> | null = null
      await store.value.transactStaff(async (tx) => {
        const d = await tx.get('Pay Rate', id)
        if (!d) throw new Error('That rate was not found.')
        if (d.status !== 'active') throw new Error('That rate is already void.')
        was = d
        tx.update('Pay Rate', id, patch)
      })
      rows.value = rows.value.map((r) => (r._id === id ? { ...r, ...patch } : r))
      const w = was as unknown as Record<string, any>
      await logActivity('Piece rate voided', (w?.articleCode || 'all articles') + ' · from ' + (w?.effectiveFrom || '?'), who.actor.value, who.session.title.value)
      return ok('Rate voided.')
    } catch (e) {
      return refused(e)
    } finally {
      busy.value = false
    }
  }
  return { status, rows, busy, writeOn, isOwner, canView, today, view, load, add, voidRate }
})
