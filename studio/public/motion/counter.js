/**
 * Image-plane angles, not clinical joint measurements. The thresholds are
 * recognition gates for a visible movement, not prescribed ranges of motion.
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
    shoulderHeightCue: true,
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

// Separate the three Studio rehearsals from the additional real catalogue IDs.
// The clinic's assignment selects the movement. The camera cannot identify
// equipment, resistance, correct technique or a clinically safe range.
const [curl, raise, knee] = exercises
const supineHip = {
  joints: [11, 23, 25], home: 168, peak: 150, posture: 'lying', guard: 'straightKnee',
  start: 'Settle into your starting position.', back: 'Return to your starting position.',
}
export const cameraExercises = [...exercises,
  { ...curl, id: 'active-elbow-bend-and-straighten' },
  { ...curl, id: 'neutral-grip-elbow-curl' },
  { ...raise, id: 'stick-assisted-sideways-arm-raise' },
  { ...knee, id: 'standing-hamstring-curl', home: 157, peak: 112, posture: 'upright',
    setup: 'Stand side-on. Keep your shoulder, hip, knee and ankle in view.',
    start: 'Settle into your standing position.', move: 'Bend your knee as instructed.', back: 'Return your foot to the start.' },
  { ...knee, id: 'lying-heel-slide', home: 157, peak: 112, posture: 'lying',
    setup: 'Place the camera beside you at mat height. Show your shoulder, hip, knee and ankle.',
    start: 'Settle into your starting position.', move: 'Slide your heel as instructed.', back: 'Return your heel to the start.' },
  { ...supineHip, id: 'straight-leg-raise-on-the-back',
    setup: 'Lie on your back. Place the camera beside the working leg. Show your shoulder, hip, knee and ankle.',
    move: 'Lift your leg as instructed.' },
  { ...supineHip, id: 'side-lying-hip-abduction',
    setup: 'Lie on your side facing the camera. Keep the upper leg, hip and shoulder in view.',
    move: 'Lift your top leg as instructed.' },
  { ...supineHip, id: 'lying-knee-to-chest', home: 116, peak: 77, guard: 'bentKnee',
    setup: 'Lie on your back with the camera beside the working leg. Show your shoulder, hip, knee and ankle.',
    move: 'Bring your knee toward you as instructed.' },
  { ...supineHip, id: 'two-legged-bridge', home: 145, peak: 162, guard: 'bentKnee',
    setup: 'Place the camera at mat height beside you. Keep your shoulder, hip, knee and ankle visible.',
    move: 'Lift your hips as instructed.' },
]
const cameraById = new Map(cameraExercises.map(item => [item.id, item]))
const MIN_CONFIDENCE = 0.65
const MIN_PRESENCE = 0.5
const MAX_GAP_MS = 450
const MIN_HOLD_MS = 100

export const visible = (p) => Boolean(
  p && p.visibility >= MIN_CONFIDENCE && (p.presence == null || p.presence >= MIN_PRESENCE) &&
  p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)

/** Use source pixels. Normalized x and y have different scales on non-square cameras. */
export function measure(points, indices, side, width, height) {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) return null
  const joints = indices.map((i) => points?.[i + (side === 'right' ? 1 : 0)])
  if (!joints.every(visible)) return null
  const [a, b, c] = joints
  const vector = (p) => [(p.x - b.x) * width, (p.y - b.y) * height]
  const [x, y] = vector(a)
  const [u, v] = vector(c)
  const minLength = Math.min(width, height) * 0.055
  if (Math.min(Math.hypot(x, y), Math.hypot(u, v)) < minLength) return null
  const angle = (Math.atan2(Math.abs(x * v - y * u), x * u + y * v) * 180) / Math.PI
  return { angle, side, joints, confidence: Math.min(...joints.map((p) => p.visibility)) }
}

function framed(exercise, points, side, width, height) {
  if (!exercise.posture) return true
  const torso = measure(points, [11, 23, 25], side, width, height)
  if (!torso) return false
  const [shoulder, hip] = torso.joints
  const x = Math.abs((shoulder.x - hip.x) * width)
  const y = (hip.y - shoulder.y) * height
  const positioned = exercise.posture === 'lying' ? x >= Math.abs(y) * 1.15 : y > 0 && y >= x * 1.4
  if (!positioned) return false
  if (!exercise.guard) return true
  const knee = measure(points, [23, 25, 27], side, width, height)
  if (!knee) return false
  return exercise.guard === 'straightKnee' ? knee.angle >= 150 : knee.angle <= 138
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
    // Normalizing by the signed interval handles both flexion and extension.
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
export function createCounter(exerciseId, target, { shoulderHeightCue = false } = {}) {
  const exercise = cameraById.get(exerciseId)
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
  let aboveSince = null
  let aboveSide = null
  let lastCapture = null

  return function update(points, width, height, now) {
    if (last?.done) return last
    const candidates = locked ? [locked] : limbs
    const visible = []
    for (const limb of candidates) {
      const sample = framed(exercise, points, limb.side, width, height)
        ? measure(points, exercise.joints, limb.side, width, height) : null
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
    const wrist = sample && exercise.joints[1] === 11 &&
      measure(points, [11, 13, 15], limb.side, width, height)?.joints[2]
    let aboveShoulder = false
    if (shoulderHeightCue && exercise.shoulderHeightCue && wrist) {
      const [hip, shoulder] = sample.joints
      const across = measure(points, [11, 12, 24], 'left', width, height)
      const torso = (hip.y - shoulder.y) * height
      const shoulders = across && Math.abs(across.joints[0].x - across.joints[1].x) * width
      const frontal = across && shoulders > torso * 0.45 &&
        shoulders > Math.abs(across.joints[0].y - across.joints[1].y) * height * 2
      if (frontal && torso > Math.abs(hip.x - shoulder.x) * width * 1.5 &&
          (shoulder.y - wrist.y) * height > torso * 0.09) {
        if (aboveSide !== limb.side || lastCapture === null || now - lastCapture > MAX_GAP_MS) aboveSince = now
        aboveSince ??= now
        aboveSide = limb.side
        aboveShoulder = now - aboveSince >= 400
      } else aboveSince = null
    } else aboveSince = null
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
      hand: wrist || null,
      aboveShoulder,
    }
    lastCapture = now
    return last
  }
}
