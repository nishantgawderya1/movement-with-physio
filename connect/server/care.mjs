// Each request runs against one authenticated JSON snapshot. The storage
// layer must retry this whole operation on a revision conflict before replying.
import { consultationVisits, regionForVisit, regions, interviewFor, validateIntake } from './consultation.mjs'
import { movementById } from '../catalogue.mjs'
import { validateChart, issuePrescription } from './clinical-notes.mjs'
import {
  issuePatientInvitation,
  pendingInvitations,
  revokePatientInvitation,
} from './enrollment.mjs'

const slot = 30 * 60_000
const day = 24 * 60 * 60_000
const historyLimit = 475_000
const roomLimit = 128_000
const encoder = new TextEncoder()
const size = (value) => encoder.encode(JSON.stringify(value)).byteLength
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const within = (v, min, max) => Number.isFinite(v) && v >= min && v <= max
const integer = (v, min, max) => Number.isInteger(v) && within(v, min, max)
const validId = (v) => integer(v, 1, 1_000_000_000)
const active = (b) => b.status === 'requested' || b.status === 'confirmed'
const linked = (b) => b.status === 'confirmed' || b.status === 'completed'
const assigned = (p) => p.archived !== true && (p.active === 1 || p.active === true)
const practiceSource = (source) => source === 'camera' || source === 'manual'
const pair = (item, patient, therapist) => item.patient === patient && item.therapist === therapist

// Older builds inserted this first video visit when the second invitation was
// activated. Every real request on a new pair records the requesting user.
export function careBookings(db) {
  return db.bookings.filter((b) => {
    const autoCreated =
      b.id === 1 &&
      pair(b, 1, 2) &&
      b.requestedBy === undefined &&
      b.kind === 'video' &&
      b.reason === 'Two-phone video check' &&
      b.address === ''
    return b.archived !== true && !autoCreated
  })
}

function requireThat(value, message = 'Check the request fields.', status = 400) {
  if (!value) throw Object.assign(new Error(message), { status })
}

function text(value, max, optional = false) {
  if (optional && value === undefined) return ''
  requireThat(
    typeof value === 'string' &&
      value.length <= max &&
      !value.includes('\0') &&
      (optional || value.trim()),
    'Check the required fields and their length.',
  )
  return value.trim()
}

function nextId(rows) {
  const id = rows.reduce((max, row) => Math.max(max, row.id), 0) + 1
  requireThat(validId(id), 'No more records can be created.', 409)
  return id
}

function enrolledTherapist(db, patient) {
  if (validId(patient.therapistId)) return patient.therapistId
  if (patient.id === 1 && db.auth?.some((a) => a.id === 1) && db.auth.some((a) => a.id === 2))
    return 2
  return undefined
}

function related(db, patient, therapist) {
  const person = db.users.find((u) => u.id === patient && u.role === 'patient')
  if (
    !validId(patient) ||
    !validId(therapist) ||
    !person ||
    !db.users.some((u) => u.id === therapist && u.role === 'therapist')
  )
    return false
  const owner = enrolledTherapist(db, person)
  if (owner === therapist) return true
  return careBookings(db).some((b) => pair(b, patient, therapist) && linked(b))
}

// Never serialize a whole storage row into a response. User records can contain
// private enrollment and verification material. Even room queues are projected.
function fields(row, keys) {
  const result = {}
  for (const key of keys.split(' ')) {
    const v = row[key]
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) result[key] = v
  }
  return result
}

const participant = (m, id) => m.author === id || m.recipient === id || m.patient === id || m.therapist === id
const publicMessage = m => fields(m, 'id patient therapist recipient author body at plan')
const chatLink = (db, a, b) => (db.chatLinks ?? []).some(([x,y]) => (x === a && y === b) || (x === b && y === a))
function inboxAfter(db, actor, after) {
  requireThat(Number.isSafeInteger(after) && after >= 0, 'Invalid message cursor.')
  return { messages: db.messages
    .filter((m) => participant(m, actor.id) && m.id > after)
    .map(publicMessage)
    .sort((a, b) => a.id - b.id) }
}

