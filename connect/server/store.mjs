import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomInt } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { createClient } from '@libsql/client/web'

const schema = [
  `CREATE TABLE IF NOT EXISTS mwpc_state (
     space TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK(revision > 0), payload BLOB NOT NULL
   ) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS mwpc_limits (
     space TEXT NOT NULL, fingerprint TEXT NOT NULL, expires INTEGER NOT NULL,
     hits INTEGER NOT NULL, PRIMARY KEY (space, fingerprint)
   ) WITHOUT ROWID`,
  'CREATE INDEX IF NOT EXISTS mwpc_expiry ON mwpc_limits(space, expires)',
]

// A saturated counter matches no UPDATE row. This gives one atomic decision
// even when several serverless instances race for the last allowed request.
const hit = `INSERT INTO mwpc_limits(space, fingerprint, expires, hits) VALUES (?, ?, ?, 1)
  ON CONFLICT(space, fingerprint) DO UPDATE SET
    hits = CASE WHEN expires <= ? THEN 1 ELSE hits + 1 END,
    expires = CASE WHEN expires <= ? THEN excluded.expires ELSE expires END
  WHERE expires <= ? OR hits < ?`

const unavailable = () =>
  Object.assign(new Error('Shared storage unavailable. Please retry.'), { status: 503 })
const positive = (n) => Number.isSafeInteger(n) && n > 0
const isState = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

function configuredClient() {
  try {
    const url = process.env.TURSO_DATABASE_URL
    const authToken = process.env.TURSO_AUTH_TOKEN
    const parsed = new URL(url)
    if (
      !authToken ||
      !['libsql:', 'https:', 'wss:'].includes(parsed.protocol) ||
      parsed.searchParams.get('tls') === '0'
    )
      throw unavailable()
    return createClient({ url, authToken })
  } catch {
    throw unavailable()
  }
}

// Only wrap storage operations. Domain errors from the caller must retain
// their safe message and HTTP status, including those from async callbacks.
async function storage(operation) {
  try {
    return await operation()
  } catch {
    throw unavailable()
  }
}

function stateCodec(secret, space) {
  const key = hkdfSync('sha256', secret, 'mwpc-state-v1', space, 32)
  const aad = (revision) => Buffer.from('mwpc_state:v1:' + space + ':' + revision)
  return {
    encode(state, revision) {
      const nonce = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', key, nonce)
      cipher.setAAD(aad(revision))
      const data = cipher.update(JSON.stringify(state), 'utf8')
      const tail = cipher.final()
      // Envelope version | 96-bit nonce | 128-bit authentication tag | ciphertext
      return Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), data, tail])
    },
    decode(row) {
      const payload = Buffer.from(row.payload)
      if (payload.length < 31 || payload[0] !== 1 || !positive(row.revision)) throw unavailable()
      const cipher = createDecipheriv('aes-256-gcm', key, payload.subarray(1, 13), {
        authTagLength: 16,
      })
      cipher.setAAD(aad(row.revision))
      cipher.setAuthTag(payload.subarray(13, 29))
      const plaintext = Buffer.concat([cipher.update(payload.subarray(29)), cipher.final()])
      const state = JSON.parse(plaintext.toString('utf8'))
      if (!isState(state)) throw unavailable()
      return state
    },
  }
}

export function createStore({ client, secret, space }) {
  if (
    !Buffer.isBuffer(secret) ||
    secret.length !== 32 ||
    typeof space !== 'string' ||
    !/^[a-f0-9]{1,64}$/i.test(space)
  ) {
    throw new TypeError('Invalid pilot storage configuration.')
  }
  client ??= configuredClient()
  const codec = stateCodec(secret, space)
  let ready
  function initialize() {
    // Coalesce concurrent cold starts. A transient failure can recover later.
    ready ??= storage(() => client.batch(schema, 'write')).catch((error) => {
      ready = undefined
      throw error
    })
    return ready
  }

  async function transact(initializer, mutate) {
    await initialize()
    // CAS only retries a verified revision conflict. Do not replay a write
    // whose network response was lost. Callbacks must be free of external side effects.
    for (let attempt = 0; attempt < 16; attempt++) {
      const result = await storage(() =>
        client.execute({
          sql: 'SELECT revision, payload FROM mwpc_state WHERE space = ?',
          args: [space],
        }),
      )
      const row = result.rows[0]
      const db = row ? await storage(() => codec.decode(row)) : await initializer()
      if (!isState(db)) throw new TypeError('Expected an initial state object.')
      const { value, changed } = await mutate(db)
      if (typeof changed !== 'boolean') throw new TypeError('Expected a boolean changed flag.')
      if (!changed) return value

      const revision = row ? row.revision + 1 : 1
      const payload = await storage(() => codec.encode(db, revision))
      const write = await storage(() =>
        client.execute(
          row
            ? {
                sql: 'UPDATE mwpc_state SET revision = ?, payload = ? WHERE space = ? AND revision = ?',
                args: [revision, payload, space, row.revision],
              }
            : {
                sql: 'INSERT INTO mwpc_state(space, revision, payload) VALUES (?, ?, ?) ON CONFLICT(space) DO NOTHING',
                args: [space, revision, payload],
              },
        ),
      )
      if (write.rowsAffected === 1) return value
      await wait(randomInt(1, Math.min(80, 4 * 2 ** attempt)))
    }
    throw Object.assign(new Error('The record is busy. Please try again.'), { status: 409 })
  }

  async function limit(key, max, windowMs) {
    if (
      typeof key !== 'string' ||
      !/^[a-f0-9]{64}$/i.test(key) ||
      !positive(max) ||
      !positive(windowMs)
    )
      throw new TypeError('Invalid rate limit configuration.')
    await initialize()
    const now = Date.now()
    const expires = (Math.floor(now / windowMs) + 1) * windowMs
    const [result] = await storage(() =>
      client.batch(
        [
          { sql: hit, args: [space, key.toLowerCase(), expires, now, now, now, max] },
          { sql: 'DELETE FROM mwpc_limits WHERE space = ? AND expires <= ?', args: [space, now] },
        ],
        'write',
      ),
    )
    return result.rowsAffected === 1
  }

  return { transact, limit, client }
}
