// A native <select> in the kit's input look (the shadcn "native select"). Native on purpose: it is what the Vue screens use, it works with a keyboard and a phone's picker.
import * as React from 'react'
import { cn } from '@kit/lib/utils'

export const NativeSelect = React.forwardRef<HTMLSelectElement, React.ComponentProps<'select'>>(function NativeSelect({ className, ...props }, ref) {
  return <select ref={ref} data-slot="native-select" className={cn('h-8 min-w-0 rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30', className)} {...props} />
})
