import path from 'path'
import fs from 'fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import scopeCss from './scripts/scope-css.mjs'

// Builds the kit into ../kit/ (served at /kit/ by Netlify; the folder is git-ignored like /hrm/): one classic script
// (global GRVYKit) and one stylesheet, both with hashed names, plus kit/manifest.json naming them. js/kit-mount.js reads
// the manifest (never cached) and loads the two files. A failing build fails the deploy (netlify.toml).
const outDir = path.resolve(import.meta.dirname, '../kit')

function manifestPlugin(): Plugin {
  return {
    name: 'grvy-kit-manifest',
    apply: 'build',
    writeBundle() {
      const files = fs.readdirSync(outDir)
      const js = files.filter((f) => /^kit-[\w-]+\.js$/.test(f))
      const css = files.filter((f) => /^kit-[\w-]+\.css$/.test(f))
      if (js.length !== 1 || css.length !== 1) throw new Error('kit manifest: expected one kit-*.js and one kit-*.css, got ' + files.join(', '))
      fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ js: js[0], css: css[0], global: 'GRVYKit' }, null, 2) + '\n')
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), manifestPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
    __KIT_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')).version),
  },
  css: { postcss: { plugins: [scopeCss()] } },
  build: {
    outDir,
    emptyOutDir: true,
    cssCodeSplit: false,
    sourcemap: false,
    lib: { entry: path.resolve(import.meta.dirname, 'src/entry.tsx'), name: 'GRVYKit', formats: ['iife'], fileName: () => 'kit-[hash].js', cssFileName: 'kit' },
    rollupOptions: { output: { entryFileNames: 'kit-[hash].js', assetFileNames: 'kit-[hash][extname]' } },
  },
})
