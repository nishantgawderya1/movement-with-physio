const date = (value) => new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata',
}).format(value)

// Use the saved interview's intake first. A later intake or another body area's
// intake belongs in the history view, never in a proposed account of this visit.
export function reviewVisit(visit, history) {
  const interview = history.visits?.find(row => row.visit === visit.id)?.interview
  const latest = history.intake
  let intake = interview ? interview.intake : latest
  let notice = ''
  if (!interview && intake) {
    if (visit.careRegion && visit.careRegion !== intake.region) {
      notice = 'The latest intake concerns a different body area. Confirm the concern for this visit.'
      intake = null
    } else if (!Number.isFinite(intake.updated) || !Number.isFinite(visit.start) || intake.updated > visit.start) {
      notice = 'The latest intake cannot be dated to this visit. Confirm the history with the patient.'
      intake = null
    }
  }
  const sections = []
  const prompts = []
  if (intake) {
    const rows = [
      ['Concern', intake.concern],
      ['Area', [intake.region, intake.side].filter(Boolean).join(' · ')],
      ['Pain reported', Number.isInteger(intake.pain) ? `${intake.pain}/10` : ''],
      ['Patient goal', intake.goal],
    ].filter(([, value]) => value)
    const dated = Number.isFinite(intake.updated) ? ' · ' + date(intake.updated) : ''
    if (rows.length) sections.push({ source: 'Patient intake' + dated, rows })
    if (!intake.goal) prompts.push('Ask which daily activity the patient most wants to regain.')
    if (!intake.history) prompts.push('Confirm relevant medical history. The intake history was left blank.')
  }
  if (interview) {
    const rows = (interview.questions || [])
      .filter(q => ['onset', 'course', 'activity', 'situation', 'effect', 'priority'].includes(q.id))
      .filter(q => typeof interview.answers?.[q.id] === 'string' && interview.answers[q.id].trim())
      .map(q => [q.label || q.prompt, interview.answers[q.id]])
    if (rows.length) sections.push({ source: 'Patient interview · this visit', rows })
  }
  if (!sections.length && !notice) notice = 'No patient report is recorded for this visit. Enter the history you confirm today.'
  const summary = sections.map(({ source, rows }) =>
    [source, ...rows.map(([label, value]) => `${label}: ${value}`)].join('\n')).join('\n\n')
  return { summary, prompts, notice }
}

export function appendDraftText(existing, addition) {
  const text = addition.trim()
  if (!text) return null
  const next = existing ? existing + '\n\n' + text : text
  return next.length <= 1200 ? next : null
}
