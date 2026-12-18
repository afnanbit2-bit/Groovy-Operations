import frappePreset from 'frappe-ui/tailwind'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

// Tailwind 3 only (frappe-ui peer: >=3.4.2 <4). Colours are the portal's own tokens (src/styles/tokens.css,
// copied from the approved mock's kit.css); frappe-ui is used for visual components only.
//
// Tailwind 3 does not take `content` from a preset, so frappe-ui's sources are listed here. Only the
// components the portal actually uses are scanned, to keep the CSS small. Using another frappe-ui component
// means adding its folder below (frappe-ui/tailwind exports a `content` list that covers everything).
const fui = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'node_modules/frappe-ui/src/components')
const fuiGlob = (name) => `${fui.split(path.sep).join('/')}/${name}/**/*.{vue,ts}`

/** @type {import('tailwindcss').Config} */
export default {
  presets: [frappePreset],
  content: ['./index.html', './src/**/*.{vue,ts}', fuiGlob('Avatar')],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        side: 'var(--side)',
        surface: 'var(--surface)',
        surface2: 'var(--surface2)',
        'portal-border': 'var(--border)',
        'portal-text': 'var(--text)',
        'portal-muted': 'var(--muted)',
      },
    },
  },
}
