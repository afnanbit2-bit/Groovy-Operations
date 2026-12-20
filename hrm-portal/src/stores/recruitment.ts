// Recruitment (Phase 5): openings, candidates, interviews, onboarding checklists. Owners and managers only (the screens, the nav, the router and the proposed rules all
// agree; a worker session is refused by ScopedStore before any request leaves the browser). Reads go through ScopedStore. EVERY write needs VITE_RECRUITMENT_WRITE
// (always on in the localhost simulation) AND the proposed rules (rules/recruitment.rules.txt) to be published; the gate (data/gate.ts) refuses a write too. Nothing here
// touches employees, payroll or attendance. Candidate data stays in these four collections: no upload, no outside service.
import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStore } from '@/data/provider'
import { isDenied } from '@/data/types'
import { storedRow } from '@/data/registry'
import { useSession } from '@/auth/session'
import { featureOn } from '@/config/flags'
import { todayKarachi } from '@/logic/leave'
import * as R from '@/logic/recruitment'
import type { Done } from './leave'
import { usePending, optimistic } from './p6'
import { isActiveEmployee } from '@/logic/active'
import { mergeDepts } from '@/logic/departments'
import { useDepartmentsStore } from './departments'

const fail = (message: string): Done => ({ ok: false, message })
export const WRITE_OFF = 'Saving here is switched off until the switch is turned on (VITE_RECRUITMENT_WRITE) and the recruitment rules are published. Nothing was changed.'

export interface Person {
  id: string
  name: string
  designation: string
  department: string
  grade: string
  joined: string
  status: string
}

type Row = Record<string, unknown>
const asDoc = <T>(doctype: string, r: Row): T => {
  const x = storedRow<T & { _id?: string }>(doctype, r)
  return x as T
}

