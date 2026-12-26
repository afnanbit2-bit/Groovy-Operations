import * as React from "react"
import { Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/* The ONE look for a chosen option in a filter / segmented / theme choice.
   chosen   = solid primary fill (--primary on --primary-foreground, the strongest thing in the row) + a tick + semibold + aria-pressed
   unchosen = outline on the page background, normal weight
   Never a pale fill for the chosen one: it reads as disabled. */
function ToggleButton({ pressed, className, children, ...props }: Omit<React.ComponentProps<typeof Button>, "variant"> & { pressed: boolean }) {
  return (
    <Button
      variant={pressed ? "default" : "outline"}
      aria-pressed={pressed}
      data-pressed={pressed ? "true" : undefined}
      className={cn(pressed && "font-semibold hover:bg-primary", className)}
      {...props}
    >
      {pressed ? <Check aria-hidden="true" data-testid="toggle-tick" /> : null}
      {children}
    </Button>
  )
}

/* Classes for a tab in a segmented tab bar (role=tab): same rule, solid fill + weight when selected. */
function segmentTabClass(selected: boolean) {
  return cn(
    "flex min-h-10 flex-1 items-center justify-center gap-1 rounded-md px-1 text-[13px] whitespace-nowrap sm:flex-none sm:gap-1.5 sm:px-3 sm:text-sm",
    selected ? "bg-primary font-semibold text-primary-foreground shadow-sm" : "font-medium text-muted-foreground hover:text-foreground"
  )
}

export { ToggleButton, segmentTabClass }
