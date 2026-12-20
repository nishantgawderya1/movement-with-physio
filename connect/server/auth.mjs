import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { leaveRooms } from './care.mjs'
import { encodeInvitation, findPatientInvitation, revokePatientInvitation } from './enrollment.mjs'

const derive = promisify(scrypt)
const sessionLifetime = 12 * 60 * 60 * 1000
export const deviceSessionSeconds = 30 * 24 * 60 * 60
const roles = ['patient', 'therapist']

export function check(ok, status, message) {
  if (!ok) throw Object.assign(new Error(message), { status })
}
export const mac = (key, text) => createHmac('sha256', key).update(text).digest()
const digest = (data) => createHash('sha256').update(data).digest('hex')
function equal(a, b) {
  const pair = [a, b].map((v) => Buffer.from(v))
  return pair[0].length === pair[1].length && timingSafeEqual(...pair)
}

// One high-entropy invitation per participant. Never store raw codes in the DB.
export function invitation(key, role) {
  if (!roles.includes(role)) throw new TypeError('Invalid role')
  return encodeInvitation(mac(key, 'invite:v1:' + role))
}

export function initialState() {
  return {
    sessions: [],
    auth: [],
    users: [
      { id: 1, role: 'patient', name: 'Patient', goal: '', specialty: '' },
      { id: 2, role: 'therapist', name: 'Physiotherapist', goal: '', specialty: 'Physiotherapy' },
    ],
    bookings: [],
    plans: [],
    messages: [],
    results: [],
    rooms: {},
  }
}

async function passwordHash(value, salt) {
  const hash = await derive(value, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
  return hash.toString('hex')
}

export function getSession(db, token) {
  check(typeof token === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(token), 401, 'Sign in to continue.')
  const key = digest(token)
  const entry = db.sessions.find((s) => s.key === key && s.expires > Date.now())
  check(entry, 401, 'Your session ended. Sign in again.')
  return { key, user: db.users.find((u) => u.id === entry.id) }
}

export function revoke(db, key) {
  db.sessions = db.sessions.filter((s) => s.key !== key)
  leaveRooms(db, key)
}

export function issue(db, id, device) {
  // An account is active on one device at a time. Retire any prior call too.
  for (const s of db.sessions) if (s.id === id || s.expires <= Date.now()) revoke(db, s.key)
  const token = randomBytes(32).toString('base64url')
  const lifetime = device ? deviceSessionSeconds * 1000 : sessionLifetime
  db.sessions.push({ id, key: digest(token), expires: Date.now() + lifetime })
  return { token, role: db.users.find((u) => u.id === id).role }
}

export async function signIn(db, action, input, inviteKey, expires, device = false) {
  const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : ''
  check(
    /^[a-z0-9_.-]{3,32}$/.test(username),
    400,
    'Use 3 to 32 letters, numbers, dots, underscores or hyphens for your username.',
  )
  const password = input.password
  check(
    typeof password === 'string' && password.trim().length >= 12 && password.length <= 128,
    400,
    'Use a password with 12 to 128 characters.',
  )
  const auth = db.auth.find((a) => a.username === username || a.previousUsername === username)
  if (action === 'activate') {
    const code =
      typeof input.code === 'string' ? input.code.toUpperCase().replace(/[\s-]/g, '') : ''
    const role = roles.find((r) => equal(invitation(inviteKey, r), code))
    const now = Date.now()
    const invite = role ? null : findPatientInvitation(db, code, now)
    // The two reserved accounts retain the original operator-issued codes.
    // Additional patients enroll only against an active therapist invitation.
    const reserved =
      role && db.users.find((u) => u.id === (role === 'patient' ? 1 : 2) && u.role === role)
    check(
      (reserved && now < expires && !db.auth.some((a) => a.id === reserved.id)) ||
        (invite &&
          db.auth.some((a) => a.id === invite.therapist) &&
          db.users.some((u) => u.id === invite.therapist && u.role === 'therapist')),
      403,
      'This invitation is invalid, expired or already used. If you activated it, sign in.',
    )
    check(!auth, 409, 'Choose a different username.')
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    check(
      name.length >= 2 && name.length <= 40 && !/[\x00-\x1f]/.test(name),
      400,
      'Enter a screen name with 2 to 40 characters.',
    )
    const city = input.city ?? '', area = input.area ?? ''
    check([city, area].every(v => typeof v === 'string' && v.length <= 64), 400, 'Enter a valid city and area.')
    const salt = randomBytes(24).toString('hex')
    const hash = await passwordHash(password, salt)
    let account = reserved
    if (invite) {
      const id = db.users.reduce((max, user) => Math.max(max, user.id), 0) + 1
      check(
        Number.isSafeInteger(id) && id <= 1_000_000_000,
        409,
        'No more accounts can be created.',
      )
      account = {
        id,
        role: invite.role === 'therapist' ? 'therapist' : 'patient',
        name,
        goal: '',
        specialty: invite.role === 'therapist' ? 'Physiotherapy' : '',
        ...(invite.role !== 'therapist' && { therapistId: invite.therapist }),
      }
      revokePatientInvitation(db, invite.therapist, invite.id, Date.now())
      db.users.push(account)
      if (invite.role === 'therapist') db.chatLinks = [...(db.chatLinks ?? []), [invite.therapist, id]]
    }
    db.auth.push({ id: account.id, username, salt, hash })
    Object.assign(account, { name, city: city.trim(), area: area.trim() })
    return issue(db, account.id, device)
  }
  check(action === 'login', 404, 'Action unavailable.')
  const result = await passwordHash(password, auth?.salt ?? randomBytes(24).toString('hex'))
  check(
    equal(result, auth?.hash ?? '0'.repeat(128)) && auth,
    401,
    'Check your username and password.',
  )
  return issue(db, auth.id, device)
}
