import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@libsql/client'
import { configure, handleRequest } from '../server/handler.mjs'
import { invitation } from '../server/auth.mjs'

const PIECE = 524_288

async function setup(t) {
  const db = createClient({ url: 'file::memory:' })
  t.after(() => db.close())
  const key = randomBytes(32)
  const env = { CONNECT_MASTER: key.toString('hex'), CONNECT_INVITE_UNTIL: String(Date.now() + 60_000) }
  let runtime = configure(env, db)
  async function send(action, body, token, headers = {}) {
    const binary = Buffer.isBuffer(body)
    const req = {
      socket: { remoteAddress: '127.0.0.1' }, method: 'POST', query: { action }, body,
      headers: {
        host: 'connect.example', origin: 'https://connect.example',
        'content-type': binary ? 'application/octet-stream' : 'application/json',
        ...(token && { authorization: 'Bearer ' + token }), ...headers,
      },
    }
    const res = {
      headers: {},
      setHeader(name, value) { this.headers[name] = value },
      end(value) {
        this.raw = value
        if (this.headers['Content-Type'].includes('json')) this.value = JSON.parse(value)
      },
    }
    await handleRequest(req, res, () => runtime)
    return res
  }
  const activate = async (username, code) =>
    (await send('activate', { username, name: username, password: randomBytes(16).toString('hex'), code })).value.token
  const therapist = await activate('therapist', invitation(key, 'therapist'))
  const patient = await activate('patient', invitation(key, 'patient'))
  const invited = await send('invite', { label: 'Second' }, therapist)
  const other = await activate('second', invited.value.issuedInvitation.code)
  const assigned = await send('assign', { patient: 1, exercise: 'raise', reps: 3, test: true }, therapist)
  const plan = assigned.value.plans[0].id

  const start = (bytes, requestId = randomUUID(), token = patient) =>
    send('clipstart', { plan, mime: 'video/webm', bytes, requestId }, token)
  const put = (id, seq, data, token = patient, headers = {}) =>
    send('clipput', data, token, { 'x-clip-id': id, 'x-clip-seq': String(seq), ...headers })
  async function upload(data) {
    const { value } = await start(data.length)
    for (let seq = 0; seq < value.chunks; seq++)
      assert.equal((await put(value.id, seq, data.subarray(seq * PIECE, (seq + 1) * PIECE))).statusCode, 200)
    return value.id
  }
  const record = (clip) => send('record', {
    plan, source: 'camera', test: true, clip, reps: 2, flags: '1:side', flagTotals: 'side:1',
    requestId: randomUUID(),
  }, patient)
  // A new server instance, as after a cold start.
  const restart = () => (runtime = configure(env, db))
  const clips = async () => Number((await db.execute('SELECT COUNT(*) AS n FROM mwpc_clips')).rows[0].n)
  const pieces = async () => Number((await db.execute('SELECT COUNT(*) AS n FROM mwpc_chunks')).rows[0].n)
  return { db, send, therapist, patient, other, plan, start, put, upload, record, restart, clips, pieces,
    runtime: () => runtime }
}

test('a sent clip reaches the assigning therapist and nobody else', async (t) => {
  const { send, therapist, other, upload, record } = await setup(t)
  const data = randomBytes(PIECE + 5000)
  const clip = await upload(data)
  assert.equal((await send('state', {}, therapist)).value.results.length, 0)
  const saved = await record(clip)
  assert.equal(saved.statusCode, 200)
  const result = saved.value.results[0].id
  const parts = []
  for (let seq = 0; seq < 2; seq++) {
    const res = await send('clipget', { result, seq }, therapist)
    assert.equal(res.statusCode, 200)
    assert.equal(res.headers['Content-Type'], 'application/octet-stream')
    assert.equal(res.headers['X-Clip-Mime'], 'video/webm')
    assert.equal(res.headers['X-Clip-Chunks'], '2')
    parts.push(res.raw)
  }
  assert.ok(Buffer.concat(parts).equals(data))
  assert.equal((await send('clipget', { result, seq: 0 }, other)).statusCode, 404)
})

