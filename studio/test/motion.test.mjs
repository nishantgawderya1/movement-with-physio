import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createCounter, exercises, measure } from '../public/motion/counter.js'
import { samplePose, WIDTH, HEIGHT, CYCLE_MS } from '../public/motion/replay.js'

const sample = (ms, id = 'curl') => samplePose(id, ms).points
function attempt(counter, start = 0, duration = CYCLE_MS) {
  let result
  for (let elapsed = 0; elapsed < duration; elapsed += 40) {
    result = counter(sample((elapsed * CYCLE_MS) / duration), WIDTH, HEIGHT, start + elapsed)
  }
  return result
}

for (const exercise of exercises) {
  test(exercise.name + ' counts full cycles under variable frame timing, then stops', () => {
    const count = createCounter(exercise.id, 3)
    let result,
      t = 0
    const expected = { curl: 110, knee: 70, raise: 74 }
    for (let rep = 1; rep <= 3; rep++) {
      while (t < CYCLE_MS * rep) {
        result = count(sample(t, exercise.id), WIDTH, HEIGHT, t)
        t += t % 3 === 0 ? 86 : 53
      }
      assert.equal(result.reps, rep)
      assert.equal(result.done, rep === 3)
      assert.ok(result.tempo >= 3 && result.tempo < 4)
      assert.ok(Math.abs(result.range - expected[exercise.id]) <= 2)
    }
    assert.deepEqual(attempt(count, t), result)
  })
}

test('angles account for video aspect ratio and do not change under mirroring', () => {
  const shape = sample(1000)
  const read = (points, width, height) => measure(points, [11, 13, 15], 'right', width, height).angle
  assert.equal(Math.round(read(shape, WIDTH, HEIGHT)), 110)
  assert.equal(
    Math.round(
      read(
        shape.map((p) => ({ ...p, x: 1 - p.x })),
        WIDTH,
        HEIGHT,
      ),
    ),
    110,
  )
  assert.equal(
    Math.round(
      read(
        shape.map((p) => ({ ...p, x: p.y, y: p.x })),
        HEIGHT,
        WIDTH,
      ),
    ),
    110,
  )
})

test('uncertain, missing, cropped and foreshortened landmarks suspend tracking', () => {
  const count = createCounter('curl', 1)
  const pose = sample(0)
  let time = 0
  for (const wrist of [null, { ...pose[16], visibility: 0.5 }, { ...pose[16], x: 1.01 }, pose[14]]) {
    pose[16] = wrist
    const result = count(pose, WIDTH, HEIGHT, (time += 100))
    assert.equal(result.phase, 'searching')
    assert.equal(result.angle, null)
    assert.equal(result.reps, 0)
    assert.deepEqual(result.joints, [])
  }
})

test('a limb cannot complete a rep started by the opposite limb', () => {
  const count = createCounter('curl', 1)
  let result
  for (let t = 0; t < CYCLE_MS; t += 40) {
    const points = sample(t)
    if (t > 2100) {
      for (const index of [12, 14, 16]) {
        points[index - 1] = points[index]
        points[index] = null
      }
    }
    result = count(points, WIDTH, HEIGHT, t)
    if (t === 2200) assert.equal(result.phase, 'searching')
  }
  assert.equal(result.reps, 0)
  assert.equal(attempt(count, CYCLE_MS).reps, 1)
})

test('the active limb wins even with a more visible idle limb in frame', () => {
  const count = createCounter('curl', 1)
  const idle = sample(0)
  let result
  for (let t = 0; t < CYCLE_MS; t += 40) {
    const both = sample(t).map((p) => ({ ...p, visibility: 0.81 }))
    for (const i of [12, 14, 16]) both[i - 1] = idle[i]
    result = count(both, WIDTH, HEIGHT, t)
  }
  assert.equal(result.side, 'right')
  assert.equal(result.reps, 1)
})

test('a tracking gap discards a partial rep but keeps earlier repetitions', () => {
  const count = createCounter('curl', 3)
  assert.equal(attempt(count).reps, 1)
  let result
  for (let t = CYCLE_MS; t < 2 * CYCLE_MS; t += 40) {
    const points = t >= 6000 && t < 6700 ? [] : sample(t)
    result = count(points, WIDTH, HEIGHT, t)
  }
  assert.equal(result.reps, 1)
  assert.equal(attempt(count, 2 * CYCLE_MS).reps, 2)
})

test('a partial motion, sudden jump or starting at the peak never counts', () => {
  for (const getFrame of [
    (t) => sample(t < 1000 || t > 3000 ? 0 : 900),
    (t) => sample(t === 2000 ? 2000 : 0),
    (t) => sample(t < 2000 ? 2000 : t),
    () => undefined,
  ]) {
    const count = createCounter('curl', 1)
    for (let t = 0; t < CYCLE_MS; t += 40) {
      assert.equal(count(getFrame(t), WIDTH, HEIGHT, t).reps, 0)
    }
  }
})

test('feedback describes individual rep speed, saved tempo averages the set', () => {
  const count = createCounter('curl', 3)
  const fast = attempt(count, 0, 2000)
  const slow = attempt(count, 2000, 8000)
  assert.match(fast.cue, /Quick/)
  assert.match(slow.cue, /Slow/)
  assert.equal(slow.reps, 2)
  assert.ok(slow.tempo > 3.5 && slow.tempo < 4.5)
})

test('invalid movement and target are rejected before any camera request', () => {
  assert.throws(() => createCounter('missing', 1), RangeError)
  for (const target of [0, NaN, '3', -1, 1.5]) {
    assert.throws(() => createCounter('curl', target), RangeError)
  }
})

test('local runtime, metrics-disabled module and FP16 model match pinned artifacts', async () => {
  const pins = {
    'vision_bundle.mjs': '84094e6a4e4a9371eb9a50155c6e4c3ec7669e0681931a3347b0fd36d64846a8',
    'vision_wasm_internal.js': '6923fb81cd329cc178bf6431810b075a5318ed82d4727ed0c14b99b4657159bb',
    'vision_wasm_internal.wasm': 'f576c8eb51efd419e700b13c5802cfb9df1d150e1ada442a73eb1194bb2683e3',
    'pose_landmarker_lite.task': '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
  }
  for (const [asset, digest] of Object.entries(pins)) {
    const bytes = await readFile(new URL('../public/motion/vendor/' + asset, import.meta.url))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), digest, asset)
  }
})
