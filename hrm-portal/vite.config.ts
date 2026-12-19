import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'
import { readFileSync } from 'node:fs'

// The build id written by scripts/write-version.mjs (first step of the Netlify build command) into <repo root>/version.json.
// Embedded so the running portal knows its own build; 'dev' (no file, dev server, tests) disables the version watch.
function appBuild(): string {
  try {
    return String(JSON.parse(readFileSync(fileURLToPath(new URL('../version.json', import.meta.url)), 'utf8')).build || 'dev')
  } catch {
    return 'dev'
  }
}

// The portal is served at /hrm/ on the SAME origin as the main app (same origin = shared Firebase sign-in).
// It builds into <repo root>/hrm/ (gitignored). The main app has no build step and is not touched.
export default defineConfig({
  base: '/hrm/',
  plugins: [vue()],
  define: { __APP_BUILD__: JSON.stringify(appBuild()) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: {
    outDir: '../hrm',
    emptyOutDir: true,
    sourcemap: false,
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    css: false,
    // CI runners are small: the payroll/shift parity files run thousands of synchronous cases, and with one worker per
    // core the workers starve the main process, whose RPC then times out ("Timeout calling onTaskUpdate", exit 1).
    maxWorkers: 2,
    // Gives the worker's event loop a turn after every test so the RPC reply to onTaskUpdate is read (see tests/setup.yield.ts).
    setupFiles: ['tests/setup.yield.ts'],
    // frappe-ui ships .ts/.vue source with extensionless imports; Vitest must transform it, not load it as-is.
    server: { deps: { inline: [/frappe-ui/] } },
  },
})
