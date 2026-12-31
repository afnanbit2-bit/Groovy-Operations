// The portal's Icon: the fixed table of SVG bodies in nav.ts (static strings, never user input).
import { ICONS } from '@hrm/nav'

export function Icon({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: ICONS[name] || ICONS.dot }} />
}
