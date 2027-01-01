import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clipFor, handleCare, leaveRooms } from '../server/care.mjs'
import shortlist from '../catalogue.json' with { type: 'json' }
import { movementById } from '../catalogue.mjs'

const patientKey = '1'.repeat(64)
const therapistKey = '2'.repeat(64)
const otherKey = '3'.repeat(64)
const hidden = 'private-server-field'
const home = { therapist: 2, kind: 'home', address: 'Fixture address', reason: 'Review' }
const plan = { patient: 1, exercise: 'raise', reps: 6, instructions: 'Fixture instruction' }
const sample = { plan: 1, source: 'manual', reps: 4, note: 'Fixture result' }
const offer = { description: { type: 'offer', sdp: 'v=0\r\n' } }
const answer = { description: { type: 'answer', sdp: 'v=0\r\n' } }
const candidate = { candidate: { candidate: 'candidate:fixture', sdpMid: '0', sdpMLineIndex: 0 } }

function slot() {
  const tomorrow = new Date(Date.now() + 86_400_000)
  tomorrow.setUTCHours(8, 30, 0, 0) // 14:00 IST
  return tomorrow.valueOf()
}

function store() {
  return {
    users: [
      {
        id: 1,
        role: 'patient',
        name: 'First',
        email: 'one@example.test',
        goal: 'Practice',
        hash: hidden,
      },
      {
        id: 2,
        role: 'therapist',
        name: 'Second',
        email: 'two@example.test',
        specialty: 'Fixture',
        pin: hidden,
      },
      { id: 3, role: 'patient', name: 'Third', email: 'three@example.test', goal: hidden },
    ],
    bookings: [
      {
        id: 5,
        patient: 1,
        therapist: 2,
        kind: 'video',
        status: 'confirmed',
        start: slot(),
        extra: hidden,
      },
    ],
    plans: [],
    messages: [],
    results: [],
    rooms: {},
    credentials: hidden,
  }
}

function fixture(db = store()) {
  const as =
    (id, token) =>
    (action = 'state', body = {}) =>
      handleCare(
        db,
        db.users.find((u) => u.id === id),
        action,
        body,
        token,
      )
  return { db, p: as(1, patientKey), t: as(2, therapistKey), other: as(3, otherKey) }
}

function rejected(db, status, callback) {
  const before = JSON.stringify(db)
  assert.throws(callback, (err) => err.status === status && !err.message.includes(hidden))
  assert.equal(JSON.stringify(db), before, 'invalid requests must preserve the committed document')
}

function join({ p, t }) {
  const { key } = p('room', { id: 5, op: 'join' })
  assert.equal(t('room', { id: 5, op: 'join' }).key, key)
  return (call, op, data) => call('room', { id: 5, key, op, ...data })
}

test('each body area has six assignable movements visible only to the linked patient', () => {
  const {p, t, other, db} = fixture()
  const groups = Object.groupBy(shortlist, movement => movement.region)
  assert.equal(Object.keys(groups).length, 9)
  assert.equal(new Set(shortlist.map(m => m.id)).size, 54)
  assert.equal(shortlist.filter(m => m.video).length, 4)
  for (const group of Object.values(groups)) {
    assert.equal(group.length, 6)
    for (const movement of group) {
      t('assign', {patient:1, exercise:movement.id, reps:2, shareInChat:true})
      const assignment = db.plans.at(-1)
      assert.ok(db.messages.at(-1).body.startsWith(movement.name + ' · '))
      const observation = {plan:assignment.id, source:'camera', reps:2}
      if (movementById(movement.id).tracked) p('record', observation)
      else {
        rejected(db, 400, () => p('record', observation))
        p('record', {...observation, source:'manual'})
      }
    }
  }
  assert.equal(p().plans.length, 54)
  assert.equal(t().results.length, 54)
  assert.equal(other().plans.length, 0)
})

test('only a clinician can enable the shoulder-height cue on a matching assignment', () => {
  const { p, t, db } = fixture()
  t('assign', { ...plan, shoulderHeightCue: true })
  assert.equal(p().plans[0].shoulderHeightCue, true)
  rejected(db, 400, () => t('assign', { ...plan, exercise: 'curl', shoulderHeightCue: true }))
  rejected(db, 400, () => t('assign', { ...plan, shoulderHeightCue: 'true' }))
  assert.throws(() => p('assign', { ...plan, shoulderHeightCue: true }))
  t('assign', { ...plan })
  assert.equal(p().plans.find(p => p.active).shoulderHeightCue, undefined)
})

