import { createHmac, randomUUID } from 'node:crypto'
import { check, getSession, initialState, mac, revoke, signIn } from './auth.mjs'
import { google } from './google.mjs'
import { careBookings, clipFor, handleCare } from './care.mjs'

const minute = 60_000
const direct = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }]
const ticketLifetime = 3600
const turnUri = /^turns?:(?:[\w.-]+|\[[a-f\d:]+\])(?::\d{1,5})?(?:\?transport=(udp|tcp))?$/i

// coturn's REST authentication uses an expiry and an opaque per-grant username.
function privateRelay(env) {
  const urls = env.TURN_URLS?.split(',').map((url) => url.trim())
  if (!env.TURN_SHARED_SECRET || !urls?.length || !urls.every((url) => turnUri.test(url)))
    return { iceServers: direct }
  const username = Math.floor(Date.now() / 1000) + ticketLifetime + ':' + randomUUID()
  const credential = createHmac('sha1', env.TURN_SHARED_SECRET).update(username).digest('base64')
  return { iceServers: [...direct, { urls, username, credential }] }
}

async function getIce(env) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return privateRelay(env)
  // If configured, only a temporary relay grant crosses the API boundary.
  try {
    const response = await fetch(
      'https://rtc.live.cloudflare.com/v1/turn/keys/' +
        encodeURIComponent(env.TURN_KEY_ID) +
        '/credentials/generate-ice-servers',
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: ticketLifetime }),
        signal: AbortSignal.timeout(4500),
      },
    )
    if (response.ok) {
      const { iceServers } = await response.json()
      if (Array.isArray(iceServers) && iceServers.length) return { iceServers }
    }
  } catch {
    /* preserve direct calls during a relay outage */
  }
  return privateRelay(env)
}

// Any request can trigger this, at most hourly per instance, so retention does
// not depend on how people sign in. A failed cleanup never blocks the request.
async function maintain(runtime) {
  const { store, clips } = runtime
  const now = Date.now()
  if (!clips || now - (runtime.sweptAt ?? 0) < 60 * minute) return
  runtime.sweptAt = now
  try {
    const keep = await store.transact(initialState, async (db) => (
      { value: db.results.map((r) => r.clip).filter(Boolean), changed: false }))
    await clips.sweep(now, keep)
  } catch (error) {
    console.error('Clip sweep failed', error.name)
  }
}

// Reads the session without writing, for work that happens outside the snapshot.
const look = (store, token, read) => store.transact(initialState, async (db) => (
  { value: read(db, getSession(db, token).user), changed: false }))

function testPlan(db, user, id) {
  const plan = db.plans.find((p) => p.id === id && p.patient === user.id)
  check(user.role === 'patient' && plan && plan.test && plan.active && !plan.archived,
    409, 'This assignment is no longer active.')
  return plan
}

async function clipAction({ store, secret, clips }, action, body, token) {
  if (action === 'clipstart') {
    const { plan, user } = await look(store, token, (db, user) => ({ plan: testPlan(db, user, body.plan), user }))
    const admit = async () => check(
      await store.limit(mac(secret, 'clip:' + user.id).toString('hex'), 10, 24 * 60 * minute),
      429, 'You have reached today\'s video limit. Try again tomorrow.')
    const { id, chunks, have } = await clips.start({ patient: user.id, therapist: plan.therapist, plan: plan.id,
      mime: body.mime, bytes: body.bytes, requestId: body.requestId, admit })
    return { id, chunks, have }
  }
  if (action === 'clipput') {
    const user = await look(store, token, (db, user) => user)
    check(user.role === 'patient', 403, 'This action belongs to the other portal.')
    await clips.put(body.id, user.id, body.seq, body.data)
    return {}
  }
  const id = await look(store, token, (db, user) => clipFor(db, user, body.result))
  check(Number.isInteger(body.seq) && body.seq >= 0, 400, 'Invalid video piece.')
  const piece = await clips.get(id, body.seq)
  return { binary: piece.data, mime: piece.mime, chunks: piece.chunks }
}

export async function execute(runtime, action, body, token, ip, device = false) {
  const {store,secret,expires,env,clips} = runtime
  const auth = action === 'activate' || action === 'login'
  check(body && !Array.isArray(body) && typeof body === 'object', 400, 'Send a JSON object.')
  await maintain(runtime)
  if (action.startsWith('google')) return google(runtime,action,body,token,ip,device)
  if (auth) {
    const key = mac(secret, 'limit:' + ip).toString('hex')
    check(
      await store.limit(key, 24, 10 * minute),
      429,
      'Too many attempts. Please try again in 10 minutes.',
    )
  } else {
    check(typeof token === 'string' && /^[\w-]{43}$/.test(token), 401, 'Sign in to continue.')
  }
  if (['clipstart', 'clipput', 'clipget'].includes(action)) return clipAction(runtime, action, body, token)
  let context
  if (action === 'record' && body.test === true && typeof body.clip === 'string') {
    // Check the assignment before marking the upload as sent.
    const { plan, user } = await look(store, token, (db, user) => ({ plan: testPlan(db, user, body.plan), user }))
    context = { clip: await clips.attach(body.clip, user.id, plan.id) }
  }
  if (action === 'clipdelete') {
    // Delete the video first, so a failure leaves the result able to retry.
    const id = await look(store, token, (db, user) => user.role === 'patient' ? clipFor(db, user, body.result) : null)
    if (id) await clips.remove(id)
  }
  const result = await store.transact(initialState, async (db) => {
    if (auth) return { value: await signIn(db, action, body, secret, expires, device), changed: true }
    const { key, user } = getSession(db, token)
    if (action === 'logout') {
      revoke(db, key)
      return { value: {}, changed: true }
    }
    if (action === 'ice') {
      check(
        careBookings(db).some(
          (b) => (body.id === undefined || body.id === b.id) &&
            b[user.role] === user.id && b.kind === 'video' && b.status === 'confirmed',
        ),
        403,
        'Confirm a video visit first.',
      )
      return { changed: false, value: null }
    }
    const paired =
      user.role === 'therapist' || db.auth.some((a) => a.id === (user.therapistId ?? 2))
    check(
      ['state', 'profile', 'appearance', 'intakeview', 'intakesave'].includes(action) || paired,
      409,
      'Your therapist needs to activate their account first.',
    )
    const rooms = db.rooms
    const value = handleCare(db, user, action, body, key, context)
    if (value.user) {
      value.paired = paired
      value.user.googleLinked = db.auth.some(a => a.id === user.id && a.googleSub)
      value.user.username = db.auth.find((a) => a.id === user.id).username
      if (!value.paired) value.contacts = []
    }
    return { value, changed: action === 'room' ? db.rooms !== rooms : !['state', 'inbox', 'intakeview', 'interview', 'chartview', 'prescription'].includes(action) }
  })
  if (action !== 'ice') return result
  check(
    await store.limit(mac(secret, 'ice:' + token).toString('hex'), 20, 10 * minute),
    429,
    'Wait before rejoining the video visit.',
  )
  return getIce(env)
}
