import { createCounter } from './counter.js'
import { samplePose, WIDTH, HEIGHT } from './replay.js'
import { drawCamera, drawReplay, drawSubject, drawInference } from './render.js'

export { exercises } from './counter.js'
const CAMERA_STALL_MS = 1200

async function loadModel() {
  const { FilesetResolver, PoseLandmarker } = await import('./vendor/vision_bundle.mjs')
  const vendor = new URL('./vendor', import.meta.url).href
  const vision = await FilesetResolver.forVisionTasks(vendor)
  return PoseLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: vendor + '/pose_landmarker_lite.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numPoses: 1,
    minPoseDetectionConfidence: 0.6,
    minPosePresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
  })
}

function release(stream) {
  stream?.getTracks().forEach((track) => track.stop())
}

// Return the stop handle immediately, even while permission or model loading
// is pending. Replay is opt-in and never substitutes for a failed camera.
export function startMotion({ video, canvas, exercise, mode, target, onFrame, onError }) {
  const inference = mode === 'inference'
  if (inference && exercise !== 'raise')
    throw new RangeError('Model sample supports shoulder raises only')
  if (!inference && mode !== 'camera' && mode !== 'replay')
    throw new RangeError('Choose a tracking mode')
  const update = createCounter(exercise, target)
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  const replay = mode === 'replay'
  let stopped = false
  let stream, model, frame
  let stallTimer
  const videoCallbacks = mode === 'camera' && typeof video.requestVideoFrameCallback === 'function'
  let lastVideoTime = -1
  let lastDecodedFrame = 0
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
    document.removeEventListener('visibilitychange', checkVisibility)
    clearTimeout(stallTimer)
    if (frame !== undefined) {
      if (videoCallbacks) video.cancelVideoFrameCallback(frame)
      else cancelAnimationFrame(frame)
    }
    release(stream)
    if (stream && video.srcObject === stream) {
      video.pause()
      video.srcObject = null
      ctx.clearRect(0, 0, WIDTH, HEIGHT)
    }
    model?.close()
  }

  function fail(message) {
    if (stopped) return
    stop()
    onError(message)
  }

  function checkVisibility() {
    if (document.hidden) fail('Camera stopped while the tab was hidden. Start again when ready.')
  }

  function scheduleFrame() {
    frame = videoCallbacks ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
  }

  function watchCamera() {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => {
      if (stopped) return
      // Drop an unfinished rep even when the media clock itself is frozen.
      const { joints, ...metrics } = update(undefined, 0, 0, lastVideoTime * 1000 + CAMERA_STALL_MS)
      ctx.clearRect(0, 0, WIDTH, HEIGHT)
      onFrame({ ...metrics, mode, cue: 'Camera feed paused. Check your camera or stop the set.' })
    }, CAMERA_STALL_MS)
  }

  function tick(now, metadata) {
    if (stopped) return
    const mediaTime = metadata?.mediaTime ?? video?.currentTime
    const decodedFrame = !metadata && mode === 'camera' ? video.getVideoPlaybackQuality?.().totalVideoFrames : 0
    const staleVideo =
      mode === 'camera' && (video.readyState < 2 || mediaTime <= lastVideoTime ||
        (decodedFrame > 0 && decodedFrame === lastDecodedFrame))
    if (now - lastTick < (replay ? 30 : 55) || staleVideo) {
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
      } else if (replay) {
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
      } else {
        lastVideoTime = mediaTime
        lastDecodedFrame = decodedFrame
        const capturedAt = mediaTime * 1000
        const { landmarks } = model.detectForVideo(video, capturedAt)
        result = update(landmarks[0], video.videoWidth, video.videoHeight, capturedAt)
        drawCamera(ctx, video, result)
        watchCamera()
      }
      lastTick = now
      if (result.done || now - lastReport >= 100) {
        lastReport = now
        // The public callback gets metrics only, never image data or raw landmarks.
        const { joints, ...metrics } = result
        onFrame({ ...metrics, mode })
      }
      if (result.done) stop()
      if (!stopped) scheduleFrame()
    } catch {
      fail('Tracking stopped. Please restart the exercise.')
    }
  }

  async function startCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      fail('Camera access requires localhost or HTTPS. You can still use the sample replay.')
      return
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 } },
        audio: false,
      })
      if (stopped) return release(stream)
      stream.getVideoTracks()[0].onended = () =>
        fail('Camera disconnected. Reconnect it and start again.')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
    } catch (error) {
      fail(
        error.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access or use the sample replay.'
          : 'Camera unavailable. Close other camera apps or use the sample replay.',
      )
      return
    }
    if (!stopped) startModel()
  }

  async function startModel() {
    try {
      model = await loadModel()
      if (stopped) return model.close()
      if (mode === 'camera') watchCamera()
      scheduleFrame()
    } catch {
      fail(
        'The local motion model could not start. Try a recent Chrome browser or the sample replay.',
      )
    }
  }

  window.addEventListener('pagehide', stop)
  if (replay) frame = requestAnimationFrame(tick)
  else if (inference) {
    source = document.createElement('canvas')
    source.width = WIDTH
    source.height = HEIGHT
    sourceCtx = source.getContext('2d')
    startModel()
  } else {
    document.addEventListener('visibilitychange', checkVisibility)
    startCamera()
  }
  return { stop }
}