test('only authenticated stored roles can read care state, using allowlisted fields', () => {
  const { db, p, t, other } = fixture()
  const before = JSON.stringify(db)
  rejected(db, 401, () => handleCare(db, null, 'state'))
  rejected(db, 401, () => handleCare(db, { id: 1, role: 'therapist' }, 'state'))
  rejected(db, 404, () => p('register', { role: 'therapist' }))
  rejected(db, 400, () => p('state', []))
  assert.deepEqual(
    t().contacts.map((c) => c.id),
    [1],
  )
  assert.equal(p().bookings[0].partner, 'Second')
  assert.equal(p().contacts[0].email, undefined)
  assert.deepEqual(other().bookings, [])
  assert.deepEqual(other().busy, [{ therapist: 2, start: db.bookings[0].start }])
  assert(!JSON.stringify([p(), t()]).includes(hidden))
  assert.equal(JSON.stringify(db), before)
})

test('profile ignores identity, role and credential edits and validates before mutation', () => {
  const { db, p, t } = fixture()
  rejected(db, 400, () => p('profile', { name: 'Updated', goal: [] }))
  const result = p('profile', {
    name: ' Updated ',
    goal: 'Goal',
    role: 'therapist',
    id: 2,
    hash: 'changed',
  })
  assert.equal(result.user.name, 'Updated')
  assert.equal(result.user.role, 'patient')
  assert.equal(db.users[0].hash, hidden)
  assert.equal(t().contacts[0].goal, 'Goal')
  assert(!JSON.stringify(result).includes(hidden))
})

test('half-hour IST slots, home address and conflict detection after a storage retry', () => {
  const { db, p, t, other } = fixture()
  const start = db.bookings[0].start
  const next = { ...home, start: start + 1_800_000 }
  rejected(db, 403, () => t('book', next))
  rejected(db, 409, () => other('book', { ...home, start }))
  rejected(db, 400, () => p('book', { ...next, start: start + 1 }))
  rejected(db, 400, () => p('book', { ...next, start: start + 6 * 3_600_000 }))
  rejected(db, 400, () => p('book', { ...next, start: start + 17 * 86_400_000 }))
  rejected(db, 400, () => p('book', { ...next, address: '' }))
  rejected(db, 400, () => p('book', { ...next, instant: 'true' }))
  rejected(db, 400, () => p('book', { ...next, therapist: 1 }))
  const visit = other('book', { ...next, status: 'confirmed', patient: 1 }).bookings[0]
  assert.equal(visit.id, 6)
  assert.equal(visit.patient, 3)
  assert.equal(visit.status, 'requested')
  const retry = fixture(JSON.parse(JSON.stringify(db)))
  rejected(retry.db, 409, () => retry.p('book', next))
  rejected(db, 403, () => other('status', { id: visit.id, status: 'confirmed' }))
  rejected(db, 404, () => p('status', { id: visit.id, status: 'cancelled' }))
  t('status', { id: visit.id, status: 'confirmed' })
  assert(t().contacts.some((c) => c.id === 3))
  rejected(db, 409, () => t('status', { id: visit.id, status: 'confirmed' }))
  rejected(db, 400, () => t('status', { id: visit.id, status: 'completed', summary: ' ' }))
  t('status', { id: visit.id, status: 'completed', summary: 'Completed' })
  assert.equal(other().bookings[0].summary, 'Completed')
  rejected(db, 409, () => other('status', { id: visit.id, status: 'cancelled' }))
})

test('instant visits are video only, non-home addresses are discarded and cancellation frees the slot', () => {
  const { db, p } = fixture()
  const request = { ...home, instant: true, kind: 'video', start: 0 }
  rejected(db, 400, () => p('book', { ...home, instant: true }))
  const visit = p('book', request).bookings.find((b) => b.status === 'requested')
  assert.equal(visit.address, '')
  rejected(db, 409, () => p('book', request))
  p('status', { id: visit.id, status: 'cancelled' })
  assert(p('book', request).bookings.some((b) => b.status === 'requested'))
})

