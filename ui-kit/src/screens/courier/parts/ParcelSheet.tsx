import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { rs } from '@/logic/courier.js'
import { rsSigned } from '@/logic/courier-more.js'
import { Chip, Facts, usePhone, type Tone } from '@/screens/courier/parts/blocks'

export type PxRow = { id: string; trk: string; ref: string; city: string; raw: string; stage: string; label: string; kind: string; tone: Tone; flight: boolean; cod: number; fee: number; released: number; owed: number; cpr: string; settled: boolean; shipFee: number
  booked: string; bookedText: string; pickupText: string; doneText: string; days: number | null; sinceDone: number | null }

/** One parcel, from the side on a desk and from the bottom on a phone. Look only. */
export function ParcelSheet({ row, money, onClose, onCopy }: { row: PxRow | null; money?: boolean; onClose: () => void; onCopy: (t: string) => void }) {
  const phone = usePhone()
  return (
    <Sheet open={!!row} onOpenChange={o => { if (!o) onClose() }}>
      <SheetContent side={phone ? 'bottom' : 'right'} className={phone ? 'max-h-[88dvh]' : 'w-full sm:max-w-md'} data-testid="parcel-sheet">
        {row ? (
          <>
            <SheetHeader className="pr-14"><SheetTitle className="text-lg">{row.ref || 'No order number'}</SheetTitle><SheetDescription className="text-[15px]">Tracking {row.trk || 'not given'}</SheetDescription></SheetHeader>
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-4">
              <div><Chip tone={row.tone} label={row.label} /></div>
              <Facts rows={[
                ['PostEx says', row.raw || 'No status'], ['City', row.city || 'Not given'], ['Booked', row.bookedText], ['Picked up', row.pickupText],
                ...(row.kind === 'delivered' ? [['Delivered', row.doneText] as [string, string]] : []),
                ...(row.flight ? [['In flight', row.days == null ? 'No date' : row.days + (row.days === 1 ? ' day' : ' days')] as [string, string]] : []),
                ['COD', rs(row.cod)],
                ...(money ? [['PostEx charges', rs(row.fee)], ['Released to you', rs(row.released)], ['Still owed', rsSigned(row.owed)]] as [string, string][] : []),
                ['Payment receipt', row.cpr || 'None yet'],
              ]} />
            </div>
            <SheetFooter>{row.trk ? <Button variant="outline" className="h-11" data-testid="copy-trk" onClick={() => onCopy(row.trk)}><Copy aria-hidden />Copy tracking number</Button> : null}</SheetFooter>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  )
}
