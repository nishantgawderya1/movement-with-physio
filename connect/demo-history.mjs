// The rehearsal's fictional care team practises in Delhi. Use its calendar
// day for the history so the phone and laptop show the same starting week.
const dayMs = 86_400_000
const istMs = 330 * 60_000

export function sampleSessions(now = Date.now()) {
  const midnight = Math.floor((now + istMs) / dayMs) * dayMs - istMs
  const samples = [
    [1, 'shoulder-pendulum', 2],
    [1, 'finger-ladder-climb-for-the-shoulder', 4],
    [2, 'shoulder-pendulum', 2],
    [4, 'finger-ladder-climb-for-the-shoulder', 3],
    [4, 'shoulder-pendulum', 2],
    [6, 'shoulder-pendulum', 2],
  ]
  return samples.map(([daysAgo, exercise, reps], index) => ({
    exercise, reps, sample: true,
    at: midnight - daysAgo * dayMs + (18 * 60 - index * 3) * 60_000,
  }))
}
