import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createClient } from '@libsql/client'
import { createStore } from '../server/store.mjs'

const secret = Buffer.alloc(32, 0x27)
const key = 'ab'.repeat(32)
const otherKey = 'cd'.repeat(32)
const sensitive = 'synthetic-private-account-fixture'
const initial = () => ({ count: 0, sessions: [], profile: { marker: sensitive } })
const read = (db) => ({ value: db, changed: false })
const increment = (db) => ({ value: ++db.count, changed: true })

function fixture(t) {
  // Separate store instances have independent cold-start state. A single
  // in-memory libSQL database is shared only within the individual test.
  const client = createClient({ url: 'file::memory:' })
  t.after(() => client.close())
  const open = (space = 'ab01', options = {}) => createStore({ client, secret, space, ...options })
  const row = async (space = 'ab01') =>
    (
      await client.execute({
        sql: 'SELECT revision, payload FROM mwpc_state WHERE space = ?',
        args: [space],
      })
    ).rows[0]
  return { client, open, row }
}

test('a cold read initializes tables once and does not persist or mutate the initializer', async (t) => {
  const { client, open, row } = fixture(t)
  let queries = 0,
    batches = 0
  const store = open('ab01', {
    client: {
      execute(sql) {
        queries++
        return client.execute(sql)
      },
      batch(sql, mode) {
        batches++
        return client.batch(sql, mode)
      },
    },
  })
  await Promise.all([store.transact(initial, read), store.transact(initial, read)])
  assert.equal(batches, 1)
  assert.equal(queries, 2)
  assert.equal(await row(), undefined)
  assert.equal(await store.transact(initial, increment), 1)
  assert.equal(queries, 4)
  const stored = await row()
  const value = await store.transact(initial, (db) => {
    db.count = 99
    return { value: db.count, changed: false }
  })
  assert.equal(value, 99)
  assert.equal(queries, 5)
  assert.deepEqual(await row(), stored)
  assert.equal((await open().transact(initial, read)).count, 1)
})

test('state is opaque at rest, authenticated, non-deterministic and bound to space and revision', async (t) => {
  const { client, open, row } = fixture(t)
  const store = open()
  await store.transact(initial, increment)
  const first = await row()
  assert(!Buffer.from(first.payload).includes(sensitive))
  await store.transact(initial, () => ({ changed: true, value: undefined }))
  const next = await row()
  assert.equal(next.revision, 2)
  assert.notDeepEqual(
    Buffer.from(first.payload).subarray(1, 13),
    Buffer.from(next.payload).subarray(1, 13),
  )
  const shouldNotRun = () => assert.fail('corrupt data must not trigger initialization or mutation')
  const failsClosed = (s) => assert.rejects(s.transact(shouldNotRun, shouldNotRun), { status: 503 })
  await failsClosed(open('ab01', { secret: Buffer.alloc(32, 0x02) }))
  await client.execute(
    "INSERT INTO mwpc_state SELECT 'beef',revision,payload FROM mwpc_state WHERE space='ab01'",
  )
  await failsClosed(open('beef'))
  await client.execute({
    sql: "UPDATE mwpc_state SET payload=? WHERE space='ab01'",
    args: [first.payload],
  })
  await failsClosed(store)
  const damaged = Buffer.from(next.payload)
  damaged[damaged.length - 1] ^= 1
  await client.execute({
    sql: "UPDATE mwpc_state SET payload=? WHERE space='ab01'",
    args: [damaged],
  })
  await failsClosed(store)
  assert.deepEqual(Buffer.from((await row()).payload), damaged)
})

