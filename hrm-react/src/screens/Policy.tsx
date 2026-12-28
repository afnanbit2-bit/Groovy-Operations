// Policy Engine, PARTIAL: only the Leave card (components/LeaveRulesCard.vue, which the Vue Policy view draws as one of its cards) is rebuilt so "Edit leave rules" can be explored.
// The rest of views/Policy.vue is not rebuilt yet.
import { useEffect } from 'react'
import { useDefsStore } from '@hrm/stores/policy'
import { Banner } from '~/ui/Banner'
import { Loading } from '~/ui/Loading'
import { useLive } from '~/ui/hooks'
import { LeaveRulesCard } from './leave/RulesCard'

export function Policy() {
  const ps = useLive(useDefsStore, (s) => [s.status, s.doc])
  useEffect(() => { void ps.load() }, [ps])
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3" data-testid="policy-partial">
      <Banner tone="gray">Only the Leave card of Policy Engine is rebuilt here. The other cards still live in the Vue portal.</Banner>
      {ps.status === 'loading' || ps.status === 'idle' ? <Loading label="Loading policy" /> : <LeaveRulesCard />}
    </div>
  )
}
