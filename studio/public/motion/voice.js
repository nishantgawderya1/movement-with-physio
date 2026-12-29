import { cues, asset } from './voice-cues.js'
import { createCueGate, prompts } from './prompts.js'

// Opt-in Web Audio works in the Android WebView without a speech provider.
// Only fixed, locally synthesized instructions are included in the audio file.
export function openCoachVoice(onError) {
  let context, buffer, source, lastCue, closed = false
  const gate = createCueGate()
  const controller = new AbortController()
  function stopSource() {
    if (source) {
      source.stop()
      source.disconnect()
      source = null
    }
  }
  function speak(cue) {
    if (closed || !buffer || !cues[cue]) return
    stopSource()
    source = context.createBufferSource()
    source.buffer = buffer
    source.connect(context.destination)
    const [start, duration] = cues[cue]
    // The encoder can add a short delay. Each phrase has 250 ms of padding.
    source.start(0, start, duration + 0.14)
  }
  function close() {
    if (closed) return
    closed = true
    controller.abort()
    stopSource()
    context?.close().catch(() => {})
  }
  async function prepare() {
    const Audio = window.AudioContext || window.webkitAudioContext
    context = new Audio()
    await context.resume()
    if (closed) return
    const response = await fetch('/motion/' + asset, { signal: controller.signal })
    if (!response.ok) throw new Error('Audio unavailable')
    buffer = await context.decodeAudioData(await response.arrayBuffer())
    speak(prompts.ready)
  }
  prepare().catch(() => {
    if (closed) return
    close()
    onError()
  })
  return {
    update(cue, now) {
      if (cue !== lastCue && (cue === prompts.finding || cue === prompts.paused || lastCue === prompts.shoulder))
        stopSource()
      lastCue = cue
      if (buffer && gate(cue, now)) speak(cue)
    },
    finish() {
      if (!buffer) return close()
      speak(prompts.complete)
      if (source) source.onended = close
    },
    close,
  }
}