export const useRecruitmentStore = defineStore('recruitment', () => {
  const store = useStore()
  const session = useSession()
  const deptStore = useDepartmentsStore()
  const status = ref<'idle' | 'loading' | 'ready' | 'denied' | 'error'>('idle')
  const openings = ref<R.OpeningDoc[]>([])
  const cands = ref<R.CandidateDoc[]>([])
  const ivs = ref<R.InterviewDoc[]>([])
  const lists = ref<R.ChecklistDoc[]>([])
  const template = ref<R.TemplateDoc | null>(null)
  const people = ref<Person[]>([])

  const isStaff = computed(() => session.role.value !== 'worker')
  const isOwner = computed(() => session.role.value === 'owner')
  const writeOn = computed(() => featureOn('recruitmentWrite', { dev: session.isDev.value, readOnly: session.isQa.value }))
  /** `today` is re-read on every load, and the writes below call todayKarachi() at the moment they run, so a page left open across midnight never judges by yesterday */
  const dayTick = ref(0)
  const today = computed(() => (dayTick.value, todayKarachi()))
  const templateItems = computed<R.TemplateItem[]>(() => (template.value ? template.value.items : R.DEFAULT_TEMPLATE))
  const departments = computed(() => mergeDepts(Object.keys(R.DEPT_SHIFT), people.value.map((p) => p.department), deptStore.extras))
  /** People of grade P3 and above: who can interview, review applications and be a manager to report to. */
  const seniors = computed(() => R.interviewerNames(people.value.map((p) => ({ name: p.name, grade: p.grade, status: p.status }))))
  const openingOf = (id: string) => openings.value.find((o) => o._id === id)
  const candOf = (id: string) => cands.value.find((c) => c._id === id)
  const ctx = (): R.Ctx => {
    const now = Date.now()
    return { now, today: todayKarachi(now), by: session.username.value || '', byName: session.name.value || '' }
  }

  async function load(force = false) {
    if (!isStaff.value) return
    if (!force && (status.value === 'ready' || status.value === 'loading')) return
    status.value = 'loading'
    dayTick.value++
    const s = store.value
    try {
      const [o, c, i, t] = await Promise.all([
        s.list<Row>('Job Opening'),
        s.list<Row>('Job Applicant'),
        s.list<Row>('Interview'),
        s.list<Row>('Onboarding Task'),
      ])
      openings.value = o.map((r) => asDoc<R.OpeningDoc>('Job Opening', r)).sort((a, b) => b.createdAt - a.createdAt)
      cands.value = c.map((r) => asDoc<R.CandidateDoc>('Job Applicant', r)).sort((a, b) => (a.applied < b.applied ? 1 : a.applied > b.applied ? -1 : b.createdAt - a.createdAt))
      ivs.value = i.map((r) => asDoc<R.InterviewDoc>('Interview', r))
      const all = t.map((r) => asDoc<{ _id?: string; kind?: string }>('Onboarding Task', r))
      template.value = (all.find((x) => x._id === R.TEMPLATE_ID && x.kind === 'template') as unknown as R.TemplateDoc) || null
      lists.value = all.filter((x) => x.kind === 'hire') as unknown as R.ChecklistDoc[]
      status.value = 'ready'
    } catch (e) {
      status.value = isDenied(e) ? 'denied' : 'error'
      return
    }
    void deptStore.load()
    // The employee list only feeds pickers (departments, interviewers, who to start onboarding for); a refusal leaves the pickers plain.
    try {
      const emps = await s.list<Row>('Employee Staff')
      people.value = emps
        .map((r) => storedRow<Row>('Employee Staff', r))
        .map((e) => ({ id: String(e._id), name: String(e.name || ''), designation: String(e.designation || ''), department: String(e.department || ''), grade: String(e.paygrade || ''), joined: String(e.joinDate || ''), status: String(e.status || 'active') }))
        .filter((p) => p.name)
    } catch {
      people.value = []
    }
  }

  function gate(ownerOnly: boolean, what: string): Done | null {
    if (!isStaff.value) return fail('Owners and managers only.')
    if (ownerOnly && !isOwner.value) return fail(`Only owners can ${what}.`)
    if (!writeOn.value) return fail(WRITE_OFF)
    return null
  }
  const refused = (e: unknown, nothing = 'Not saved') => fail(isDenied(e) ? `${nothing}: the recruitment rules are not published yet, or this login is not allowed.` : `${nothing}: ${(e as Error).message || 'try again'}`)
  const pendingIds = usePending()
  const put = <T extends { _id?: string }>(arr: T[], doc: T) => {
    const i = arr.findIndex((x) => x._id === doc._id)
    return i >= 0 ? arr.map((x, j) => (j === i ? doc : x)) : [doc, ...arr]
  }
  const stripId = <T extends object>(d: T) => {
    const { _id, ...rest } = d as T & { _id?: string }
    void _id
    return rest as Record<string, unknown>
  }
  async function fresh<T>(doctype: string, id: string): Promise<T | null> {
    const raw = await store.value.get<Row>(doctype, id).catch(() => null)
    return raw ? asDoc<T>(doctype, raw) : null
  }
  /** A read of the stored document that THROWS when it cannot be read (so a failed read is never taken for "missing"). */
  async function strict<T>(doctype: string, id: string): Promise<T | null> {
    const raw = await store.value.get<Row>(doctype, id)
    return raw ? asDoc<T>(doctype, raw) : null
  }
  /** The next reference, from the stored collection read again just now plus what this page holds, so two people adding at once do not both take the same number. A failed read refuses (throws). */
  async function mintRef(prefix: string, doctype: string, held: Array<{ ref?: string }>): Promise<string> {
    const live = await store.value.list<Row>(doctype)
    return R.nextRef(prefix, [...held.map((x) => String(x.ref || '')), ...live.map((r) => String(storedRow<{ ref?: string }>(doctype, r).ref || ''))])
  }

  // ---- hiring requests (owners)
  /** Create a request, or save a draft again (`editId`). A new request is saved open (the salary is optional); editing a draft saves it open too. */
  async function saveRequest(form: R.JobForm, editId = ''): Promise<Done & { id?: string; status?: R.OpeningStatus }> {
    const g = gate(true, 'make hiring requests')
    if (g) return g
    if (Object.keys(R.validateAll(form)).length) return fail('Fix the highlighted fields.')
    const as: R.OpeningStatus = 'Open'
    const c = ctx()
    const said = 'Hiring request saved. It is open and in the list.'
    try {
      if (editId) {
        const prev = await fresh<R.OpeningDoc>('Job Opening', editId)
        if (!prev) return fail('That request could not be found. Refresh the page.')
        if (prev.status !== 'Draft') return fail('Only a draft can be edited. Use the status menu for a request that is open.')
        const doc = R.buildOpening(form, as, c, prev.ref, prev)
        await store.value.setStaff('Job Opening', editId, doc as unknown as Record<string, unknown>)
        openings.value = put(openings.value, { ...doc, _id: editId })
        return { ok: true, message: said, id: editId, status: as }
      }
      const ref = await mintRef('OP', 'Job Opening', openings.value)
      let made: R.OpeningDoc | null = null
      const id = await store.value.addStaff('Job Opening', () => (made = R.buildOpening(form, as, c, ref)) as unknown as Record<string, unknown>)
      openings.value = put(openings.value, { ...(made as unknown as R.OpeningDoc), _id: id })
      return { ok: true, message: said, id, status: as }
    } catch (e) {
      return refused(e)
    }
  }
  async function moveOpening(id: string, to: R.OpeningStatus): Promise<Done> {
    const g = gate(true, 'change a hiring request')
    if (g) return g
    const prev = openings.value.find((o) => o._id === id)
    if (!prev) return fail('That request could not be found. Refresh the page.')
    const m = R.moveOpening(prev, to, ctx())
    if (!m.ok) return fail(m.message)
    const snap = prev
    return optimistic({
      pending: pendingIds, key: id, ok: `Request is now ${to.toLowerCase()}.`, failWhat: 'Not saved',
      apply: () => (openings.value = put(openings.value, { ...m.data, _id: id })),
      rollback: () => (openings.value = put(openings.value, snap)),
      // the document is re-read INSIDE the background write (the whole document is rewritten: a note or edit someone else made meanwhile must survive); the screen has already moved
      write: async () => {
        const cur = await fresh<R.OpeningDoc>('Job Opening', id)
        if (!cur) throw new Error('That request could not be found. Refresh the page.')
        const f = R.moveOpening(cur, to, ctx())
        if (!f.ok) throw new Error(f.message)
        await store.value.setStaff('Job Opening', id, stripId(f.data))
        openings.value = put(openings.value, { ...f.data, _id: id })
      },
    })
  }

  // ---- where it is posted (owners). The rules refuse channels on a create or a draft save, so they are always added by an update of a request that exists.
  // Each change re-reads the document, refuses if it moved on since the screen showed it (`seenRev`), then writes the whole document with rev + 1.
  async function changeChannels(id: string, seenRev: number, build: (cur: R.OpeningDoc, c: R.Ctx) => { ok: true; data: R.OpeningDoc } | { ok: false; message: string }, said: string): Promise<Done & { conflict?: boolean }> {
    const g = gate(true, 'change where a request is posted')
    if (g) return g
    if (!openingOf(id)) return fail('That request could not be found. Refresh the page.')
    if (pendingIds.value.has(id)) return fail('Still saving the last change. Try again in a moment.')
    const reloaded = (why: string) => `${why} It has been reloaded: check it and try again.`
    try {
      const cur = await fresh<R.OpeningDoc>('Job Opening', id)
      if (!cur) return fail('That request could not be found. Refresh the page.')
      if (cur.rev !== seenRev) {
        openings.value = put(openings.value, cur)
        return { ...fail(reloaded('Someone else changed this request while you were looking at it.')), conflict: true }
      }
      const m = build(cur, ctx())
      if (!m.ok) return fail(m.message)
      try {
        await store.value.setStaff('Job Opening', id, stripId(m.data))
      } catch (e) {
        // a write that lost the race against another save is refused by the rev rule: show what is there now
        const now = await fresh<R.OpeningDoc>('Job Opening', id)
        if (now && now.rev !== seenRev) {
          openings.value = put(openings.value, now)
          return { ...fail(reloaded('Someone else changed this request at the same moment.')), conflict: true }
        }
        throw e
      }
      openings.value = put(openings.value, { ...m.data, _id: id })
      return { ok: true, message: said }
    } catch (e) {
      return refused(e)
    }
  }
  const addChannel = (id: string, input: R.ChannelInput, seenRev: number) => changeChannels(id, seenRev, (cur, c) => R.addChannel(cur, input, c), 'Channel added.')
  const editChannel = (id: string, index: number, input: R.ChannelInput, seenRev: number) => changeChannels(id, seenRev, (cur, c) => R.editChannel(cur, index, input, c), 'Channel saved.')
  const removeChannel = (id: string, index: number, seenRev: number) => changeChannels(id, seenRev, (cur, c) => R.removeChannel(cur, index, c), 'Channel removed.')

  // ---- candidates (owners and managers)
  async function addCandidate(input: R.CandidateInput): Promise<Done & { id?: string }> {
    const g = gate(false, '')
    if (g) return g
    const bad = R.validateCandidate(input, openings.value.filter((o) => o.status === 'Open').map((o) => o._id!))
    if (bad) return fail(bad)
    const c = ctx()
    try {
      const ref = await mintRef('CA', 'Job Applicant', cands.value)
      let made: R.CandidateDoc | null = null
      const id = await store.value.addStaff('Job Applicant', () => (made = R.buildCandidate(input, c, ref)) as unknown as Record<string, unknown>)
      cands.value = put(cands.value, { ...(made as unknown as R.CandidateDoc), _id: id })
      return { ok: true, message: `${input.name.trim()} added as Applied.`, id }
    } catch (e) {
      return refused(e)
    }
  }
  async function moveStage(id: string, to: string): Promise<Done> {
    const g = gate(false, '')
    if (g) return g
    const prev = cands.value.find((c) => c._id === id)
    if (!prev) return fail('That candidate could not be found. Refresh the page.')
    const m = R.moveStage(prev, to, ctx())
    if (!m.ok) return fail(m.message)
    const snap = prev
    return optimistic({
      pending: pendingIds, key: id, ok: `${prev.fullName} moved to ${to}.`, failWhat: 'Not saved',
      apply: () => (cands.value = put(cands.value, { ...m.data, _id: id })),
      rollback: () => (cands.value = put(cands.value, snap)),
      // re-read INSIDE the background write: a note someone else added meanwhile must survive the whole-document write
      write: async () => {
        const cur = await fresh<R.CandidateDoc>('Job Applicant', id)
        if (!cur) throw new Error('That candidate could not be found. Refresh the page.')
        const f = R.moveStage(cur, to, ctx())
        if (!f.ok) throw new Error(f.message)
        await store.value.setStaff('Job Applicant', id, stripId(f.data))
        cands.value = put(cands.value, { ...f.data, _id: id })
      },
    })
  }
  async function addNote(id: string, text: string): Promise<Done> {
    const g = gate(false, '')
    if (g) return g
    const prev = await fresh<R.CandidateDoc>('Job Applicant', id)
    if (!prev) return fail('That candidate could not be found. Refresh the page.')
    const m = R.addNote(prev, text, ctx())
    if (!m.ok) return fail(m.message)
    try {
      await store.value.setStaff('Job Applicant', id, stripId(m.data))
      cands.value = put(cands.value, { ...m.data, _id: id })
      return { ok: true, message: 'Note added.' }
    } catch (e) {
      return refused(e)
    }
  }

  // ---- interviews
  async function schedule(input: R.ScheduleInput): Promise<Done & { id?: string }> {
    const g = gate(false, '')
    if (g) return g
    const cand = await fresh<R.CandidateDoc>('Job Applicant', input.applicant)
    const bad = R.validateSchedule(input, cand || undefined, todayKarachi())
    if (bad) return fail(bad)
    const c = ctx()
    let id = ''
    try {
      const ref = await mintRef('IV', 'Interview', ivs.value)
      let made: R.InterviewDoc | null = null
      id = await store.value.addStaff('Interview', () => (made = R.buildInterview(input, cand!, c, ref)) as unknown as Record<string, unknown>)
      ivs.value = put(ivs.value, { ...(made as unknown as R.InterviewDoc), _id: id })
    } catch (e) {
      return refused(e)
    }
    // The mock moves a candidate who is Applied or Screening on to Interview when one is booked.
    if (cand!.stage === 'Applied' || cand!.stage === 'Screening') {
      const m = await moveStage(input.applicant, 'Interview')
      if (!m.ok) return { ok: true, message: `Interview booked for ${cand!.fullName}, but the stage could not be moved to Interview (${m.message})`, id }
    }
    return { ok: true, message: `Interview booked for ${cand!.fullName}.`, id }
  }
  async function submitFeedback(id: string, rating: number, rec: string, text: string): Promise<Done> {
    const g = gate(false, '')
    if (g) return g
    const bad = R.validateFeedback(rating, rec)
    if (bad) return fail(bad)
    const prev = await fresh<R.InterviewDoc>('Interview', id)
    if (!prev) return fail('That interview could not be found. Refresh the page.')
    const c = ctx()
    const m = R.buildFeedback(prev, rating, rec as 'Hire' | 'No hire', text, c)
    if (!m.ok) return fail(m.message)
    try {
      await store.value.setStaff('Interview', id, stripId(m.data))
      ivs.value = put(ivs.value, { ...m.data, _id: id })
    } catch (e) {
      return refused(e)
    }
    // The mock also leaves a line in the candidate's notes.
    const n = await addNote(prev.applicant, R.feedbackNote(prev, rating, rec))
    return { ok: true, message: n.ok ? 'Feedback saved.' : 'Feedback saved, but the note on the candidate could not be added.' }
  }

  // ---- onboarding
  async function startOnboarding(personId: string): Promise<Done> {
    const g = gate(false, '')
    if (g) return g
    const p = people.value.find((x) => x.id === personId)
    if (!p) return fail('Pick a person from the list.')
    if (lists.value.some((l) => l._id === personId)) return fail(`${p.name} already has a checklist.`)
    const doc = R.buildChecklist({ id: p.id, name: p.name, designation: p.designation, joined: p.joined }, templateItems.value, ctx())
    try {
      // The page's list can be old: read the stored checklist just before writing and never overwrite one that exists (setStaff replaces the whole document).
      const live = await strict<R.ChecklistDoc>('Onboarding Task', p.id)
      if (live) {
        lists.value = put(lists.value, { ...live, _id: p.id })
        return fail(`${p.name} already has a checklist.`)
      }
      await store.value.setStaff('Onboarding Task', p.id, doc as unknown as Record<string, unknown>)
      lists.value = put(lists.value, { ...doc, _id: p.id })
      return { ok: true, message: `Checklist started for ${p.name}.` }
    } catch (e) {
      return refused(e)
    }
  }
  async function toggle(personId: string, index: number, done: boolean): Promise<Done> {
    const g = gate(false, '')
    if (g) return g
    const prev = await fresh<R.ChecklistDoc>('Onboarding Task', personId)
    if (!prev) return fail('That checklist could not be found. Refresh the page.')
    const m = R.toggleItem(prev, index, done, ctx())
    if (!m.ok) return fail(m.message)
    if (m.data === prev) return { ok: true, message: '' }
    try {
      // Read-modify-write without a transaction (this doctype is not transaction-enabled): read again right before the write and refuse if someone changed it meanwhile.
      const again = await strict<R.ChecklistDoc>('Onboarding Task', personId)
      if (!again || again.rev !== prev.rev) {
        if (again) lists.value = put(lists.value, { ...again, _id: personId })
        return fail('Not saved: this checklist was changed by someone else just now. It is refreshed, try again.')
      }
      await store.value.setStaff('Onboarding Task', personId, stripId(m.data))
      lists.value = put(lists.value, { ...m.data, _id: personId })
      return { ok: true, message: '' }
    } catch (e) {
      return refused(e)
    }
  }
  async function saveTemplate(items: R.TemplateItem[]): Promise<Done> {
    const g = gate(true, 'change the joining checklist')
    if (g) return g
    if (!items.length) return fail('Keep at least one step on the checklist.')
    const prev = await fresh<R.TemplateDoc>('Onboarding Task', R.TEMPLATE_ID)
    const doc = R.buildTemplate(items, ctx(), prev)
    try {
      await store.value.setStaff('Onboarding Task', R.TEMPLATE_ID, doc as unknown as Record<string, unknown>)
      template.value = doc
      return { ok: true, message: 'Checklist saved. New hires get this list.' }
    } catch (e) {
      return refused(e)
    }
  }
  async function addStep(label: string): Promise<Done> {
    const bad = R.validateTemplateItem(label, templateItems.value)
    if (bad) return fail(bad)
    return saveTemplate([...templateItems.value, { label: label.trim(), owner: 'HR' }])
  }
  async function removeStep(index: number): Promise<Done> {
    return saveTemplate(templateItems.value.filter((_, i) => i !== index))
  }
  const peopleWithoutList = computed(() => people.value.filter((p) => isActiveEmployee(p) && !lists.value.some((l) => l._id === p.id)).sort((a, b) => (a.joined < b.joined ? 1 : a.joined > b.joined ? -1 : a.name.localeCompare(b.name))))

  return {
    status, openings, cands, ivs, lists, template, people, isStaff, isOwner, writeOn, today, templateItems, departments, seniors, peopleWithoutList,
    pendingIds, openingOf, candOf, load, saveRequest, moveOpening, addChannel, editChannel, removeChannel, addCandidate, moveStage, addNote, schedule, submitFeedback, startOnboarding, toggle, saveTemplate, addStep, removeStep,
  }
})
