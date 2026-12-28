import { ICONS } from '@hrm/nav'

/** The portal's own icon set (24x24 stroke paths in hrm-portal/src/nav.ts: static strings written by us, never user input). */
export function NavIcon({ name, className = 'size-4' }: { name: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: ICONS[name] ?? '' }}
    />
  )
}
