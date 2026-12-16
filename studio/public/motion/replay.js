import { exercises } from './counter.js'

export const WIDTH = 960
export const HEIGHT = 540
export const CYCLE_MS = 4000

// Authored landmarks in canvas pixels. The first point and tracked joint
// stay stable while a fixed-length distal segment follows an eased arc.
const poses = {
  curl: {
    side: 'right',
    base: [391, 183],
    joint: [412, 331],
    length: 125,
    from: 165,
    to: 55,
    direction: 1,
  },
  raise: {
    side: 'left',
    base: [510, 420],
    joint: [523, 185],
    length: 126,
    from: 14,
    to: 88,
    direction: -1,
  },
  knee: {
    side: 'right',
    base: [345, 307],
    joint: [503, 317],
    length: 157,
    from: 96,
    to: 166,
    direction: -1,
  },
}

export const project = ([x, y], direction, distance) => [
  x + Math.cos(direction) * distance,
  y + Math.sin(direction) * distance,
]

export function samplePose(exerciseId, elapsedMs) {
  const { side, base, joint, length, from, to, direction } = poses[exerciseId]
  const [a, b, c] = exercises.find((e) => e.id === exerciseId).joints
  // Short pauses at each end, with smooth acceleration and deceleration.
  const halfCycle = Math.abs((elapsedMs % CYCLE_MS) - CYCLE_MS / 2)
  const fraction = Math.max(0, Math.min(1, (1800 - halfCycle) / 1600))
  const degrees = from + ((to - from) * (1 - Math.cos(Math.PI * fraction))) / 2
  const axis = Math.atan2(base[1] - joint[1], base[0] - joint[0])
  const end = project(joint, axis + (direction * degrees * Math.PI) / 180, length)
  const points = []
  const offset = side === 'right' ? 1 : 0
  for (const [index, [x, y]] of [
    [a, base],
    [b, joint],
    [c, end],
  ]) {
    points[index + offset] = { x: x / WIDTH, y: y / HEIGHT, visibility: 1 }
  }
  return { base, joint, end, points }
}
