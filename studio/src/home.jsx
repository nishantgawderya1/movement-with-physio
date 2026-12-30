import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, ChevronRight, Send, UserRound, MapPin, ClipboardList, ChartNoAxesColumnIncreasing, UsersRound, LogOut } from 'lucide-react'
import {
  useStudio,
  Avatar,
  Form,
  Modal,
  active,
  Empty,
  fullDate,
  dayKey, time, when,
  BookButton,
  byPeer,
} from './common'
import { Visit } from './appointments'
import { completed, exercise, PlanList, sourceLabel, Week } from './exercises'

function Sweep({ ratio }) {
  return (
    <svg className="sweep" viewBox="0 0 240 200" fill="none" aria-hidden>
      {Array.from({ length: 34 }, (_, i) => (
        <path
          key={i}
          d={
            'M' +
            (40 + i * 3) +
            ' 226 Q' +
            (45 + i * 4) +
            ' ' +
            (36 + i * 3) +
            ' 252 ' +
            (4 + i * 4)
          }
          stroke={i % 5 === 0 ? '#dcf194' : '#9ed7b8'}
          strokeWidth={i % 5 === 0 ? 1.75 : 1}
          opacity={0.9 - i * 0.017}
        />
      ))}
      <circle cx={121 + ratio * 85} cy={42 - ratio * 27} r="11" fill="#f6bd67" />
    </svg>
  )
}
export function PatientHome() {
  const { data, open, go } = useStudio()
  const plans = data.plans.filter((p) => p.active)
  const remaining = plans.filter((p) => !completed(p, data.results))
  const next = data.bookings.find((b) => active(b) && b.start + 30 * 60 * 1000 > Date.now())
  const count = plans.length - remaining.length
  const canMessage = __CONNECTED_RELEASE__ ? !!data.contacts.length :
    data.bookings.some((b) => ['confirmed', 'completed'].includes(b.status))
  const plan = plans.length ? (
    <section className="focus">
      <Sweep ratio={count / plans.length} />
      <h2>Today’s plan</h2>
      <p>
        {count} of {plans.length} exercises complete
      </p>
      <button
        className="bright"
        onClick={() => (remaining.length ? open('track', remaining[0]) : go('Progress'))}
      >
        {remaining.length
          ? 'Start ' + exercise(remaining[0].exercise).name.toLowerCase()
          : 'See progress'}
        <ArrowRight />
      </button>
    </section>
  ) : (
    <section className="panel pending-plan">
      <h2>Your exercise plan</h2>
      <p>Your therapist can assign exercises after reviewing your movement goals.</p>
      {canMessage && (
        <button className="link" onClick={() => go('Messages')}>
          Message your therapist <ArrowRight />
        </button>
      )}
    </section>
  )
  const appointment = (
    <section className={plans.length ? 'panel next' : 'panel next visit-priority'}>
      <div className="bar">
        <h2>Next appointment</h2>
        <button className="icon" aria-label="View appointments" onClick={() => go('Appointments')}>
          <ArrowRight />
        </button>
      </div>
      {next ? (
        <Visit featured item={next} />
      ) : (
        <div className="visit-empty">
          <p>You have no upcoming appointments.</p>
          <BookButton />
          {__CONNECTED_RELEASE__ && <button className="link" onClick={() => go('Messages')}>Find a therapist nearby</button>}
        </div>
      )}
    </section>
  )
  return (
    <div className="dashboard">
      {plans.length ? plan : appointment}
      {plans.length ? appointment : plan}
      {plans.length > 0 && (
        <section className="panel">
          <div className="bar wrap">
            <h2>Your exercises</h2>
            <button className="link" onClick={() => go('Exercises')}>
              View plan <ArrowRight />
            </button>
          </div>
          <PlanList plans={plans} />
        </section>
      )}
      <section className="panel">
        <Week results={data.results} />
      </section>
    </div>
  )
}

