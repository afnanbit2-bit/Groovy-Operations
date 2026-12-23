// Vite PREVIEW config for the simulation rig's production-build comparison (tools/sim/sessions/perf.cjs). NOT used by the Netlify build.
//   cd hrm-portal && VITE_USE_EMULATOR=1 ./node_modules/.bin/vite build --outDir /tmp/hrm-prod --emptyOutDir
//   cd hrm-portal && SIM_PROD_DIR=/tmp/hrm-prod ./node_modules/.bin/vite preview --config ../tools/sim/vite.sim.preview.mjs   (http://127.0.0.1:4173/hrm/)
// Same stand-in for the Netlify gate as vite.sim.config.mjs. There is no sign-in page here: perf.cjs signs in on the dev origin and moves the saved auth state.
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
const here = dirname(fileURLToPath(import.meta.url))
const portal = join(here, '..', '..', 'hrm-portal')
export default {
  root: portal,
  base: '/hrm/',
  build: { outDir: process.env.SIM_PROD_DIR || '/tmp/hrm-prod' },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  plugins: [{
    name: 'grvy-sim-preview',
    configurePreviewServer(server) {
      server.middlewares.use((rq, rs, next) => {
        const url = (rq.url || '').split('?')[0]
        const json = (code, obj) => { rs.statusCode = code; rs.setHeader('content-type', 'application/json'); rs.end(JSON.stringify(obj)) }
        if (url === '/hrm/_session') return json(200, { ok: true, role: 'sim' })
        if (url === '/.netlify/functions/hrm-session') return json(200, { ok: true })
        if (url.startsWith('/.netlify/functions/')) return json(404, { error: 'No Netlify functions in the sim rig' })
        next()
      })
    },
  }],
}
