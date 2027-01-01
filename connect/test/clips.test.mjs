import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@libsql/client'
import { createClips, PIECE, MAX_BYTES } from '../server/clips.mjs'

const day = 86_400_000

function setup(t) {
  const client = createClient({ url: 'file::memory:' })
  t.after(() => client.close())
  const clips = createClips({ client, secret: randomBytes(32), space: 'abc123' })
  return { client, clips }
}
const meta = (bytes, over = {}) => ({
  patient: 1, therapist: 2, plan: 5, mime: 'video/webm', bytes, requestId: randomUUID(), ...over,
})
const pieces = (data) =>
  Array.from({ length: Math.ceil(data.length / PIECE) }, (_, i) => data.subarray(i * PIECE, (i + 1) * PIECE))
async function upload(clips, data, over) {
  const info = meta(data.length, over)
  const { id } = await clips.start(info)
  for (const [seq, piece] of pieces(data).entries()) await clips.put(id, info.patient, seq, piece)
  return { id, info }
}
const status = (code) => (error) => error.status === code
const count = async (client, table) =>
  Number((await client.execute('SELECT COUNT(*) AS n FROM ' + table)).rows[0].n)

test('round trip returns the original bytes and stores no plaintext', async (t) => {
  const { client, clips } = setup(t)
  const data = randomBytes(1_200_000)
  const { id } = await upload(clips, data, { mime: 'video/webm;codecs=vp8' })
  const parts = []
  for (let seq = 0; seq < 3; seq++) {
    const piece = await clips.get(id, seq)
    assert.equal(piece.chunks, 3)
    assert.equal(piece.mime, 'video/webm')
    parts.push(piece.data)
  }
  assert.ok(Buffer.concat(parts).equals(data))
  for (const row of (await client.execute('SELECT payload FROM mwpc_chunks')).rows)
    assert.equal(Buffer.from(row.payload).indexOf(data.subarray(0, 32)), -1)
})

test('swapped pieces fail to decrypt', async (t) => {
  const { client, clips } = setup(t)
  const { id } = await upload(clips, randomBytes(PIECE + 100))
  await client.execute('UPDATE mwpc_chunks SET seq = seq + 10')
  await client.execute('UPDATE mwpc_chunks SET seq = CASE seq WHEN 10 THEN 1 ELSE 0 END')
  await assert.rejects(clips.get(id, 0))
})

test('a retried upload keeps one clip', async (t) => {
  const { client, clips } = setup(t)
  const info = meta(100)
  const first = await clips.start(info)
  await clips.put(first.id, 1, 0, Buffer.alloc(100, 1))
  const again = await clips.start(info)
  await clips.put(again.id, 1, 0, Buffer.alloc(100, 1))
  assert.equal(again.id, first.id)
  assert.equal(first.existing, false)
  assert.equal(again.existing, true)
  assert.equal(await count(client, 'mwpc_clips'), 1)
  assert.equal(await count(client, 'mwpc_chunks'), 1)
})

test('oversized, foreign and incomplete uploads are refused', async (t) => {
  const { clips } = setup(t)
  await assert.rejects(clips.start(meta(MAX_BYTES + 1)), status(413))
  await assert.rejects(clips.start(meta(100, { mime: 'text/html' })), status(400))
  const { id } = await clips.start(meta(PIECE + 100))
  await assert.rejects(clips.put(id, 9, 0, Buffer.alloc(10)), status(404))
  await assert.rejects(clips.put(id, 1, 0, Buffer.alloc(PIECE + 1)), status(400))
  await assert.rejects(clips.put(id, 1, 2, Buffer.alloc(10)), status(400))
  await clips.put(id, 1, 0, Buffer.alloc(PIECE))
  await assert.rejects(clips.put(id, 1, 1, Buffer.alloc(101)), status(400))
  await assert.rejects(clips.attach(id, 1, 5), status(409))
  await clips.put(id, 1, 1, Buffer.alloc(100))
  await assert.rejects(clips.attach(id, 1, 6), status(404))
  assert.equal((await clips.attach(id, 1, 5)).id, id)
})

