import path from 'path'
import { defineConfig } from 'vite'

// Dev only: bundles the made-up Dashboard fixtures for the preview page. The kit build (vite.config.ts) never sees them.
export default defineConfig({
  build: {
    outDir: path.resolve(import.meta.dirname, 'dev/.out'),
    emptyOutDir: true,
    lib: { entry: path.resolve(import.meta.dirname, 'dev/fixtures-entry.ts'), name: 'GRVYDashFixtures', formats: ['iife'], fileName: () => 'fixtures.js' },
  },
})
