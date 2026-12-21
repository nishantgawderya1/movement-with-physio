import { randomUUID } from 'node:crypto'
import catalogue from '../catalogue.json' with { type: 'json' }
import { check, mac } from './auth.mjs'
import { interviewFor } from './consultation.mjs'
import { sampleSessions } from '../demo-history.mjs'

const exercises = new Set(catalogue.map(item => item.id))
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const day = 86_400_000
const questions = interviewFor(null,'Shoulder').questions
const mutations = new Set(['assign','log','message','answer'])

function fillHistory(state) {
  if (state.fixtureVersion === 2) return false
  state.created = state.expires - day
  state.plan = {'finger-ladder-climb-for-the-shoulder':4, ...state.plan}
  const real = state.sessions.filter(entry => !entry.sample)
  state.sessions = [...real, ...sampleSessions(state.created)].sort((a,b) => b.at-a.at).slice(0,40)
  state.messages = []
  state.answers = {}
  state.fixtureVersion = 2
  state.revision++
  return true
}

export async function teamDemo({ demoStore, secret }, body, ip) {
  const { op, room, exercise, reps, requestId, role, thread, reply, question, answer } = body
  check(op === 'create' || op === 'read' || mutations.has(op), 400, 'Unknown rehearsal action.')
  if (op === 'create') {
    const key = mac(secret, 'demo-create:' + ip).toString('hex')
    check(await demoStore.limit(key, 30, 3600000), 429, 'Please reuse an existing rehearsal or try later.')
  } else {
    check(typeof room === 'string' && uuid.test(room), 400, 'Enter a valid rehearsal link.')
  }
  if (mutations.has(op)) check(typeof requestId === 'string' && uuid.test(requestId),400,'Retry this rehearsal action.')
  if (op === 'assign' || op === 'log') {
    check(exercises.has(exercise) && Number.isInteger(reps) && reps > 0 && reps <= 40, 400, 'Choose a movement and 1–40 reps.')
  }
  if (op === 'message') {
    const allowed = role === 'patient' ? ['asha-mira','asha-leena'] : role === 'therapist' ? ['asha-mira','arjun-mira'] : []
    check(allowed.includes(thread) && [0,1].includes(reply),400,'Choose a sample reply in this conversation.')
  }
  if (op === 'answer') check(questions.some(q => q.id === question && q.options.includes(answer)),400,'Choose an answer from the shoulder interview.')
  const id = op === 'create' ? randomUUID() : room
  const now = Date.now()
  return demoStore.transact(() => ({ rooms: {} }), db => {
    if (op === 'create') {
      for (const [key, value] of Object.entries(db.rooms)) if (value.expires <= now) delete db.rooms[key]
      check(Object.keys(db.rooms).length < 128, 429, 'The rehearsal space is full. Try again later.')
      db.rooms[id] = { id, expires: now + day, revision: 0, plan: {'shoulder-pendulum': 2}, sessions:[], edits:[] }
    }
    const state = db.rooms[id]
    check(state && state.expires > now, 404, 'This rehearsal has ended. Start a new rehearsal.')
    let changed = fillHistory(state)
    if (mutations.has(op) && !state.edits.includes(requestId)) {
      if (op === 'assign') state.plan[exercise] = reps
      if (op === 'log') {
        check(Object.hasOwn(state.plan, exercise), 409, 'Assign this exercise first.')
        state.sessions.unshift({exercise, reps, at:now})
        state.sessions.length = Math.min(state.sessions.length, 40)
      }
      if (op === 'message') {
        state.messages.push({thread,role,reply,at:now})
        state.messages = state.messages.slice(-60)
      }
      if (op === 'answer') state.answers[question] = answer
      state.edits = [requestId, ...state.edits].slice(0, 100)
      state.revision++
      changed = true
    }
    const { edits, ...value } = state
    return {changed, value}
  })
}