const clipAvailable = (r, now) => Boolean(r.clip) && r.clipExpires > now

// A clip is readable by its patient and the therapist who assigned that plan.
export function clipFor(db, user, resultId) {
  const result = db.results.find((r) => r.id === resultId)
  const plan = result && db.plans.find((p) => p.id === result.plan)
  requireThat(plan && plan[user.role] === user.id && clipAvailable(result, Date.now()),
    'This video is unavailable.', 404)
  return result.clip
}

function snapshot(db, user, now) {
  const patient = user.role === 'patient'
  const peer = patient ? 'therapist' : 'patient'
  const mine = (row) => row[user.role] === user.id
  const therapistId = patient && enrolledTherapist(db, user)
  const contacts = db.users
    .filter(
      (u) =>
        u.role === peer &&
        (patient ? (therapistId ? related(db, user.id, u.id) : u.id === 2 || related(db, user.id, u.id)) : related(db, u.id, user.id)),
    )
    .map((u) => fields(u, patient ? 'id role name specialty' : 'id role name specialty goal'))
  const visits = careBookings(db)
  const initialVisits = consultationVisits(visits, db.users)
  const bookings = visits
    .filter(mine)
    .map((b) => ({
      ...fields(b, 'id patient therapist start kind status reason address summary purpose followUpOf'),
      ...(b.chart?.issued && {hasPrescription:true}),
      ...(b.kind === 'video' && (patient || contacts.some(c => c.id === b.patient)) &&
        {initialConsultation: initialVisits.has(b.id), careRegion:regionForVisit(b,db.users)}),
      partner:
        fields(db.users.find((u) => u.id === b[peer] && u.role === peer) ?? {}, 'name').name ?? '',
    }))
    .sort((a, b) => a.start - b.start || a.id - b.id)
  const myPlans = db.plans.filter(mine)
  const plans = myPlans
    .filter((p) => p.archived !== true)
    .map((p) => fields(p, 'id patient therapist exercise reps instructions shoulderHeightCue test created active'))
    .sort((a, b) => b.created - a.created || a.id - b.id)
  // Use the original prescription to retain genuine historical results even
  // when the corresponding assignment has since been retired or archived.
  const byPlan = new Map(myPlans.map((p) => [p.id, p]))
  const results = db.results
    .filter((r) => byPlan.has(r.plan) && practiceSource(r.source))
    .map((r) => {
      const plan = byPlan.get(r.plan)
      return {
        ...fields(r, 'id plan at source reps range tempo pain note test flags flagTotals'),
        ...(clipAvailable(r, now) && fields(r, 'clip clipExpires')),
        ...fields(plan, 'patient therapist exercise'),
        target: plan.reps,
      }
    })
    .sort((a, b) => b.at - a.at || b.id - a.id)
  const messages = db.messages
    .filter(m => participant(m, user.id))
    .map(publicMessage)
    .sort((a, b) => a.id - b.id)
  const busy = patient
    ? visits
        .filter(
          (b) => active(b) && b.start > now - slot && (contacts.some(c => c.id === b.therapist) || chatLink(db, user.id, b.therapist)),
        )
        .map((b) => fields(b, 'therapist start'))
    : []
  return {
    ...(patient ? {} : { pendingInvitations: pendingInvitations(db, user.id, now) }),
    user: fields(user, 'id name role specialty qualification experience registration email goal city area appearance'),
    ...(patient && { hasIntake: Boolean(user.intake) }),
    contacts,
    chatContacts: [...contacts, ...db.users.filter(u => chatLink(db, user.id, u.id) && !contacts.some(c => c.id === u.id)).map(u => fields(u, 'id role name specialty city area'))],
    directory: user.city ? db.users.filter(u => u.role === 'therapist' && u.id !== user.id && u.city?.toLowerCase() === user.city.toLowerCase() && db.auth?.some(a => a.id === u.id))
      .map(u => fields(u, 'id name city area specialty')).sort((a,b) => Number(Boolean(user.area) && b.area?.toLowerCase() === user.area.toLowerCase()) - Number(Boolean(user.area) && a.area?.toLowerCase() === user.area.toLowerCase()) || a.name.localeCompare(b.name)) : [],
    readThrough: db.readThrough?.[user.id] ?? {},
    bookings,
    plans,
    results,
    messages,
    busy,
  }
}

