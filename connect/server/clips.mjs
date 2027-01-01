// Recorded exercise clips. Video is too large for the workspace snapshot, so it
// lives in its own tables as separately encrypted pieces.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto'

export const PIECE = 524_288
export const MAX_BYTES = 10_000_000
const WORKSPACE_BYTES = 1_000_000_000
const day = 86_400_000
const lifetime = 30 * day

const schema = [
  `CREATE TABLE IF NOT EXISTS mwpc_clips (space TEXT NOT NULL, id TEXT NOT NULL,
     patient INTEGER NOT NULL, therapist INTEGER NOT NULL, plan INTEGER NOT NULL,
     mime TEXT NOT NULL, bytes INTEGER NOT NULL, chunks INTEGER NOT NULL,
     receipt TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL,
     attached INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (space, id), UNIQUE (space, receipt)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS mwpc_chunks (space TEXT NOT NULL, clip TEXT NOT NULL,
     seq INTEGER NOT NULL, payload BLOB NOT NULL,
     PRIMARY KEY (space, clip, seq)) WITHOUT ROWID`,
]

function check(ok, status, message) {
  if (!ok) throw Object.assign(new Error(message), { status })
}
const missing = (ok) => check(ok, 404, 'This video is unavailable.')

export function createClips({ client, secret, space }) {
  const key = Buffer.from(hkdfSync('sha256', secret, 'mwpc-clip-v1', space, 32))
  const aad = (clip, seq) => Buffer.from(space + ':' + clip + ':' + seq)
  let ready
  const initialize = () =>
    (ready ??= client.batch(schema, 'write').catch((error) => {
      ready = undefined
      throw error
    }))
  async function query(sql, args) {
    await initialize()
    return client.execute({ sql, args })
  }

  function encrypt(data, clip, seq) {
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, nonce)
    cipher.setAAD(aad(clip, seq))
    const body = Buffer.concat([cipher.update(data), cipher.final()])
    return Buffer.concat([nonce, cipher.getAuthTag(), body])
  }
  function decrypt(payload, clip, seq) {
    const data = Buffer.from(payload)
    const cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12), { authTagLength: 16 })
    cipher.setAAD(aad(clip, seq))
    cipher.setAuthTag(data.subarray(12, 28))
    return Buffer.concat([cipher.update(data.subarray(28)), cipher.final()])
  }

  async function row(id) {
    const result = await query('SELECT * FROM mwpc_clips WHERE space = ? AND id = ?', [space, String(id)])
    const found = result.rows[0]
    missing(found && Number(found.expires) > Date.now())
    return found
  }

  async function start({ patient, therapist, plan, mime, bytes, requestId, admit }) {
    const type = String(mime).split(';')[0]
    check(type === 'video/webm' || type === 'video/mp4', 400, 'This video format is not supported.')
    check(Number.isSafeInteger(bytes) && bytes > 0, 400, 'Check the video size.')
    check(bytes <= MAX_BYTES, 413, 'This video is over 10 MB. Record a shorter clip.')
    check(typeof requestId === 'string' && /^[a-f\d-]{36}$/i.test(requestId), 400, 'Invalid request identifier.')
    const receipt = patient + ':' + requestId.toLowerCase()
    const find = async () => (await query('SELECT id, chunks FROM mwpc_clips WHERE space = ? AND receipt = ?',
      [space, receipt])).rows[0]
    // `have` lets a retry send only what is still missing.
    const resume = async (clip) => ({
      id: clip.id,
      chunks: Number(clip.chunks),
      existing: true,
      have: (await query('SELECT seq FROM mwpc_chunks WHERE space = ? AND clip = ? ORDER BY seq', [space, clip.id]))
        .rows.map((r) => Number(r.seq)),
    })
    const saved = await find()
    if (saved) return resume(saved)
    const full = 'Video storage is full. Contact your workspace administrator.'
    const used = (await query('SELECT COALESCE(SUM(bytes), 0) AS total FROM mwpc_clips WHERE space = ?', [space])).rows[0]
    check(Number(used.total) + bytes <= WORKSPACE_BYTES, 409, full)
    await admit?.()
    const id = randomUUID()
    const chunks = Math.ceil(bytes / PIECE)
    const now = Date.now()
    // One statement, so simultaneous starts cannot overfill or duplicate.
    const inserted = await query(
      `INSERT INTO mwpc_clips(space, id, patient, therapist, plan, mime, bytes, chunks, receipt, created, expires)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE (SELECT COALESCE(SUM(bytes), 0) FROM mwpc_clips WHERE space = ?) + ? <= ?
       ON CONFLICT(space, receipt) DO NOTHING`,
      [space, id, patient, therapist, plan, type, bytes, chunks, receipt, now, now + lifetime,
        space, bytes, WORKSPACE_BYTES],
    )
    if (inserted.rowsAffected === 1) return { id, chunks, existing: false, have: [] }
    const twin = await find()
    check(twin, 409, full)
    return resume(twin)
  }

  async function put(id, patient, seq, data) {
    const clip = await row(id)
    missing(Number(clip.patient) === patient)
    // A retry after a failed save must succeed, but a sent video never changes.
    if (Number(clip.attached)) return
    check(Number.isInteger(seq) && seq >= 0 && seq < Number(clip.chunks), 400, 'Invalid video piece.')
    // Every piece but the last is full, so the total can never exceed the declared size.
    const expected = seq === Number(clip.chunks) - 1 ? Number(clip.bytes) - seq * PIECE : PIECE
    check(Buffer.isBuffer(data) && data.length === expected, 400, 'Invalid video piece.')
    const written = await query(
      `INSERT INTO mwpc_chunks(space, clip, seq, payload)
       SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM mwpc_clips WHERE space = ? AND id = ?)
       ON CONFLICT(space, clip, seq) DO UPDATE SET payload = excluded.payload`,
      [space, id, seq, encrypt(data, id, seq), space, id],
    )
    missing(written.rowsAffected === 1)
  }

  async function attach(id, patient, plan) {
    const clip = await row(id)
    missing(Number(clip.patient) === patient && Number(clip.plan) === plan)
    const stored = (await query('SELECT COUNT(*) AS n FROM mwpc_chunks WHERE space = ? AND clip = ?', [space, id])).rows[0]
    check(Number(stored.n) === Number(clip.chunks), 409, 'The video has not finished uploading. Send it again.')
    const marked = await query('UPDATE mwpc_clips SET attached = 1 WHERE space = ? AND id = ?', [space, id])
    missing(marked.rowsAffected === 1)
    return { id, expires: Number(clip.expires) }
  }

  async function get(id, seq) {
    const clip = await row(id)
    const found = (await query('SELECT payload FROM mwpc_chunks WHERE space = ? AND clip = ? AND seq = ?',
      [space, id, seq])).rows[0]
    missing(found)
    return { mime: clip.mime, chunks: Number(clip.chunks), data: decrypt(found.payload, id, seq) }
  }

  async function drop(where, args) {
    await initialize()
    const ids = 'SELECT id FROM mwpc_clips WHERE space = ? AND (' + where + ')'
    await client.batch([
      { sql: 'DELETE FROM mwpc_chunks WHERE space = ? AND clip IN (' + ids + ')', args: [space, space, ...args] },
      { sql: 'DELETE FROM mwpc_clips WHERE space = ? AND (' + where + ')', args: [space, ...args] },
    ], 'write')
  }

  return {
    start,
    put,
    attach,
    get,
    remove: (id) => drop('id = ?', [String(id)]),
    // `keep` lists the clips a saved result points to. Anything else was never
    // delivered, even if sending got as far as marking it.
    async sweep(now, keep) {
      await drop('expires <= ? OR (created <= ? AND id NOT IN (SELECT value FROM json_each(?)))',
        [now, now - day, JSON.stringify(keep)])
      await query('DELETE FROM mwpc_chunks WHERE space = ? AND clip NOT IN (SELECT id FROM mwpc_clips WHERE space = ?)',
        [space, space])
    },
  }
}
