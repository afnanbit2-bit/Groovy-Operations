import { DropZone } from '@/components/DropZone'

/** The bill of a warehouse sale. js/warehouse-sales.js uploads it and says how it went on its own status line below; a new `round` empties the area (upload failed, bill removed there). */
export default function BillDrop({ vm, actions }: { vm: { accept: string; maxSize: number; round: number }; actions: { pick: (f: File) => void; clear: () => void } }) {
  return <div data-testid="kit-bill-drop"><DropZone key={vm.round} accept={vm.accept} maxSize={vm.maxSize} onFilesChange={l => { if (l[0]) actions.pick(l[0]); else actions.clear() }} /></div>
}
