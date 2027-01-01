import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { uploadClip } from '../src/clip-upload.mjs'

function server(failAt) {
  const calls = [], pieces = new Map(), clips = new Map()
  let fail = failAt
  return {
    calls,
    pieces,
    call: async (action, body) => {
      calls.push(action)
      if (!clips.has(body.requestId)) clips.set(body.requestId, 'clip-' + (clips.size + 1))
      return { id: clips.get(body.requestId), chunks: Math.ceil(body.bytes / 524288) }
    },
    put: async (id, seq, data) => {
      calls.push('put ' + seq)
      if (seq === fail) {
        fail = undefined
        throw Error('offline')
      }
      pieces.set(seq, Buffer.from(await data.arrayBuffer()))
    },
  }
}
const send = (s, data) => uploadClip({
  blob: new Blob([data]), mime: 'video/webm', plan: 1, requestId: 'r1', call: s.call, put: s.put,
})

test('a clip is sent in ordered pieces', async () => {
  const s = server()
  const data = randomBytes(1_200_000)
  assert.equal(await send(s, data), 'clip-1')
  assert.deepEqual(s.calls, ['clipstart', 'put 0', 'put 1', 'put 2'])
  assert.ok(Buffer.concat([0, 1, 2].map((i) => s.pieces.get(i))).equals(data))
})

test('sending again after a dropped connection reuses the clip', async () => {
  const s = server(2)
  const data = randomBytes(1_200_000)
  await assert.rejects(send(s, data), /offline/)
  assert.equal(await send(s, data), 'clip-1')
})

test('a clip over 10 MB is refused before anything leaves the device', async () => {
  const s = server()
  await assert.rejects(send(s, Buffer.alloc(10_000_001)), /over 10 MB/)
  assert.deepEqual(s.calls, [])
})

test('discarding stops the upload after the piece in flight', async () => {
  const s = server()
  let discarded = false
  const id = await uploadClip({
    blob: new Blob([randomBytes(1_200_000)]), mime: 'video/webm', plan: 1, requestId: 'r1', call: s.call,
    put: async (...args) => { await s.put(...args); discarded = true },
    cancelled: () => discarded,
  })
  assert.equal(id, null)
  assert.deepEqual(s.calls, ['clipstart', 'put 0'])
})

test('a retry sends only the pieces the server is missing', async () => {
  const s = server()
  const call = async (action, body) => ({ ...(await s.call(action, body)), have: [0, 2] })
  await uploadClip({ blob: new Blob([randomBytes(1_200_000)]), mime: 'video/webm', plan: 1,
    requestId: 'r1', call, put: s.put })
  assert.deepEqual(s.calls, ['clipstart', 'put 1'])
})