test('retrying a delivered prescription preserves its original plan and any newer prescription', () => {
  const { db, t, p } = fixture()
  const first = { ...plan, requestId: crypto.randomUUID() }
  const original = t('assign', first).plans[0]
  assert.equal(original.receipt, undefined)
  p('record', { ...sample, plan: original.id })
  t('assign', first)
  assert.equal(db.plans.length, 1)
  rejected(db, 409, () => t('assign', { ...first, reps: 3 }))
  t('assign', { ...first, reps: 3, requestId: crypto.randomUUID() })
  t('assign', first)
  assert.equal(db.plans.length, 2)
  assert.equal(db.plans[0].active, 0)
  assert.equal(db.plans[1].active, 1)
  assert.equal(p().results[0].plan, original.id)
})

test('assignments require confirmed care, validate atomically and preserve prior history', () => {
  const { db, p, t, other } = fixture()
  rejected(db, 403, () => p('assign', plan))
  rejected(db, 403, () => t('assign', { ...plan, patient: 3 }))
  rejected(db, 400, () => t('assign', { ...plan, exercise: 'unlisted' }))
  rejected(db, 400, () => t('assign', { ...plan, reps: 31 }))
  t('assign', plan)
  rejected(db, 400, () => t('assign', { ...plan, instructions: 'a'.repeat(301) }))
  rejected(db, 409, () => other('record', sample))
  p('record', sample)
  t('assign', { ...plan, reps: 3 })
  assert.deepEqual(
    p()
      .plans.filter((p) => p.active)
      .map((p) => p.reps),
    [3],
  )
  assert.equal(t().results[0].target, 6)
  assert.equal(t().results[0].exercise, 'raise')
  assert.deepEqual(other().results, [])
  rejected(db, 409, () => p('record', sample))
  rejected(db, 403, () => p('retire', { id: 2 }))
  t('retire', { id: 2 })
  rejected(db, 404, () => t('retire', { id: 2 }))
  assert.equal(p().results.length, 1)
})

test('manual results omit sensor values and only participant practice appears in history', () => {
  const { db, p, t } = fixture()
  t('assign', plan)
  rejected(db, 403, () => t('record', sample))
  for (const input of [
    { reps: 7 },
    { reps: 1.1 },
    { pain: 11 },
    { source: 'sample' },
    { source: 'replay' },
    { range: 181 },
    { tempo: NaN },
    { tempo: Infinity },
    { plan: '1' },
  ]) {
    rejected(db, input.plan ? 409 : 400, () => p('record', { ...sample, ...input }))
  }
  p('record', { ...sample, range: 120, tempo: 3, pain: 2, at: 1, patient: 3 })
  p('record', { ...sample, source: 'camera', range: 95, tempo: 2.75, pain: 0 })
  db.results.push(
    { ...db.results[0], id: 3, source: 'sample' },
    { ...db.results[0], id: 4, source: 'replay' },
  )
  const [camera, manual] = t().results
  assert.deepEqual(t().results, p().results)
  assert.deepEqual(
    t().results.map((r) => r.source),
    ['camera', 'manual'],
  )
  assert.equal(db.results.length, 4)
  assert.equal(camera.range, 95)
  assert.equal(camera.tempo, 2.75)
  assert.equal(manual.range, null)
  assert.equal(manual.tempo, null)
  assert.equal(manual.patient, 1)
  assert.equal(manual.pain, 2)
  assert(manual.at > 1)
})

test('archived records and legacy enrollment visits never authorize, conflict with or appear in care', () => {
  const { db, p, t } = fixture()
  t('assign', plan)
  p('record', sample)
  db.plans[0].archived = true
  rejected(db, 409, () => p('record', sample))
  rejected(db, 404, () => t('retire', { id: 1 }))
  // Preserve a genuine result if its prescription was archived later.
  assert.deepEqual(p().plans, [])
  assert.equal(p().results[0].target, 6)
  const original = db.bookings[0]
  original.archived = true
  db.bookings.push({
    ...original,
    archived: undefined,
    id: 1,
    reason: 'Two-phone video check',
    address: '',
  })
  assert.deepEqual(t().bookings, [])
  assert.deepEqual(t().contacts, [])
  assert.deepEqual(p().busy, [])
  rejected(db, 403, () => t('message', { peer: 1, body: 'Hello' }))
  rejected(db, 403, () => t('assign', plan))
  for (const id of [1, 5]) {
    rejected(db, 404, () => p('room', { id, op: 'join' }))
    rejected(db, 404, () => t('status', { id, status: 'completed', summary: 'Notes' }))
  }
  const booked = p('book', { ...home, start: original.start })
  assert.equal(booked.bookings[0].id, 6)
  assert.equal(booked.busy.length, 1)
})

