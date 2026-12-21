import React from 'react'
import { movementById } from '../catalogue.mjs'

const dayMs = 86_400_000
const istOffset = 330 * 60_000
const dayOf = time => Math.floor((time + istOffset) / dayMs)
const locale = { timeZone: 'Asia/Kolkata' }
const shortDay = new Intl.DateTimeFormat('en-IN', { ...locale, weekday: 'short' })
const dateLabel = new Intl.DateTimeFormat('en-IN', { ...locale, day: 'numeric', month: 'short' })
const nameOf = id => movementById(id)?.name || id.replaceAll('-', ' ')

const styles = `
.team-progress {display:grid;gap:16px;color:inherit}
.team-progress p {margin:0;color:#475a53}
.team-progress .intro {margin:0}
.team-progress h2 {margin-bottom:8px}
.team-progress .metrics {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(125px,100%),1fr));margin:0;gap:1px;background:#d9dfd8;border:1px solid #d9dfd8;border-radius:12px;overflow:hidden}
.team-progress .metrics div {display:flex;flex-direction:column-reverse;padding:14px;background:#fffefa;gap:2px}
.team-progress .metrics dd {font:500 29px/1.1 Lora,Georgia,serif;margin:0;color:#245348}
.team-progress .metrics dt {color:#41584f;font-size:.93rem}
.team-progress .cols {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:16px}
.team-progress .chart {display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px;padding:0;margin:20px 0 0;list-style:none}
.team-progress .chart li {text-align:center;min-width:0;font-size:.82rem;color:#42574f}
.team-progress .chart strong {display:block;color:#193e34}
.team-progress .bar-track {height:75px;display:flex;align-items:flex-end;justify-content:center;border-bottom:1px solid #b9c9c0;margin:6px 0}
.team-progress .bar-fill {display:block;width:65%;max-width:32px;background:#579287;border-radius:4px 4px 0 0}
.team-progress .rows {list-style:none;padding:0;margin:12px 0 0}
.team-progress .rows li {display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:10px 0;border-top:1px solid #e2e6dd}
.team-progress .rows strong {color:#235446;white-space:nowrap}
.team-progress .rows small {margin-top:2px}
.team-progress .date-range {font-size:.87rem}
.team-progress .timeline {max-height:300px;overflow:auto}
`

export function ProgressDemo({ state, role, completedVisits = 2 }) {
  const therapist = role === 'therapist'
  const today = dayOf(Date.now())
  const sessions = [...state.sessions].sort((left, right) => right.at - left.at)
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = today - 6 + i
    return { date: new Date(day * dayMs), reps: 0 }
  })
  const repsToday = {}
  for (const { at, reps, exercise } of sessions) {
    const day = dayOf(at)
    if (day >= today - 6 && day <= today) week[day - (today - 6)].reps += reps
    if (day === today) repsToday[exercise] = (repsToday[exercise] || 0) + reps
  }
  const daysPractised = week.filter(day => day.reps > 0).length
  const weekReps = week.reduce((total, day) => total + day.reps, 0)
  const maxReps = Math.max(1, ...week.map(day => day.reps))
  const targets = Object.entries(state.plan)
  return <section className="team-progress">
    <style>{styles}</style>
    <header className="intro">
      <small>Asha Rao · Fictional patient</small>
      <h2>{therapist ? 'Asha’s practice progress' : 'Your practice progress'}</h2>
      <p>{therapist ? 'Asha’s shoulder exercise plan and the sessions she has logged.' : 'See when you practised and what you recorded for Mira.'}</p>
    </header>
    <dl className="metrics">
      <div><dt>Days practised in 7 days</dt><dd>{daysPractised} / 7</dd></div>
      <div><dt>Reps in the last 7 days</dt><dd>{weekReps}</dd></div>
      <div><dt>Completed visits</dt><dd>{completedVisits}</dd></div>
    </dl>
    <div className="cols">
      <section className="sheet">
        <h2>Daily repetitions</h2>
        <p className="date-range">{dateLabel.format(week[0].date)} – {dateLabel.format(week[6].date)} · India time</p>
        <ol className="chart">{week.map(day =>
          <li key={day.date.toISOString()} aria-label={dateLabel.format(day.date) + ', ' + day.reps + ' reps'}>
            <strong>{day.reps}</strong>
            <span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{height: (100 * day.reps / maxReps) + '%'}}/></span>
            <span>{shortDay.format(day.date)}</span>
          </li>)}</ol>
      </section>
      <section className="sheet">
        <h2>Today’s exercise targets</h2>
        <p className="date-range">Reps logged today against the current plan</p>
        <ul className="rows">{targets.map(([id, target]) =>
          <li key={id}><span>{nameOf(id)}</span><strong>{repsToday[id] || 0} / {target}</strong></li>)}</ul>
      </section>
    </div>
    <section className="sheet">
      <h2>Session history</h2>
      <ul className="rows timeline">{sessions.map((entry, index) =>
        <li key={entry.at + '-' + index}>
          <span>{nameOf(entry.exercise)}<small>{dateLabel.format(entry.at)} · {entry.sample ? 'Sample session' : 'Logged in this rehearsal'}</small></span>
          <strong>{entry.reps} reps</strong>
        </li>)}</ul>
    </section>
  </section>
}
