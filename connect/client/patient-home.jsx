import { Activity, ArrowRight, CalendarDays, Check, ChevronRight, ClipboardList, MessageCircle, UsersRound } from 'lucide-react'
import { active, BookButton, VisitDate, fullDate, longDate, time, types, useStudio, when } from '../../studio/src/common.jsx'
import { completed, exercise, PlanList } from '../../studio/src/exercises.jsx'
import { recoverySummary } from '../../studio/src/recovery.mjs'

function NextVisit({ visit }) {
  const { go } = useStudio()
  const [kind, Icon] = visit ? types[visit.kind] : []
  let label = kind
  if (visit?.purpose && visit.purpose !== 'Consultation') label = visit.purpose + ' · ' + kind.split(' ')[0]
  else if (visit?.kind === 'video' && visit.initialConsultation === false && visit.careRegion) label = 'Video follow-up'
  return <section className="patient-visit" aria-labelledby="patient-next-visit">
    <div className="patient-heading"><h2 id="patient-next-visit">Next visit</h2><CalendarDays aria-hidden="true"/></div>
    {visit ? <>
      <div className="patient-when">
        <VisitDate start={visit.start}/>
        <div><strong>{longDate(visit.start)}</strong><small>{time(visit.start)} IST</small></div>
      </div>
      <div className="patient-visit-kind">
        <Icon aria-hidden="true"/><div><strong>{label}</strong><small>With {visit.partner} · {visit.status === 'requested' ? 'Awaiting confirmation' : 'Confirmed'}</small></div>
      </div>
      <button className="patient-text-action patient-visit-link" onClick={() => go('Appointments')}>View appointment <ChevronRight aria-hidden="true"/></button>
    </> : <>
      <p>You have no upcoming appointments.</p>
      <BookButton/>
    </>}
  </section>
}

function PracticeWeek({ days, openHistory }) {
  const count = days.filter(day => day.sessions > 0).length
  return <section className="patient-week" aria-labelledby="patient-practice-week">
    <div className="patient-heading"><h2 id="patient-practice-week">Practice this week</h2></div>
    <p>{count ? <>Sessions logged on <strong>{count} of the last 7 days.</strong></> : 'Your saved sessions will appear here as you practise.'}</p>
    <ul aria-label="Practice over the last seven days">
      {days.map((day, index) => <li key={day.at} data-logged={day.sessions > 0} aria-current={index === days.length - 1 ? 'date' : undefined}>
        <span className="patient-day-mark" aria-hidden="true">{day.sessions > 0 ? <Check/> : <i/>}</span>
        <span className="rv-measure">{when(day.at, {weekday: 'short'})}</span>
        <span className="patient-sr">{when(day.at)} · {day.sessions} {day.sessions === 1 ? 'session' : 'sessions'}</span>
      </li>)}
    </ul>
    <button className="patient-text-action" onClick={openHistory}>Practice history <ChevronRight aria-hidden="true"/></button>
  </section>
}

