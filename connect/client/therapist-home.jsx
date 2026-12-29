import { Fragment, useRef, useState } from 'react'
import { ArrowRight, CalendarClock, ChevronRight, FilePenLine, Search, UserRoundPlus, UsersRound } from 'lucide-react'
import { Avatar, active, dayKey, fullDate, time, useStudio, when } from '../../studio/src/common.jsx'
import { Visit } from '../../studio/src/appointments.jsx'
import { exercise, sourceLabel } from '../../studio/src/exercises.jsx'
import { dayMs, recoverySummary } from '../../studio/src/recovery.mjs'

const visitKinds = {video: 'Video', clinic: 'Clinic', home: 'Home'}
const filters = ['Open', 'Requested', 'Confirmed']

function VisitDay({ start, now }) {
  const date = dayKey(start)
  const label = date === dayKey(now) ? 'Today' : date === dayKey(now + dayMs) ? 'Tomorrow' : when(start, {weekday: 'long'})
  const showYear = date.slice(0, 4) !== dayKey(now).slice(0, 4)
  return <h3 className="visit-day">{label} <span>{when(start, {day: 'numeric', month: 'long', ...(showYear && {year: 'numeric'})})}</span></h3>
}

function QueueRow({ visit, expanded, onToggle }) {
  const [clock, period] = time(visit.start).split(/\s+/)
  const purpose = visit.purpose && visit.purpose !== 'Consultation'
    ? visit.purpose
    : visit.initialConsultation ? 'Initial consultation' : visit.followUpOf || (visit.initialConsultation === false && visit.careRegion) ? 'Follow-up' : 'Consultation'
  return <div className="desk-visit">
    <button className="desk-visit-summary" aria-expanded={expanded} aria-controls={'visit-info-' + visit.id} onClick={onToggle}>
      <time dateTime={new Date(visit.start).toISOString()}>{clock}<small>{period}</small></time>
      <span className="desk-person"><strong>{visit.partner}</strong><small>{purpose} · {visitKinds[visit.kind]}</small></span>
      <span className={'desk-status ' + visit.status}>{visit.status === 'requested' ? 'Requested' : 'Confirmed'}</span>
      <ChevronRight aria-hidden="true"/>
    </button>
    <div id={'visit-info-' + visit.id} hidden={!expanded} className="desk-visit-details">
      {expanded && <>{visit.careRegion && <p className="desk-visit-region">Area of care · {visit.careRegion}</p>}<Visit item={visit}/></>}
    </div>
  </div>
}