// Check the exact encoded size before touching any array. A full pilot must
// never silently evict a message, appointment or completed exercise.
function commit(db, changes) {
  const { users, bookings, plans, results, messages } = { ...db, ...changes }
  const bytes = size({ users, bookings, plans, results, messages })
  requireThat(
    bytes <= historyLimit,
    'Workspace storage is full. Contact your workspace administrator.',
    409,
  )
  Object.assign(db, changes)
}

// A lost HTTP response may reach the server before the user retries. Keep the
// receipt on the saved row so concurrent retries and later sign-ins agree.
function receiptFor(actorId, requestId) {
  if (requestId === undefined) return undefined
  requireThat(
    typeof requestId === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(requestId),
    'Invalid request identifier.',
  )
  return actorId + ':' + requestId.toLowerCase()
}

function alreadySaved(rows, receipt, fields) {
  if (!receipt) return false
  const saved = rows.find((row) => row.receipt === receipt)
  if (!saved) return false
  requireThat(
    Object.entries(fields).every(([key, value]) => saved[key] === value),
    'This entry was already saved with different details. Check your history.',
    409,
  )
  return true
}

function appendEntry(db, table, actorId, requestId, fields, now) {
  const rows = db[table]
  const receipt = receiptFor(actorId, requestId)
  if (alreadySaved(rows, receipt, fields)) return
  const entry = { ...fields, at: now, id: nextId(rows) }
  if (receipt) entry.receipt = receipt
  commit(db, { [table]: [...rows, entry] })
}

function book(db, user, body, now) {
  const { kind, therapist, instant = false } = body
  const assignedTherapist = enrolledTherapist(db, user)
  requireThat(
    validId(therapist) &&
      (!assignedTherapist || related(db, user.id, therapist) || chatLink(db, user.id, therapist)) &&
      db.users.some((u) => u.role === 'therapist' && u.id === therapist),
    'Select a therapist.',
  )
  requireThat(['home', 'clinic', 'video'].includes(kind), 'Select a session type.')
  requireThat(typeof instant === 'boolean' && (!instant || kind === 'video'))
  const start = instant ? now : body.start
  if (!instant) {
    requireThat(
      integer(start, now + 1, now + 15 * day),
      'Choose a future slot in the next two weeks.',
    )
    const hour = new Date(start + 19_800_000).getUTCHours()
    requireThat(hour >= 9 && hour < 18 && start % slot === 0, 'Choose an available 30-minute slot.')
  }
  requireThat(
    !careBookings(db).some(
      (b) =>
        active(b) &&
        Math.abs(b.start - start) < slot &&
        (b.patient === user.id || b.therapist === therapist),
    ),
    'This time is already booked.',
    409,
  )
  const purpose = body.purpose
  if (purpose !== undefined) requireThat(['Consultation', 'Prescription review', 'Follow-up'].includes(purpose), 'Choose a valid visit purpose.')
  if (body.followUpOf !== undefined) {
    requireThat(purpose === 'Follow-up' && careBookings(db).some(b => b.id === body.followUpOf &&
      pair(b,user.id,therapist) && (b.status === 'completed' || b.chart?.issued)), 'Choose a previous visit with this clinician.')
  }
  const visit = {
    id: nextId(db.bookings),
    requestedBy: user.id,
    ...(purpose && {purpose}),
    ...(body.followUpOf !== undefined && {followUpOf:body.followUpOf}),
    ...(kind === 'video' && user.intake?.region && {careRegion:user.intake.region}),
    patient: user.id,
    therapist,
    start,
    kind,
    status: 'requested',
    reason: text(body.reason, 180),
    address: kind === 'home' ? text(body.address, 180) : '',
    summary: '',
  }
  commit(db, { bookings: [...db.bookings, visit] })
}