export function PatientHome() {
  const { data, open, go } = useStudio()
  const plans = data.plans.filter(plan => plan.active)
  const remaining = plans.filter(plan => !completed(plan, data.results))
  const now = Date.now()
  const halfHour = 30 * 60 * 1000
  const upcoming = data.bookings.filter(visit => active(visit) && visit.start + halfHour > now)
  const dueCall = upcoming.find(visit => visit.kind === 'video' && visit.status === 'confirmed' && visit.start <= now + halfHour)
  const next = dueCall || upcoming[0]
  const featured = dueCall ? undefined : remaining[0]
  const movement = featured && exercise(featured.exercise)
  const others = plans.filter(plan => plan !== featured)
  const hasTherapist = data.contacts.length > 0
  const hasExerciseHistory = data.results.length > 0
  const done = plans.length - remaining.length

  let title, description, action, onClick
  if (dueCall) {
    title = 'Your video visit'
    description = dueCall.partner + ' · ' + fullDate(dueCall.start) + ' IST'
    action = 'Join call'
    onClick = () => open('call', dueCall)
  } else if (featured) {
    title = movement.name
    description = movement.region
    action = 'Start exercise'
    onClick = () => open('track', featured)
  } else if (plans.length) {
    title = 'Daily plan complete'
    description = 'You’ve finished today’s assigned exercises.'
    action = 'See progress'
    onClick = () => go('Progress')
  } else if (!data.hasIntake) {
    title = 'Tell us what you’d like help with'
    description = 'Share where it hurts and what you want to get back to doing.'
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
    action = hasTherapist ? 'Book appointment' : 'Find a therapist'
    onClick = () => hasTherapist ? open('book') : go('Messages', {directory: true})
  }
  const showVisit = !dueCall && (plans.length > 0 || !data.hasIntake) && Boolean(next || hasTherapist)
  const showWeek = hasExerciseHistory || plans.length > 0
  const showProgress = plans.length > 0 && !dueCall
  const LeadIcon = featured || showProgress ? Activity : data.hasIntake || dueCall ? CalendarDays : ClipboardList

  const simpleLayout = !showVisit && !showWeek
  return <div className={'patient-home' + (simpleLayout ? ' patient-initial' : '')}>
    <section className={'daily-lead patient-task' + (!showVisit && !simpleLayout ? ' patient-wide' : '')} aria-labelledby="daily-task">
      <div className="patient-task-label"><span><LeadIcon aria-hidden="true"/>{featured ? 'Next exercise' : showProgress ? 'Exercise plan' : 'Next step'}</span>{featured && <span>Daily plan</span>}</div>
      <div className="patient-task-content"><div>
        <h2 id="daily-task">{title}</h2>
        <p>{description}</p>
      </div>
      {featured && <div className="prescribed-dose"><strong>{featured.reps}</strong><span>Prescribed {featured.reps === 1 ? 'rep' : 'reps'}</span></div>}
      </div>
      {featured?.instructions && <div className="patient-instruction"><strong>From your therapist</strong><p>{featured.instructions}</p></div>}
      <button className="patient-primary rv-action" aria-label={featured ? 'Start exercise: ' + title : undefined} onClick={onClick}>{action} <ArrowRight aria-hidden="true"/></button>
      {showProgress && <div className="patient-daily-progress">
        <div><span>Today’s progress</span> <strong className="rv-measure">{done} of {plans.length} complete</strong></div>
        <progress aria-label="Daily exercises complete" value={done} max={plans.length} className={plans.length > 1 && plans.length <= 12 ? 'segmented' : undefined} style={{'--target-count': plans.length}}/>
      </div>}
    </section>
    {showVisit && <NextVisit visit={next}/>}
    {others.length > 0 && <section className="patient-plans" aria-labelledby="patient-plan-list">
      <div className="patient-heading"><h2 id="patient-plan-list">{featured ? 'Also in your plan' : 'Your exercises'}</h2><button className="patient-text-action" onClick={() => go('Exercises')}>View plan <ChevronRight aria-hidden="true"/></button></div>
      <PlanList plans={others} showArea={false}/>
    </section>}
    {showWeek && <PracticeWeek days={recoverySummary(data, data.user.id, 7, '', now).daily} openHistory={() => go('Progress')}/>}
    <section className="patient-care" aria-labelledby="patient-team-heading">
      <div className="patient-heading"><h2 id="patient-team-heading">Your care team</h2></div>
      <div className="patient-care-actions">
        {action !== 'Add intake' && <button onClick={() => open('intake')}><ClipboardList aria-hidden="true"/>{data.hasIntake ? 'Review intake' : 'Add intake'}<ChevronRight aria-hidden="true"/></button>}
        {hasTherapist && <button onClick={() => go('Messages')}><MessageCircle aria-hidden="true"/>Message your therapist<ChevronRight aria-hidden="true"/></button>}
        <button onClick={() => go('Messages', {directory: true})}><UsersRound aria-hidden="true"/>Find a therapist nearby<ChevronRight aria-hidden="true"/></button>
        {hasTherapist && action !== 'Book appointment' && (!showVisit || next) && <button onClick={() => open('book')}><CalendarDays aria-hidden="true"/>Book appointment<ChevronRight aria-hidden="true"/></button>}
      </div>
    </section>
  </div>
}
