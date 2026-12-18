/**
 * Image-plane angles, not clinical joint measurements. The thresholds are
 * recognition gates for the demo, not prescribed ranges of motion.
 * Each triplet is [proximal point, joint, distal point] on MediaPipe's left.
 * The corresponding right landmarks follow immediately after the left ones.
 */
export const exercises = [
  {
    id: 'curl',
    name: 'Elbow curl',
    setup: 'Turn sideways. Keep your shoulder, elbow and wrist in view.',
    joints: [11, 13, 15],
    home: 145,
    peak: 78,
    start: 'Start with your arm by your side.',
    move: 'Bend your elbow at your prescribed pace.',
    back: 'Lower your forearm to the start.',
  },
  {
    id: 'raise',
    name: 'Shoulder raise',
    setup: 'Face the camera. Keep your hips, shoulders and elbows in view.',
    joints: [23, 11, 13],
    home: 28,
    peak: 72,
    start: 'Start with your arm by your side.',
    move: 'Raise your arm out to the side within your prescribed range.',
    back: 'Lower your arm to your side.',
  },
  {
    id: 'knee',
    name: 'Seated knee extension',
    setup: 'Sit sideways to the camera. Keep your hip, knee and ankle in view.',
    joints: [23, 25, 27],
    home: 110,
    peak: 150,
    start: 'Start seated with your knee bent.',
    move: 'Extend your knee within your prescribed range.',
    back: 'Lower your foot to the start.',
  },
]

const MIN_CONFIDENCE = 0.65
const MAX_GAP_MS = 450
const MIN_HOLD_MS = 100

/** Use source pixels. Normalized x and y have different scales on non-square cameras. */
export function measure(points, indices, side, width, height) {
  const joints = indices.map((i) => points?.[i + (side === 'right' ? 1 : 0)])
  const valid = (p) =>
    p && p.visibility >= MIN_CONFIDENCE && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
  if (!joints.every(valid)) return null
  const [a, b, c] = joints
  const vector = (p) => [(p.x - b.x) * width, (p.y - b.y) * height]
  const [x, y] = vector(a)
  const [u, v] = vector(c)
  const minLength = Math.min(width, height) * 0.055
  if (Math.min(Math.hypot(x, y), Math.hypot(u, v)) < minLength) return null
  const angle = (Math.atan2(Math.abs(x * v - y * u), x * u + y * v) * 180) / Math.PI
  return { angle, side, joints, confidence: Math.min(...joints.map((p) => p.visibility)) }
}

class Limb {
  constructor(side) {
    this.side = side
    this.reset()
  }

  reset() {
    this.phase = 'setup'
    this.lastSeen = null
    this.hold = null
    this.angle = null
    this.range = 0
  }

  // Require multiple frames in each gate. A single jump must not switch phases.
  held(inGate, now) {
    if (!inGate) this.hold = null
    if (inGate) this.hold ??= now
    if (this.hold === null || now - this.hold < MIN_HOLD_MS) return false
    this.hold = null
    return true
  }

  update(sample, now, exercise) {
    if (this.lastSeen !== null && now - this.lastSeen > MAX_GAP_MS) this.reset()
    if (!sample) {
      this.hold = null
      return
    }

    const alpha = 1 - Math.exp(-(now - this.lastSeen) / 85)
    this.angle = this.angle === null ? sample.angle : this.angle + alpha * (sample.angle - this.angle)
    this.lastSeen = now
    // A curl decreases its angle. Both other movements increase theirs.
    const progress = (this.angle - exercise.home) / (exercise.peak - exercise.home)
    if (this.phase === 'setup') {
      if (!this.held(progress <= 0, now)) return
      this.phase = 'ready'
      this.homeAngle = this.angle
      this.startedAt = now
    }
    if (this.phase === 'ready') {
      if (progress <= 0) {
        this.homeAngle =
          exercise.peak > exercise.home
            ? Math.min(this.homeAngle, this.angle)
            : Math.max(this.homeAngle, this.angle)
        // Exclude the rest before a movement, while including travel from
        // the baseline to the first gate. Ignore a few degrees of jitter.
        if (Math.abs(this.homeAngle - this.angle) < 4) this.startedAt = now
        return
      }
      this.phase = 'move'
      this.range = 0
    }
    this.range = Math.max(this.range, Math.abs(this.angle - this.homeAngle))
    if (this.phase === 'move') {
      if (progress <= 0) {
        this.reset() // Partial excursion. Start the next attempt from rest.
      } else if (this.held(progress >= 1, now)) {
        this.phase = 'return'
      }
      return
    }
    if (!this.held(progress <= 0, now)) return

    const seconds = (now - this.startedAt) / 1000
    const range = Math.round(this.range)
    this.reset()
    if (seconds >= 0.8 && seconds <= 20) return { tempo: Math.round(seconds * 10) / 10, range }
  }
}

/**
 * Observe both limbs until one starts moving. Lock that side through the set
 * so an idle, more visible limb cannot finish a rep for the active limb.
 */
export function createCounter(exerciseId, target) {
  const exercise = exercises.find((item) => item.id === exerciseId)
  if (!exercise) throw new RangeError('Unsupported exercise')
  if (!Number.isSafeInteger(target) || target < 1) throw new RangeError('Invalid repetition target')

  const limbs = [new Limb('left'), new Limb('right')]
  let locked = null
  let reps = 0
  let totalRange = 0
  let totalSeconds = 0
  let latest = null
  let feedbackUntil = 0
  let last = null

  return function update(points, width, height, now) {
    if (last?.done) return last
    const candidates = locked ? [locked] : limbs
    const visible = []
    for (const limb of candidates) {
      const sample = measure(points, exercise.joints, limb.side, width, height)
      const rep = limb.update(sample, now, exercise)
      if (sample) visible.push({ limb, sample, rep })
    }
    const moving = ({ limb }) => limb.phase === 'move' || limb.phase === 'return'
    visible.sort(
      (a, b) => Number(moving(b)) - Number(moving(a)) || b.sample.confidence - a.sample.confidence,
    )
    const best = visible[0]
    if (!locked && best && moving(best)) locked = best.limb
    if (locked?.phase === 'setup' && !best?.rep && !reps) locked = null

    if (best?.rep) {
      reps++
      latest = best.rep
      totalRange += latest.range
      totalSeconds += latest.tempo
      feedbackUntil = now + 1300
    }
    const done = reps >= target
    const { limb, sample } = best || {}
    const pace = latest && (latest.tempo < 2 ? 'Quick' : latest.tempo > 5 ? 'Slow' : 'Steady')
    const cues = {
      setup: exercise.start,
      ready: exercise.move,
      move: exercise.move,
      return: exercise.back,
    }
    let cue = exercise.setup
    if (!sample && locked) cue = 'Tracking paused. Bring your ' + locked.side + ' side back into view.'
    if (sample) {
      cue = cues[limb.phase]
      if (now < feedbackUntil) cue = pace + ' pace · ' + latest.tempo.toFixed(1) + ' s per rep'
      if (done) cue = 'Set complete · ' + latest.tempo.toFixed(1) + ' s on the last rep'
    }
    last = {
      reps,
      done,
      cue,
      phase: done ? 'complete' : (limb?.phase ?? 'searching'),
      side: limb?.side ?? locked?.side ?? null,
      angle: sample ? Math.round(limb.angle ?? sample.angle) : null,
      range: reps ? Math.round(totalRange / reps) : sample ? Math.round(limb.range) : null,
      tempo: reps ? Math.round((totalSeconds * 10) / reps) / 10 : null,
      joints: sample?.joints ?? [],
    }
    return last
  }
}
