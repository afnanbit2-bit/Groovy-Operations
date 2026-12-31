import { useState } from 'react'
import { ChevronsUpDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Option } from '@/screens/roles/parts/types'

// One person out of the whole staff list, found by typing. `id` ties it to its label (the label's id is `<id>-l`).
export function PersonPick({ id, value, items, onChange, className }: { id: string; value: string; items: Option[]; onChange: (v: string) => void; className?: string }) {
  const [open, setOpen] = useState(false)
  const now = items.find(i => i.value === value)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="outline" className={'justify-between border-input font-normal ' + (className ?? 'w-full')} aria-labelledby={id + '-l ' + id} data-testid={id} />}>
        <span id={id} className={'truncate ' + (now ? '' : 'text-muted-foreground')}>{now ? now.label : 'Choose a person'}</span><ChevronsUpDown aria-hidden className="opacity-50" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--anchor-width) min-w-64 p-0">
        <Command filter={(v, q) => (v.toLowerCase().includes(q.trim().toLowerCase()) ? 1 : 0)}>
          <CommandInput aria-label="Find a person" placeholder="Type a name" className="h-9 min-h-9! w-auto! min-w-0 flex-1 rounded-none! border-0! bg-transparent! p-0! px-2! outline-none!" />
          <CommandList><CommandEmpty>Nobody found.</CommandEmpty><CommandGroup>
            {items.map(i => (
              <CommandItem key={i.value} value={i.label + ' ' + (i.sub || '') + ' ' + i.value} data-checked={i.value === value} className="min-h-10" onSelect={() => { onChange(i.value); setOpen(false) }}>
                <span className="min-w-0"><span className="block truncate">{i.label}</span>{i.sub ? <span className="block truncate text-xs text-muted-foreground">{i.sub}</span> : null}</span>
              </CommandItem>
            ))}
          </CommandGroup></CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
