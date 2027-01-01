import { readFile, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { handleRequest } from '../server/handler.mjs'

const site = fileURLToPath(new URL('../dist/public/', import.meta.url))
const config = JSON.parse(await readFile(new URL('../dist/vercel.json', import.meta.url), 'utf8'))
const runtimePrefix = config.rewrites[0].destination.replace(/:file$/, '')
const runtimeHeaders = config.headers.find((rule) => rule.source === '/motion/assets/:version/:file').headers
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mp3': 'audio/mpeg',
  '.html': 'text/html',
  '.task': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain',
}
function reject(res, status) {
  res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'application/json' })
  res.end('{"error":"Request unavailable."}')
}

export async function createSiteHandler({ origin, runtime, allowAddress }) {
  await stat(join(site, 'index.html'))
  const authority = new URL(origin).host
  return async (req, res) => {
    try {
      if (!allowAddress(req.socket.remoteAddress) || req.headers.host !== authority)
        return reject(res, 403)
      for (const { key, value } of config.headers[0].headers) res.setHeader(key, value)
      const path = req.url.split('?')[0]
      if (path.startsWith('/api/')) {
        delete req.headers['x-forwarded-for']
        delete req.headers['x-vercel-forwarded-for']
        req.query = { action: path.substring(5) }
        const data = []
        let size = 0
        const upload = path === '/api/clipput'
        for await (const part of req) {
          size += part.length
          if (size > (upload ? 524_288 : 65_536)) return reject(res, 413)
          data.push(part)
        }
        req.body = upload ? Buffer.concat(data) : Buffer.concat(data).toString('utf8')
        return await handleRequest(req, res, () => runtime, origin)
      }
      if (!['GET', 'HEAD'].includes(req.method)) return reject(res, 405)
      const isVersionedRuntime = path.startsWith(runtimePrefix)
      const asset = path.startsWith('/motion/vendor/') ? runtimePrefix.slice(1) + path.slice('/motion/vendor/'.length)
        : path === '/' ? 'index.html' : path.substring(1)
      const type = types[extname(asset)]
      if (!type || !/^[a-z0-9_-]+(?:\/[a-z0-9_-]+)*\.[a-z0-9]+$/i.test(asset))
        return reject(res, 404)
      const filename = join(site, asset)
      const meta = await stat(filename)
      if (!meta.isFile()) return reject(res, 404)
      if (isVersionedRuntime) {
        for (const { key, value } of runtimeHeaders) res.setHeader(key, value)
      }
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': meta.size })
      if (req.method === 'HEAD') return res.end()
      createReadStream(filename)
        .on('error', () => res.destroy())
        .pipe(res)
    } catch {
      if (!res.headersSent) reject(res, 404)
      else res.destroy()
    }
  }
}
