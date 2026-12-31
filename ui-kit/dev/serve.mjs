// Dev only: serves the PRODUCTION kit build (../kit) and the made-up Dashboard fixtures bundle for dev/preview.html.
//   npm run preview   (builds both, then serves http://localhost:5174/dev/preview.html?role=owner)
// Binds to localhost, reads no network, no Firebase.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const here = import.meta.dirname
const MAP = [['/kit/', path.resolve(here, '../../kit')], ['/dev/fixtures.js', path.resolve(here, '.out/fixtures.js')], ['/dev/', here]]
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' }
const port = Number(process.env.PORT || 5174)
http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0])
  for (const [prefix, target] of MAP) {
    if (!url.startsWith(prefix)) continue
    const file = prefix.endsWith('/') ? path.join(target, url.slice(prefix.length)) : target
    if (!path.resolve(file).startsWith(path.resolve(target.endsWith('.js') ? path.dirname(target) : target))) break
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); res.end('not found'); return }
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(buf)
    })
    return
  }
  res.writeHead(404); res.end('not found')
}).listen(port, '127.0.0.1', () => console.log('preview on http://localhost:' + port + '/dev/preview.html'))