test('a genuine first requested video visit may have the same title as the historical fixture', () => {
  const { db, p, t } = fixture()
  db.bookings = []
  const { bookings } = p('book', {
    therapist: 2,
    kind: 'video',
    instant: true,
    reason: 'Two-phone video check',
  })
  assert.equal(bookings[0].id, 1)
  t('status', { id: 1, status: 'confirmed' })
  assert.equal(p().bookings[0].status, 'confirmed')
})

test('retrying a saved message or exercise returns one entry scoped to its author', () => {
  const { db, p, t } = fixture()
  const requestId = crypto.randomUUID()
  const message = { peer: 2, body: 'Hi', requestId }
  const first = p('message', message)
  assert.deepEqual(p('message', message).messages, first.messages)
  assert.equal(first.messages[0].receipt, undefined)
  rejected(db, 409, () => p('message', { ...message, body: 'Other' }))
  assert.equal(t('message', { ...message, peer: 1 }).messages.length, 2)

  t('assign', plan)
  const result = { ...sample, requestId }
  const saved = p('record', result)
  assert.deepEqual(p('record', result).results, saved.results)
  assert.equal(saved.results[0].receipt, undefined)
  rejected(db, 409, () => p('record', { ...result, reps: 3 }))
  assert.equal(p('record', { ...result, requestId: crypto.randomUUID() }).results.length, 2)
})

test('only related participants can message and every table excludes private fields', () => {
  const { db, p, t, other } = fixture()
  rejected(db, 403, () => other('message', { peer: 2, body: 'Blocked' }))
  rejected(db, 400, () => p('message', { peer: 2, body: 'a'.repeat(1001) }))
  p('message', { peer: 2, author: 2, body: 'Hello' })
  t('message', { peer: 1, body: 'Response' })
  t('assign', plan)
  p('record', sample)
  for (const row of [...db.plans, ...db.messages, ...db.results]) row.secret = hidden
  assert.deepEqual(
    p().messages.map((m) => m.author),
    [1, 2],
  )
  assert.deepEqual(other().messages, [])
  assert.deepEqual(other('inbox', { after: 0 }).messages, [])
  assert.deepEqual(p('inbox', { after: 1 }), { messages: p().messages.slice(1) })
  rejected(db, 400, () => p('inbox', { after: -1 }))
  const receipt = crypto.randomUUID()
  const body = { peer: 2, body: 'Next', after: 2, requestId: receipt }
  const delta = p('message', body)
  assert.deepEqual(delta, { messages: t().messages.slice(2) })
  assert.deepEqual(p('message', body), delta)
  assert.deepEqual(t('inbox', { after: 3 }), { messages: [] })
  assert(!JSON.stringify([p(), t()]).includes(hidden))
})

test('history size guard rejects a write without dropping or sorting existing rows', () => {
  const { db, p } = fixture()
  db.messages = Array.from({ length: 160 }, (_, i) => ({
    id: i + 1,
    patient: 1,
    therapist: 2,
    author: 1,
    body: '字'.repeat(1000),
    at: Date.now(),
  }))
  rejected(db, 409, () => p('message', { peer: 2, body: 'Keep all previous messages' }))
  assert.equal(p().messages.length, 160)
})