test('racing first inserts and simultaneous logins retry against the winning revision', async (t) => {
  const { open, row } = fixture(t)
  const stores = [open(), open()]
  // Force both first operations to observe the same missing row.
  const gate = Promise.withResolvers()
  let arrivals = 0
  const login = (id, pause) =>
    stores[id % 2].transact(initial, async (db) => {
      if (pause && db.count === 0) {
        if (++arrivals === 2) gate.resolve()
        await gate.promise
      } else {
        await wait(1)
      }
      db.sessions.push(id)
      return increment(db)
    })
  const first = await Promise.all([login(1, true), login(2, true)])
  assert.deepEqual(first.sort(), [1, 2])
  assert.equal(arrivals, 2)
  const commits = await Promise.all(Array.from({ length: 10 }, (_, i) => login(i + 3, false)))
  assert.deepEqual(
    commits.sort((a, b) => a - b),
    Array.from({ length: 10 }, (_, i) => i + 3),
  )
  const state = await open().transact(initial, read)
  assert.equal(state.count, 12)
  assert.deepEqual(
    state.sessions.sort((a, b) => a - b),
    Array.from({ length: 12 }, (_, i) => i + 1),
  )
  assert.equal((await row()).revision, 12)
})

test('domain errors propagate unchanged and failed mutations do not persist', async (t) => {
  const { open } = fixture(t)
  const store = open()
  const refusal = Object.assign(new Error('Appointment unavailable.'), { status: 409 })
  await assert.rejects(
    store.transact(() => {
      throw refusal
    }, read),
    (err) => err === refusal,
  )
  await store.transact(initial, increment)
  await assert.rejects(
    store.transact(initial, async (db) => {
      db.count = 100
      throw refusal
    }),
    (err) => err === refusal,
  )
  assert.equal((await store.transact(initial, read)).count, 1)
})

test('database failures are redacted, cold-start setup can recover, uncertain writes are not replayed', async (t) => {
  const { client, open } = fixture(t)
  const fail = () => {
    throw new Error(sensitive)
  }
  let first = true
  let writes = 0
  const store = open('ab01', {
    client: {
      batch(sql, mode) {
        if (first) {
          first = false
          fail()
        }
        return client.batch(sql, mode)
      },
      async execute(statement) {
        const result = await client.execute(statement)
        if (statement.sql.startsWith('INSERT')) {
          writes++
          fail()
        }
        return result
      },
    },
  })
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(
      store.transact(initial, increment),
      (err) => err.status === 503 && !err.message.includes(sensitive) && !err.cause,
    )
  }
  assert.equal(writes, 1)
  assert.equal((await store.transact(initial, read)).count, 1)
})

test('rate limit is atomic across instances with separate fingerprints and scoped expiry cleanup', async (t) => {
  const { client, open } = fixture(t)
  let now = 60_005
  t.mock.method(Date, 'now', () => now)
  const first = open(),
    second = open(),
    other = open('beef')
  const decisions = await Promise.all(
    Array.from({ length: 18 }, (_, i) => (i % 2 ? first : second).limit(key, 4, 60_000)),
  )
  assert.equal(decisions.filter(Boolean).length, 4)
  assert.equal(await first.limit(key.toUpperCase(), 4, 60_000), false)
  assert.equal(await other.limit(key, 1, 60_000), true)
  assert.equal(await first.limit(otherKey, 1, 60_000), true)
  now = 119_999
  assert.equal(await first.limit(key, 4, 60_000), false)
  now = 120_000
  assert.equal(await second.limit(key, 4, 60_000), true)
  const { rows } = await client.execute(
    'SELECT space, hits, expires FROM mwpc_limits ORDER BY space',
  )
  assert.equal(rows.length, 2)
  assert.deepEqual(
    rows.map((r) => [r.space, r.hits, r.expires]),
    [
      ['ab01', 1, 180_000],
      ['beef', 1, 120_000],
    ],
  )
})

test('reject unsafe identifiers, plaintext fingerprints, invalid counts and wrong key lengths', async (t) => {
  const { open } = fixture(t)
  assert.throws(() => open('not-a-space'), TypeError)
  assert.throws(() => open('ab01', { secret: Buffer.alloc(31) }), TypeError)
  const store = open()
  await assert.rejects(store.limit(sensitive, 1, 60_000), TypeError)
  await assert.rejects(store.limit(key, 0, 60_000), TypeError)
  await assert.rejects(store.limit(key, 2, 0), TypeError)
})
