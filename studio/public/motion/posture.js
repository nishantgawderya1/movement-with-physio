/**
 * Trunk lean and shoulder tilt, from the Physio project's rules. Angles are
 * image-plane estimates compared with the starting position, not diagnoses.
 */
import { visible } from './counter.js'

const front = { side: 12, tilt: 10 }
const profile = { fore: 12 }
const views = {
  raise: front,
  'stick-assisted-sideways-arm-raise': front,
  curl: profile,
  'active-elbow-bend-and-straighten': profile,
  'neutral-grip-elbow-curl': profile,
  knee: profile,
  'standing-hamstring-curl': profile,
}
const HOLD_MS = 500
const MAX_GAP_MS = 450
const CLEAR_BY = 2
const STILL_DEGREES = 3
const degrees = (y, x) => (Math.atan2(y, x) * 180) / Math.PI

export function createPosture(exerciseId) {
  const limits = views[exerciseId]
  const states = Object.keys(limits ?? {}).map((code) => ({ code, limit: limits[code], since: null, on: false }))
  let baseline = null
  let samples = []
  let chosen = null
  let last = null

  function measure(points, width, height) {
    const get = (i) => (visible(points?.[i]) ? [points[i].x * width, points[i].y * height] : null)
    const lean = (shoulder, hip) => degrees(shoulder[0] - hip[0], hip[1] - shoulder[1])
    if (limits === profile) {
      const usable = [0, 1].filter((s) => get(11 + s) && get(23 + s))
      if (!usable.length) return null
      // Stay on one side so switching sides cannot look like a lean.
      chosen ??= usable.sort((a, b) => points[11 + b].visibility - points[11 + a].visibility)[0]
      return usable.includes(chosen) ? { fore: lean(get(11 + chosen), get(23 + chosen)) } : null
    }
    const [ls, rs, lh, rh] = [11, 12, 23, 24].map(get)
    if (!ls || !rs || !lh || !rh) return null
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    return { side: lean(mid(ls, rs), mid(lh, rh)), tilt: degrees(rs[1] - ls[1], Math.abs(rs[0] - ls[0])) }
  }

  function reset() {
    for (const state of states) Object.assign(state, { since: null, on: false })
    if (!baseline) samples = []
  }

  // `resting` says the counter sees the exercise's starting position.
  return function update(points, width, height, now, resting = true) {
    const started = []
    if (!limits) return { active: [], started }
    if (last !== null && now - last > MAX_GAP_MS) reset()
    const angles = measure(points, width, height)
    if (!angles) {
      reset()
      return { active: [], started }
    }
    last = now
    if (!baseline) {
      // Walking into view or sitting down must not become the reference.
      if (!resting) {
        samples = []
        return { active: [], started }
      }
      const moved = samples.some((s) => states.some(({ code }) =>
        Math.abs(s.angles[code] - angles[code]) > STILL_DEGREES))
      if (moved) samples = []
      samples.push({ at: now, angles })
      if (now - samples[0].at >= HOLD_MS) {
        baseline = Object.fromEntries(states.map(({ code }) =>
          [code, samples.reduce((sum, s) => sum + s.angles[code], 0) / samples.length]))
      }
      return { active: [], started }
    }
    for (const state of states) {
      const change = Math.abs(angles[state.code] - baseline[state.code])
      if (state.on) {
        if (change <= state.limit - CLEAR_BY) Object.assign(state, { on: false, since: null })
      } else if (change > state.limit) {
        state.since ??= now
        if (now - state.since >= HOLD_MS) {
          state.on = true
          started.push(state.code)
        }
      } else state.since = null
    }
    return { active: states.filter((s) => s.on).map((s) => s.code), started }
  }
}

// Bounded so a result stays small inside the workspace record.
export function createMarkers() {
  const list = []
  const totals = {}
  return {
    add(code, seconds) {
      totals[code] = (totals[code] ?? 0) + 1
      if (list.length < 12) list.push(Math.round(Math.min(60, Math.max(0, seconds)) * 10) / 10 + ':' + code)
    },
    value: () => ({
      flags: list.join(','),
      flagTotals: Object.entries(totals).map(([code, n]) => code + ':' + n).join(','),
    }),
  }
}