function assign(db, therapist, body, now) {
  const { patient, exercise, reps } = body
  requireThat(related(db, patient, therapist), 'This patient is not linked to your workspace.', 403)
  requireThat(
    movementById(exercise) && integer(reps, 1, 30),
    'Choose an exercise and 1 to 30 repetitions.',
  )
  requireThat(body.shoulderHeightCue == null || body.shoulderHeightCue === false ||
    (body.shoulderHeightCue === true && movementById(exercise)?.shoulderHeightCue),
    'The shoulder-height cue is available for sideways shoulder raises.')
  const prescription = {
    patient,
    therapist,
    exercise,
    reps,
    instructions: text(body.instructions, 300, true),
    ...(body.shoulderHeightCue === true && { shoulderHeightCue: true }),
    ...(body.shareInChat === true && {sharedInChat: true}),
    ...(body.test === true && {test: true}),
  }
  requireThat(!prescription.test || movementById(exercise).tracked,
    'A recorded test needs a camera-tracked exercise.')
  const receipt = receiptFor(therapist, body.requestId)
  if (alreadySaved(db.plans, receipt, prescription)) return
  const plan = { ...prescription, id: nextId(db.plans), active: 1, created: now }
  if (receipt) plan.receipt = receipt
  const plans = db.plans.map((p) =>
    pair(p, patient, therapist) && p.exercise === exercise && assigned(p) ? { ...p, active: 0 } : p,
  )
  const changes = {plans: [...plans, plan]}
  if (prescription.sharedInChat) {
    const movement = movementById(exercise).name
    changes.messages = [...db.messages, {id:nextId(db.messages), at:now, patient, therapist, author:therapist,
      plan:plan.id, body:movement + ' · ' + reps + (reps === 1 ? ' rep daily' : ' reps daily')}]
  }
  commit(db, changes)
}

// Warning markers are short strings so the retry receipt can compare them.
function markers(value, entry, max) {
  const list = text(value, 300, true)
  const rows = list ? list.split(',') : []
  requireThat(rows.length <= max && rows.every((row) => entry.test(row)), 'Check the recorded warnings.')
  return list
}

function testFields(plan, body, context) {
  if (body.test !== true) {
    requireThat(body.clip === undefined, 'Send this video as a recorded test.')
    return {}
  }
  requireThat(plan.test && body.source === 'camera', 'This assignment does not ask for a recorded test.')
  requireThat(context?.clip && context.clip.id === body.clip, 'Record a video before sending this test.')
  const flags = markers(body.flags, /^(?:[0-5]?\d(?:\.\d)?|60):(?:side|tilt|fore)$/, 12)
  const flagTotals = markers(body.flagTotals, /^(?:side|tilt|fore):\d{1,4}$/, 3)
  return { test: true, clip: context.clip.id, clipExpires: context.clip.expires, flags, flagTotals }
}

function saveResult(db, patient, body, now, context) {
  const { source, reps, tempo = null, range = null, pain = null } = body
  const plan =
    validId(body.plan) &&
    db.plans.find((p) => p.id === body.plan && p.patient === patient && assigned(p))
  requireThat(
    plan && related(db, patient, plan.therapist),
    'This assignment is no longer active.',
    409,
  )
  requireThat(practiceSource(source), 'Choose camera tracking or a manual entry.')
  requireThat(source !== 'camera' || movementById(plan.exercise)?.tracked, 'Log this movement by hand.')
  const recorded = testFields(plan, body, context)
  // A test with no counted reps still shows the therapist what happened.
  requireThat(integer(reps, recorded.test ? 0 : 1, plan.reps), 'Check your repetition count.')
  requireThat(tempo === null || within(tempo, 0, 3600))
  requireThat(range === null || integer(range, 0, 180))
  requireThat(pain === null || integer(pain, 0, 10))
  const result = {
    plan: plan.id,
    source,
    reps,
    note: text(body.note, 300, true),
    tempo: source === 'manual' ? null : tempo,
    range: source === 'manual' ? null : range,
    pain,
    ...recorded,
  }
  if (recorded.clip) {
    const receipt = receiptFor(patient, body.requestId)
    // A repeat of the same request is answered below; anything else is a second copy.
    requireThat((receipt && db.results.some((r) => r.receipt === receipt)) ||
      !db.results.some((r) => r.clip === recorded.clip),
      'This video was already sent. Check your practice history.', 409)
  }
  appendEntry(db, 'results', patient, body.requestId, result, now)
}

