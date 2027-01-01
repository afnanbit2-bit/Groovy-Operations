import { useRef, useState } from 'react'
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { HoldToConfirmButton } from '@/components/HoldToConfirmButton'

/** The question before something that cannot be undone. js/pos.js poAskHold() mounts it on its own host and gets exactly one answer: true or false. */
export default function HoldConfirm({ vm, onAnswer }: { vm: { title: string; body: string; action: string; subject: string; cancel: string }; onAnswer: (yes: boolean) => void }) {
  const [open, setOpen] = useState(true)
  const said = useRef(false)
  const answer = (yes: boolean, after: number) => {
    if (said.current) return
    said.current = true
    setTimeout(() => { setOpen(false); onAnswer(yes) }, after)
  }
  return (
    <AlertDialog open={open} onOpenChange={o => { if (!o) answer(false, 0) }}>
      <AlertDialogContent data-testid="kit-hold-confirm">
        <AlertDialogHeader><AlertDialogTitle>{vm.title}</AlertDialogTitle><AlertDialogDescription className="whitespace-pre-line [overflow-wrap:anywhere]">{vm.body}</AlertDialogDescription></AlertDialogHeader>
        <HoldToConfirmButton subject={vm.subject} onConfirm={() => answer(true, 350)}>{vm.action}</HoldToConfirmButton>
        <Button variant="outline" className="h-[40px] pointer-coarse:h-[48px]" data-act="cancel" onClick={() => answer(false, 0)}>{vm.cancel}</Button>
      </AlertDialogContent>
    </AlertDialog>
  )
}
