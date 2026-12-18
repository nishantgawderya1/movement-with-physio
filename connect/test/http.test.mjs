import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createClient } from '@libsql/client'
import { configure, handleRequest } from '../server/handler.mjs'
import { invitation } from '../server/auth.mjs'

function setup(t) {
  const db = createClient({ url: 'file::memory:' })
  t.after(() => db.close())
  const key = randomBytes(32)
  const env = {
    CONNECT_MASTER: key.toString('hex'),
    CONNECT_INVITE_UNTIL: String(Date.now() + 60_000),
  }
  const runtime = configure(env, db)
  const headers = {
    host: 'connect.example',
    origin: 'https://connect.example',
    'content-type': 'application/json',
  }
  async function post(action, body, overrides = {}) {
    const req = {
      socket: { remoteAddress: '127.0.0.1' },
      method: 'POST',
      query: { action },
      body,
      ...overrides,
      headers: { ...headers, ...overrides.headers },
    }
    const res = {
      headers: {},
      setHeader(name, value) {
        this.headers[name] = value
      },
      end(value) {
        this.value = JSON.parse(value)
      },
    }
    await handleRequest(req, res, () => runtime)
    assert.match(res.headers['Cache-Control'], /no-store/)
    assert.match(res.headers['Content-Type'], /application\/json/)
    return res
  }
  return { post, env, db, key }
}

test('HTTP adapter handles a JSON string or parsed payload and requires a valid session', async (t) => {
  const { post, key } = setup(t)
  const signup = {
    username: 'test_user',
    name: 'Example',
    password: randomBytes(24).toString('hex'),
    code: invitation(key, 'patient'),
  }
  const start = await post('activate', JSON.stringify(signup))
  assert.equal(start.statusCode, 200)
  assert.equal((await post('state', {})).statusCode, 401)
  const headers = { authorization: 'Bearer ' + start.value.token }
  const state = await post('state', {}, { headers })
  assert.equal(state.value.user.role, 'patient')
  assert.equal(state.value.paired, false)
  assert.equal((await post('logout', '{}', { headers })).statusCode, 200)
  assert.equal((await post('state', '{}', { headers })).statusCode, 401)
})

test('service accepts only same-origin JSON POST requests with bounded bodies', async (t) => {
  const { post } = setup(t)
  for (const [overrides, status] of [
    [{ method: 'GET' }, 405],
    [{ headers: { origin: 'https://another.example' } }, 403],
    [{ headers: { 'content-type': 'text/plain' } }, 415],
    [{ headers: { 'content-length': '65537' } }, 413],
    [{ query: { action: ['state'] } }, 404],
  ])
    assert.equal((await post('state', '{}', overrides)).statusCode, status)
  assert.equal((await post('state', '{')).statusCode, 400)
  assert.equal((await post('state', { note: 'x'.repeat(65536) })).statusCode, 400)
})

test('configuration rejects malformed master and expiry before opening storage', (t) => {
  const { env, db } = setup(t)
  assert.throws(() => configure({ ...env, CONNECT_MASTER: env.CONNECT_MASTER + 'x' }, db))
  assert.throws(() => configure({ ...env, CONNECT_INVITE_UNTIL: '' }, db))
})

test('device session restores with its cookie and handle, expires and revokes', async (t) => {
  const { post, key } = setup(t)
  const user = { username: 'device-patient', password: randomBytes(20).toString('hex') }
  const start = await post('activate', {
    ...user, name: 'Device Patient', code: invitation(key, 'patient'),
  }, { headers: { 'x-movement-session': 'remember' } })
  assert.equal(start.statusCode, 200)
  const [cookie] = start.headers['Set-Cookie']
  assert.match(cookie, /Path=\/api\/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000$/)
  const handle = start.value.token
  assert.match(handle, /^device\.[\w-]{43}$/)
  assert.ok(!JSON.stringify(start.value).includes(cookie.split(';')[0].split('=')[1]))
  const headers = { cookie: cookie.split(';')[0], 'x-movement-session': handle }
  assert.equal((await post('state', {}, { headers: { cookie: headers.cookie } })).statusCode, 401)
  assert.equal((await post('state', {}, { headers: { 'x-movement-session': handle } })).statusCode, 401)
  assert.equal((await post('state', {}, { headers: { ...headers, origin: 'https://other.example' } })).statusCode, 403)
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now + 20 * 86400_000)
  assert.equal((await post('state', {}, { headers })).statusCode, 200)
  clock.mock.mockImplementation(() => now + 31 * 86400_000)
  assert.equal((await post('state', {}, { headers })).statusCode, 401)
  clock.mock.restore()

  const refreshed = await post('login', user, { headers: { 'x-movement-session': 'remember' } })
  const newer = { cookie: refreshed.headers['Set-Cookie'].at(-1).split(';')[0], 'x-movement-session': refreshed.value.token }
  assert.equal((await post('state', {}, { headers })).statusCode, 401)
  assert.equal((await post('logout', {}, { headers: { ...newer, 'x-movement-session': handle } })).statusCode, 401)
  assert.equal((await post('state', {}, { headers: newer })).statusCode, 200)
  const logout = await post('logout', {}, { headers: newer })
  assert.equal(logout.statusCode, 200)
  assert.match(logout.headers['Set-Cookie'], /Max-Age=0$/)
  assert.equal((await post('state', {}, { headers: newer })).statusCode, 401)
})
