import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore } from '../server/store.mjs'
import { createApi } from '../server/care.mjs'
import { start } from '../server.mjs'

const patient = { email: 'aarav@example.test', password: 'Aarav-demo-27', role: 'patient' }
const therapist = { email: 'meera@example.test', password: 'Meera-demo-27', role: 'therapist' }
const signup = {
  role: 'patient',
  name: 'Demo Patient',
  email: 'another@example.test',
  password: 'Trial-account-123',
  goal: 'Test',
}
function fixture(t) {
  const db = openStore(':memory:')
  t.after(() => db.close())
  const api = createApi(db)
  const sign = (u, op = 'login') => {
    const { token } = api(op, null, u)
    return (a = 'state', b = {}) => api(a, token, b)
  }
  return { api, p: sign(patient), t: sign(therapist), other: sign(signup, 'register') }
}
function fails(fn, status) {
  assert.throws(fn, (e) => e.status === status)
}
function future() {
  const local = new Date(Date.now() + 19800000 + 5 * 86400000)
  local.setUTCHours(14, 0, 0, 0)
  return local.valueOf() - 19800000
}

test('offline demo upgrades only original sample names and preserves later profile edits', (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'studio-name-test-'))
  ctx.after(() => rmSync(dir, { recursive: true }))
  const file = join(dir, 'demo.sqlite')
  let db = openStore(file)
  const names = () => db.prepare('SELECT name FROM users ORDER BY id').all().map((u) => u.name)
  assert.deepEqual(names(), ['Nishant', 'Doctor Ayush', 'Isha Sen'])
  db.exec("UPDATE users SET name='Aarav Mehta' WHERE id IN (1,3)")
  db.exec("UPDATE users SET name='My clinician' WHERE id=2")
  db.exec('PRAGMA user_version = 0')
  db.close()
  db = openStore(file)
  assert.deepEqual(names(), ['Nishant', 'My clinician', 'Aarav Mehta'])
  db.exec("UPDATE users SET name='Aarav Mehta' WHERE id=1")
  db.close()
  db = openStore(file)
  assert.equal(names()[0], 'Aarav Mehta')
  db.close()
})

test('account roles persist, wrong portal and invalid credentials fail, logout revokes the ticket', (ctx) => {
  const { api, p, t, other } = fixture(ctx)
  assert.equal(p().user.role, 'patient')
  assert.equal(t().user.role, 'therapist')
  assert.equal(other().user.role, 'patient')
  assert.equal(other().bookings.length, 0)
  for (const [user, role] of [
    [patient, 'therapist'],
    [therapist, 'patient'],
  ])
    fails(() => api('login', null, { ...user, role }), 403)
  fails(() => api('login', null, { ...patient, password: 'IncorrectPassword' }), 401)
  fails(() => api('register', null, { ...signup, email: 'test2@example.test', role: 'therapist' }), 403)
  p('logout')
  fails(() => p(), 401)
  assert.equal(t().user.role, 'therapist')
})

test('patient must have confirmed care for messages and assignments, history is scoped', (ctx) => {
  const { p, t, other } = fixture(ctx)
  assert.equal(other().results.length, 0)
  const target = other().user.id
  fails(() => t('assign', { patient: target, exercise: 'raise', reps: 1, instructions: '' }), 403)
  fails(() => other('message', { peer: 2, body: 'Hello' }), 403)
  fails(() => p('assign', { patient: 1, exercise: 'raise', reps: 4, instructions: '' }), 403)
  fails(() => other('record', { plan: 1, reps: 5, source: 'manual', note: '' }), 409)
  assert.equal(
    p().contacts.some((c) => c.hash || c.email),
    false,
  )
  assert.equal(
    t().contacts.some((c) => c.id === target),
    false,
  )
})

test('appointment request, conflict detection, approval, care plan, notes and cancellation', (ctx) => {
  const { p, t, other } = fixture(ctx)
  const req = { kind: 'home', start: future(), reason: 'Review', therapist: 2, address: 'Sample home' }
  fails(() => other('book', { ...req, address: '' }), 400)
  const b = other('book', req).bookings[0]
  fails(() => p('book', req), 409)
  fails(() => other('status', { id: b.id, status: 'confirmed' }), 403)
  fails(() => p('status', { id: b.id, status: 'cancelled' }), 404)
  const patient = other().user.id
  t('status', { id: b.id, status: 'confirmed' })
  assert.equal(other().bookings[0].status, 'confirmed')
  assert.ok(t().contacts.find((c) => c.id === patient))
  other('message', { peer: 2, body: 'Private message' })
  assert.ok(t().messages.some((m) => m.body === 'Private message'))
  assert.ok(!p().messages.some((m) => m.body === 'Private message'))
  const plan = { patient, exercise: 'raise', reps: 1, instructions: 'First plan' }
  t('assign', plan)
  const record = {
    plan: other().plans[0].id,
    source: 'camera',
    reps: 1,
    range: 70,
    tempo: 3,
    note: 'Review',
  }
  fails(() => other('record', { ...record, reps: 2 }), 400)
  other('record', record)
  assert.equal(t().results[0].patient, patient)
  t('assign', { ...plan, reps: 4 })
  assert.equal(other().plans.filter((x) => x.active).length, 1)
  fails(() => other('record', record), 409)
  t('status', { id: b.id, status: 'completed', summary: 'Visit notes' })
  assert.equal(other().bookings[0].summary, 'Visit notes')
  fails(() => other('status', { id: b.id, status: 'cancelled' }), 409)
  const clinic = other('book', { ...req, start: req.start + 3600000, kind: 'clinic' }).bookings.at(-1)
  assert.equal(clinic.address, '')
  other('status', { id: clinic.id, status: 'cancelled' })
  assert.equal(t().bookings.find((i) => i.id === clinic.id).status, 'cancelled')
})

test('confirmed video only, unrelated parties excluded, stale room invalidated on exit', (ctx) => {
  const { p, t, other } = fixture(ctx)
  const id = p().bookings.find((b) => b.kind === 'video').id
  fails(() => other('room', { op: 'join', id }), 404)
  fails(() => t('room', { op: 'join', id: 1 }), 403)
  const { key } = p('room', { op: 'join', id })
  assert.equal(t('room', { op: 'join', id }).key, key)
  p('room', { op: 'send', key, id, signal: { description: { type: 'offer' } } })
  const state = t('room', { op: 'poll', id, key })
  assert.equal(state.messages[0].signal.description.type, 'offer')
  assert.equal(t('room', { op: 'poll', id, key, ack: state.messages[0].id }).messages.length, 0)
  p('logout')
  assert.equal(t('room', { op: 'poll', id, key }).ended, true)
})

test('loopback server blocks cross-origin API calls, anonymous data reads and private files', async (ctx) => {
  const s = await start({ port: 0, file: ':memory:' })
  ctx.after(() => s.close())
  const base = 'http://127.0.0.1:' + s.address().port
  const post = { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } }
  assert.equal((await fetch(base + '/api/state', post)).status, 401)
  assert.equal(
    (
      await fetch(base + '/api/state', {
        ...post,
        headers: { ...post.headers, Origin: 'https://example.test' },
      })
    ).status,
    403,
  )
  for (const file of ['data/rehearsal.sqlite', 'server.mjs', '../backend/.env'])
    assert.equal((await fetch(base + '/' + file)).status, 404)
  assert.equal((await fetch(base + '/')).status, 200)
})