test('room membership requires a confirmed video visit, valid session and matching role', () => {
  const { db, p, t, other } = fixture()
  const request = { id: 5, op: 'join' }
  rejected(db, 401, () => handleCare(db, db.users[0], 'room', request))
  rejected(db, 404, () => other('room', request))
  rejected(db, 404, () => p('room', { ...request, id: '__proto__' }))
  db.bookings[0].kind = 'clinic'
  rejected(db, 403, () => p('room', request))
  db.bookings[0].kind = 'video'
  db.bookings[0].status = 'requested'
  rejected(db, 403, () => t('room', request))
  db.bookings[0].status = 'confirmed'
  const { key } = t('room', request)
  rejected(db, 409, () => t('room', request))
  rejected(db, 409, () => t('room', { id: 5, key, op: 'send', signal: answer }))
  assert.equal(t('room', { id: 5, key, op: 'poll' }).ready, false)
  assert.equal(p('room', request).key, key)
  const switched = handleCare(db, db.users[0], 'room', { id: 5, key, op: 'leave' }, otherKey)
  assert.deepEqual(switched, { ended: true })
  assert.deepEqual(t('room', { id: 5, key: 'wrong', op: 'poll' }), { ended: true })
  assert.equal(t('room', { id: 5, key, op: 'poll' }).ready, true)
  assert(!JSON.stringify(p()).includes(key))
  assert(!JSON.stringify(p()).includes(therapistKey))
})

test('signals survive detached requests, require acknowledgements and do not leak session keys', () => {
  const state = fixture()
  const room = join(state)
  room(state.p, 'send', { signal: { ...offer, secret: hidden } })
  room(state.p, 'send', { signal: candidate })
  const { db, p, t } = fixture(JSON.parse(JSON.stringify(state.db)))
  const key = db.rooms[5].key
  const poll = { op: 'poll', id: 5, key, ack: 0 }
  const reference = db.rooms
  const first = t('room', poll)
  assert.equal(first.ready, true)
  assert.deepEqual(
    first.messages.map((m) => m.signal),
    [offer, candidate],
  )
  assert.deepEqual(t('room', poll), first)
  assert.equal(db.rooms, reference, 'polling without changes needs no write')
  assert(!JSON.stringify(first).includes(hidden))
  assert(!JSON.stringify(first).includes(patientKey))
  const second = t('room', { ...poll, ack: first.messages[0].id })
  assert.notEqual(db.rooms, reference)
  assert.deepEqual(
    second.messages.map((m) => m.signal),
    [candidate],
  )
  assert.deepEqual(t('room', { ...poll, ack: second.messages[0].id }).messages, [])
  t('room', { id: 5, key, op: 'send', signal: answer })
  assert.deepEqual(p('room', poll).messages[0].signal, answer)
  assert.deepEqual(t('room', { ...poll, op: 'leave' }), { ended: true })
  assert.deepEqual(p('room', poll), { ended: true })
})

test('rejects malformed, oversized or misdirected signaling without consuming valid messages', () => {
  const s = fixture()
  const room = join(s)
  rejected(s.db, 400, () => room(s.p, 'unexpected'))
  rejected(s.db, 400, () => room(s.p, 'poll', { ack: 1000 }))
  for (const signal of [
    null,
    {},
    answer,
    { ...offer, ...candidate },
    { description: { type: 'offer' } },
    { candidate: { candidate: 'bad\ncandidate' } },
    { candidate: { candidate: 'candidate:fixture', sdpMLineIndex: -1 } },
    { description: { type: 'offer', sdp: 'a'.repeat(48_001) } },
  ]) {
    rejected(s.db, 400, () => room(s.p, 'send', { signal }))
  }
  rejected(s.db, 400, () => room(s.t, 'send', { signal: offer }))
  const signal = { description: { type: 'offer', sdp: 'a'.repeat(47_000) } }
  room(s.p, 'send', { signal })
  room(s.p, 'send', { signal })
  rejected(s.db, 409, () => room(s.p, 'send', { signal }))
  assert.equal(room(s.t, 'poll').messages.length, 2)
})

test('heartbeats, expiry, logout and booking status invalidate stale room keys', () => {
  const s = fixture()
  const { db, p, t } = s
  const room = join(s)
  db.rooms[5].members.patient.at = Date.now() - 11_000
  const reference = db.rooms
  assert.equal(room(p, 'poll').ready, true)
  assert.notEqual(db.rooms, reference)
  db.rooms[5].members.therapist.at = Date.now() - 46_000
  assert.equal(room(p, 'poll').ended, true)
  assert.deepEqual(db.rooms, {})
  const newer = join(s)
  assert.equal(room(p, 'leave').ended, true)
  assert.equal(newer(p, 'poll').ready, true)
  leaveRooms(db, otherKey)
  assert.equal(newer(t, 'poll').ready, true)
  leaveRooms(db, patientKey)
  assert.equal(newer(t, 'poll').ended, true)
  join(s)
  p('status', { id: 5, status: 'cancelled' })
  assert.deepEqual(db.rooms, {})
  rejected(db, 403, () => t('room', { id: 5, op: 'join' }))
})

