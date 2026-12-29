import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraExercises, createCounter } from '../public/motion/counter.js'
import { createCueGate, framePrompt, prompts } from '../public/motion/prompts.js'
import { cues } from '../public/motion/voice-cues.js'
import { movementById } from '../../connect/catalogue.mjs'

// Pixel-space observations with an independent expected range. These are
// deterministic signal tests, not patient recordings or accuracy benchmarks.
const cases = [
  ['curl', 'elbow', 165, 56], ['active-elbow-bend-and-straighten', 'elbow', 165, 56],
  ['neutral-grip-elbow-curl', 'elbow', 165, 56], ['raise', 'raise', 14, 87],
  ['stick-assisted-sideways-arm-raise', 'raise', 14, 87], ['knee', 'seated', 92, 165],
  ['standing-hamstring-curl', 'standing', 169, 91], ['lying-heel-slide', 'slide', 171, 92],
  ['straight-leg-raise-on-the-back', 'straight', 177, 143], ['side-lying-hip-abduction', 'straight', 177, 143],
  ['lying-knee-to-chest', 'fold', 132, 64], ['two-legged-bridge', 'bridge', 131, 172],
]
function observation(shape, angle, side, uncertain = false) {
  const width = 960, height = 540
  const rad = degrees => degrees * Math.PI / 180
  const point = ([x, y], direction, length) =>
    [x + length * Math.cos(rad(direction)), y + length * Math.sin(rad(direction))]
  const body = {}
  if (shape === 'elbow') {
    body[11] = [390, 150]; body[13] = [390, 265]
    body[15] = point(body[13], -90 + angle, 115)
  } else if (shape === 'raise') {
    body[23] = [485, 330]; body[11] = [485, 170]
    body[13] = point(body[11], 90 - angle, 110)
  } else if (shape === 'standing' || shape === 'seated') {
    body[11] = [420, 65]; body[23] = [420, 215]
    body[25] = point(body[23], shape === 'standing' ? 90 : 0, 112)
    body[27] = point(body[25], (shape === 'standing' ? -90 : 180) - angle, 113)
  } else if (shape === 'slide') {
    body[11] = [230, 325]; body[23] = [395, 325]
    const tilt = (180 - angle) / 2
    body[25] = point(body[23], -tilt, 125)
    body[27] = point(body[25], tilt, 125)
  } else if (shape === 'bridge') {
    body[11] = [220, 350]; body[25] = [445, 280]; body[27] = [450, 405]
    const offset = 0.5 / Math.tan(rad(angle) / 2)
    body[23] = [332.5 + 70 * offset, 315 + 225 * offset]
  } else {
    body[11] = [230, 320]; body[23] = [395, 320]
    body[25] = point(body[23], angle - 180, 135)
    body[27] = point(body[25], angle - 180 + (shape === 'fold' ? 90 : 0), 120)
  }
  const points = []
  for (const [index, [px, py]] of Object.entries(body))
    points[Number(index) + (side === 'right' ? 1 : 0)] =
      { x: (side === 'left' ? px : width - px) / width, y: py / height, visibility: uncertain ? .78 : .96,
        presence: uncertain ? .42 : .97 }
  return points
}
function cycle(id, shape, home, apex, side, edit = (points) => points) {
  const count = createCounter(id, 2)
  let result
  for (let t = 0; t < 7000; t += t % 3 ? 46 : 61) {
    const travel = Math.min(1, Math.max(0, (1450 - Math.abs((t % 3500) - 1750)) / 1000))
    const angle = home + (apex - home) * (1 - Math.cos(travel * Math.PI)) / 2
    result = count(edit(observation(shape, angle, side), t, angle), 960, 540, t)
  }
  return result
}
for (const [id, shape, home, apex] of cases) {
  test(id + ' counts both sides separately and rejects partial or uncertain observations', () => {
    assert.equal(movementById(id).tracked, true)
    for (const side of ['left', 'right']) {
      const result = cycle(id, shape, home, apex, side)
      assert.equal(result.reps, 2)
      assert.equal(result.done, true)
      assert.equal(result.side, side)
      assert.ok(Math.abs(result.range - Math.abs(apex - home)) <= 2)
      assert.ok(result.tempo > 1 && result.tempo < 4)
      assert.equal(cycle(id, shape, home, home + (apex - home) * .2, side).reps, 0)
      assert.equal(cycle(id, shape, home, apex, side,
        (_, t, a) => observation(shape, a, side, t % 3500 >= 900 && t % 3500 < 2600)).reps, 0)
    }
  })
}
test('incorrect camera orientation, straight-leg compensation and fine movements remain manual', () => {
  assert.equal(cycle('lying-heel-slide', 'standing', 169, 91, 'left').reps, 0)
  assert.equal(cycle('standing-hamstring-curl', 'slide', 169, 91, 'right').reps, 0)
  assert.equal(cycle('straight-leg-raise-on-the-back', 'fold', 177, 140, 'left').reps, 0)
  assert.equal(cycle('lying-knee-to-chest', 'straight', 132, 64, 'left').reps, 0)
  for (const id of ['grip-squeeze', 'standing-shoulder-blade-squeeze', 'single-leg-balance', 'shoulder-pendulum']) {
    assert.equal(movementById(id).tracked, false)
    assert.throws(() => createCounter(id, 1))
  }
  assert.deepEqual(cases.map(c => c[0]).sort(), cameraExercises.map(c => c.id).sort())
})
test('the shoulder-height prompt requires a clinician opt-in and sustained, frontal visible wrist', () => {
  const p = (x, y) => ({ x, y, visibility: .99 })
  const arm = observation('raise', 100, 'left')
  arm[15] = p(.75, .14); arm[12] = p(.33, .31); arm[24] = p(.33, .62)
  const assess = (on, input, end = 900) => {
    const observe = createCounter('raise', 2, { shoulderHeightCue: on })
    let last
    for (let t = 0; t <= end; t += 50) last = observe(typeof input === 'function' ? input(t) : input, 960, 540, t)
    return last.aboveShoulder
  }
  assert.equal(assess(false, arm), false)
  assert.equal(assess(true, arm), true)
  assert.equal(assess(true, arm, 300), false)
  const missing = arm.slice()
  missing[15] = { ...arm[15], visibility: .3 }
  assert.equal(assess(true, t => t === 700 ? missing : arm), false)
  const sideOn = arm.slice(); sideOn[12] = p(.50, .31)
  assert.equal(assess(true, sideOn), false)
  const below = arm.slice(); below[15] = p(.74, .39)
  assert.equal(assess(true, below), false)
})
test('spoken prompts have bundled audio, suppress jitter, and never repeat on a stationary frame', () => {
  for (const text of [...Object.values(prompts), ...cameraExercises.flatMap(p => [p.start, p.move, p.back])])
    assert.ok(cues[text][1] > 0)
  const gate = createCueGate()
  const shoulder = movementById('raise')
  assert.equal(framePrompt(shoulder, { angle:null, aboveShoulder:true }), prompts.finding)
  assert.equal(framePrompt(shoulder, { angle:92, aboveShoulder:true }), prompts.shoulder)
  assert.equal(gate(prompts.finding, 0), false)
  assert.equal(gate(prompts.finding, 450), false)
  assert.equal(gate(shoulder.move, 550), false)
  assert.equal(gate(shoulder.move, 950), true)
  assert.equal(gate(shoulder.move, 6000), false)
  assert.equal(gate(prompts.shoulder, 6100), false)
  assert.equal(gate(prompts.shoulder, 6320), true)
  assert.equal(gate(prompts.complete, 6500), true)
  assert.equal(gate(prompts.complete, 6510), false)
})
