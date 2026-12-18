/**
 * Run with node test/motion-browser.mjs. Uses an in-memory database and a
 * synthetic stream, never the host's webcam. Set MOTION_FIXTURE to the local
 * path of a JPEG showing a person to also require successful pose detection.
 */
import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { start } from '../server.mjs'

const fixture = process.env.MOTION_FIXTURE
  ? (await readFile(process.env.MOTION_FIXTURE)).toString('base64')
  : null
const server = await start({ port: 0, file: ':memory:' })
const origin = 'http://127.0.0.1:' + server.address().port
let browser

try {
  browser = await chromium.launch({
    channel: process.env.MOTION_BROWSER || 'chrome',
    args: ['--use-fake-device-for-media-stream'],
  })
  const page = await browser.newPage()
  if (process.env.MOTION_FRAME_FALLBACK === '1') {
    await page.addInitScript(() => { HTMLVideoElement.prototype.requestVideoFrameCallback = undefined })
  }
  const external = []
  const errors = []
  await page.route('**/favicon.ico', (route) => route.fulfill({ status: 204 }))
  page.on('request', (req) => {
    if (!req.url().startsWith(origin + '/')) external.push(req.url())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !msg.text().startsWith('INFO:')) errors.push(msg.text())
  })

  // The static document carries the same CSP as the app. Exercise only the
  // public module, independently of any logged-in session.
  await page.goto(origin + '/motion/index.js')
  await page.evaluate(async (jpeg) => {
    const { startMotion } = await import('/motion/index.js')
    const canvas = document.createElement('canvas')
    const video = document.createElement('video')
    document.body.replaceChildren(canvas, video)
    video.hidden = true
    const source = document.createElement('canvas')
    source.width = 960
    source.height = 540
    if (jpeg) {
      const image = new Image()
      image.src = 'data:image/jpeg;base64,' + jpeg
      await image.decode()
      source.width = image.width
      source.height = image.height
      source.getContext('2d').drawImage(image, 0, 0)
    }
    const frames = document.createElement('canvas')
    frames.width = source.width
    frames.height = source.height
    window.stream = frames.captureStream(12)
    window.resumeFrames = () => {
      window.timer = setInterval(() => frames.getContext('2d').drawImage(source, 0, 0), 75)
    }
    window.resumeFrames()
    navigator.mediaDevices.getUserMedia = async (opts) => {
      if (opts.audio !== false || !opts.video) throw new Error('Unexpected media request')
      return window.stream
    }
    window.run = (mode, exercise) => {
      window.error = null
      window.result = null
      return startMotion({
        video,
        canvas,
        mode,
        exercise,
        target: 1,
        onFrame: (stats) => {
          window.result = stats
        },
        onError: (error) => {
          window.error = error
        },
      })
    }
    window.tracker = window.run('camera', 'raise')
  }, fixture)
  await page.waitForFunction(
    (expectPose) =>
      window.error || (window.result && (!expectPose || window.result.angle !== null)),
    !!fixture,
    { timeout: 30000 },
  )
  await page.evaluate(() => clearInterval(window.timer))
  await page.waitForFunction(() => window.result?.cue.startsWith('Camera feed paused'), null, { timeout: 7000 })
  const paused = await page.evaluate(() => window.result)
  assert.equal(paused.angle, null)
  assert.equal(paused.reps, 0)
  assert.equal(paused.phase, 'searching')
  await page.evaluate(() => window.resumeFrames())
  await page.waitForFunction(() => window.result && !window.result.cue.startsWith('Camera feed paused'))
  console.log('Frozen camera clears measurements and resumes on a fresh frame')
  const camera = await page.evaluate(() => {
    window.tracker.stop()
    window.tracker.stop()
    clearInterval(window.timer)
    return {
      error: window.error,
      result: window.result,
      released: window.stream.getTracks()[0].readyState,
    }
  })
  assert.equal(camera.error, null)
  assert.equal(camera.released, 'ended')
  assert.equal(camera.result.mode, 'camera')
  assert.equal(camera.result.reps, 0)
  assert.equal('joints' in camera.result, false)
  if (fixture) assert.ok(Number.isFinite(camera.result.angle))
  console.log('Camera inference and release passed', camera.result)

  await page.evaluate(async () => {
    const { PoseLandmarker } = await import('/motion/vendor/vision_bundle.mjs')
    const detect = PoseLandmarker.prototype.detectForVideo
    const media = navigator.mediaDevices.getUserMedia
    window.restore = () => {
      PoseLandmarker.prototype.detectForVideo = detect
      navigator.mediaDevices.getUserMedia = media
    }
    window.cameraRequests = window.inferredFrames = 0
    navigator.mediaDevices.getUserMedia = async () => {
      window.cameraRequests++
      throw new Error('The model sample must not open the camera')
    }
    PoseLandmarker.prototype.detectForVideo = function (input, time) {
      if (input instanceof HTMLCanvasElement && !input.isConnected) window.inferredFrames++
      return detect.call(this, input, time)
    }
    window.tracker = window.run('inference', 'raise')
  })
  await page.waitForFunction(() => window.error || window.result?.done)
  await page.evaluate(() => window.restore())
  const sample = await page.evaluate(() => ({
    error: window.error,
    result: window.result,
    requests: window.cameraRequests,
    frames: window.inferredFrames,
  }))
  assert.equal(sample.error, null)
  assert.equal(sample.requests, 0)
  assert.ok(sample.frames > 20)
  assert.equal(sample.result.mode, 'inference')
  assert.equal(sample.result.reps, 1)
  assert.ok(sample.result.range > 40 && sample.result.tempo > 2)
  console.log('Camera-free pixel inference passed', sample)

  // Pass *pixels*, not landmarks, through the MediaPipe camera path. This
  // checks the glue from a changing video to the final rep and track release.
  if (process.env.MOTION_ANIMATED) {
    await page.evaluate(async () => {
      const { drawReplay } = await import('/motion/render.js')
      const { samplePose } = await import('/motion/replay.js')
      const { createCounter } = await import('/motion/counter.js')
      const source = document.createElement('canvas')
      source.width = 960
      source.height = 540
      const ctx = source.getContext('2d')
      const count = createCounter('raise', 4)
      let elapsed = 0
      window.timer = setInterval(() => {
        const pose = samplePose('raise', elapsed)
        drawReplay(ctx, 'raise', pose, count(pose.points, 960, 540, elapsed).angle)
        if (window.result) elapsed += 50
      }, 50)
      window.stream = source.captureStream(24)
      window.tracker = window.run('camera', 'raise')
    })
    await page.waitForFunction(() => window.error || window.result?.done)
    const measured = await page.evaluate(() => {
      clearInterval(window.timer)
      return {
        result: window.result,
        error: window.error,
        state: window.stream.getTracks()[0].readyState,
      }
    })
    assert.equal(measured.error, null)
    assert.equal(measured.result.reps, 1)
    assert.equal(measured.result.mode, 'camera')
    assert.equal(measured.state, 'ended')
    console.log('Animated shoulder pixels → inference → automatic stop passed', measured.result)
  }

  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new DOMException('Denied', 'NotAllowedError')
    }
    window.run('camera', 'curl')
  })
  await page.waitForFunction(() => window.error)
  assert.match(await page.evaluate(() => window.error), /permission was denied/)
  assert.equal(await page.evaluate(() => window.result), null)

  const pending = await page.evaluate(async () => {
    let resolveStream
    navigator.mediaDevices.getUserMedia = () =>
      new Promise((resolve) => {
        resolveStream = resolve
      })
    const stream = document.createElement('canvas').captureStream()
    window.run('camera', 'curl').stop()
    resolveStream(stream)
    await Promise.resolve()
    return stream.getTracks()[0].readyState
  })
  assert.equal(pending, 'ended')
  console.log('Camera denial and cancellation passed')

  for (const exercise of ['raise', 'curl', 'knee']) {
    await page.evaluate((id) => window.run('replay', id), exercise)
    await page.waitForFunction(() => window.error || window.result?.done)
    const replay = await page.evaluate(() => ({ error: window.error, result: window.result }))
    assert.equal(replay.error, null)
    assert.equal(replay.result.mode, 'replay')
    assert.equal(replay.result.reps, 1)
    console.log('Replay passed', exercise, replay.result.range, replay.result.tempo)
  }
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log('No requests left the local server')
} finally {
  await browser?.close()
  server.close()
}
