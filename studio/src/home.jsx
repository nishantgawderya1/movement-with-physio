import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CalendarDays, ChevronRight, Send } from 'lucide-react'
import {
  useStudio,
  Avatar,
  Form,
  Modal,
  active,
  Empty,
  fullDate,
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

export function Profile() {
  const { data, patient, save, close } = useStudio()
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

export function Messages({ initialText = '' }) {
  const { data, peer, patient, setPeer, save, go } = useStudio()
  const [text, write] = useState(initialText)
  const history = useRef()
  const msgs = data.messages.filter((m) => byPeer(m, peer?.id))
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
  }, [msgs.length, peer?.id])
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
    <div className="directory">
      <div className="panel compact">
        <h2>Conversations</h2>
        {data.contacts.map((c) => (
          <button
            key={c.id}
            className="person"
            aria-pressed={peer.id === c.id}
            onClick={() => {
              setPeer(c.id)
              write('')
            }}
          >
            <Avatar name={c.name} />
            {c.name}
          </button>
        ))}
      </div>
      <section className="panel conversation">
        <h2>{peer.name}</h2>
        <div ref={history} className="messages" role="log">
          {msgs.length ? (
            msgs.map((m) => (
              <article key={m.id} className={m.author === data.user.id ? 'mine' : ''}>
                <div>{m.body}</div>
                <small>{fullDate(m.at)}</small>
              </article>
            ))
          ) : (
            <Empty>Send the first message to {peer.name}.</Empty>
          )}
        </div>
        <Form
          key={peer.id}
          className="compose"
          label="Send"
          icon={Send}
          retryable={typeof data.paired === 'boolean'}
          submit={async ({ body }, requestId) => {
            await save('message', { peer: peer.id, body, requestId })
            write((draft) => (draft === body ? '' : draft))
          }}
        >
          <input
            name="body"
              autoFocus={Boolean(initialText)}
            value={text}
            onChange={(e) => write(e.target.value)}
            required
            aria-label="Message"
            placeholder="Write a message"
            maxLength="1000"
          />
        </Form>
      </section>
    </div>
  )
}