export function TherapistHome() {
  const {data, go, open, setPeer} = useStudio()
  const [filter, setFilter] = useState('Open')
  const [expanded, setExpanded] = useState(null)
  const [search, setSearch] = useState('')
  const queueHeading = useRef(null)
  const visits = data.bookings.filter(active)
  const requested = visits.filter(visit => visit.status === 'requested')
  const counts = {Open: visits.length, Requested: requested.length, Confirmed: visits.length - requested.length}
  const matchingVisits = filter === 'Open' ? visits : visits.filter(visit => visit.status === filter.toLowerCase())
  const shown = matchingVisits.slice(0, 6)
  const query = search.trim().toLocaleLowerCase()
  const patients = data.contacts.filter(person => person.name.toLocaleLowerCase().includes(query))
  const notes = data.bookings.filter(visit => visit.status === 'completed').slice(-3).reverse()
  const now = Date.now()

  function reviewRequests() {
    setFilter('Requested')
    setExpanded(requested[0].id)
    queueHeading.current?.focus()
  }
  function patientFile(id) {
    setPeer(id)
    go('Patients')
  }

  return <div className="therapist-desk">
    {requested.length > 0 && <section className="desk-request" aria-labelledby="request-title">
      <span className="request-symbol"><CalendarClock aria-hidden="true"/></span>
      <div><h2 id="request-title">{requested.length} {requested.length === 1 ? 'visit needs' : 'visits need'} confirmation</h2>
        <p>Review the requested {requested.length === 1 ? 'time' : 'times'} in your visit queue.</p></div>
      <button className="primary" onClick={reviewRequests}>{requested.length === 1 ? 'Review request' : 'Review requests'}<ArrowRight aria-hidden="true"/></button>
    </section>}
    <div className="desk-layout">
      <section className="desk-queue" aria-labelledby="queue-heading">
        <div className="desk-section-heading"><h2 id="queue-heading" tabIndex={-1} ref={queueHeading}>Visit queue</h2>
          <button className="link" onClick={() => go('Appointments')}>All visits <ChevronRight aria-hidden="true"/></button></div>
        <div role="group" aria-label="Filter visits" className="desk-filters">
          {filters.map(value => <button key={value} aria-label={value} aria-describedby={'count-' + value} aria-pressed={filter === value}
            onClick={() => { setFilter(value); setExpanded(null) }}>{value} <span id={'count-' + value}>{counts[value]}</span></button>)}
        </div>
        {shown.map((visit, index) => <Fragment key={visit.id}>
          {(index === 0 || dayKey(shown[index - 1].start) !== dayKey(visit.start)) && <VisitDay start={visit.start} now={now}/>}
          <QueueRow visit={visit} expanded={visit.id === expanded} onToggle={() => setExpanded(visit.id === expanded ? null : visit.id)}/>
        </Fragment>)}
        {shown.length === 0 && <p className="desk-empty">{filter === 'Requested' ? 'No visits awaiting confirmation.' : filter === 'Confirmed' ? 'No confirmed visits.' : 'No open appointments.'}</p>}
        {matchingVisits.length > shown.length && <button className="link" onClick={() => go('Appointments')}>View all appointments <ChevronRight aria-hidden="true"/></button>}
      </section>

      <section className="desk-roster roster-sheet" aria-labelledby="roster-heading">
        <div className="desk-section-heading"><h2 id="roster-heading">Patient roster</h2><UsersRound aria-hidden="true"/></div>
        {data.contacts.length > 1 && <label className="roster-search"><Search aria-hidden="true"/><input type="search" aria-label="Find a patient"
          placeholder="Find a patient" value={search} onChange={e => setSearch(e.target.value)}/></label>}
        {patients.slice(0, 5).map(person => {
          const progress = recoverySummary(data, person.id)
          return <button key={person.id} className="care-person desk-entry" onClick={() => patientFile(person.id)}>
            <Avatar name={person.name}/><span className="desk-person"><strong>{person.name}</strong>
            <small>{progress.due ? progress.achieved + ' of ' + progress.due + ' daily targets met · last 7 days' : 'No current daily targets'}</small></span>
            <ChevronRight aria-hidden="true"/></button>
        })}
        {!data.contacts.length && <p className="desk-empty">Invite your first patient to start their care record.</p>}
        {!!data.contacts.length && !patients.length && <p className="desk-empty" role="status">No patients match this name.</p>}
        <div className="roster-actions"><button className="link" onClick={() => open('invite')}><UserRoundPlus aria-hidden="true"/>Invite patient</button>
          {data.contacts.length > 5 && <button className="link" onClick={() => go('Patients')}>View all patients <ChevronRight aria-hidden="true"/></button>}
        </div>
      </section>

      {notes.length > 0 && <section className="desk-notes" aria-labelledby="notes-heading">
        <h2 id="notes-heading">Recent visit notes</h2>
        {notes.map(visit => <button key={visit.id} className="desk-entry" onClick={() => open('chart', visit)}>
          <span className="note-symbol"><FilePenLine aria-hidden="true"/></span>
          <span className="desk-person"><strong>{visit.partner}</strong><small>{fullDate(visit.start)} IST · {visit.hasPrescription ? 'Approved prescription' : 'Completed visit'}</small></span>
          <ChevronRight aria-hidden="true"/></button>)}
      </section>}
      <section className="desk-practice" aria-labelledby="logs-heading">
        <h2 id="logs-heading">Recent practice</h2>
        {data.results.length ? data.results.slice(0, 4).map(result => <button key={result.id} className="desk-entry" onClick={() => patientFile(result.patient)}>
          <span className="desk-person"><strong>{data.contacts.find(c => c.id === result.patient)?.name || 'Patient record'}</strong>
            <span>{exercise(result.exercise)?.name || result.exercise} · {result.reps} {result.reps === 1 ? 'rep' : 'reps'}</span>
            <small>{fullDate(result.at)} IST · {sourceLabel(result.source)}</small></span><ChevronRight aria-hidden="true"/></button>)
          : <p className="desk-empty">Patient exercise logs appear here after a session is saved.</p>}
      </section>
    </div>
  </div>
}
