import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { extname, resolve, sep } from 'node:path'
import { openStore } from './server/store.mjs'
import { createApi, requireThat } from './server/care.mjs'

const root = fileURLToPath(new URL('./public/', import.meta.url))
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.png': 'image/png',
}
const headers = {
  'Content-Security-Policy':
    "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  'Cache-Control': 'no-store',
}

async function body(request) {
  requireThat(request.headers['content-type'] === 'application/json', 'JSON required.', 415)
  const parts = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    requireThat(size <= 64000, 'Request too large.', 413)
    parts.push(chunk)
  }
  const payload = JSON.parse(Buffer.concat(parts).toString('utf8'))
  requireThat(payload && typeof payload === 'object' && !Array.isArray(payload))
  return payload
}

export async function start({ port = 4173, file } = {}) {
  if (!file) {
    await mkdir(new URL('./data/', import.meta.url), { recursive: true })
    file = fileURLToPath(new URL('./data/rehearsal.sqlite', import.meta.url))
  }
  const db = openStore(file)
  const api = createApi(db)
  const server = createServer(async (req, res) => {
    const json = (status, data) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    try {
      const host = req.headers.host
      requireThat(
        ['127.0.0.1', 'localhost'].some((h) => host === h + ':' + server.address().port),
        'Local demo only.',
        403,
      )
      requireThat(!req.headers.origin || req.headers.origin === 'http://' + host, 'Wrong origin.', 403)
      const path = new URL(req.url, 'http://' + host).pathname
      if (path.startsWith('/api/')) {
        requireThat(req.method === 'POST', 'POST required.', 405)
        const token = req.headers.authorization?.match(/^Bearer ([\w-]+)$/)?.[1]
        return json(200, api(path.slice(5), token, await body(req)))
      }
      const target = resolve(root, path === '/' ? 'index.html' : decodeURIComponent(path.slice(1)))
      const type = mime[extname(target)]
      requireThat(
        req.method === 'GET' && target.startsWith(resolve(root) + sep) && type,
        'Page not found.',
        404,
      )
      const asset = await readFile(target)
      res.writeHead(200, { ...headers, 'Content-Type': type })
      res.end(asset)
    } catch (err) {
      const status = err.status || (err instanceof SyntaxError ? 400 : err.code === 'ENOENT' ? 404 : 500)
      if (status === 500) console.error('Server error', err.code || err.name)
      json(status, {
        error: err.status
          ? err.message
          : status === 404
            ? 'File unavailable.'
            : 'Unable to process this request.',
      })
    }
  })
  server.on('close', () => db.close())
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok))
  return server
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = await start({ port: Number(process.env.STUDIO_PORT || 4173) })
  console.log('Movement With Physios at http://127.0.0.1:' + server.address().port + '/')
  console.log('Local rehearsal only. Use fictional data. Press Ctrl+C to stop.')
}
