// Public profile (views/PublicProfile.vue): what a colleague may see and nothing private: name, title, department, grade badge, about, photo, ask-me-about, reports-to.
import { useEffect } from 'react'
import { Link, useParams } from 'react-router'
import { useDirectoryStore } from '@hrm/stores/directory'
import { useMeStore } from '@hrm/stores/me'
import { buttonVariants } from '@kit/components/ui/button'
import { Button } from '@kit/components/ui/button'
import { Card, CardContent } from '@kit/components/ui/card'
import { useVue } from '~/bridge'
import { session } from '~/shell/session'
import { Banner } from '~/ui/Banner'
import { Empty } from '~/ui/Empty'
import { Loading } from '~/ui/Loading'
import { useAll } from '~/ui/live'
import { ProfileHero } from './profile/ProfileHero'

export function PublicProfile() {
  const { pid = '' } = useParams()
  const dir = useAll(useDirectoryStore)
  const me = useAll(useMeStore)
  const uid = useVue(session.uid)
  useEffect(() => { void me.load(); void dir.load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const person = dir.people.find((p) => p.id === pid) || null
  const self = !!person && (person.id === uid || (!!me.employee && person.empId === me.employee.name))
  const rb = person?.reportsTo
  const boss = rb ? dir.people.find((p) => p.id === rb || p.empId === rb || p.username.toLowerCase() === rb.toLowerCase())?.name || 'Not set' : 'Not set'
  const facts: Array<[string, string]> = person ? [['Department', person.department || 'Not set'], ['Reports to', boss], ...(person.grade ? [['Grade', 'P' + person.grade] as [string, string]] : [])] : []
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-3" data-testid="public-profile">
      {dir.status === 'loading' || dir.status === 'idle' ? <Loading label="Loading" />
        : dir.status === 'error' ? <Banner tone="red" data-testid="profile-error"><span>{dir.error}</span><Button size="sm" variant="outline" className="ml-auto" data-testid="profile-retry" onClick={() => void dir.load()}>Try again</Button></Banner>
        : !person ? <Card data-testid="profile-missing"><CardContent><Empty title="Profile not found">Pick a person on the org chart.</Empty><div className="flex justify-center"><Link className={buttonVariants({ variant: 'outline' })} to="/my-team">Back to My Team</Link></div></CardContent></Card>
        : <ProfileHero name={person.name} role={person.title} grade={person.grade} about={person.about} askMe={person.askMe} banner={person.banner} photo={person.photoUrl} facts={facts} self={self} acts={<Link className={buttonVariants({ variant: 'outline' })} to="/my-team">Back to My Team</Link>} />}
    </div>
  )
}
