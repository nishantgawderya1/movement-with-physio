import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMarkers, createPosture } from '../public/motion/posture.js'

const W = 960, H = 540
const rad = (deg) => (deg * Math.PI) / 180
const point = (x, y, visibility = 0.95) => ({ x: x / W, y: y / H, visibility })
// A trunk leaning `lean` degrees with shoulders tilted `tilt` degrees.
function body({ lean = 0, tilt = 0, visibility } = {}) {
  const hip = [480, 400]
  const shoulder = [hip[0] + Math.sin(rad(lean)) * 200, hip[1] - Math.cos(rad(lean)) * 200]
  const dy = Math.tan(rad(tilt)) * 100
  const points = []
  points[11] = point(shoulder[0] - 50, shoulder[1] - dy / 2, visibility)
  points[12] = point(shoulder[0] + 50, shoulder[1] + dy / 2, visibility)
  points[23] = point(hip[0] - 50, hip[1], visibility)
  points[24] = point(hip[0] + 50, hip[1], visibility)
  return points
}
// Feeds one pose at 20 frames a second and collects newly started warnings.
function driver(id) {
  const update = createPosture(id)
  let now = 0
  return (pose, seconds) => {
    const started = []
    let last
    for (const end = now + seconds * 1000; now < end; now += 50) {
      last = update(pose, W, H, now)
      started.push(...last.started)
    }
    return { started, active: last.active }
  }
}

test('a sustained sideways lean warns once and clears 2 degrees inside the limit', () => {
  const run = driver('raise')
  run(body(), 0.7)
  assert.deepEqual(run(body({ lean: 13 }), 0.3).started, [])
  run(body(), 0.2)
  assert.deepEqual(run(body({ lean: 13 }), 0.7).started, ['side'])
  assert.deepEqual(run(body({ lean: 11 }), 0.5), { started: [], active: ['side'] })
  assert.deepEqual(run(body({ lean: 9 }), 0.2).active, [])
})

test('shoulder tilt is measured as a change from the starting position', () => {
  const moved = driver('raise')
  moved(body(), 0.7)
  assert.deepEqual(moved(body({ tilt: 11 }), 0.7).started, ['tilt'])
  const natural = driver('raise')
  assert.deepEqual(natural(body({ tilt: 11 }), 2).started, [])
})

test('side view warns on forward or back lean, mirrored or not', () => {
  for (const lean of [13, -13]) {
    const run = driver('curl')
    run(body(), 0.7)
    assert.deepEqual(run(body({ lean }), 0.7).started, ['fore'])
  }
})

test('lost joints reset the hold, and lying exercises never warn', () => {
  const run = driver('raise')
  run(body(), 0.7)
  run(body({ lean: 13 }), 0.3)
  assert.deepEqual(run(body({ lean: 13, visibility: 0.2 }), 0.2), { started: [], active: [] })
  assert.deepEqual(run(body({ lean: 13 }), 0.3).started, [])
  const lying = driver('two-legged-bridge')
  lying(body(), 0.7)
  assert.deepEqual(lying(body({ lean: 40, tilt: 30 }), 2), { started: [], active: [] })
})

test('markers keep the first 12 and count them all', () => {
  const markers = createMarkers()
  for (let i = 0; i < 14; i++) markers.add('side', i + 0.25)
  markers.add('tilt', 99)
  const { flags, flagTotals } = markers.value()
  assert.equal(flags.split(',').length, 12)
  assert.equal(flags.split(',')[0], '0.3:side')
  assert.equal(flagTotals, 'side:14,tilt:1')
})

test('the baseline waits for a still starting position', () => {
  const update = createPosture('curl')
  let now = 0
  const run = (lean, seconds, resting) => {
    const started = []
    for (const end = now + seconds * 1000; now < end; now += 50)
      started.push(...update(body({ lean: typeof lean === 'function' ? lean(now) : lean }), W, H, now, resting).started)
    return started
  }
  run(30, 1, false) // still getting into position
  run((t) => (t % 200 < 100 ? 0 : 12), 1, true) // at rest angle but not still
  run(0, 0.7, true)
  assert.deepEqual(run(0, 1, false), [])
  assert.deepEqual(run(13, 0.7, false), ['fore'])
})
