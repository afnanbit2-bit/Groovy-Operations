import { useEffect, useState } from 'react'
import { CircleAlert, Info } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { KitContainer } from '@/lib/container'
import { Refused } from '@/screens/roles/parts/Frame'
import { PersonPick } from '@/screens/roles/parts/PersonPick'
import { warn, type Answer, type Option } from '@/screens/roles/parts/types'

export type Work = { state: 'none' | 'work' | 'unknown'; text: string }
export type RemoveActions = { work: (id: string) => Promise<Work>; remove: (id: string, reason: string, handTo: string) => Promise<Answer> }
export type Leaving = { id: string; role: string; cover: boolean; one: boolean; person: string }

// Ends one role (or a cover, before its date). The open work on the seat is counted first, from the seat's own lists.
export function RemoveRole({ of, others, look, busy, actions: a, onClose }: { of: Leaving; others: Option[]; look: boolean; busy: boolean; actions: RemoveActions; onClose: () => void }) {
  const [why, setWhy] = useState('')
  const [hand, setHand] = useState('')
  const [work, setWork] = useState<Work | null>(null)
  const [error, setError] = useState('')
  const [box, setBox] = useState<HTMLElement | null>(null)
  useEffect(() => { let on = true; a.work(of.id).then(w => { if (on) setWork(w) }); return () => { on = false } }, [a, of.id])
  const must = work?.state === 'work', asks = must || work?.state === 'unknown'
  const go = async () => { setError(''); const r = await a.remove(of.id, why, hand); if (r.ok) onClose(); else setError(r.error) }
  return (
    <Dialog open onOpenChange={o => { if (!o && !busy) onClose() }}>
      <DialogContent ref={setBox} className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md" data-testid="remove-dialog">
        <DialogHeader><DialogTitle className="pe-8 leading-snug">{of.cover ? 'End the cover of ' + of.role + ' by ' + of.person + ' now?' : 'Remove ' + of.role + ' from ' + of.person + '?'}</DialogTitle>
          <DialogDescription>{of.cover ? "It stops before its end date. The covered person's own role is untouched." : 'Past work keeps their name and the role they held at the time.'}</DialogDescription></DialogHeader>
        {!work ? <p role="status" className="text-muted-foreground">Looking for open work on this seat...</p> : null}
        {must ? <Alert className={warn} data-testid="work"><CircleAlert aria-hidden /><AlertTitle>Open work on this seat</AlertTitle><AlertDescription>{work.text}. Hand it to someone before removing.</AlertDescription></Alert> : null}
        {work?.state === 'unknown' ? <Alert data-testid="work-unknown"><Info aria-hidden /><AlertTitle>Open work on this seat: not known</AlertTitle><AlertDescription>{work.text} Ask before removing.</AlertDescription></Alert> : null}
        {asks ? <div className="space-y-1.5"><Label id="rpg-hand-l">Hand open work to{must ? '' : ' (optional)'}</Label><KitContainer.Provider value={box}><PersonPick id="rpg-hand" value={hand} items={others} onChange={setHand} /></KitContainer.Provider>
          <p className="text-xs text-muted-foreground">Written in the log. The lists themselves do not move.</p></div> : null}
        {of.one && !of.cover ? <Alert><Info aria-hidden /><AlertTitle>This is a one-holder seat</AlertTitle><AlertDescription>If nobody else holds it, the seat shows Vacant and owners get a bell.</AlertDescription></Alert> : null}
        <div className="space-y-1.5"><Label htmlFor="rpg-why">Reason</Label><Textarea id="rpg-why" value={why} maxLength={300} onChange={e => setWhy(e.target.value)} placeholder={of.cover ? 'Why does the cover end early?' : 'Why is this role being removed?'} /></div>
        <Refused text={error} />
        <DialogFooter><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button variant="destructive" data-testid="remove-go" disabled={look || busy || !work || why.trim().length < 3 || (must && !hand)} onClick={go}>{busy ? 'Saving...' : of.cover ? 'End cover' : 'Remove role'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
