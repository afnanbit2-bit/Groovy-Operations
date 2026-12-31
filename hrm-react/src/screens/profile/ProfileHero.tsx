// One hero for My Profile and the public profile (components/ProfileHero.vue): banner gradient, photo, name, grade badge, role line, about, "ask me about" chips, facts list.
import type { ReactNode } from 'react'
import { bannerCss, type Banner } from '@hrm/logic/profile'
import { Card } from '@kit/components/ui/card'
import { Pill } from '~/ui/Pill'
import { GradeBadge, PAvatar } from '~/ui/people'

export interface HeroProps { name: string; role: string; grade: number | null; status?: string; about: string; emptyBio?: string; askMe: string[]; banner: Banner | null; photo: string; facts: Array<[string, string]>; self: boolean; acts?: ReactNode }

export function ProfileHero({ name, role, grade, status, about, emptyBio, askMe, banner, photo, facts, self, acts }: HeroProps) {
  const cover = bannerCss(banner)
  return (
    <Card className="gap-0 overflow-hidden py-0" aria-label="Profile" data-testid="hero">
      <div className="h-24 bg-gradient-to-r from-muted to-accent sm:h-32" style={cover ? { background: cover } : undefined} data-testid="hero-cover" />
      <div className="flex flex-col gap-4 px-4 pb-4 sm:flex-row">
        <div className="-mt-12 shrink-0 self-start rounded-full border-4 border-card bg-card"><PAvatar name={name} size={96} photo={photo} /></div>
        <div className="flex min-w-0 flex-1 flex-col gap-1.5 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 text-xl font-semibold" data-testid="hero-name">{name}</h2>
            <GradeBadge grade={grade} size={44} focal self={self} />
            {status ? <Pill tone="green">{status}</Pill> : null}
          </div>
          <div className="text-sm text-muted-foreground">{role}</div>
          {about ? <p className="m-0 text-sm" data-testid="hero-about">{about}</p> : emptyBio ? <p className="m-0 text-sm italic text-muted-foreground">{emptyBio}</p> : null}
          {askMe.length ? <div className="flex flex-wrap items-center gap-1.5 text-sm"><span className="text-muted-foreground">Ask me about</span>{askMe.map((t) => <span key={t} className="rounded-full bg-secondary px-2 py-0.5 text-xs text-secondary-foreground">{t}</span>)}</div> : null}
          <div className="mt-1 grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">{facts.map((f) => <div key={f[0]} className="flex justify-between gap-3 border-b py-1"><span className="text-muted-foreground">{f[0]}</span><span className="text-right">{f[1]}</span></div>)}</div>
        </div>
      </div>
      {acts ? <div className="flex flex-wrap justify-end gap-2 border-t px-4 py-3">{acts}</div> : null}
    </Card>
  )
}