test('a full workspace refuses and keeps what it has', async (t) => {
  const { client, clips } = setup(t)
  for (let i = 0; i < 100; i++) await clips.start(meta(MAX_BYTES))
  await assert.rejects(clips.start(meta(1)), status(409))
  assert.equal(await count(client, 'mwpc_clips'), 100)
})

test('sweep removes stale unsent and expired clips only', async (t) => {
  const { client, clips } = setup(t)
  const unsent = await upload(clips, Buffer.alloc(10, 1))
  const sent = await upload(clips, Buffer.alloc(10, 2))
  const { expires } = await clips.attach(sent.id, 1, 5)
  assert.ok(expires > Date.now() + 29 * day && expires <= Date.now() + 30 * day)
  await clips.sweep(Date.now() + day + 1000, [sent.id])
  await assert.rejects(clips.get(unsent.id, 0), status(404))
  assert.equal((await clips.get(sent.id, 0)).chunks, 1)
  await client.execute('UPDATE mwpc_clips SET expires = 1')
  await assert.rejects(clips.get(sent.id, 0), status(404))
  await clips.sweep(Date.now(), [sent.id])
  assert.equal(await count(client, 'mwpc_clips'), 0)
  assert.equal(await count(client, 'mwpc_chunks'), 0)
})

test('sending again after a failed save does not reject the uploaded pieces', async (t) => {
  const { clips } = setup(t)
  const { id } = await upload(clips, Buffer.alloc(10, 1))
  await clips.attach(id, 1, 5)
  await clips.put(id, 1, 0, Buffer.alloc(10, 9))
  assert.ok((await clips.get(id, 0)).data.equals(Buffer.alloc(10, 1)))
})

// Runs `before` once, just ahead of the first statement that matches.
function interrupted(client, pattern, before) {
  let done = false
  return {
    batch: (...args) => client.batch(...args),
    execute: async (query) => {
      if (!done && pattern.test(query.sql)) {
        done = true
        await before()
      }
      return client.execute(query)
    },
  }
}

test('a retried upload learns which pieces already arrived', async (t) => {
  const { clips } = setup(t)
  const info = meta(PIECE * 2 + 10)
  const { id, have } = await clips.start(info)
  assert.deepEqual(have, [])
  await clips.put(id, 1, 0, Buffer.alloc(PIECE))
  await clips.put(id, 1, 2, Buffer.alloc(10))
  assert.deepEqual((await clips.start(info)).have, [0, 2])
})

test('simultaneous starts share one clip and cannot overfill the workspace', async (t) => {
  const { client, clips } = setup(t)
  const info = meta(100)
  const [a, b] = await Promise.all([clips.start(info), clips.start(info)])
  assert.equal(a.id, b.id)
  for (let i = 0; i < 99; i++) await clips.start(meta(MAX_BYTES))
  const results = await Promise.allSettled([clips.start(meta(MAX_BYTES - 100)), clips.start(meta(MAX_BYTES - 100))])
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(await count(client, 'mwpc_clips'), 101)
})

test('a clip removed mid-request leaves no stray piece and cannot be attached', async (t) => {
  const { client, clips } = setup(t)
  const secret = randomBytes(32)
  const racing = (pattern, id) => createClips({
    client: interrupted(client, pattern, () => clips.remove(id())), secret, space: 'abc123',
  })
  let id
  const onPut = racing(/INSERT INTO mwpc_chunks/, () => id)
  id = (await onPut.start(meta(10))).id
  await assert.rejects(onPut.put(id, 1, 0, Buffer.alloc(10)), status(404))
  assert.equal(await count(client, 'mwpc_chunks'), 0)
  const onAttach = racing(/UPDATE mwpc_clips SET attached/, () => id)
  id = (await onAttach.start(meta(10))).id
  await onAttach.put(id, 1, 0, Buffer.alloc(10))
  await assert.rejects(onAttach.attach(id, 1, 5), status(404))
})

test('sweep removes pieces that have no clip', async (t) => {
  const { client, clips } = setup(t)
  await clips.start(meta(10))
  await client.execute("INSERT INTO mwpc_chunks VALUES ('abc123', 'gone', 0, x'00')")
  await clips.sweep(Date.now(), [])
  assert.equal(await count(client, 'mwpc_chunks'), 0)
})
