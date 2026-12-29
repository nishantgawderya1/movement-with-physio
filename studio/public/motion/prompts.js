export const prompts = {
  ready: 'Voice cues on.',
  finding: 'Bring your working side into view.',
  paused: 'Camera paused. Check the screen.',
  complete: 'Set complete.',
  shoulder: 'Lower your hand to shoulder height.',
}

export function framePrompt(exercise, frame) {
  if (frame.done) return prompts.complete
  if (frame.stalled) return prompts.paused
  if (frame.angle == null) return prompts.finding
  if (frame.aboveShoulder) return prompts.shoulder
  if (frame.phase === 'return') return exercise.back
  if (frame.phase === 'setup') return exercise.start
  return exercise.move
}

// Discard transient changes; never queue stale movement instructions. A new
// camera problem or sustained clinician-set cue can interrupt active speech.
export function createCueGate() {
  let candidate, since, previous, spokenAt = -Infinity
  return (cue, now) => {
    if (cue !== candidate) {
      candidate = cue
      since = now
    }
    const urgent = cue === prompts.paused || cue === prompts.shoulder
    const wait = cue === prompts.finding ? 1200 : urgent ? 180 : 350
    if (cue === previous || (cue !== prompts.complete &&
        (now - since < wait || now - spokenAt < (urgent ? 900 : 2400)))) return false
    previous = cue
    spokenAt = now
    return true
  }
}
