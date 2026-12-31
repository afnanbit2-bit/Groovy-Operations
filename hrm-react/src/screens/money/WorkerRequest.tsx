// The pieces the worker's advance and loan screens share (hrm-portal/src/styles/workerRequests.css, 23 Dec 2026: a worker sends a reason and an optional wish, HR decides the rest).
// The words and the card's content come from the portal's logic/workerRequests.ts; this file only draws. Worker copy says HR, never a name, and never shows a limit.
import type { ReactNode } from 'react'
import { REASON_MAX, type WorkerCardView } from '@hrm/logic/workerRequests'
import { Button } from '@kit/components/ui/button'
import { Card } from '@kit/components/ui/card'
import { Input } from '@kit/components/ui/input'
import { Textarea } from '@kit/components/ui/textarea'
import { Banner } from '~/ui/Banner'
import { Field } from '~/ui/Field'
import { Pill } from '~/ui/Pill'

/** Studio colours: yellow with HR, green approved, red not approved, grey done. */
export const CARD_TONE: Record<WorkerCardView['tone'], string> = { hr: 'amber', yes: 'green', no: 'red', done: 'gray' }

export const Line = ({ k, children }: { k: string; children: ReactNode }) => <div className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 text-sm"><span className="text-muted-foreground">{k}</span><span>{children}</span></div>

/** Where one request stands, as the worker sees it. */
export function RequestCard({ view, reason, statusId, ...rest }: { view: WorkerCardView; reason?: string; statusId: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Card className="gap-2 p-4" {...rest}>
      <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-[17px] tabular-nums">{view.big}</b><Pill tone={CARD_TONE[view.tone]} data-testid={statusId}>{view.pill}</Pill></div>
      <p className="m-0 text-sm [overflow-wrap:anywhere]">{reason}</p>
      {view.rows.map((r) => <Line key={r[0]} k={r[0]}>{r[1]}</Line>)}
      {view.takenText ? <Line k="Taken from your pay"><b>{view.takenText}</b></Line> : null}
      {view.note ? <div className="rounded-lg bg-muted px-3 py-2 text-sm [overflow-wrap:anywhere]"><small className="block text-xs text-muted-foreground">Note from HR</small>{view.note}</div> : null}
    </Card>
  )
}

/** The three numbered steps above the form. */
export const HowList = ({ steps }: { steps: ReactNode[] }) => (
  <ol className="m-0 flex list-none flex-col gap-2 p-0">
    {steps.map((s, i) => <li key={i} className="grid grid-cols-[22px_1fr] items-start gap-2 text-sm text-muted-foreground [&_b]:text-foreground"><i className="grid size-[22px] place-items-center rounded-full border text-xs font-semibold text-foreground not-italic">{i + 1}</i><span>{s}</span></li>)}
  </ol>
)

/** An amount box with "Rs" in front. */
export const RsInput = (p: React.ComponentProps<typeof Input>) => <div className="relative"><span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground">Rs</span><Input inputMode="numeric" autoComplete="off" {...p} className="pl-9 tabular-nums" /></div>

export interface AskState { reason: string; wish: string }
/** Reason (needed), wish (optional), one full-width Send. The store checks both and says which box is wrong. */
export function AskForm({ ids, form, setForm, bad, err, busy, wishHint, wishExample, foot, extra, refused, onSend }: {
  ids: { reason: string; wish: string; test: string }; form: AskState; setForm: (f: AskState) => void; bad: AskState; err: string; busy: boolean; wishHint: string; wishExample: string; foot: string; extra?: ReactNode; /** The server refused this login once: say so and keep Send off. */ refused?: string; onSend: () => void
}) {
  return (
    <form noValidate className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); onSend() }}>
      <Field id={ids.reason} label="Why do you need it?" error={bad.reason} errorTestId={`${ids.test}-reason-err`}>
        <Textarea id={ids.reason} rows={3} maxLength={REASON_MAX} placeholder="A short reason, at least 5 characters" data-testid={`${ids.test}-reason`} aria-invalid={!!bad.reason} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
      </Field>
      <Field id={ids.wish} label="Amount you have in mind (optional)" hint={wishHint} error={bad.wish} errorTestId={`${ids.test}-wish-err`}>
        <RsInput id={ids.wish} placeholder={wishExample} data-testid={`${ids.test}-wish`} aria-invalid={!!bad.wish} value={form.wish} onChange={(e) => setForm({ ...form, wish: e.target.value })} />
      </Field>
      {refused ? <Banner tone="amber" role="alert" data-testid="send-refused"><span>{refused}</span></Banner> : err ? <Banner tone="red" role="alert" data-testid={`${ids.test}-err`}><span><b>Not sent.</b> {err}</span></Banner> : null}
      {extra}
      <Button type="submit" className="w-full" disabled={busy || !!refused} data-testid={`${ids.test}-send`}>Send request to HR</Button>
      <span className="text-xs text-muted-foreground">{foot}</span>
    </form>
  )
}
