import test from 'node:test'
import assert from 'node:assert/strict'
import { handleCare } from '../server/care.mjs'

function fixture() {
  const users = [
    { id: 1, name: 'Patient A', role: 'patient', therapistId: 2, city: 'City A' },
    { id: 2, name: 'Clinician B', role: 'therapist', city: 'City A', area: 'Area B' },
    { id: 3, name: 'Clinician C', role: 'therapist' },
    { id: 4, name: 'Patient D', role: 'patient' },
  ]
  const db = {
    users,
    auth: users.map((u) => ({ id: u.id })),
    bookings: [
      {
        id: 1,
        kind: 'video',
        status: 'confirmed',
        patient: 1,
        therapist: 2,
        start: Date.now(),
        reason: 'Consultation',
      },
    ],
    plans: [],
    messages: [],
    results: [],
    rooms: {},
  }
  return { db, call: (id, action, body = {}) => handleCare(db, users[id - 1], action, body) }
}
const draft = {
  id: 1,
  revision: 0,
  subjective: 'Private report A',
  objective: 'Private observation B',
  assessment: 'Private assessment C',
  instructions: 'Reviewed patient instructions',
  followUp: 'Arrange a review',
  exercises: [{ exercise: 'raise', reps: 3, instructions: 'Reviewed exercise instructions' }],
}
const approval = { id: 1, revision: 1, reviewed: true }
const freshSlot = () =>
  Math.floor((Date.now() + 19800000) / 86400000) * 86400000 - 19800000 + 86400000 + 36000000

test('legacy bookings open with blank notes; participants receive only their permitted view', () => {
  const { call, db } = fixture(),
    untouched = structuredClone(db)
  assert.deepEqual(call(2, 'chartview', { id: 1 }), { revision: 0, draft: null, issued: null })
  for (const id of [1, 3, 4]) assert.throws(() => call(id, 'chartview', { id: 1 }))
  assert.deepEqual(db, untouched)
  for (const id of [1, 3, 4]) assert.throws(() => call(id, 'chartdraft', draft))
  call(2, 'chartdraft', draft)
  for (const id of [1, 3, 4]) assert.throws(() => call(id, 'chartapprove', approval))
  assert.throws(() => call(1, 'prescription', { id: 1 }))
  for (const id of [1, 2, 3, 4])
    assert(!JSON.stringify(call(id, 'state')).includes('Private observation B'))
})
test('a clinician may release instructions without assigning new exercises', () => {
  const { call, db } = fixture()
  call(2, 'assign', { patient: 1, exercise: 'curl', reps: 4, instructions: 'Existing instructions' })
  const previous = structuredClone(db.plans)
  call(2, 'chartdraft', { ...draft, exercises: [] })
  call(2, 'chartapprove', approval)
  assert.deepEqual(call(1, 'prescription', { id: 1 }).issued.exercises, [])
  assert.deepEqual(db.plans, previous)
})
test('revision conflicts and invalid plans preserve the last saved draft and history', () => {
  const { call, db } = fixture()
  assert.deepEqual(call(2, 'chartdraft', draft), { revision: 1 })
  assert.deepEqual(call(2, 'chartdraft', draft), { revision: 1 })
  assert.throws(() => call(2, 'chartdraft', { ...draft, subjective: 'Stale tab' }))
  assert.throws(() =>
    call(2, 'chartdraft', {
      ...draft,
      revision: 1,
      exercises: [...draft.exercises, ...draft.exercises],
    }),
  )
  assert.throws(() => call(2, 'chartapprove', { ...approval, reviewed: false }))
  call(2, 'chartdraft', { ...draft, revision: 1, assessment: '' })
  assert.throws(() => call(2, 'chartapprove', { ...approval, revision: 2 }))
  assert.equal(db.plans.length, 0)
  assert.equal(call(2, 'chartview', { id: 1 }).revision, 2)
})
test('approval assigns exercises once, retains past entries and produces a private-notes-free print snapshot', () => {
  const { call, db } = fixture()
  db.users[1].registration = 'Private clinician profile field'
  call(2, 'assign', { patient: 1, exercise: 'raise', reps: 1, instructions: 'Previous' })
  call(1, 'record', { plan: 1, reps: 1, source: 'manual', note: '' })
  call(2, 'assign', { patient: 1, exercise: 'curl', reps: 4, instructions: 'Another assignment' })
  call(2, 'chartdraft', draft)
  call(2, 'chartapprove', approval)
  call(2, 'chartapprove', approval)
  assert.equal(db.plans.length, 3)
  assert.equal(db.results.length, 1)
  assert(db.plans.find((p) => p.exercise === 'curl').active)
  assert.equal(call(1, 'state').bookings[0].hasPrescription, true)
  const print = call(1, 'prescription', { id: 1 })
  assert.deepEqual(call(2, 'prescription', { id: 1 }), print)
  assert.equal(print.issued.clinician, 'Clinician B')
  assert(!Object.hasOwn(print.issued, 'registration'))
  assert.equal(print.issued.exercises[0].name, 'Shoulder raise')
  assert(!JSON.stringify(print).includes('Private'))
  for (const id of [3, 4]) assert.throws(() => call(id, 'prescription', { id: 1 }))
  assert.throws(() => call(2, 'chartdraft', { ...draft, revision: 1 }))
  db.users[1].name = 'Changed profile'
  assert.deepEqual(call(1, 'prescription', { id: 1 }), print)
  call(1, 'book', {
    kind: 'video',
    therapist: 2,
    purpose: 'Follow-up',
    followUpOf: 1,
    start: freshSlot(),
    reason: 'Review progress',
  })
  assert.equal(db.bookings[1].followUpOf, 1)
  assert.throws(() =>
    call(1, 'book', {
      kind: 'video',
      therapist: 2,
      purpose: 'Follow-up',
      followUpOf: 999,
      start: freshSlot() + 3600000,
      reason: 'Review',
    }),
  )
})
test('a storage limit rejection leaves clinical approval and assignments unchanged', () => {
  const { call, db } = fixture()
  call(2, 'chartdraft', draft)
  db.messages = [{ id: 1, body: 'a'.repeat(475000) }]
  const prior = structuredClone(db)
  assert.throws(() => call(2, 'chartapprove', approval), /storage is full/)
  assert.deepEqual(db, prior)
})
