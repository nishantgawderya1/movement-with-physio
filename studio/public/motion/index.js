import { createCounter } from './counter.js'
import { startMotion as startCamera, loadModel } from './camera.js'
import { samplePose, WIDTH, HEIGHT } from './replay.js'
import { drawReplay, drawSubject, drawInference } from './render.js'

export { exercises } from './counter.js'

// Studio's offline rehearsal offers two opt-in visualizations in addition to live tracking.
// The connected package builds its entry point directly from camera.js.
export function startMotion(options) {
  const { mode, canvas, exercise, target, onFrame, onError } = options
  if (mode === 'camera') return startCamera(options)
  const inference = mode === 'inference'
  const replay = mode === 'replay'
  if (!inference && !replay) throw new RangeError('Choose a tracking mode')
  if (inference && exercise !== 'raise')
    throw new RangeError('Model sample supports shoulder raises only')
  const update = createCounter(exercise, target)
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  let stopped = false
  let model, frame
  let lastTick = -Infinity
  let lastReport = -Infinity
  let elapsed = 0
  let source, sourceCtx
  let counted = 0
  let lastProgress = 0

  function stop() {
    if (stopped) return
    stopped = true
    window.removeEventListener('pagehide', stop)
    if (frame !== undefined) cancelAnimationFrame(frame)
    model?.close()
  }

  function fail(message) {
    if (stopped) return
    stop()
    onError(message)
  }

  function scheduleFrame() {
    frame = requestAnimationFrame(tick)
  }

  function tick(now) {
    if (stopped) return
    if (now - lastTick < (replay ? 30 : 55)) {
      scheduleFrame()
      return
    }

    try {
      let result
      if (inference) {
        // Draw only the subject on a detached canvas. The model sees no
        // overlay, and only its output can affect the counter or readings.
        if (Number.isFinite(lastTick)) elapsed += Math.min(now - lastTick, 100)
        drawSubject(sourceCtx, exercise, samplePose(exercise, elapsed))
        const { landmarks } = model.detectForVideo(source, elapsed + 1)
        result = update(landmarks[0], WIDTH, HEIGHT, elapsed)
        drawInference(ctx, source, result)
        if (result.reps > counted) {
          counted = result.reps
          lastProgress = elapsed
        } else if (elapsed - lastProgress > 9000) {
          fail('The model lost the sample movement. Try the sample replay instead.')
          return
        }
      } else {
        // Replay authored landmarks in bounded steps even when drawing is slow.
        // A long background pause should not finish the set out of sight.
        const delta = now - lastTick
        const until = elapsed + (delta < 2000 ? delta : 0)
        let pose
        do {
          elapsed = Math.min(until, elapsed + 40)
          pose = samplePose(exercise, elapsed)
          result = update(pose.points, WIDTH, HEIGHT, elapsed)
        } while (elapsed < until && !result.done)
        drawReplay(ctx, exercise, pose, result.angle)
      }
      lastTick = now
      if (result.done || now - lastReport >= 100) {
        lastReport = now
        // The public callback gets metrics only, never image data or raw landmarks.
        const { joints, hand, ...metrics } = result
        onFrame({ ...metrics, mode })
      }
      if (result.done) stop()
      if (!stopped) scheduleFrame()
    } catch {
      fail('Tracking stopped. Please restart the exercise.')
    }
  }

  async function startModel() {
    try {
      model = await loadModel()
      if (stopped) return model.close()
      scheduleFrame()
    } catch {
      fail(
        'The motion tracker could not start. Update your browser or Android System WebView, then try again or log by hand.',
      )
    }
  }

  window.addEventListener('pagehide', stop)
  if (replay) frame = requestAnimationFrame(tick)
  else {
    source = document.createElement('canvas')
    source.width = WIDTH
    source.height = HEIGHT
    sourceCtx = source.getContext('2d')
    startModel()
  }
  return { stop }
}