test('a retired plan blocks sending and nothing is attached', async (t) => {
  const { db, send, therapist, plan, upload, record } = await setup(t)
  const clip = await upload(randomBytes(100))
  await send('retire', { id: plan }, therapist)
  assert.equal((await record(clip)).statusCode, 409)
  assert.equal(Number((await db.execute('SELECT attached FROM mwpc_clips')).rows[0].attached), 0)
})

test('piece uploads are bounded, authenticated and same-origin', async (t) => {
  const { start, put, other } = await setup(t)
  const { id } = (await start(100)).value
  assert.equal((await put(id, 0, Buffer.alloc(PIECE + 1))).statusCode, 413)
  assert.equal((await put(id, 0, Buffer.alloc(100), null)).statusCode, 401)
  assert.equal((await put(id, 0, Buffer.alloc(100), other)).statusCode, 404)
  assert.equal((await put(id, 0, Buffer.alloc(100), undefined, { origin: 'https://another.example' })).statusCode, 403)
})

test('only the patient deletes a clip, and the numbers stay', async (t) => {
  const { db, send, therapist, patient, upload, record } = await setup(t)
  const result = (await record(await upload(randomBytes(100)))).value.results[0].id
  assert.equal((await send('clipdelete', { result }, therapist)).statusCode, 403)
  const after = await send('clipdelete', { result }, patient)
  assert.equal(after.value.results[0].reps, 2)
  assert.equal(after.value.results[0].flags, '1:side')
  assert.equal(after.value.results[0].clip, undefined)
  assert.equal(Number((await db.execute('SELECT COUNT(*) AS n FROM mwpc_chunks')).rows[0].n), 0)
})

test('ten uploads a day; retries are free', async (t) => {
  const { start } = await setup(t)
  const first = randomUUID()
  assert.equal((await start(10, first)).statusCode, 200)
  for (let i = 1; i < 10; i++) assert.equal((await start(10)).statusCode, 200)
  assert.equal((await start(10, first)).statusCode, 200)
  assert.equal((await start(10)).statusCode, 429)
})

const age = (db) => db.execute({ sql: 'UPDATE mwpc_clips SET created = ?', args: [Date.now() - 2 * 86_400_000] })

test('a video whose result was never saved is removed after a day; a sent one stays', async (t) => {
  const { db, send, therapist, patient, plan, upload, record, restart, clips } = await setup(t)
  assert.equal((await record(await upload(randomBytes(100)))).statusCode, 200)
  const unsent = await upload(randomBytes(100))
  const failed = await send('record', {
    plan, source: 'camera', test: true, clip: unsent, reps: 2, flags: 'bad', flagTotals: '',
  }, patient)
  assert.equal(failed.statusCode, 400)
  await age(db)
  restart()
  await send('state', {}, therapist)
  assert.equal(await clips(), 1)
})

test('a delete that fails can be retried', async (t) => {
  const { send, patient, upload, record, runtime, pieces } = await setup(t)
  const result = (await record(await upload(randomBytes(100)))).value.results[0].id
  const remove = runtime().clips.remove
  runtime().clips.remove = async () => {
    runtime().clips.remove = remove
    throw new TypeError('connection lost')
  }
  assert.equal((await send('clipdelete', { result }, patient)).statusCode, 503)
  assert.equal((await send('clipdelete', { result }, patient)).statusCode, 200)
  assert.equal(await pieces(), 0)
})

test('expired videos are removed by ordinary use, without a new sign-in', async (t) => {
  const { db, send, therapist, upload, record, restart, clips } = await setup(t)
  await record(await upload(randomBytes(100)))
  await db.execute('UPDATE mwpc_clips SET expires = 1')
  restart()
  await send('state', {}, therapist)
  assert.equal(await clips(), 0)
})
