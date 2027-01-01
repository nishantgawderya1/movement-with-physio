import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRecorder } from '../public/motion/recorder.js'

function fake(supported) {
  return class Fake {
    static made = []
    static isTypeSupported = (type) => supported.includes(type)
    constructor(stream, options) {
      this.options = options
      this.state = 'inactive'
      Fake.made.push(this)
    }
    start() { this.state = 'recording' }
    stop() {
      this.state = 'inactive'
      queueMicrotask(() => {
        this.ondataavailable({ data: new Blob(['frames']) })
        this.onstop()
      })
    }
  }
}

test('finishing gives one clip in the preferred format at 800 kbit/s', async () => {
  const Recorder = fake(['video/webm', 'video/webm;codecs=vp8', 'video/mp4'])
  const recording = createRecorder({}, { Recorder })
  recording.start()
  const { blob, mime } = await recording.finish()
  assert.equal(mime, 'video/webm;codecs=vp8')
  assert.equal(blob.type, mime)
  assert.equal(await blob.text(), 'frames')
  assert.equal(Recorder.made[0].options.videoBitsPerSecond, 800000)
})

test('mp4 is used where webm is unavailable', () => {
  const Recorder = fake(['video/mp4'])
  createRecorder({}, { Recorder })
  assert.equal(Recorder.made[0].options.mimeType, 'video/mp4')
})

test('a discarded recording never yields a clip', async () => {
  const recording = createRecorder({}, { Recorder: fake(['video/webm']) })
  recording.start()
  recording.discard()
  assert.equal(await recording.finish(), null)
})

test('a browser that cannot record gets no recorder', () => {
  assert.equal(createRecorder({}, { Recorder: undefined }), null)
  assert.equal(createRecorder({}, { Recorder: fake([]) }), null)
})

test('a recorder error is reported and yields no clip', async () => {
  const Recorder = fake(['video/webm'])
  let reported = 0
  const recording = createRecorder({}, { Recorder, onError: () => reported++ })
  recording.start()
  Recorder.made[0].onerror()
  assert.equal(reported, 1)
  assert.equal(await recording.finish(), null)
})
