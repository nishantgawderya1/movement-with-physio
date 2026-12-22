export const dayMs = 86400000
export const dayStart = (t = Date.now()) => Math.floor((t + 19800000) / dayMs) * dayMs - 19800000

// The daily target is known for current prescriptions from their assignment date.
// Older releases did not retain a stop date when an exercise was retired.
export function recoverySummary(data, patient, days = 7, movement = '', now = Date.now()) {
  const end = dayStart(now)
  const start = end - (days - 1) * dayMs
  const matches = item => item.patient === patient && (!movement || item.exercise === movement)
  const plans = data.plans.filter(plan => matches(plan) && plan.active && Number.isFinite(plan.created))
  const logs = data.results.filter(row => matches(row) && row.at >= start && row.at <= now &&
    (row.source === 'camera' || row.source === 'manual')).sort((a,b) => a.at - b.at || a.id - b.id)
  const daily = Array.from({length:days}, (_, index) => ({at:start + dayMs * index, reps:0, sessions:0}))
  const repsByPlanDay = new Map()
  for (const log of logs) {
    const date = dayStart(log.at)
    const day = daily[(date - start) / dayMs]
    day.reps += log.reps
    day.sessions++
    const key = log.plan + '/' + date
    repsByPlanDay.set(key, (repsByPlanDay.get(key) || 0) + log.reps)
  }
  let due = 0, achieved = 0
  for (const day of daily) {
    for (const plan of plans) {
      if (day.at < dayStart(plan.created)) continue
      due++
      if ((repsByPlanDay.get(plan.id + '/' + day.at) || 0) >= plan.reps) achieved++
    }
  }
  const visits = data.bookings.filter(b => b.patient === patient && b.status === 'completed')
  return {daily, due, achieved, logs, visits:visits.length,
    consultations:visits.filter(b => b.initialConsultation).length,
    pain:logs.filter(r => Number.isFinite(r.pain)), range:logs.filter(r => r.source === 'camera' && Number.isFinite(r.range))}
}
