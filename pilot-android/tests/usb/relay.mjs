// Run alongside the local review workspace. Both ends stay on IPv4 loopback.
import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import { createServer } from 'node:https'
import { X509Certificate } from 'node:crypto'

const address = '127.0.0.1'
const phone = new URL('https://127.0.0.1:4543')
const workspace = new URL('http://127.0.0.1:4425')
const certificate = readFileSync(process.env.REVIVE_USB_CERT)
const leaf = new X509Certificate(certificate)
if (!leaf.checkIP(address) || Date.now() < Date.parse(leaf.validFrom) || Date.now() >= Date.parse(leaf.validTo)) {
  throw new Error('The USB server certificate must be valid now for 127.0.0.1.')
}
const options = {
  cert: certificate,
  key: process.env.REVIVE_USB_EPHEMERAL_PEM || readFileSync(process.env.REVIVE_USB_KEY),
  passphrase: process.env.REVIVE_USB_TLS_PASSPHRASE,
  minVersion: 'TLSv1.2',
}
const allowedHeaders = ['accept', 'accept-encoding', 'authorization', 'content-type', 'content-length', 'cookie',
  'range', 'if-none-match', 'if-modified-since', 'user-agent', 'x-movement-session']
const server = createServer(options, (req, res) => {
  if (req.socket.remoteAddress !== address || req.headers.host !== phone.host ||
      (req.headers.origin !== undefined && req.headers.origin !== phone.origin)) {
    return res.writeHead(403).end()
  }
  if (!['GET', 'HEAD', 'POST'].includes(req.method)) return res.writeHead(405).end()
  if (!req.url.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) {
    return res.writeHead(400).end()
  }
  const headers = { host: workspace.host }
  for (const name of allowedHeaders) {
    if (req.headers[name] !== undefined) headers[name] = req.headers[name]
  }
  if (req.headers.origin) headers.origin = workspace.origin
  const upstream = request({hostname: address, port: workspace.port, method: req.method, path: req.url, headers}, reply => {
    const headers = { ...reply.headers }
    delete headers.connection
    delete headers['keep-alive']
    delete headers['transfer-encoding']
    res.writeHead(reply.statusCode, headers)
    reply.on('error', () => res.destroy())
    reply.pipe(res)
  })
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502)
    res.end()
  })
  res.on('close', () => upstream.destroy())
  req.on('error', () => upstream.destroy())
  req.pipe(upstream)
})
server.listen(Number(phone.port), address, () => console.log('USB relay listening on ' + phone.origin))
