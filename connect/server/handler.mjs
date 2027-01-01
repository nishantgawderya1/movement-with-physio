import { createHash } from 'node:crypto'
import { check, deviceSessionSeconds, mac } from './auth.mjs'
import { createStore } from './store.mjs'
import { execute } from './service.mjs'
import { createClips, PIECE } from './clips.mjs'

export function configure(env, client) {
  const key = (env.CONNECT_MASTER || '').trim()
  if (!/^[0-9a-f]{64}$/i.test(key)) throw Error('Configuration missing')
  const secret = Buffer.from(key, 'hex')
  const expires = Number(env.CONNECT_INVITE_UNTIL)
  if (secret.length !== 32 || !Number.isSafeInteger(expires) || expires <= 0)
    throw Error('Configuration missing')
  const space = mac(secret, 'space:v1').toString('hex').slice(0, 20)
  const store = createStore({ space, secret: mac(secret, 'records:v1'), client })
  const clips = createClips({ client: store.client, secret: mac(secret, 'clips:v1'), space })
  return { secret, expires, store, clips, env }
}

let production
const cookiePrefix = '__Secure-movement_session_'
const cookieOptions = '; Path=/api/; Secure; HttpOnly; SameSite=Strict'
const sessionHandle = (token) =>
  'device.' + createHash('sha256').update('handle:' + token).digest('base64url')
const cookieName = (handle) => cookiePrefix + handle.slice('device.'.length)

export default async function handler(req, res) {
  return handleRequest(req, res, () => (production ??= configure(process.env)))
}

export async function handleRequest(req, res, getRuntime, expectedOrigin = 'https://' + req.headers.host) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  function reply(status, value) {
    res.statusCode = status
    res.end(JSON.stringify(value))
  }
  try {
    const action = req.query.action
    if (action === 'teamdemo') return reply(404, { error: 'Unknown action.' })
    check(typeof action === 'string' && /^[a-z]{1,20}$/.test(action), 404, 'Unknown action.')
    check(req.method === 'POST', 405, 'Use POST.')
    check(
      !req.headers.origin || req.headers.origin === expectedOrigin,
      403,
      'Invalid origin.',
    )
    // Video pieces are the only binary request, with their own size limit.
    const upload = action === 'clipput'
    const type = upload ? /^application\/octet-stream$/i : /^application\/json(?:;|$)/i
    check(type.test(req.headers['content-type'] || ''), 415, upload ? 'Send video data.' : 'Use JSON.')
    const max = upload ? PIECE : 65536
    check(!(Number(req.headers['content-length']) > max), 413, 'Request too large.')
    let body
    if (upload) {
      check(Buffer.isBuffer(req.body), 400, 'Invalid request.')
      check(req.body.length <= max, 413, 'Request too large.')
      body = { id: String(req.headers['x-clip-id'] || ''), seq: Number(req.headers['x-clip-seq']), data: req.body }
    } else {
      try {
        body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
      } catch {
        return reply(400, { error: 'Invalid JSON.' })
      }
      check(body && Buffer.byteLength(JSON.stringify(body)) <= max, 400, 'Invalid request.')
    }
    const ip = String(
      req.headers['x-vercel-forwarded-for'] ||
        req.headers['x-forwarded-for'] ||
        req.socket.remoteAddress,
    )
      .split(',')[0]
      .trim()
    const deviceHeader = req.headers['x-movement-session']
    const signingIn = ['login','activate','googlefinish'].includes(action)
    const remember = signingIn && deviceHeader === 'remember'
    const cookies = String(req.headers.cookie || '').split(/;\s*/)
    let token = req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1]
    if (deviceHeader && !signingIn) {
      check(typeof deviceHeader === 'string' && /^device\.[\w-]{43}$/.test(deviceHeader),
        401, 'Sign in to continue.')
      const name = cookieName(deviceHeader)
      const cookie = cookies.find((entry) => entry.startsWith(name + '='))?.slice(name.length + 1)
      check(cookie && /^[\w-]{43}$/.test(cookie) && deviceHeader === sessionHandle(cookie),
        401, 'Your session ended. Sign in again.')
      token = cookie
    }
    const result = await execute(getRuntime(), action, body, token, ip, remember)
    if (result.binary) {
      res.setHeader('Content-Type', 'application/octet-stream')
      res.setHeader('X-Clip-Mime', result.mime)
      res.setHeader('X-Clip-Chunks', String(result.chunks))
      res.statusCode = 200
      return res.end(result.binary)
    }
    if (remember) {
      const handle = sessionHandle(result.token)
      // Scope deletion to the previous handle, including a delayed logout from an older login.
      const replaced = cookies.map((entry) => entry.split('=')[0])
        .filter((name) => name.startsWith(cookiePrefix) && /^[\w-]{43}$/.test(name.slice(cookiePrefix.length)))
        .map((name) => name + '=' + cookieOptions + '; Max-Age=0')
      const current = cookieName(handle) + '=' + result.token + cookieOptions + '; Max-Age=' + deviceSessionSeconds
      res.setHeader('Set-Cookie', [...replaced, current])
      return reply(200, { role: result.role, token: handle })
    }
    if (deviceHeader && action === 'logout')
      res.setHeader('Set-Cookie', cookieName(deviceHeader) + '=' + cookieOptions + '; Max-Age=0')
    return reply(200, result)
  } catch (err) {
    if (
      Number.isInteger(err.status) &&
      err.status >= 400 &&
      err.status < 500 &&
      err.constructor === Error
    )
      return reply(err.status, { error: err.message })
    console.error('Connect request failed', err.name, String(err.code || '').slice(0, 28))
    return reply(503, { error: 'Service unavailable. Check your connection and try again.' })
  }
}
