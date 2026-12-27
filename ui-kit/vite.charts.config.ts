import path from 'path'
import fs from 'fs'
import { defineConfig, type Plugin } from 'vite'

// The second script of the kit (see vite.config.ts): the recharts-based chart code, built after the main script (npm run build) into the same ../kit/ folder,
// named kitcharts-[hash].js and added to kit/manifest.json as `charts`. It holds no React of its own: react, react-dom and the jsx runtime are the globals
// GRVYKit.__shared of the main script (src/entry.tsx), so the two scripts share one React. No CSS: the cards, and the Tailwind classes of the chart wrappers,
// are in the main stylesheet. js/kit-mount.js never loads this file; src/screens/dashboard/chart-slot.tsx fetches it the first time a chart is drawn.
const outDir = path.resolve(import.meta.dirname, '../kit')

function manifestPlugin(): Plugin {
  return {
    name: 'grvy-kit-charts-manifest',
    apply: 'build',
    writeBundle() {
      const files = fs.readdirSync(outDir).filter((f) => /^kitcharts-[\w-]+\.js$/.test(f))
      if (files.length !== 1) throw new Error('kit charts: expected one kitcharts-*.js, got ' + files.join(', '))
      const file = path.join(outDir, 'manifest.json')
      const m = JSON.parse(fs.readFileSync(file, 'utf8'))
      fs.writeFileSync(file, JSON.stringify({ ...m, charts: files[0] }, null, 2) + '\n')
    },
  }
}

// react, react-dom and the jsx runtime become small modules that read the main script's React (GRVYKit.__shared) at load time. Not `external`: some of
// recharts' dependencies are CommonJS and `require('react')`, which a plain external would leave as a call that does not exist in a browser.
const SHARED = ['react', 'react-dom', 'react/jsx-runtime']
function sharedReactPlugin(): Plugin {
  const names = new Map<string, string[]>()
  return {
    name: 'grvy-kit-shared-react',
    enforce: 'pre',
    async buildStart() { for (const id of SHARED) names.set(id, Object.keys(await import(id)).filter((k) => k !== 'default' && /^[A-Za-z_$][\w$]*$/.test(k))) },
    resolveId(id) { return SHARED.includes(id) ? '\0shared:' + id : null },
    load(id) {
      if (!id.startsWith('\0shared:')) return null
      const name = id.slice('\0shared:'.length)
      const lines = [`const R = globalThis.GRVYKit.__shared[${JSON.stringify(name)}]`, 'export default R']
      for (const k of names.get(name) || []) lines.push(`export const ${k} = R.${k}`)
      return lines.join('\n')
    },
  }
}

export default defineConfig({
  plugins: [sharedReactPlugin(), manifestPlugin()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir,
    emptyOutDir: false,
    cssCodeSplit: false,
    sourcemap: false,
    lib: { entry: path.resolve(import.meta.dirname, 'src/charts-entry.ts'), name: 'GRVYKitCharts', formats: ['iife'], fileName: () => 'kitcharts-[hash].js' },
    rollupOptions: { output: { entryFileNames: 'kitcharts-[hash].js' } },
  },
})
