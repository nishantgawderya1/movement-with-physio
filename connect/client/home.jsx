import { useState } from 'react'
import { Activity, ArrowRight, CalendarDays, Check, ClipboardList, MessageCircle, UsersRound } from 'lucide-react'
import { Avatar, BookButton, Empty, active, fullDate, useStudio } from '../../studio/src/common.jsx'
import { completed, exercise, PlanList, sourceLabel, Week } from '../../studio/src/exercises.jsx'
import { Visit } from '../../studio/src/appointments.jsx'

export { Messages, Profile } from '../../studio/src/home.jsx'
import { ProfilePage as Settings } from '../../studio/src/home.jsx'
import { recoverySummary } from '../../studio/src/recovery.mjs'
import { GoogleAccess } from './google.jsx'
export function ProfilePage(props) {
  const {data} = useStudio()
  return <Settings {...props} googleAccess={<GoogleAccess mode="link" linked={data.user.googleLinked}/>}/>
}

export function PatientHome() {
  const { data, open, go } = useStudio()
  const plans = data.plans.filter(p => p.active)
  const remaining = plans.filter(p => !completed(p, data.results))
  const next = data.bookings.find(b => active(b) && b.start + 1800000 > Date.now())
  const callDue = next?.kind === 'video' && next.status === 'confirmed' && next.start <= Date.now() + 1800000
  const done = plans.length - remaining.length
  let title, description, action, onClick
  if (callDue) {
    title = 'Your video visit'
    description = next.partner + ' · ' + fullDate(next.start) + ' IST'
    action = 'Join call'
    onClick = () => open('call', next)
  } else if (plans.length) {
    title = remaining.length ? 'Today’s practice' : 'Daily plan complete'
    description = done + ' of ' + plans.length + ' exercises completed today.'
    action = remaining.length ? 'Start ' + exercise(remaining[0].exercise).name.toLowerCase() : 'See progress'
    onClick = () => remaining.length ? open('track', remaining[0]) : go('Progress')
  } else if (!data.hasIntake) {
    title = 'Prepare for your first visit'
    description = 'Tell your therapist what hurts and what you want to get back to.'
    action = 'Add intake'
    onClick = () => open('intake')
  } else if (next) {
    title = next.status === 'confirmed' ? 'Your next visit' : 'Visit requested'
    description = next.partner + ' · ' + fullDate(next.start) + ' IST'
    action = 'View appointment'
    onClick = () => go('Appointments')
  } else {
    title = 'Book your next visit'
    description = 'Your intake is ready. Choose a time to meet your therapist.'
    action = 'Book appointment'
    onClick = () => open('book')
  }
  return <div className="care-home">
    <section className="care-feature">
      <div className="care-feature-copy"><h2>{title}</h2><p>{description}</p>
        {plans.length > 0 && !callDue && <progress aria-label="Daily exercises complete" value={done} max={plans.length}/>}
        <button className="bright" onClick={onClick}>{action}<ArrowRight aria-hidden="true"/></button>
      </div>
      <img src="/therapy.webp" alt="" fetchPriority="high" />
    </section>
    <div className="care-columns">
      <div className="stack">
        <section className="panel">
          <div className="section-head"><h2>Your exercises</h2><button className="link" onClick={() => go('Exercises')}>View plan <ArrowRight/></button></div>
          {plans.length ? <PlanList plans={plans}/> : <p>Your therapist can send a home exercise plan after reviewing your goals.</p>}
        </section>
        <section className="panel practice-week"><Week results={data.results}/></section>
      </div>
      <div className="stack">
        <section className="panel">
          <div className="section-head"><h2>Appointments</h2><button className="icon" aria-label="View appointments" onClick={() => go('Appointments')}><ArrowRight/></button></div>
          {next ? <Visit item={next} featured/> : <p>You have no upcoming appointments.</p>}
          {action !== 'Book appointment' && <div className="care-book"><BookButton/></div>}
        </section>
        <section className="panel care-links"><h2>Your care team</h2>
          {action !== 'Add intake' && <button aria-label={data.hasIntake ? 'Review intake' : 'Add intake'} onClick={() => open('intake')}><ClipboardList/><span><strong>{data.hasIntake ? 'Review intake' : 'Add intake'}</strong><small>Symptoms, history and goals</small></span><ArrowRight/></button>}
          {data.contacts.length > 0 && <button onClick={() => go('Messages')}><MessageCircle/><span><strong>Message your therapist</strong><small>{data.contacts.map(c => c.name).join(', ')}</small></span><ArrowRight/></button>}
          <button onClick={() => go('Messages', {directory:true})}><UsersRound/><span>Find a therapist nearby</span><ArrowRight/></button>
        </section>
      </div>
    </div>
  </div>
}

