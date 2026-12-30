// Hiring requests (views/Openings.vue): the list with the places each request is posted and the responses logged there; a row opens the detail (?id= in the address, so Back and reload
// both work); New hiring request opens the compact form (owners and managers). A new request is Pending until both owners say yes; until then nothing is posted. Recruitment is for owners and managers; a worker never gets here and this screen refuses them too.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Plus } from 'lucide-react'
import { useRecruitmentStore } from '@hrm/stores/recruitment'
import { useJobDraftStore } from '@hrm/stores/jobDraft'
import * as R from '@hrm/logic/recruitment'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Banner } from '~/ui/Banner'
import { NeedsRules } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { NativeSelect } from '~/ui/NativeSelect'
import { PageActions } from '~/ui/PageActions'
import { Pill } from '~/ui/Pill'
import { useAll } from '~/ui/live'
import { useStore } from '~/bridge'
import { HiringDetail } from './hiring/HiringDetail'
import { HiringRequestForm } from './hiring/HiringRequestForm'
import { Cell } from './hiring/parts'

const GRID = 'md:grid md:grid-cols-[1.4fr_1fr_.6fr_.8fr_1.6fr_.7fr_1.2fr] md:items-center md:gap-3'

export function Openings() {
  const rs = useAll(useRecruitmentStore)
  const drafts = useStore(useJobDraftStore)
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const canPost = rs.isStaff && rs.writeOn
  // Back from Departments (?dept=<new name> after creating, ?resume=1 without): the half-filled form comes back once. A draft with no such query is stale and dropped.
  const [seed] = useState(() => {
    const back = params.get('dept') !== null || params.get('resume') === '1'
    const dr = back ? drafts.peek() : null
    if (dr && rs.isStaff && rs.writeOn) {
      const initial = { ...R.newForm(), ...dr.form }
      const dept = params.get('dept')
      if (dept) initial.dept = dept
      return { posting: true, editId: dr.editId, initial }
    }
    return { posting: false, editId: '', initial: R.newForm() }
  })
  const [posting, setPosting] = useState(seed.posting)
  const [editId, setEditId] = useState(seed.editId)
  const [initial, setInitial] = useState<R.JobForm>(seed.initial)
  useEffect(() => {
    const back = params.get('dept') !== null || params.get('resume') === '1'
    drafts.clear()
    if (back) setParams({}, { replace: true })
    void rs.load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const openId = params.get('id') ?? ''
  const t = q.trim().toLowerCase()
  const list = rs.openings.filter((o) => (!status || o.status === status) && (!t || (o.title + ' ' + o.dept).toLowerCase().includes(t)))
  const candidates = (id: string | undefined) => rs.cands.filter((c) => c.opening === id).length
  const show = (id: string) => setParams({ id })
  const toList = () => setParams({})
  const start = () => { setEditId(''); setInitial(R.newForm()); setPosting(true) }
  const edit = (o: R.OpeningDoc) => { setEditId(o._id!); setInitial(R.formFromOpening(o)); setPosting(true) }
  /** After a decline: the New form again, filled from the declined request (a new request, not an edit). */
  const refile = (o: R.OpeningDoc) => { setEditId(''); setInitial(R.formFromOpening(o)); setPosting(true) }
  const saved = (id: string) => { setPosting(false); setEditId(''); show(id) }

  if (!rs.isStaff) return <div className="mx-auto max-w-5xl" data-testid="recruit-denied"><NeedsRules title="Owners and managers only." text="This screen is for owners and managers. Ask one of them if you need something here." /></div>
  if (posting && canPost) return <HiringRequestForm key={editId || 'new'} initial={initial} editId={editId} onExit={() => setPosting(false)} onSaved={saved} />
  if (rs.status === 'idle' || rs.status === 'loading') return <div className="mx-auto max-w-5xl" data-testid="openings"><Loading label="Loading hiring requests" /></div>
  if (rs.status === 'denied') return <div className="mx-auto max-w-5xl" data-testid="openings"><NeedsRules title="Recruitment is not switched on on the server yet" text="The server refused the read: the recruitment collections (job_openings, job_applicants, interviews, onboarding_tasks) have no published rules yet, or this login is not allowed. Nothing was loaded or saved." flag="VITE_RECRUITMENT_WRITE" /></div>
  if (rs.status === 'error') return <div className="mx-auto max-w-5xl" data-testid="openings"><Banner tone="red">Could not load the hiring requests. Check your connection and try again.</Banner></div>
  if (openId) return <HiringDetail id={openId} onBack={toList} onEdit={edit} onRefile={refile} />
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-3" data-testid="openings">
      <PageActions>{canPost ? <Button size="sm" data-testid="new-opening" onClick={start}><Plus />New hiring request</Button> : null}</PageActions>
      <div className="rounded-lg border bg-muted px-3 py-2 text-sm">A hiring request is internal. It records exactly who we are looking for. Nothing here is shown to candidates; the ad is posted on other sites and tracked on the request.</div>
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" className="max-w-60" placeholder="Search role or department" aria-label="Search" data-testid="hr-search" value={q} onChange={(e) => setQ(e.target.value)} />
        <NativeSelect aria-label="Status" data-testid="status-filter" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{R.OPENING_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}</NativeSelect>
        <span className="ml-auto text-sm text-muted-foreground" data-testid="hr-count">{list.length} {list.length === 1 ? 'request' : 'requests'}</span>
      </div>
      <Card className="gap-0 overflow-hidden py-0" data-testid="openings-table">
        <div className={`hidden border-b bg-muted/50 px-4 py-2 text-xs font-medium text-muted-foreground ${GRID}`}><span>Role</span><span>Department</span><span className="text-right">Openings</span><span>Status</span><span>Posted on</span><span className="text-right">Candidates</span><span>Updated</span></div>
        {!list.length ? <div className="px-4 py-8 text-center text-sm text-muted-foreground" data-testid="hr-none"><b>{rs.openings.length ? 'No hiring requests match.' : 'No hiring requests yet.'}</b> {rs.openings.length ? 'Try a different search or status.' : canPost ? 'Press New hiring request to add the first one.' : ''}</div> : null}
        {list.map((o) => (
          <div key={o._id} role="button" tabIndex={0} data-row={o._id} className={`flex cursor-pointer flex-col gap-1.5 border-b px-4 py-3 text-sm last:border-b-0 hover:bg-muted/40 ${GRID}`} onClick={() => show(o._id!)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); show(o._id!) } }}>
            <div className="min-w-0"><b>{o.title}</b></div>
            <Cell label="Department">{o.dept || 'Not set'}</Cell>
            <Cell label="Openings" className="md:text-right">{o.vacancies}</Cell>
            <div className="flex flex-wrap items-center gap-1"><Pill tone={R.listPill(o).c} data-testid="row-status">{R.listPill(o).t}</Pill>{R.apprPill(o) ? <Pill tone={R.apprPill(o)!.c} data-testid="row-appr">{R.apprPill(o)!.t}</Pill> : null}</div>
            <Cell label="Posted on">
              {!R.isApproved(o) ? <Pill tone="gray" data-testid="row-locked">Locked</Pill> : R.postedChips(o).length ? <div className="flex flex-wrap gap-1" data-testid="row-chips">{R.postedChips(o).map((c, i) => <span key={i} title={R.channelLabel(c)} className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-xs">{c.channel}<i className="not-italic font-semibold">{c.responses}</i></span>)}</div> : <Pill tone="amber" data-testid="row-notposted">Not posted yet</Pill>}
            </Cell>
            <Cell label="Candidates" className="md:text-right"><span data-testid="row-cands">{candidates(o._id)}</span></Cell>
            <Cell label="Updated">{R.stampText(o.updatedAt)}</Cell>
          </div>
        ))}
      </Card>
      <p className="m-0 text-xs text-muted-foreground">The number on each chip is the responses logged for that channel. Candidates counts each person once, even if they came from two sites.</p>
    </div>
  )
}
