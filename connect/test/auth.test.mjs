import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { createHmac, randomBytes } from 'node:crypto'
import { createClient } from '@libsql/client'
import { createStore } from '../server/store.mjs'
import { initialState, invitation } from '../server/auth.mjs'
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

async function scheduleVideo(post, patient, therapist) {
  const state = await post(
    'book',
    {
      instant: true,
      therapist: 2,
      kind: 'video',
      reason: 'Exercise review',
    },
    patient,
  )
  const { id } = state.bookings[0]
  await post('status', { id, status: 'confirmed' }, therapist)
  return id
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
  assert.deepEqual(pair.bookings, [])
  assert.equal((await post('state', {}, actual.token)).contacts[0].name, th.name)
  assert.equal(
    (await post('assign', { patient: 1, exercise: 'raise', reps: 2 }, next.token)).plans.length,
    1,
  )
  await scheduleVideo(post, actual.token, next.token)
  assert.equal((await post('state', {}, next.token)).contacts[0].name, p.name)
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

test('private sign-in aliases resolve to the same account and remain reserved during activation', async (t) => {
  const { post, person, runtime } = service(t)
  const patient = person('patient')
  await post('activate', patient)
  const canonical = 'updated-login'
  await runtime.store.transact(initialState, (db) => {
    const auth = db.auth.find((row) => row.id === 1)
    auth.previousUsername = auth.username
    auth.username = canonical
    return { changed: true }
  })
  for (const name of [canonical, patient.username.toUpperCase()]) {
    const { token } = await post('login', { username: name, password: patient.password })
    const state = await post('state', {}, token)
    assert.equal(state.user.id, 1)
    assert.equal(state.user.username, canonical)
    assert(!JSON.stringify(state).includes(patient.username))
  }
  await assert.rejects(post('login', { username: patient.username, password: 'wrong-password' }), {
    status: 401,
  })
  const therapist = (await post('activate', person('therapist'))).token
  const { issuedInvitation } = await post('invite', { label: 'New participant' }, therapist)
  for (const username of [patient.username, canonical]) {
    await assert.rejects(post('activate', { ...patient, code: issuedInvitation.code, username }), {
      status: 409,
    })
  }
  assert(!JSON.stringify(await post('state', {}, therapist)).includes(patient.username))
})

test('patient invitations are issuer-bound and single use; enrolled patients see only their own care', async (t) => {
  const { post, person, runtime } = service(t)
  const therapist = (await post('activate', person('therapist'))).token
  assert.deepEqual((await post('state', {}, therapist)).contacts, [])
  await assert.rejects(post('invite', { label: '' }, therapist), { status: 400 })
  const { issuedInvitation } = await post('invite', { label: 'Second participant' }, therapist)
  const p1 = (await post('activate', person('patient'))).token
  await assert.rejects(post('invite', { label: 'Private' }, p1), { status: 403 })
  await assert.rejects(post('revokeinvite', { id: issuedInvitation.id }, p1), { status: 403 })
  const p1State = await post('state', {}, p1)
  assert.equal(p1State.pendingInvitations, undefined)
  const state = await post('state', {}, therapist)
  assert.equal(state.pendingInvitations.length, 1)
  assert.equal(state.issuedInvitation, undefined)
  assert(!JSON.stringify(state).includes(issuedInvitation.code))
  await runtime.store.transact(initialState, (db) => {
    assert(!JSON.stringify(db).includes(issuedInvitation.code))
    return { changed: false }
  })
  const fields = {
    ...person('patient'),
    username: 'another',
    name: 'Second patient',
    role: 'therapist',
    therapistId: 999,
    code: issuedInvitation.code.match(/.{4}/g).join('-'),
  }
  await assert.rejects(post('activate', { ...fields, username: 'ex-patient' }), { status: 409 })
  // Freshly issued therapist invitations remain usable after the operator's original deadline.
  runtime.expires = 1
  const attempts = await Promise.allSettled([post('activate', fields), post('activate', fields)])
  assert.equal(attempts.filter((a) => a.status === 'fulfilled').length, 1)
  const enrolled = attempts.find((a) => a.status === 'fulfilled').value
  const p2 = enrolled.token
  assert.equal(enrolled.role, 'patient')
  assert.equal((await post('state', {}, p2)).user.id, 3)
  assert.deepEqual(
    (await post('state', {}, therapist)).contacts.map((c) => c.id),
    [1, 3],
  )
  assert.deepEqual((await post('state', {}, therapist)).pendingInvitations, [])
  const id = await scheduleVideo(post, p1, therapist)
  await post('assign', { patient: 1, exercise: 'raise', reps: 1 }, therapist)
  await post('record', { plan: 1, source: 'manual', reps: 1 }, p1)
  await post('message', { peer: 1, body: 'Visible only to first patient' }, therapist)
  const second = await post('state', {}, p2)
  assert.deepEqual(
    second.contacts.map((c) => c.id),
    [2],
  )
  for (const field of ['bookings', 'plans', 'results', 'messages'])
    assert.deepEqual(second[field], [])
  assert.deepEqual(Object.keys(second.busy[0]).sort(), ['start', 'therapist'])
  await assert.rejects(post('room', { id, op: 'join' }, p2), { status: 404 })
  await assert.rejects(post('ice', {}, p2), { status: 403 })
  assert.equal(
    (await post('assign', { patient: 3, exercise: 'curl', reps: 1 }, therapist)).plans.length,
    2,
  )
  assert.equal((await post('state', {}, p1)).plans.length, 1)
})

test('unused patient invitations can be revoked and expired codes cannot be redeemed', async (t) => {
  const { post, person, runtime } = service(t)
  const therapist = (await post('activate', person('therapist'))).token
  const data = { ...person('patient'), username: 'new-member' }
  const first = (await post('invite', { label: 'First' }, therapist)).issuedInvitation
  const removed = await post('revokeinvite', { id: first.id }, therapist)
  assert.deepEqual(removed.pendingInvitations, [])
  await assert.rejects(post('activate', { ...data, code: first.code }), { status: 403 })
  const second = (await post('invite', { label: 'Second' }, therapist)).issuedInvitation
  await runtime.store.transact(initialState, (db) => {
    db.invitations[0].expires = Date.now() - 1
    return { changed: true }
  })
  await assert.rejects(post('activate', { ...data, code: second.code }), { status: 403 })
  assert.deepEqual((await post('state', {}, therapist)).pendingInvitations, [])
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
  const id = await scheduleVideo(post, p, th)
  const room = { op: 'join', id }
  const { key } = await post('room', room, p)
  const other = await post('room', room, th)
  assert.equal(other.key, key)
  assert.ok((await post('ice', {}, p)).iceServers.length)
  await post('logout', {}, th)
  assert.equal((await post('room', { id, op: 'poll', key }, p)).ended, true)
})

test('authorized ICE requests use temporary relay credentials and tolerate an outage', async (t) => {
  const { post, person, runtime } = service(t)
  const patient = (await post('activate', person('patient'))).token
  runtime.env = { TURN_KEY_ID: 'fixture', TURN_KEY_API_TOKEN: 'server-only' }
  await assert.rejects(post('ice', {}, patient), { status: 403 })
  const therapist = (await post('activate', person('therapist'))).token
  await assert.rejects(post('ice', {}, patient), { status: 403 })
  await scheduleVideo(post, patient, therapist)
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

test('a confirmed visit gets an expiring private TURN credential without exposing the shared secret', async (t) => {
  const { post, person, runtime } = service(t)
  const patient = (await post('activate', person('patient'))).token
  const therapist = (await post('activate', person('therapist'))).token
  const id = await scheduleVideo(post, patient, therapist)
  const secret = randomBytes(32).toString('hex')
  const urls = ['turn:relay.invalid:3478?transport=udp', 'turns:relay.invalid:443?transport=tcp']
  runtime.env = { TURN_URLS: urls.join(', '), TURN_SHARED_SECRET: secret }
  await assert.rejects(post('ice', { id: 999999 }, patient), { status: 403 })
  const grant = await post('ice', { id }, patient)
  const { username, credential } = grant.iceServers[1]
  assert.deepEqual(grant.iceServers[1].urls, urls)
  const lifetime = Number(username.split(':')[0]) - Math.floor(Date.now() / 1000)
  assert.ok(lifetime <= 3600 && lifetime >= 3598)
  assert.equal(credential, createHmac('sha1', secret).update(username).digest('base64'))
  assert.equal(JSON.stringify(grant).includes(secret), false)
  const second = await post('ice', { id }, therapist)
  assert.notEqual(second.iceServers[1].username, username)
})

test('colleague invitations, city discovery, separate chat threads and durable unread cursors', async t => {
  const { post, person } = service(t)
  const p = (await post('activate', { ...person('patient'), city: 'Pune', area: 'East' })).token
  const lead = (await post('activate', { ...person('therapist'), city: 'Pune' })).token
  const invite = (await post('invite', { label: 'Colleague', role: 'therapist' }, lead)).issuedInvitation
  const colleague = (await post('activate', { ...person('therapist'), code: invite.code, username: 'colleague', city: 'pune', area: 'East' })).token
  const before = await post('state', {}, p)
  const id = (await post('state', {}, colleague)).user.id
  assert.equal(before.directory[0].id, id)
  assert.ok(!before.contacts.some(c => c.id === id))
  await assert.rejects(post('invite', { role: 'therapist', label:'Other' }, colleague), {status:403})
  await post('startchat', { peer:id }, p)
  const first = (await post('message',{peer:1,body:'Hi there'},colleague)).messages[0]
  assert.deepEqual((await post('state',{},lead)).messages,[])
  await post('markread',{peer:id,id:first.id},p)
  assert.equal((await post('state',{},p)).readThrough[id],first.id)
  await post('startchat',{peer:id},lead)
  await post('message',{peer:id,body:'Clinician conversation'},lead)
  assert.equal((await post('state',{},p)).messages.length,1)
  const visit = (await post('book',{therapist:id,kind:'video',instant:true,reason:'Consultation'},p)).bookings[0]
  await post('status',{id:visit.id,status:'confirmed'},colleague)
  await post('status',{id:visit.id,status:'reschedule requested',summary:'Please select another time.'},colleague)
  assert.equal((await post('state',{},p)).bookings[0].status,'reschedule requested')
  assert.equal((await post('state',{},lead)).bookings.length,0)
})