function sessionValid(key) {
  return typeof key === 'string' && /^[a-f0-9]{64}$/i.test(key)
}

function removeRoom(db, id) {
  if (!Object.hasOwn(db.rooms, id)) return
  const rooms = { ...db.rooms }
  delete rooms[id]
  db.rooms = rooms
}

export function leaveRooms(db, sessionKey) {
  requireThat(sessionValid(sessionKey), 'Please sign in again.', 401)
  for (const [id, room] of Object.entries(db.rooms)) {
    if (Object.values(room.members).some((m) => m.sessionKey === sessionKey)) removeRoom(db, id)
  }
}

function signalPayload(signal, sender) {
  requireThat(
    record(signal) && record(signal.description) !== record(signal.candidate),
    'Invalid call signal.',
  )
  if (record(signal.description)) {
    const { type, sdp } = signal.description
    requireThat(
      type === (sender === 'patient' ? 'offer' : 'answer') &&
        typeof sdp === 'string' &&
        sdp.trim() &&
        sdp.length <= 48_000 &&
        !sdp.includes('\0'),
      'Invalid session description.',
    )
    return { description: { type, sdp } }
  }
  const { candidate, sdpMid, sdpMLineIndex, usernameFragment } = signal.candidate
  requireThat(
    typeof candidate === 'string' && candidate.length <= 2048 && !/[\0\r\n]/.test(candidate),
  )
  requireThat(sdpMLineIndex == null || integer(sdpMLineIndex, 0, 65535))
  for (const value of [sdpMid, usernameFragment]) {
    requireThat(
      value == null ||
        (typeof value === 'string' && value.length <= 256 && !/[\0\r\n]/.test(value)),
    )
  }
  return { candidate: fields(signal.candidate, 'candidate sdpMid sdpMLineIndex usernameFragment') }
}

// Store only transient signaling data. A poll without an acknowledgement or
// due heartbeat keeps db.rooms referentially unchanged for read-only storage.
function roomAction(db, user, sessionKey, body, now) {
  const { id, op, key, ack } = body
  const role = user.role
  const peer = role === 'patient' ? 'therapist' : 'patient'
  requireThat(sessionValid(sessionKey), 'Please sign in again.', 401)
  requireThat(['join', 'poll', 'send', 'leave'].includes(op), 'Invalid room action.')
  let rooms = db.rooms
  for (const [roomId, value] of Object.entries(rooms)) {
    if (Object.values(value.members).some((m) => now - m.at >= 45_000)) {
      if (rooms === db.rooms) rooms = { ...rooms }
      delete rooms[roomId]
    }
  }
  const current = rooms[id]
  const member = current?.members[role]
  const other = current?.members[peer]
  if (op === 'join') {
    const receipt = receiptFor(user.id, body.requestId)
    // The mobile client can lose the HTTP response after membership commits.
    // A fresh tab still has to wait for the existing membership to end.
    if (receipt && member?.receipt === receipt && member.sessionKey === sessionKey)
      return { key: current.key }
    requireThat(
      !member,
      'This role is already in the room. Leave the other device or retry in 45 seconds.',
      409,
    )
    const room = current ?? { key: crypto.randomUUID(), sequence: 0, members: {} }
    const participant = { id: user.id, sessionKey, at: now, queue: [], ...(receipt && { receipt }) }
    const next = { ...room, members: { ...room.members, [role]: participant } }
    rooms = { ...rooms, [id]: next }
    requireThat(size(rooms) <= roomLimit, 'The call service is busy. Try again later.', 409)
    db.rooms = rooms
    return { key: room.key }
  }
  if (!member || member.id !== user.id || member.sessionKey !== sessionKey || current.key !== key) {
    if (rooms !== db.rooms) db.rooms = rooms
    return { ended: true }
  }
  if (op === 'leave') {
    db.rooms = rooms
    removeRoom(db, id)
    return { ended: true }
  }

  requireThat(
    ack === undefined || integer(ack, 0, current.sequence),
    'Invalid signal acknowledgement.',
  )
  const queue = ack ? member.queue.filter((m) => m.id > ack) : member.queue
  const members = { ...current.members }
  let sequence = current.sequence
  if (op === 'send') {
    requireThat(other, 'The other participant has not joined yet.', 409)
    const signal = signalPayload(body.signal, role)
    requireThat(other.queue.length < 128, 'Connection interrupted. Rejoin the room.', 409)
    members[peer] = { ...other, queue: [...other.queue, { id: ++sequence, signal }] }
  }
  if (op === 'send' || now - member.at >= 10_000 || queue.length !== member.queue.length) {
    members[role] = { ...member, at: now, queue }
    rooms = { ...rooms, [id]: { ...current, members, sequence } }
    requireThat(size(rooms) <= roomLimit, 'Connection interrupted. Rejoin the room.', 409)
  }
  const messages = queue.map((m) => ({ id: m.id, signal: signalPayload(m.signal, peer) }))
  if (rooms !== db.rooms) db.rooms = rooms
  return { ready: Boolean(other), messages }
}

