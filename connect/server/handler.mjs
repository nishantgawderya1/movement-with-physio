import { check, mac } from './auth.mjs'
import { createStore } from './store.mjs'
import { execute } from './service.mjs'

export function configure(env, client) {
  const key = (env.CONNECT_MASTER || '').trim()
  if (!/^[0-9a-f]{64}$/i.test(key)) throw Error('Configuration missing')
  const secret = Buffer.from(key, 'hex')
  const expires = Number(env.CONNECT_INVITE_UNTIL)
  if (secret.length !== 32 || !Number.isSafeInteger(expires) || expires <= 0)
    throw Error('Configuration missing')
  const space = mac(secret, 'space:v1').toString('hex').slice(0, 20)
  const store = createStore({ space, secret: mac(secret, 'records:v1'), client })
  return { secret, expires, store, env }
}

let production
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
    check(typeof action === 'string' && /^[a-z]{1,20}$/.test(action), 404, 'Unknown action.')
    check(req.method === 'POST', 405, 'Use POST.')
    check(
      !req.headers.origin || req.headers.origin === expectedOrigin,
      403,
      'Invalid origin.',
    )
    check(/^application\/json(?:;|$)/i.test(req.headers['content-type'] || ''), 415, 'Use JSON.')
    check(!(Number(req.headers['content-length']) > 65536), 413, 'Request too large.')
    let body
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    } catch {
      return reply(400, { error: 'Invalid JSON.' })
    }
    check(body && Buffer.byteLength(JSON.stringify(body)) <= 65536, 400, 'Invalid request.')
    const ip = String(
      req.headers['x-vercel-forwarded-for'] ||
        req.headers['x-forwarded-for'] ||
        req.socket.remoteAddress,
    )
      .split(',')[0]
      .trim()
    const token = req.headers.authorization?.match(/^Bearer ([\w-]{43})$/)?.[1]
    return reply(200, await execute(getRuntime(), action, body, token, ip))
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
