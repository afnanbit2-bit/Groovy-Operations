import path from 'node:path'
import fs from 'node:fs'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vitest/config'
import { testcopyEmulators, TESTCOPY_PROXY } from './tools/testcopy-plugin'

const here = import.meta.dirname
const portalSrc = path.resolve(here, '../hrm-portal/src')
const kitSrc = path.resolve(here, '../ui-kit/src')
const ownSrc = path.resolve(here, 'src')
const EXT = ['', '.ts', '.tsx', '.js', '.jsx', '.json', '/index.ts', '/index.tsx', '/index.js']

function firstFile(base: string): string | null {
  for (const e of EXT) {
    const p = base + e
    try { if (fs.statSync(p).isFile()) return p } catch { /* next */ }
  }
  return null
}

/**
 * Two code bases both write imports as '@/...': hrm-portal (its src) and ui-kit (its src). hrm-react's own code uses '~/' (its src).
 * An '@/x' import is resolved against the root that the IMPORTING file lives under, so neither tree needs a change. tsc cannot do
 * this per importer; tsconfig.json lists both roots as fallbacks instead (see README, "The '@' alias").
 */
function atAlias(): Plugin {
  return {
    name: 'hrm-react-at-alias',
    enforce: 'pre',
    async resolveId(source, importer) {
      if (source.startsWith('~/')) return firstFile(path.join(ownSrc, source.slice(2)))
      if (source.startsWith('@hrm/')) return firstFile(path.join(portalSrc, source.slice(5)))
      if (source.startsWith('@kit/')) return firstFile(path.join(kitSrc, source.slice(5)))
      if (!source.startsWith('@/')) return null
      const rel = source.slice(2)
      const imp = path.normalize((importer || '').split('?')[0]) // Vite hands over forward slashes on Windows too
      const roots = imp.startsWith(portalSrc + path.sep) ? [portalSrc, kitSrc] : imp.startsWith(kitSrc + path.sep) ? [kitSrc, portalSrc] : [kitSrc, portalSrc]
      for (const r of roots) {
        const f = firstFile(path.join(r, rel))
        if (f) return f
      }
      return null
    },
  }
}

// Dev fixtures + fake adapter live in hrm-portal/src/data and are reached only through a simulated session (see src/main.tsx).
// Packages the portal files import (vue, pinia, firebase ...) are resolved from THIS app's node_modules, so there is exactly one
// copy of Vue's reactivity for the bridge and for the stores.
export default defineConfig(({ command }) => {
  const tc = testcopyEmulators(command) // dev-only emulator switch: see tools/testcopy-plugin.ts
  return {
  plugins: [atAlias(), ...(tc.plugin ? [tc.plugin] : []), react(), tailwindcss()],
  resolve: {
    dedupe: [
      'vue', 'pinia', '@vue/reactivity', 'firebase', 'date-holidays', 'd3-hierarchy', // hrm-portal's packages
      'react', 'react-dom', '@base-ui/react', 'lucide-react', 'class-variance-authority', 'clsx', 'tailwind-merge', // ui-kit's packages
    ],
  },
  server: { fs: { allow: [path.resolve(here, '..')] }, ...(tc.on ? { proxy: TESTCOPY_PROXY } : {}) },
  define: { __APP_BUILD__: JSON.stringify('dev'), __TESTCOPY__: JSON.stringify(tc.on) },
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: false },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    css: false,
    setupFiles: ['tests/setup.ts'],
    testTimeout: 20000,
  },
}
})
