// The portal's `.sb-vt` / `.sc-seg` (toggle buttons) and `.tabs` (a segmented tab bar with the tab roles).
import type { ReactNode } from 'react'
import { ToggleButton, segmentTabClass } from '@kit/components/ui/toggle-button'
import { cn } from '@kit/lib/utils'

export interface SegOption<T extends string> { value: T; label: ReactNode }
export function Segmented<T extends string>({ value, onChange, options, label, tabs, attr, className }: { value: T; onChange: (v: T) => void; options: SegOption<T>[]; label: string; tabs?: boolean; attr?: string; className?: string }) {
  if (tabs) {
    return (
      <div role="tablist" aria-label={label} className={cn('flex gap-1 overflow-x-auto rounded-lg bg-muted p-1', className)}>
        {options.map((o) => (
          <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={segmentTabClass(o.value === value)} onClick={() => onChange(o.value)} {...(attr ? { [attr]: o.value } : {})}>{o.label}</button>
        ))}
      </div>
    )
  }
  return (
    <div role="group" aria-label={label} className={cn('flex flex-wrap gap-1.5', className)}>
      {options.map((o) => (
        <ToggleButton key={o.value} size="sm" pressed={o.value === value} onClick={() => onChange(o.value)} {...(attr ? { [attr]: o.value } : {})}>{o.label}</ToggleButton>
      ))}
    </div>
  )
}
