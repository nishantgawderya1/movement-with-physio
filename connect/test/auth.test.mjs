import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { createClient } from '@libsql/client'
import { createStore } from '../server/store.mjs'
import { invitation } from '../server/auth.mjs'
import { execute } from '../server/service.mjs'

function service(t) {
  const client = createClient({ url: 'file::memory:' })
  t.after(() => client.close())
  const secret = randomBytes(32)
  const store = createStore({ client, secret, space: 'abbadaba' })
  const runtime = { secret, store, expires: Date.now() + 60000, env: {} }
  const post = (action, body = {}, token) => execute(runtime, action, body, token, '127.0.0.1')
  const person = (role) => ({
    code: invitation(secret, role),
    name: 'Example ' + role,
    username: 'ex-' + role,
    password: randomBytes(22).toString('hex'),
  })
  return { person, post, runtime }
}
test('one use, invitation-derived roles, activation race and revocation', async (t) => {
  const { post, person } = service(t)
  const p = person('patient'),
    th = person('therapist')
  const attempts = await Promise.allSettled([
    post('activate', { ...p, role: 'therapist' }),
    post('activate', p),
  ])
  assert.equal(attempts.filter((r) => r.status === 'fulfilled').length, 1)
  const actual = attempts.find((a) => a.status === 'fulfilled').value
  assert.equal(actual.role, 'patient')
  const state = await post('state', {}, actual.token)
  assert.equal(state.paired, false)
  assert.deepEqual(state.contacts, [])
  assert.deepEqual(state.bookings, [])
  await assert.rejects(post('activate', { ...th, username: p.username }), { status: 409 })
  const next = await post('activate', th)
  assert.equal(next.role, 'therapist')
  const pair = await post('state', {}, next.token)
  assert.equal(pair.paired, true)
  assert.equal(pair.contacts[0].name, p.name)
  assert.equal(pair.bookings[0].status, 'confirmed')
  assert.equal(JSON.stringify(pair).includes(p.username), false)
  await assert.rejects(post('assign', { patient: 1, exercise: 'raise', reps: 2 }, actual.token), {
    status: 403,
  })
  await assert.rejects(post('login', { ...p, password: th.password }), { status: 401 })
  const again = await post('login', { ...p, role: 'therapist' })
  assert.equal(again.role, 'patient')
  await assert.rejects(post('state', {}, actual.token), { status: 401 })
  await post('logout', {}, again.token)
  await assert.rejects(post('state', {}, again.token), { status: 401 })
})
test('rejects unknown, missing, expired and over-limit signups', async (t) => {
  const { post, person, runtime } = service(t)
  const p = person('patient')
  await assert.rejects(post('state'), { status: 401 })
  await assert.rejects(post('activate', { ...p, password: 'too short' }), { status: 400 })
  await assert.rejects(post('activate', { ...p, code: 'wrong' }), { status: 403 })
  runtime.expires = 1
  for (let i = 0; i < 22; i++) await assert.rejects(post('activate', p), { status: 403 })
  await assert.rejects(post('activate', p), { status: 429 })
})
test('signaling and plan history survive separate server calls and revoke on leave', async (t) => {
  const { post, person } = service(t)
  const p = (await post('activate', person('patient'))).token
  const th = (await post('activate', person('therapist'))).token
  const room = { op: 'join', id: 1 }
  const { key } = await post('room', room, p)
  const other = await post('room', room, th)
  assert.equal(other.key, key)
  assert.ok((await post('ice', {}, p)).iceServers.length)
  await post('logout', {}, th)
  assert.equal((await post('room', { id: 1, op: 'poll', key }, p)).ended, true)
})

test('authorized ICE requests use temporary relay credentials and tolerate an outage', async (t) => {
  const { post, person, runtime } = service(t)
  const patient = (await post('activate', person('patient'))).token
  runtime.env = { TURN_KEY_ID: 'fixture', TURN_KEY_API_TOKEN: 'server-only' }
  await assert.rejects(post('ice', {}, patient), { status: 403 })
  await post('activate', person('therapist'))
  const iceServers = [
    { urls: ['turn:relay.invalid:3478'], username: 'temporary', credential: 'short-lived' },
  ]
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json({ iceServers }))
  assert.deepEqual(await post('ice', {}, patient), { iceServers })
  const [url, options] = mock.mock.calls[0].arguments
  assert.equal(
    url,
    'https://rtc.live.cloudflare.com/v1/turn/keys/fixture/credentials/generate-ice-servers',
  )
  assert.equal(options.headers.Authorization, 'Bearer server-only')
  assert.deepEqual(JSON.parse(options.body), { ttl: 3600 })
  mock.mock.mockImplementation(async () => {
    throw new Error('Temporary outage')
  })
  const fallback = await post('ice', {}, patient)
  assert.ok(fallback.iceServers[0].urls.every((s) => s.startsWith('stun:')))
})
