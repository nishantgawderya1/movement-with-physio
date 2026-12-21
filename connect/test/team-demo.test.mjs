import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test from 'node:test'
import { teamDemo } from '../server/team-demo.mjs'

const pendulum = 'shoulder-pendulum'
const fingerLadder = 'finger-ladder-climb-for-the-shoulder'

function rehearsal(rooms = {}) {
  let stored = { rooms }
  const demoStore = {
    async limit() { return true },
    async transact(initial, update) {
      const draft = structuredClone(stored ?? initial())
      const { changed, value } = await update(draft)
      if (changed) stored = structuredClone(draft)
      return structuredClone(value)
    },
  }
  return body => teamDemo({ demoStore, secret: Buffer.alloc(32, 1) }, body, 'localhost')
}

test('legacy rooms gain dated sample sessions once and retain logged reps and custom targets', async () => {
  const room = randomUUID()
  const now = Date.now()
  const logged = { exercise: pendulum, reps: 7, at: now - 1_000 }
  const request = rehearsal({
    [room]: {
      id: room, expires: now + 3_600_000, revision: 8,
      plan: { [pendulum]: 7, [fingerLadder]: 9 }, edits: [],
      sessions: [logged, { exercise: pendulum, reps: 2, at: now - 86_400_000, sample: true }],
    },
  })
  const state = await request({ op: 'read', room })
  assert.deepEqual(state.plan, { [pendulum]: 7, [fingerLadder]: 9 })
  assert.deepEqual(state.sessions.filter(s => !s.sample), [logged])
  const sample = state.sessions.filter(s => s.sample)
  assert.equal(sample.length, 6)
  assert.equal(sample.reduce((total, entry) => total + entry.reps, 0), 15)
  assert(sample.every(s => s.at < now))
  assert.deepEqual(await request({ op: 'read', room }), state)
})

test('new rooms have their own practice history, plan and interview', async () => {
  const request = rehearsal()
  const one = await request({ op: 'create' })
  const two = await request({ op: 'create' })
  assert.notEqual(one.id, two.id)
  assert.equal(one.plan[pendulum], 2)
  assert.equal(one.plan[fingerLadder], 4)
  assert(one.sessions.length > 0 && one.sessions.every(s => s.sample))
  await request({ room: one.id, op: 'assign', exercise: pendulum, reps: 8, requestId: randomUUID() })
  await request({ room: one.id, op: 'log', exercise: pendulum, reps: 8, requestId: randomUUID() })
  await request({ room: one.id, op: 'answer', question: 'onset', answer: 'Gradually', requestId: randomUUID() })
  assert.deepEqual(await request({ op: 'read', room: two.id }), two)
  const updated = await request({ op: 'read', room: one.id })
  assert.equal(updated.plan[pendulum], 8)
  assert.equal(updated.sessions[0].reps, 8)
  assert.equal(updated.answers.onset, 'Gradually')
  await assert.rejects(request({ op: 'read', room: randomUUID() }), { status: 404 })
})

test('retries of an answer, a conversation reply and a rep log are idempotent', async () => {
  const request = rehearsal()
  const initial = await request({ op: 'create' })
  const room = initial.id
  for (const mutation of [
    { op: 'answer', question: 'onset', answer: 'Suddenly' },
    { op: 'message', thread: 'asha-mira', role: 'patient', reply: 1 },
    { op: 'log', exercise: pendulum, reps: 3 },
  ]) {
    const body = { ...mutation, room, requestId: randomUUID() }
    const once = await request(body)
    assert.deepEqual(await request(body), once)
  }
  const result = await request({ op: 'read', room })
  assert.equal(result.revision, initial.revision + 3)
  assert.equal(result.answers.onset, 'Suddenly')
  assert.equal(result.messages.length, initial.messages.length + 1)
  assert.equal(result.messages.at(-1).thread, 'asha-mira')
  assert.equal(result.messages.at(-1).reply, 1)
  assert.equal(result.sessions.length, initial.sessions.length + 1)
  assert.equal(result.sessions[0].reps, 3)
})

test('invalid answers, replies and conversations leave the room intact', async () => {
  const request = rehearsal()
  const initial = await request({ op: 'create' })
  for (const mutation of [
    { op: 'answer', question: 'unknown', answer: 'Gradually' },
    { op: 'answer', question: 'onset', answer: 'Unsupported response' },
    { op: 'message', role: 'patient', thread: 'asha-mira', reply: 9 },
    { op: 'message', role: 'patient', thread: 'asha-mira', reply: 'My private information' },
    { op: 'message', role: 'patient', thread: 'arjun-mira', reply: 0 },
    { op: 'message', role: 'therapist', thread: 'asha-leena', reply: 0 },
  ]) {
    await assert.rejects(request({ ...mutation, room: initial.id, requestId: randomUUID() }), { status: 400 })
  }
  assert.deepEqual(await request({ op: 'read', room: initial.id }), initial)
})
