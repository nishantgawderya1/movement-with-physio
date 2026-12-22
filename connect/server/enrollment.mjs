import { createHash, randomBytes, randomUUID } from 'node:crypto'

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const lifetime = 7 * 24 * 60 * 60 * 1000
const digest = (code) => createHash('sha256').update(code).digest('hex')
const active = (db, now) => (db.invitations ?? []).filter((i) => i.expires > now)

export function encodeInvitation(bytes) {
  return Array.from(bytes.subarray(0, 16), (n) => alphabet[n & 31]).join('')
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

export function pendingInvitations(db, therapist, now) {
  return active(db, now)
    .filter((i) => i.therapist === therapist)
    .map(({ id, label, expires }) => ({ id, label, expires }))
}

export function issuePatientInvitation(db, therapist, label, now, role = 'patient') {
  if (
    typeof label !== 'string' ||
    !label.trim() ||
    label.trim().length > 60 ||
    /[\x00-\x1f]/.test(label)
  )
    fail(400, 'Enter an invitation label of 1 to 60 characters.')
  const pending = active(db, now)
  if (pending.filter((i) => i.therapist === therapist).length >= 32)
    fail(409, 'Revoke an unused invitation before creating another.')
  const code = encodeInvitation(randomBytes(16))
  const id = randomUUID()
  const expires = now + lifetime
  db.invitations = [...pending, { id, label: label.trim(), expires, therapist, role, hash: digest(code) }]
  return { id, code, expires }
}

export function findPatientInvitation(db, code, now) {
  const hash = digest(code)
  return active(db, now).find((i) => i.hash === hash)
}

export function revokePatientInvitation(db, therapist, id, now) {
  const pending = active(db, now)
  if (!pending.some((i) => i.therapist === therapist && i.id === id))
    fail(404, 'This invitation has already been used, expired, or revoked.')
  db.invitations = pending.filter((i) => i.id !== id)
}
