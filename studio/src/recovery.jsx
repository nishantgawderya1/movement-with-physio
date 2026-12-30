import {useState} from 'react'
import {useStudio,when} from './common'
import {recoverySummary} from './recovery.mjs'
import {exercises} from '/motion/index.js'
import {movementById} from '../../connect/catalogue.mjs'
const nameOf = id => (__CONNECTED_RELEASE__ ? movementById(id) : exercises.find(item => item.id === id))?.name || 'Exercise'

const dayLabel = date => when(date,{day:'numeric',month:'short'})

export function Recovery({patient}) {
  const {data} = useStudio()
  const [period,setPeriod] = useState(7)
  const [movement,setMovement] = useState('')
  const options = [...new Set([...data.plans, ...data.results].filter(r=>r.patient===patient).map(r=>r.exercise))]
  const selection = options.includes(movement) ? movement : ''
  const stats = recoverySummary(data,patient,period,selection)
  const max = Math.max(1,...stats.daily.map(d=>d.reps))
  const lastPain = stats.pain.at(-1)
  const firstPain = stats.pain[0]
  return <section className="recovery" aria-label="Patient analytics">
    <div className="recovery-head"><div><h3>Recovery record</h3><p className="rv-measure">{dayLabel(stats.daily[0].at)} – {dayLabel(stats.daily.at(-1).at)} · IST</p></div>
      <div className="range-switch" aria-label="Reporting period">{[7,28].map(n=>
        <button key={n} type="button" aria-pressed={n===period} onClick={()=>setPeriod(n)}>{n} days</button>)}</div></div>
    {options.length > 0 && <label className="movement-filter">Movement<select value={selection} onChange={e=>setMovement(e.target.value)}>
      <option value="">All exercises</option>{options.map(id=><option key={id} value={id}>{nameOf(id)}</option>)}</select></label>}
    <dl className="recovery-totals">
      <div><dt>Daily targets met</dt><dd>{stats.due ? Math.round(100*stats.achieved/stats.due)+'%' : '—'}</dd>
        <small>{stats.due ? stats.achieved+' of '+stats.due+' exercise day'+(stats.due === 1 ? '' : 's') : 'No current plan in this period'}</small></div>
      <div><dt>Practice sessions</dt><dd>{stats.logs.length}</dd><small>Last {period} days</small></div>
      <div><dt>Completed visits</dt><dd>{stats.visits}</dd><small>{stats.consultations} initial consult{stats.consultations === 1 ? '' : 's'} · all time</small></div>
    </dl>
    <figure className="practice-trend"><figcaption><strong>Repetitions logged</strong><span>{stats.daily.reduce((sum,d)=>sum+d.reps,0)} total</span></figcaption>
      <div className="rep-bars" aria-hidden="true">{stats.daily.map(d=><div key={d.at} title={dayLabel(d.at)+' · '+d.reps+' reps'}>
        <i style={{height:d.reps ? Math.max(5,d.reps/max*100)+'%' : '2px'}} data-empty={!d.reps || undefined}/></div>)}</div>
      <div className="trend-axis rv-measure"><small>{dayLabel(stats.daily[0].at)}</small><small>{dayLabel(stats.daily.at(-1).at)}</small></div>
    </figure>
    <dl className="recovery-readings"><div><dt>Reported pain after practice</dt><dd>{lastPain ?
      <><strong>{lastPain.pain}/10</strong> · {dayLabel(lastPain.at)} · {nameOf(lastPain.exercise)}
      {firstPain !== lastPain && <small>First log in period: {firstPain.pain}/10 on {dayLabel(firstPain.at)} · {nameOf(firstPain.exercise)}</small>}</> :
      'No pain rating logged this period.'}</dd></div>
      {selection && <div><dt>Camera-estimated range</dt><dd>{stats.range.length ?
        stats.range.at(-1).range+'° on '+dayLabel(stats.range.at(-1).at) : 'No camera measurement this period.'}</dd></div>}</dl>
    <details className="recovery-detail"><summary>Daily breakdown and calculation</summary>
      <p>Each current exercise has one daily repetition target, starting on its assignment date. Logged repetitions for that exercise on the same day add together. Today is included.</p>
      <table><caption>Recorded practice by day</caption><thead><tr><th scope="col">Date (IST)</th><th scope="col">Sessions</th><th scope="col">Reps</th></tr></thead>
        <tbody>{[...stats.daily].reverse().map(d=><tr key={d.at}><th scope="row">{dayLabel(d.at)}</th><td>{d.sessions}</td><td>{d.reps}</td></tr>)}</tbody></table>
    </details>
  </section>
}
