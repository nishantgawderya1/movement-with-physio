// Local Android rehearsal, with a dedicated, app-trusted TLS certificate.
// The hosted build never bundles this entry point or the local SQLite driver.
import { createServer } from 'node:https'
import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { isIPv4 } from 'node:net'
import { resolve, join, extname, isAbsolute } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { X509Certificate } from 'node:crypto'
import { createClient } from '@libsql/client'
import { configure, handleRequest } from '../server/handler.mjs'

const [host, folder] = process.argv.slice(2)
const port = 4543
const site = fileURLToPath(new URL('../dist/public/', import.meta.url))
const privateIP = (value) =>
  isIPv4(value) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(value)
if (!privateIP(host) || !folder || !isAbsolute(folder))
  throw new Error('Expected a private IPv4 address and an absolute data directory.')
const root = resolve(folder)
const cert = await readFile(join(root, 'server.pem'))
const identity = new X509Certificate(cert)
if (!identity.checkIP(host) || Date.parse(identity.validTo) <= Date.now())
  throw new Error('Check the server certificate and laptop IP address.')
const key = await readFile(join(root, 'server-key.pem'))
const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'))
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.html': 'text/html',
  '.task': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain',
}
await stat(join(site, 'index.html'))
const db = createClient({ url: pathToFileURL(join(root, 'private.db')).href })
const runtime = configure(process.env, db)

function reject(res, status) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' })
  res.end('{"error":"Request unavailable."}')
}

const server = createServer(
  {
    cert,
    key,
    passphrase: process.env.LAN_CERT_PASSWORD,
    minVersion: 'TLSv1.2',
    requestTimeout: 15_000,
    headersTimeout: 10_000,
  },
  async (req, res) => {
    try {
      if (!privateIP(req.socket.remoteAddress) || req.headers.host !== host + ':' + port)
        return reject(res, 403)
      for (const { key, value } of config.headers[0].headers) res.setHeader(key, value)
      const path = req.url.split('?')[0]
      if (path.startsWith('/api/')) {
        delete req.headers['x-forwarded-for']
        delete req.headers['x-vercel-forwarded-for']
        req.query = { action: path.substring(5) }
        const data = []
        let size = 0
        for await (const part of req) {
          size += part.length
          if (size > 65536) return reject(res, 413)
          data.push(part)
        }
        req.body = Buffer.concat(data).toString('utf8')
        return await handleRequest(req, res, () => runtime)
      }
      if (!['GET', 'HEAD'].includes(req.method)) return reject(res, 405)
      const asset = path === '/' ? 'index.html' : path.substring(1)
      const type = types[extname(asset)]
      if (!type || !/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.[a-z0-9]+$/i.test(asset))
        return reject(res, 404)
      const filename = join(site, asset)
      const meta = await stat(filename)
      if (!meta.isFile()) return reject(res, 404)
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': meta.size })
      if (req.method === 'HEAD') return res.end()
      createReadStream(filename)
        .on('error', () => res.destroy())
        .pipe(res)
    } catch {
      if (!res.headersSent) reject(res, 404)
      else res.destroy()
    }
  },
)
server.on('error', (e) => {
  console.error(
    e.code === 'EADDRINUSE'
      ? 'The rehearsal port is already in use.'
      : 'Cannot bind the rehearsal address. Check the laptop Wi-Fi and address.',
  )
  db.close()
  process.exitCode = 1
})
server.listen(port, host, () =>
  console.log(
    'Movement LAN is listening on ' +
      host +
      ':' +
      port +
      '. Keep this window open. Press Ctrl+C to stop.',
  ),
)
process.once('SIGINT', () => server.close(() => db.close()))