export function TherapistHome() {
  const { data, go, setPeer } = useStudio()
  const visits = data.bookings.filter(active)
  return (
    <div className="dashboard doctor">
      <section className="panel schedule">
        <div className="schedule-head">
          <CalendarDays aria-hidden="true" />
          <div className="bar wrap">
            <h2>Schedule</h2>
            <button className="link" onClick={() => go('Appointments')}>
              All visits <ArrowRight />
            </button>
          </div>
          <p>
            {visits.filter((b) => b.status === 'confirmed').length} confirmed ·{' '}
            {visits.filter((b) => b.status === 'requested').length} awaiting confirmation
          </p>
        </div>
        {visits.length ? (
          visits.slice(0, 4).map((b) => <Visit key={b.id} item={b} />)
        ) : (
          <Empty>No open appointments.</Empty>
        )}
      </section>
      <div className="stack">
        <section className="panel">
          <div className="bar">
            <h2>My patients</h2>
            <button className="icon" aria-label="View patients" onClick={() => go('Patients')}>
              <ArrowRight />
            </button>
          </div>
          {data.contacts.map((c) => (
            <button
              key={c.id}
              className="person"
              onClick={() => {
                setPeer(c.id)
                go('Patients')
              }}
            >
              <Avatar name={c.name} />
              <span className="grow">
                {c.name}
                <small>
                  {data.plans.filter((p) => p.active && p.patient === c.id).length} active exercises
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {!data.contacts.length && (__CONNECTED_RELEASE__ ? (
            <Empty>
              Invite a patient to begin their care plan.
              <button className="secondary" onClick={() => go('Patients')}>Manage invitations</button>
            </Empty>
          ) : <Empty>Confirm a visit to add a patient.</Empty>)}
        </section>
        <section className="panel">
          <h2>Recent practice</h2>
          {data.results.slice(0, 4).map((r) => (
            <button
              key={r.id}
              className="recent"
              onClick={() => {
                setPeer(r.patient)
                go('Patients')
              }}
            >
              <b>
                {data.contacts.find((p) => p.id === r.patient)?.name} · {r.reps}{' '}
                {r.reps === 1 ? 'rep' : 'reps'}
              </b>
              <span>{exercise(r.exercise).name}</span>
              <small>
                {fullDate(r.at)} · {sourceLabel(r.source)}
              </small>
            </button>
          ))}
          {!data.results.length && (
            <Empty>Your patient’s saved exercise sessions will appear here.</Empty>
          )}
        </section>
      </div>
    </div>
  )
}

export function ProfilePage({ logout, googleAccess }) {
  const { data, patient, open, go, save } = useStudio()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function changeAppearance(appearance) {
    setSaving(true)
    setError('')
    try { await save('appearance', {appearance}) }
    catch (e) { setError(e.message) }
    finally { setSaving(false) }
  }
  const { user } = data
  const location = [user.area, user.city].filter(Boolean).join(', ')
  const account = [[UserRound, 'Personal details', patient ? 'Name and movement goal' : 'Name and account details', () => open('profile')]]
  if (__CONNECTED_RELEASE__) account.push([MapPin, 'City and area', location || 'Add your location', () => open('profile', 'city')])
  const care = []
  if (patient && __CONNECTED_RELEASE__) care.push([ClipboardList, 'Consultation intake', 'Symptoms, history and goals', () => open('intake')])
  if (data.paired !== false) {
    if (patient) care.push([ChartNoAxesColumnIncreasing, 'Practice progress', 'Saved sessions and activity', () => go('Progress')])
    else care.push([UsersRound, 'Patient roster', 'Patient files and exercise plans', () => go('Patients')],
      [CalendarDays, 'Appointments', 'Requests and confirmed visits', () => go('Appointments')])
  }
  return <div className="profile-page">
    <div className="profile-card"><Avatar name={user.name}/><div><h2>{user.name}</h2>
      <p>{[patient ? 'Patient' : 'Physiotherapist', user.city].filter(Boolean).join(' · ')}</p></div></div>
    {[['Account', account], [patient ? 'My care' : 'My practice', care]].filter(([, rows]) => rows.length).map(([title, rows]) =>
      <section className="profile-section" key={title}><h2>{title}</h2><div className="profile-list">
        {rows.map(([Icon, label, detail, action]) => <button key={label} aria-label={label} onClick={action}>
          <Icon aria-hidden="true"/><span><strong>{label}</strong><small>{detail}</small></span><ChevronRight aria-hidden="true"/>
        </button>)}
      </div></section>)}
    {__CONNECTED_RELEASE__ && <section className="profile-section"><h2>Settings</h2>
      <label htmlFor="appearance">Appearance</label><select id="appearance" value={user.appearance || 'warm'} disabled={saving}
        onChange={event => changeAppearance(event.target.value)}>
        <option value="warm">Warm White</option><option value="charcoal">Charcoal</option>
      </select>
      {error && <p role="alert">{error}</p>}
    </section>}
    {googleAccess}
    <button className="profile-exit" onClick={logout}><LogOut aria-hidden="true"/>Sign out</button>
  </div>
}

export function Profile({ focusCity = false }) {
  const { data, patient, save, close } = useStudio()
  const cityInput = useRef(null)
  useEffect(() => {
    if (focusCity) cityInput.current?.focus()
  }, [focusCity])
  return (
    <Modal title="My profile" close={close}>
      <Form
        label="Save changes"
        submit={async (fields) => {
          await save('profile', fields, 'Profile saved')
          close()
        }}
      >
        <div className="row">
          <Avatar name={data.user.name} />
          <div>
            {data.user.username || data.user.email}
            <p>{patient ? 'Patient' : data.user.specialty}</p>
          </div>
        </div>
        <label>
          Name
          <input name="name" defaultValue={data.user.name} maxLength="60" required />
        </label>
        {__CONNECTED_RELEASE__ && <>
          <label>City<input name="city" ref={cityInput} maxLength="64" defaultValue={data.user.city} autoComplete="address-level2"/></label>
          <label>Area or neighbourhood<input name="area" maxLength="64" defaultValue={data.user.area}/></label>
          {!patient && <fieldset className="intake-group"><legend>Professional details</legend>
            <label>Qualification<input name="qualification" maxLength={80} defaultValue={data.user.qualification} placeholder="e.g. Bachelor of Physiotherapy"/></label>
            <label>Practice specialty<input name="specialty" maxLength={64} defaultValue={data.user.specialty}/></label>
            <label>Years of practice<input name="experience" type="number" min={0} max={80} step={1} defaultValue={data.user.experience ?? ''}/></label>
            <label>Registration number (private, optional)<input name="registration" maxLength={64} defaultValue={data.user.registration}/></label>
          </fieldset>}
          {!patient && <small>Adding your city lists your name and practice area for other members in that city. Clear the city to hide your listing.</small>}
        </>}
        {patient && (
          <label>
            Movement goal
            <input name="goal" defaultValue={data.user.goal} maxLength="180" />
          </label>
        )}
      </Form>
    </Modal>
  )
}

export function Messages({ initialText = '', chatPeer, back, headingRef }) {
  const { data, patient, setPeer, save, go, open } = useStudio()
  const peer = chatPeer
  const [text, write] = useState(initialText)
  const actions = useRef(null)
  const history = useRef()
  const follow = useRef(true)
  const [pending, setPending] = useState(null)
  const [below, setBelow] = useState(false)
  const msgs = data.messages.filter((m) => (byPeer(m, peer?.id) || m.author === peer?.id || m.recipient === peer?.id))
  const incoming = msgs.filter(m => m.author === peer?.id).at(-1)?.id
  const seen = data.readThrough?.[peer?.id] || 0
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    if (!__CONNECTED_RELEASE__ || !incoming || incoming <= seen) return
    let done = false, retry, busy = false
    async function read() {
      if (done || busy || document.hidden) return
      busy = true
      try { await saveRef.current('markread', { peer: peer.id, id: incoming }) }
      catch { if (!done) retry = setTimeout(read, 4000) }
      finally { busy = false }
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => { done = true; clearTimeout(retry); document.removeEventListener('visibilitychange', read) }
  }, [peer?.id, incoming, seen])
  useEffect(() => {
    if (!history.current) return
    if (follow.current) history.current.scrollTop = history.current.scrollHeight
    else setBelow(true)
  }, [msgs.length, pending, peer?.id])
  useEffect(() => {
    if (__CONNECTED_RELEASE__) return // The connected shell tracks the keyboard for all screens.
    const shell = document.querySelector('.chat-shell')
    const viewport = window.visualViewport
    if (!viewport || !shell) return
    const resize = () => {
      shell.style.setProperty('--chat-height', viewport.height + 'px')
      shell.style.setProperty('--chat-top', viewport.offsetTop + 'px')
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
      shell.style.removeProperty('--chat-height')
      shell.style.removeProperty('--chat-top')
    }
  }, [])
  if (
    !peer ||
    (!__CONNECTED_RELEASE__ &&
      !data.bookings.some((b) => ['confirmed', 'completed'].includes(b.status) && byPeer(b, peer.id)))
  )
    return (
      <section className="panel">
        <Empty>
          {__CONNECTED_RELEASE__ ? (
            <>
              {patient ? 'Your conversation will appear when your therapist joins.' :
                'Your patients can message you once they accept their invitations.'}
              {!patient && <button className="link" onClick={() => go('Patients')}>Manage invitations</button>}
            </>
          ) : (
            <>
              Messages open after the first appointment is confirmed.
              <button className="link" onClick={() => go('Appointments')}>View appointments</button>
            </>
          )}
        </Empty>
      </section>
    )
  return (
    <div className={back ? "chat-layout open-thread" : "chat-layout"}>
      {!back && <section aria-label="Conversations" className={'thread-list' + (data.contacts.length === 1 ? ' single' : '')}>
        <h2>Conversations</h2>
        {data.contacts.map((c) => (
          <button className="person" key={c.id} aria-label={c.name} aria-pressed={c.id === peer.id}
            onClick={() => { if (c.id !== peer.id) setPeer(c.id) }}>
            <Avatar name={c.name} /><span>{c.name}</span>
          </button>
        ))}
      </section>}
      <section className="thread">
        <header className="thread-head">
          {back && <button className="secondary small" onClick={back} aria-label="Back to conversations">← Inbox</button>}
          <Avatar name={peer.name} />
          <div><h2 ref={headingRef} tabIndex={-1}>{peer.name}</h2><small>{peer.role === 'therapist' ? 'Physiotherapist' : 'Patient'}</small></div>
          {__CONNECTED_RELEASE__ && !patient && <details className="chat-actions" ref={actions}>
            <summary>Care tools</summary><div>
              {data.contacts.some(c=>c.id===peer.id) && <button type="button" onClick={()=>{
                actions.current.open = false
                open('assign', {...peer, shareInChat:true})
              }}>Assign an exercise</button>}
              <small>Quick replies</small>
              {['How did your last practice session feel?', 'What would you like to discuss at your next visit?'].map(reply=>
                <button type="button" key={reply} onClick={()=>{
                  write(draft => draft ? draft + ' ' + reply : reply)
                  actions.current.open = false
                  actions.current.closest('.thread').querySelector('[name=body]').focus()
                }}>{reply}</button>)}
            </div></details>}
          {back && patient && <button className="link" onClick={() => open('book', peer)}>Book visit</button>}
        </header>
        <div className="thread-body">
          <div ref={history} className="messages" role="log" aria-label={'Conversation with ' + peer.name}
            onScroll={({ currentTarget: el }) => {
              follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 48
              if (follow.current) setBelow(false)
            }}>
            {msgs.map((m, i) => (
              <article key={m.id} className={m.author === data.user.id ? 'mine' : ''}>
                {(!i || dayKey(m.at) !== dayKey(msgs[i - 1].at)) &&
                  <span className="message-date">{when(m.at, { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
                <div>{m.plan && <strong className="shared-exercise"><ClipboardList size={16}/>Exercise plan</strong>}{m.body}
                  {m.plan && patient && <button className="plan-in-chat" onClick={() => go('Exercises')}>View my plan <ChevronRight size={14}/></button>}
                </div><small className="rv-measure">{time(m.at)}</small>
              </article>
            ))}
            {!msgs.length && !pending && <Empty>Send the first message to {peer.name}.</Empty>}
            {pending && !msgs.some((m) => m.id > pending.after && m.author === data.user.id && m.body === pending.body.trim()) &&
              <article className="mine pending"><div>{pending.body}</div><small role="status">Sending…</small></article>}
          </div>
          {below && <button className="latest" onClick={() => { history.current.scrollTop = history.current.scrollHeight }}>Latest messages ↓</button>}
        </div>
        <Form key={peer.id} className="compose" label="Send" icon={Send}
          retryable={typeof data.paired === 'boolean'}
          submit={async ({ body }, requestId) => {
            if (!body.trim()) throw new Error('Write a message before sending.')
            follow.current = true
            setBelow(false)
            setPending({ body, after: msgs.at(-1)?.id || 0 })
            try {
              await save('message', { peer: peer.id, body, requestId })
              write((draft) => draft === body ? '' : draft)
            } finally { setPending(null) }
          }}>
          <textarea rows={1} name="body" autoFocus={Boolean(initialText)} value={text}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                e.currentTarget.form.requestSubmit()
              }
            }}
            required aria-label="Message" placeholder="Write a message" maxLength="1000" />
        </Form>
      </section>
    </div>
  )
}
