// Local stand-in for Netlify, for checking the portal build: node hrm-portal/scripts/serve.mjs [port]
// Serves the REPO ROOT (so "/" is the real main app and "/hrm/" is the built portal in ../hrm), with the same
// two rules netlify.toml has: /hrm/* falls back to /hrm/index.html, everything else to /index.html.
// It is a convenience for tests and manual checks, not part of the deploy.
import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const port = Number(process.argv[2] || process.env.PORT || 4173)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml' }

async function fileFor(urlPath) {
  const rel = decodeURIComponent(urlPath).replace(/^\/+/, '')
  const abs = path.resolve(root, rel)
  if (!abs.startsWith(root + path.sep) && abs !== root) return null
  try {
    let s = await stat(abs)
    if (s.isDirectory()) return fileFor(path.posix.join(urlPath, 'index.html'))
    return s.isFile() ? abs : null
  } catch {
    return null
  }
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    if (url.pathname === '/hrm') {
      res.writeHead(301, { Location: '/hrm/' }).end()
      return
    }
    let file = await fileFor(url.pathname)
    if (!file) file = await fileFor(url.pathname.startsWith('/hrm/') ? '/hrm/index.html' : '/index.html')
    if (!file) {
      res.writeHead(404).end('not found')
      return
    }
    const hashed = url.pathname.startsWith('/hrm/assets/')
    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
    })
    res.end(await readFile(file))
  })
  .listen(port, '127.0.0.1', () => console.log(`serving ${root} on http://127.0.0.1:${port}  (/ main app, /hrm/ portal)`))