const clip = { id: 'clip-1', expires: Date.now() + 86_400_000 }
const taken = { plan: 1, source: 'camera', test: true, clip: 'clip-1', reps: 0, note: '',
  flags: '3.5:side,12:tilt', flagTotals: 'side:3,tilt:1' }
function testFixture() {
  const f = fixture()
  f.t('assign', { ...plan, test: true })
  const send = (body = taken, context = { clip }) =>
    handleCare(f.db, f.db.users[0], 'record', body, patientKey, context)
  return { ...f, send }
}

test('a test assignment needs a camera-tracked exercise', () => {
  const { db, t } = fixture()
  const manual = shortlist.find((item) => !movementById(item.id).tracked)
  rejected(db, 400, () => t('assign', { ...plan, exercise: manual.id, test: true }))
  assert.equal(t('assign', { ...plan, test: true }).plans[0].test, true)
})

test('a test result may have zero reps and stays linked to its clip', () => {
  const { t, send } = testFixture()
  const saved = send().results[0]
  assert.equal(saved.reps, 0)
  assert.equal(saved.clip, 'clip-1')
  assert.equal(saved.test, true)
  assert.equal(saved.flags, '3.5:side,12:tilt')
  assert.equal(saved.flagTotals, 'side:3,tilt:1')
  assert.equal(t().results[0].clip, 'clip-1')
})

test('zero reps and unverified clips are refused', () => {
  const { db, p, t, send } = testFixture()
  rejected(db, 400, () => p('record', { plan: 1, source: 'camera', reps: 0 }))
  rejected(db, 400, () => send(taken, {}))
  rejected(db, 400, () => send({ ...taken, clip: 'other' }))
  rejected(db, 400, () => send({ ...taken, clip: undefined }, {}))
  rejected(db, 400, () => send({ ...taken, source: 'manual', reps: 1 }))
  t('assign', plan)
  rejected(db, 400, () => send({ ...taken, plan: 2 }))
})

test('warning markers are validated', () => {
  const { db, send } = testFixture()
  for (const bad of [
    { flags: Array(13).fill('1:side').join(',') },
    { flags: '3:slouch' },
    { flags: '61:side' },
    { flagTotals: 'side:x' },
  ])
    rejected(db, 400, () => send({ ...taken, ...bad }))
})

test('only the two participants can open a clip, until it expires', () => {
  const { db, send } = testFixture()
  send()
  const id = db.results[0].id
  db.users.push({ id: 4, role: 'therapist', name: 'Fourth' })
  assert.equal(clipFor(db, db.users[0], id), 'clip-1')
  assert.equal(clipFor(db, db.users[1], id), 'clip-1')
  for (const user of [db.users[2], db.users[3]])
    assert.throws(() => clipFor(db, user, id), (err) => err.status === 404)
  db.results[0].clipExpires = Date.now() - 1
  assert.throws(() => clipFor(db, db.users[0], id), (err) => err.status === 404)
  assert.equal(handleCare(db, db.users[1], 'state', {}, therapistKey).results[0].clip, undefined)
})

test('the patient can delete a sent clip and keep the numbers', () => {
  const { db, p, t, send } = testFixture()
  send()
  const result = db.results[0].id
  rejected(db, 403, () => t('clipdelete', { result }))
  const after = p('clipdelete', { result }).results[0]
  assert.equal(after.clip, undefined)
  assert.equal(after.test, true)
  assert.equal(after.flags, '3.5:side,12:tilt')
})

test('one video cannot become two history entries', () => {
  const { db, send } = testFixture()
  const first = { ...taken, requestId: '11111111-1111-1111-1111-111111111111' }
  send(first)
  rejected(db, 409, () => send({ ...first, note: 'Edited', requestId: '22222222-2222-2222-2222-222222222222' }))
  send(first)
  assert.equal(db.results.length, 1)
})