// `context` carries values the server verified itself. Never fill it from a request.
export function handleCare(db, user, action, body = {}, sessionKey, context) {
  const actor = validId(user?.id) && db.users.find((u) => u.id === user.id && u.role === user.role)
  requireThat(actor && ['patient', 'therapist'].includes(actor.role), 'Please sign in again.', 401)
  requireThat(record(body))
  const now = Date.now()
  const patient = actor.role === 'patient'
  const only = (role) =>
    requireThat(actor.role === role, 'This action belongs to the other portal.', 403)
  const visit = () => {
    const item =
      validId(body.id) &&
      careBookings(db).find((b) => b.id === body.id && b[actor.role] === actor.id)
    requireThat(item, 'Appointment unavailable.', 404)
    return item
  }

  switch (action) {
    case 'state':
      break
    case 'appearance': {
      requireThat(['warm', 'charcoal'].includes(body.appearance), 'Choose a supported appearance.')
      commit(db, {users: db.users.map(u => u === actor ? {...u, appearance: body.appearance} : u)})
      break
    }
    case 'profile': {
      const name = text(body.name, 60)
      const goal = patient ? text(body.goal, 180, true) : ''
      const city = text(body.city ?? actor.city ?? '', 64, true), area = text(body.area ?? actor.area ?? '', 64, true)
      const practice = {}
      if (!patient) {
        for (const [key, limit] of [['specialty',64],['qualification',80],['registration',64]]) {
          if (body[key] !== undefined) practice[key] = text(body[key],limit,true)
        }
        if (body.experience !== undefined) {
          const years = body.experience === '' ? null : Number(body.experience)
          requireThat(years === null || integer(years,0,80), 'Enter years of practice from 0 to 80.')
          practice.experience = years
        }
      }
      const users = db.users.map((u) => (u === actor ? { ...u, name, goal, city, area, ...practice } : u))
      commit(db, { users })
      break
    }
    case 'intakeview': {
      const person = patient ? actor : db.users.find(u => u.id === body.patient && u.role === 'patient' && related(db, u.id, actor.id))
      requireThat(person, 'Patient intake unavailable.', 403)
      const visits = patient ? [] : careBookings(db).filter(b => b.patient === person.id && b.therapist === actor.id && b.interview)
        .map(b => ({ visit: b.id, start: b.start, interview: b.interview })).sort((a,b) => b.start - a.start)
      return { intake: person.intake || null, regions: Object.keys(regions), visits }
    }
    case 'intakesave': {
      only('patient')
      const intake = validateIntake(body, actor.intake)
      const previous = actor.intake
      const priorIntakes = {...actor.priorIntakes}
      if (previous && previous.region !== intake.region) priorIntakes[previous.region] = previous
      delete priorIntakes[intake.region]
      commit(db, { users: db.users.map(u => u.id === actor.id ? { ...u, intake, priorIntakes } : u) })
      break
    }
    case 'interview':
    case 'answer': {
      only('therapist')
      const b = visit()
      requireThat(b.kind === 'video' && b.status === 'confirmed', 'This video appointment must be confirmed.', 409)
      requireThat(consultationVisits(careBookings(db),db.users).has(b.id), 'Questions are available on the first video visit for each selected body area.', 409)
      const person = db.users.find(u => u.id === b.patient)
      const region = regionForVisit(b, db.users)
      const intake = person.intake?.region === region ? person.intake : person.priorIntakes?.[region]
      const record = b.interview || interviewFor(intake, region)
      if (action === 'interview') return record
      requireThat(record.region === body.region && record.intakeRevision === body.intakeRevision,
        'The intake changed. Reload the questions before saving.', 409)
      const q = record.questions.find(q => q.id === body.question)
      requireThat(q && q.options.includes(body.value), 'Choose an available answer.')
      const previous = record.answers[q.id] ?? null
      if (previous === body.value) return record
      requireThat(previous === body.previous, 'This answer changed. Reload the saved answers.', 409)
      const interview = { ...record, answers: { ...record.answers, [q.id]: body.value }, updated: now }
      commit(db, { bookings: db.bookings.map(row => row.id === b.id ? { ...row, interview } : row) })
      return interview
    }
    case 'book':
      only('patient')
      book(db, actor, body, now)
      break
    case 'invite': {
      only('therapist')
      const role = body.role ?? 'patient'
      requireThat(role === 'patient' || (role === 'therapist' && actor.id === 2), 'Only the lead therapist can invite a colleague.', 403)
      const issuedInvitation = issuePatientInvitation(db, actor.id, body.label, now, role)
      return { ...snapshot(db, actor, now), issuedInvitation }
    }
    case 'revokeinvite':
      only('therapist')
      revokePatientInvitation(db, actor.id, body.id, now)
      break
    case 'status': {
      const item = visit()
      const { status } = body
      if (status !== 'cancelled') only('therapist')
      const allowed = {
        requested: ['confirmed', 'cancelled'],
        confirmed: ['cancelled', 'completed', 'reschedule requested'],
      }
      requireThat(
        allowed[item.status]?.includes(status),
        'This appointment has already changed.',
        409,
      )
      const summary = ['completed', 'reschedule requested'].includes(status) ? text(body.summary, 800) : ''
      const careRegion = item.kind === 'video' ? regionForVisit(item,db.users) : null
      const updated = { ...item, status, summary, ...(careRegion && {careRegion}) }
      if (status === 'completed' && item.kind === 'video' && item.initialConsultation === undefined && !item.interview)
        updated.initialConsultation = false
      commit(db, { bookings: db.bookings.map(b => b === item ? updated : b) })
      removeRoom(db, item.id)
      break
    }
    case 'prescription':
    case 'chartview':
    case 'chartdraft':
    case 'chartapprove': {
      const item = visit()
      const chart = item.chart ?? {revision:0, draft:null, issued:null}
      if (action === 'chartview' || action === 'prescription') {
        if (patient || action === 'prescription') {
          requireThat(chart.issued, 'This clinician has not released a prescription.', 403)
          return {issued:chart.issued}
        }
        requireThat(chart.revision || linked(item), 'Confirm the visit to begin charting.', 409)
        return {revision:chart.revision, draft:chart.draft, issued:chart.issued}
      }
      only('therapist')
      requireThat(linked(item), 'Charting requires a confirmed or completed visit.',409)
      requireThat(validId(body.revision) || body.revision === 0,'Invalid note revision.')
      const write = next => commit(db,{bookings:db.bookings.map(b => b === item ? {...b, chart:next} : b)})
      if (action === 'chartdraft') {
        requireThat(!chart.issued, 'This prescription has already been approved.',409)
        const draft = validateChart(body)
        if (body.revision + 1 === chart.revision && JSON.stringify(chart.draft) === JSON.stringify(draft))
          return {revision:chart.revision}
        requireThat(body.revision === chart.revision, 'Another edit was saved. Reopen these notes before editing.',409)
        write({...chart, draft, revision:chart.revision+1})
        return {revision:chart.revision+1}
      }
      requireThat(body.reviewed === true,'Confirm that you reviewed the saved prescription.')
      requireThat(body.revision === chart.revision,'The saved draft changed. Reopen and review it.',409)
      if (!chart.issued) {
        const issued = issuePrescription(chart.draft, actor, db.users.find(p=>p.id===item.patient), item, now)
        // Work on a candidate snapshot. A later invalid row or size limit must not partially assign the plan.
        const candidate = {...db}
        for (const row of chart.draft.exercises) assign(candidate, actor.id, {...row,patient:item.patient},now)
        commit(db,{plans:candidate.plans, bookings:db.bookings.map(b=>b===item?{...b,chart:{...chart,issued}}:b)})
      }
      break
    }
    case 'assign':
      only('therapist')
      assign(db, actor.id, body, now)
      break
    case 'retire': {
      only('therapist')
      const plan =
        validId(body.id) &&
        db.plans.find((p) => p.id === body.id && p.therapist === actor.id && assigned(p))
      requireThat(plan, 'Exercise unavailable.', 404)
      commit(db, { plans: db.plans.map((p) => (p === plan ? { ...p, active: 0 } : p)) })
      break
    }
    case 'record':
      only('patient')
      saveResult(db, actor.id, body, now, context)
      break
    case 'clipdelete': {
      only('patient')
      const id = clipFor(db, actor, body.result)
      commit(db, { results: db.results.map((r) => (r.clip === id ? { ...r, clip: '', clipExpires: 0 } : r)) })
      break
    }
    case 'startchat': {
      const target = db.users.find(u => u.id === body.peer && u.id !== actor.id && u.role === 'therapist')
      requireThat(target && actor.city && target.city?.toLowerCase() === actor.city.toLowerCase() && db.auth.some(a => a.id === target.id), 'Therapist unavailable in this city.', 403)
      if (!chatLink(db, actor.id, target.id)) db.chatLinks = [...(db.chatLinks ?? []), [actor.id, target.id]]
      break
    }
    case 'markread': {
      const m = db.messages.find(m => m.id === body.id && m.author === body.peer && m.author !== actor.id && participant(m, actor.id))
      requireThat(m, 'Message unavailable.', 404)
      db.readThrough ??= {}
      const read = db.readThrough[actor.id] ??= {}
      read[m.author] = Math.max(read[m.author] || 0, m.id)
      return { through: read[m.author] }
    }
    case 'inbox':
      return inboxAfter(db, actor, body.after)
    case 'message': {
      const p = patient ? actor.id : body.peer
      const t = patient ? body.peer : actor.id
      const carePair = related(db, p, t)
      requireThat(carePair || chatLink(db, actor.id, body.peer), 'This contact is not linked to your workspace.', 403)
      const message = {
        ...(carePair ? { patient: p, therapist: t } : { recipient: body.peer }),
        author: actor.id,
        body: text(body.body, 1000),
      }
      appendEntry(db, 'messages', actor.id, body.requestId, message, now)
      if (body.after !== undefined) return inboxAfter(db, actor, body.after)
      break
    }
    case 'room': {
      const item = visit()
      requireThat(
        item.kind === 'video' && item.status === 'confirmed',
        'Only confirmed video visits can be joined.',
        403,
      )
      const result = roomAction(db, actor, sessionKey, body, now)
      if (body.op === 'join' && result.key && item.initialConsultation === undefined) {
        const members = db.rooms[item.id]?.members
        if (members?.patient && members.therapist) {
          const careRegion = regionForVisit(item,db.users) || null
          const history = careBookings(db).filter(b => b.patient === item.patient && regionForVisit(b,db.users) === careRegion)
          const held = consultationVisits(history,db.users,true)
          const initialConsultation = Boolean(careRegion && (!held.size || held.has(item.id)))
          commit(db, {bookings: db.bookings.map(b => b === item ? {...b, careRegion, initialConsultation} : b)})
        }
      }
      if (!patient && body.op === 'poll' && result.ready) result.initialConsultation = Boolean(item.initialConsultation)
      return result
    }
    default:
      requireThat(false, 'No such action.', 404)
  }
  return snapshot(
    db,
    db.users.find((u) => u.id === actor.id),
    now,
  )
}
