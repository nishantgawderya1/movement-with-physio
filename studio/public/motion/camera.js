import { createCounter } from './counter.js'
import { drawCamera, WIDTH, HEIGHT } from './render.js'
import { createMarkers, createPosture } from './posture.js'
import { createRecorder } from './recorder.js'

export { exercises } from './counter.js'
const CAMERA_STALL_MS = 1200
const MAX_RECORD_SECONDS = 60

export async function loadModel() {
  const directory = typeof __MOTION_RUNTIME_DIR__ === 'string' ? __MOTION_RUNTIME_DIR__ : './vendor'
  const vendor = new URL(directory, import.meta.url).href
  const { FilesetResolver, PoseLandmarker } = await import(vendor + '/vision_bundle.mjs')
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

// The handle is available while permission and model loading are pending.
export function startMotion({ video, canvas, exercise, mode, target, shoulderHeightCue, onFrame, onError,
  record = false, onClip, onRecording }) {
  if (mode !== 'camera') throw new RangeError('Choose live camera tracking.')
  const update = createCounter(exercise, target, { shoulderHeightCue })
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  const posture = record ? createPosture(exercise) : null
  const markers = record ? createMarkers() : null
  let recorder, recordedFrom, startedAt, limitTimer, latest
  // The video keeps running through a camera stall, so its length uses the clock.
  const elapsed = () => Math.min(MAX_RECORD_SECONDS, (performance.now() - startedAt) / 1000)
  const videoCallbacks = typeof video.requestVideoFrameCallback === 'function'
  let stopped = false
  let stream, model, frame, stallTimer
  let lastVideoTime = -1
  let lastDecodedFrame = 0
  let lastTick = -Infinity
  let lastReport = -Infinity

  function stop() {
    if (stopped) return
    stopped = true
    // Finishing starts before the tracks stop, so the clip keeps its last frames.
    recorder?.finish().then((clip) => onClip?.(clip && { ...clip, ...markers.value() }))
    recorder = null
    window.removeEventListener('pagehide', stop)
    document.removeEventListener('visibilitychange', checkVisibility)
    window.removeEventListener('revive:background', background)
    clearTimeout(stallTimer)
    clearTimeout(limitTimer)
    if (frame !== undefined) {
      if (videoCallbacks) video.cancelVideoFrameCallback(frame)
      else cancelAnimationFrame(frame)
    }
    stream?.getTracks().forEach((track) => track.stop())
    if (stream && video.srcObject === stream) {
      video.pause()
      video.srcObject = null
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
    model?.close()
  }

  function fail(message) {
    if (stopped) return
    const discarded = Boolean(recorder)
    recorder?.discard()
    recorder = null
    stop()
    onError(discarded ? message + ' The recording was discarded.' : message)
  }

  function checkVisibility() {
    if (document.hidden) fail('Camera stopped while the tab was hidden. Start again when ready.')
  }

  // The Android shell announces backgrounding before the page is hidden.
  function background(event) {
    if (!recorder) return
    event.preventDefault()
    fail('Camera stopped while the app was in the background.')
  }

  function timeUp() {
    if (stopped) return
    onFrame({ ...latest, mode, seconds: MAX_RECORD_SECONDS, timeUp: true, done: true })
    stop()
  }

  function scheduleFrame() {
    frame = videoCallbacks ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick)
  }

  function watchCamera() {
    clearTimeout(stallTimer)
    stallTimer = setTimeout(() => {
      if (stopped) return
      const { joints, hand, ...metrics } = update(undefined, 0, 0, lastVideoTime * 1000 + CAMERA_STALL_MS)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const timing = recorder && { seconds: elapsed(), warnings: latest?.warnings }
      onFrame({ ...metrics, ...timing, mode, stalled: true, cue: 'Camera feed paused. Check your camera or stop the set.' })
    }, CAMERA_STALL_MS)
  }

  function tick(now, metadata) {
    if (stopped) return
    const mediaTime = metadata?.mediaTime ?? video.currentTime
    const decodedFrame = !metadata && video.getVideoPlaybackQuality?.().totalVideoFrames
    if (now - lastTick < 55 || video.readyState < 2 || mediaTime <= lastVideoTime ||
        (decodedFrame > 0 && decodedFrame === lastDecodedFrame)) {
      scheduleFrame()
      return
    }
    try {
      lastTick = now
      lastVideoTime = mediaTime
      lastDecodedFrame = decodedFrame
      const capturedAt = mediaTime * 1000
      const { landmarks } = model.detectForVideo(video, capturedAt)
      let result = update(landmarks[0], video.videoWidth, video.videoHeight, capturedAt)
      // Recording starts with tracking, so warning times match the clip.
      if (record && recordedFrom === undefined) {
        recordedFrom = capturedAt
        recorder = createRecorder(stream, { onError: () => fail('Recording failed.') })
        try {
          recorder?.start()
          if (recorder) {
            startedAt = performance.now()
            limitTimer = setTimeout(timeUp, MAX_RECORD_SECONDS * 1000)
          }
        } catch {
          recorder = null
        }
        onRecording?.(Boolean(recorder))
      }
      if (recorder) {
        const seconds = (capturedAt - recordedFrom) / 1000
        const { active, started } = posture(
          landmarks[0], video.videoWidth, video.videoHeight, capturedAt, result.phase === 'ready')
        for (const code of started) markers.add(code, seconds)
        result = { ...result, warnings: active, seconds }
      }
      drawCamera(ctx, video, result)
      const { joints: _, hand: __, ...summary } = result
      latest = summary
      watchCamera()
      if (result.done || now - lastReport >= 100) {
        lastReport = now
        const { joints, hand, ...metrics } = result
        onFrame({ ...metrics, mode })
      }
      if (result.done) stop()
      if (!stopped) scheduleFrame()
    } catch {
      fail('Tracking stopped. Please restart the exercise.')
    }
  }

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      fail('Camera access requires a secure connection. Open the workspace over HTTPS or log by hand.')
      return
    }
    try {
      const portrait = window.matchMedia('(orientation: portrait)').matches
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' },
          width: { ideal: portrait ? 540 : 960 },
          height: { ideal: portrait ? 960 : 540 },
          aspectRatio: { ideal: portrait ? 9 / 16 : 16 / 9 },
        },
        audio: false,
      })
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const track = stream.getVideoTracks()[0]
      video.dataset.mirrored = String(track.getSettings().facingMode !== 'environment')
      track.onended = () => fail('Camera disconnected. Reconnect it and start again.')
      video.muted = true
      video.playsInline = true
      video.srcObject = stream
      await video.play()
    } catch (error) {
      fail(error.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access in your device settings or log by hand.'
        : 'Camera unavailable. Close other camera apps and try again, or log by hand.')
      return
    }
    if (stopped) return
    try {
      model = await loadModel()
      if (stopped) return model.close()
      watchCamera()
      scheduleFrame()
    } catch {
      fail('The motion tracker could not start. Update your browser or Android System WebView and try again, or log by hand.')
    }
  }
  window.addEventListener('pagehide', stop)
  document.addEventListener('visibilitychange', checkVisibility)
  window.addEventListener('revive:background', background)
  start()
  return { stop }
}