export function TherapistHome() {
  const { data, go, setPeer, open } = useStudio()
  const [filter, setFilter] = useState('Open')
  const visits = data.bookings.filter(active)
  const scoped = visits.filter(b => filter === 'Open' || b.status === filter.toLowerCase())
  const requests = visits.filter(b => b.status === 'requested').length
  function patientFile(id) {
    setPeer(id)
    go('Patients')
  }
  return <div className="clinic-home">
    <section className="clinic-summary" aria-label="Practice overview">
      {[[CalendarDays, requests, 'Visit requests', () => setFilter('Requested')],
        [Check, visits.length - requests, 'Confirmed visits', () => setFilter('Confirmed')],
        [UsersRound, data.contacts.length, 'My patients', () => go('Patients')],
        [MessageCircle, data.messages.filter(m => m.author !== data.user.id && m.id > (data.readThrough?.[m.author] || 0)).length, 'Unread messages', () => go('Messages')]].map(([Icon,count,label,act]) =>
        <button key={label} onClick={act}><Icon aria-hidden="true"/><strong>{count}</strong><span>{label}</span></button>)}
    </section>
    <div className="care-columns clinic-columns">
      <section className="panel clinic-queue">
        <div className="section-head"><h2>Visit queue</h2><button className="link" onClick={() => go('Appointments')}>All visits <ArrowRight/></button></div>
        <div className="queue-filters" aria-label="Filter visits">{['Open','Requested','Confirmed'].map(value =>
          <button key={value} aria-pressed={value === filter} onClick={() => setFilter(value)}>{value}</button>)}</div>
        {scoped.length ? scoped.slice(0,6).map(b => <Visit key={b.id} item={b}/>) :
          <Empty>{filter === 'Requested' ? 'No visits awaiting confirmation.' : filter === 'Confirmed' ? 'No confirmed visits.' : 'No open appointments.'}</Empty>}
        {scoped.length > 6 && <button className="link" onClick={() => go('Appointments')}>View all appointments <ArrowRight/></button>}
      </section>
      <div className="stack"><section className="panel">
        <div className="section-head"><h2>Patient roster</h2><button className="link" onClick={() => open('invite')}>Invite patient</button></div>
        {data.contacts.slice(0,5).map(c => {
          const progress = recoverySummary(data,c.id)
          return <button className="care-person" key={c.id} onClick={() => patientFile(c.id)}><Avatar name={c.name}/><span><strong>{c.name}</strong><small>{progress.due ? Math.round(100*progress.achieved/progress.due)+'% of daily targets met · 7 days' : 'No current exercise plan'}</small></span><ArrowRight/></button>})}
        {!data.contacts.length && <p>Your roster fills as patients accept their invitations.</p>}
        {data.contacts.length > 5 && <button className="link" onClick={() => go('Patients')}>View all patients</button>}
      </section>
      <section className="panel"><div className="section-head"><h2>Recent practice</h2><Activity aria-hidden="true"/></div>
        {data.results.length ? data.results.slice(0,4).map(r => <button className="recent" key={r.id} onClick={() => patientFile(r.patient)}>
          <b>{data.contacts.find(c => c.id === r.patient)?.name}</b><span>{exercise(r.exercise).name} · {r.reps} reps</span><small>{fullDate(r.at)} IST · {sourceLabel(r.source)}</small></button>) :
          <p>Saved exercise sessions appear here for you to review.</p>}
      </section></div>
    </div>
  </div>
}
