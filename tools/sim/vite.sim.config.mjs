// Vite config for the simulation rig. Used ONLY by tools/sim/run-rig.sh (`vite --config`), never by the Netlify build.
// It mirrors hrm-portal/vite.config.ts (same base, alias, plugin) and adds a dev middleware that stands in for the two things the portal
// normally gets from Netlify and the main app, neither of which exists locally:
//   - the server-side gate: GET /hrm/_session (edge function) and POST/DELETE /.netlify/functions/hrm-session -> always "ok"
//   - the main app's sign-in at "/": a small sign-in form that uses the portal's own Firebase Auth (pointed at the Auth emulator by VITE_USE_EMULATOR=1)
// Keep this file in step with hrm-portal/vite.config.ts by hand (base, alias).
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const portal = join(here, '..', '..', 'hrm-portal')
const req = createRequire(join(portal, 'package.json'))
const vueMod = req('@vitejs/plugin-vue')
const vue = vueMod.default || vueMod

if (process.env.VITE_USE_EMULATOR !== '1') throw new Error('The sim config needs VITE_USE_EMULATOR=1 (run-rig.sh sets it).')

const LOGIN = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sim sign-in</title>
<style>body{font:16px system-ui;margin:0;display:grid;place-items:center;min-height:100vh;background:#f5f6f8}form{background:#fff;padding:24px;border-radius:12px;box-shadow:0 2px 12px #0002;width:min(340px,90vw);display:grid;gap:10px}
.bar{position:fixed;top:0;left:0;right:0;background:#b91c1c;color:#fff;font:600 12px/18px system-ui;text-align:center}input,button{font:inherit;padding:10px;border-radius:8px;border:1px solid #bbb}button{background:#111;color:#fff;border:0}#err{color:#b91c1c;min-height:1.2em;font-size:14px}</style></head>
<body><div class="bar">EMULATOR demo-grvy-sim: synthetic data, nothing here touches the live project</div>
<form id="f"><b>Sim sign-in (stands in for the main app login)</b><input id="email" type="email" placeholder="email" autocomplete="username" required><input id="password" type="password" placeholder="password" autocomplete="current-password" required><button id="go" type="submit">Sign in</button><div id="err"></div></form>
<script type="module">
import { signInWithEmailAndPassword } from 'firebase/auth'
import { getPortalAuth } from '/src/auth/firebase.ts'
const auth = getPortalAuth()
window.__simAuth = auth
document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault()
  try {
    await signInWithEmailAndPassword(auth, document.getElementById('email').value.trim(), document.getElementById('password').value)
    location.assign('/hrm/')
  } catch (x) { document.getElementById('err').textContent = String((x && x.code) || x) }
})
</script></body></html>`

function simServer() {
  return {
    name: 'grvy-sim-server',
    configureServer(server) {
      server.middlewares.use(async (rq, rs, next) => {
        const url = (rq.url || '').split('?')[0]
        const json = (code, obj) => { rs.statusCode = code; rs.setHeader('content-type', 'application/json'); rs.end(JSON.stringify(obj)) }
        if (url === '/hrm/_session') return json(200, { ok: true, role: 'sim' })
        if (url === '/.netlify/functions/hrm-session') return json(200, { ok: true })
        if (url.startsWith('/.netlify/functions/')) return json(404, { error: 'No Netlify functions in the sim rig' })
        if (url === '/' || url === '/index.html') {
          const html = await server.transformIndexHtml('/', LOGIN)
          rs.setHeader('content-type', 'text/html')
          return rs.end(html)
        }
        next()
      })
    },
  }
}

export default {
  root: portal,
  base: '/hrm/',
  plugins: [vue(), simServer()],
  define: { __APP_BUILD__: JSON.stringify('dev') },
  resolve: { alias: { '@': join(portal, 'src') } },
  server: { host: '127.0.0.1', port: Number(process.env.SIM_PORT || 5173), strictPort: true, fs: { allow: [join(here, '..', '..')] } },
  clearScreen: false,
}
