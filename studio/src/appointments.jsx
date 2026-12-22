import { useState } from 'react'
import { ArrowRight, Clock, MapPin, Video, Check, X } from 'lucide-react'
import {
  active,
  BookButton,
  Empty,
  Form,
  fullDate,
  dayStart,
  Modal,
  Status,
  time,
  types,
  useStudio,
  when,
} from './common'

export function BookingForm({ selected }) {
  const { data, save, close, go } = useStudio()
  const [kind, choose] = useState('video'),
    [instant, now] = useState(false)
  const [purpose,setPurpose] = useState(selected?.followUpOf ? 'Follow-up' : 'Consultation')
  const [day, date] = useState(dayStart() + 86400000),
    [start, slot] = useState(0)
  const options = selected && !data.contacts.some(c => c.id === selected.id) ? [...data.contacts, selected] : data.contacts
  const [therapist, setTherapist] = useState(selected?.id ?? options[0].id)
  const peer = options.find((c) => c.id === therapist)
  const slots = Array.from({ length: 18 }, (_, i) => day + (18 + i) * 1800000)
  const unavailable = (t) =>
    t <= Date.now() ||
    data.busy.some((b) => b.therapist === therapist && Math.abs(b.start - t) < 1800000) ||
    data.bookings.some((b) => active(b) && Math.abs(b.start - t) < 1800000)
  return (
    <Modal title="Book an appointment" close={close} wide={!instant}>
      <Form
        className={instant ? '' : 'book-form'}
        label="Request appointment"
        submit={async (fields) => {
          if (!instant && (!start || unavailable(start)))
            throw new Error('Choose an available time.')
          if (selected?.fromDirectory && therapist === selected.id &&
              !(data.chatContacts || data.contacts).some(contact => contact.id === therapist))
            await save('startchat', {peer: therapist})
          await save(
            'book',
            { ...fields, therapist, kind, start, instant, ...(__CONNECTED_RELEASE__ && {purpose,followUpOf:selected?.followUpOf}) },
            'Request sent to ' + peer.name,
          )
          close()
          go('Appointments')
        }}
      >
        <div className="stack visit-fields">
          <label>
            Physiotherapist
            <select disabled={Boolean(selected?.followUpOf)} value={therapist} onChange={(e) => {setTherapist(+e.target.value);slot(0)}}>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <small>{peer.specialty}</small>
          </label>
          {__CONNECTED_RELEASE__ && <label>Purpose of visit<select value={purpose} disabled={Boolean(selected?.followUpOf)} onChange={e=>setPurpose(e.target.value)}>
            {['Consultation','Prescription review','Follow-up'].map(p=><option key={p}>{p}</option>)}</select></label>}
          <div className="switch kinds">
            {Object.entries(types).map(([key, [label, Icon]]) => (
              <button
                type="button"
                key={key}
                aria-pressed={kind === key}
                onClick={() => {
                  choose(key)
                  now(false)
                }}
              >
                <Icon />
                {label.split(' ')[0]}
              </button>
            ))}
          </div>
          {kind === 'home' && (
            <label>
              Visit address
              <input
                name="address"
                maxLength="180"
                required
                placeholder={__CONNECTED_RELEASE__ ? 'Street address and area' : 'Use a fictional address'}
              />
            </label>
          )}
          {kind === 'clinic' && (
            <p className="row">
              <MapPin />
              Confirm the clinic location in Messages.
            </p>
          )}
          {kind === 'video' && (
            <label className="row">
              <input type="checkbox" checked={instant} onChange={(e) => now(e.target.checked)} />
              Request a video consultation now
            </label>
          )}
          <label>
            Reason for visit
            <input
              required
              name="reason"
              maxLength="180"
              placeholder="e.g. Review shoulder movement"
            />
          </label>
          <small>Your therapist will confirm the request in their schedule.</small>
        </div>
        {!instant && (
          <div className="stack slot-picker">
            <label>
              Date
              <select
                aria-label="Date"
                value={day}
                onChange={(e) => {
                  date(+e.target.value)
                  slot(0)
                }}
              >
                {Array.from({ length: 15 }, (_, i) => dayStart() + i * 86400000).map((d) => (
                  <option key={d} value={d}>
                    {when(d, { weekday: 'long', month: 'long', day: 'numeric' })}
                  </option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend>Start time · 30 min · IST</legend>
              <div className="times">
                {slots.map((t) => (
                  <button
                    type="button"
                    disabled={unavailable(t)}
                    aria-pressed={start === t}
                    key={t}
                    onClick={() => slot(t)}
                  >
                    {time(t)}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        )}
      </Form>
    </Modal>
  )
}

export function Visit({ item, featured = false }) {
  const { open, patient } = useStudio()
  const [kindLabel, Icon] = types[item.kind]
  const label = item.kind === 'video' && typeof item.initialConsultation === 'boolean'
    ? item.initialConsultation ? 'Initial consultation · ' + item.careRegion : item.careRegion ? 'Follow-up · ' + item.careRegion : 'Video visit'
    : kindLabel
  const canCall = item.status === 'confirmed' && item.kind === 'video'
  return (
    <article className={featured ? 'feature' : 'visit'}>
      <div className="row">
        {__CONNECTED_RELEASE__ ? <div className="visit-date" aria-hidden="true">
          <span>{when(item.start, {month:'short'})}</span><b>{when(item.start, {day:'numeric'})}</b>
        </div> : <div className={'type-icon ' + item.kind}><Icon /></div>}
        <div className="grow">
          <h3>{item.partner}</h3>
          <p>{item.purpose && item.purpose!=='Consultation' ? item.purpose+' · ' : ''}{label}</p>
        </div>
        <Status value={item.status} />
      </div>
      <p className="row">
        <Clock />
        {fullDate(item.start)} · 30 min
      </p>
      {!featured && (
        <div className="detail">
          {item.reason}
          {item.address && <p>{item.address}</p>}
          {item.kind === 'clinic' && <p>Confirm the clinic location in Messages.</p>}
          {item.summary && (
            <p>
              <b>Session notes</b> · {item.summary}
            </p>
          )}
        </div>
      )}
      <div className="row wrap">
        {__CONNECTED_RELEASE__ && !featured && ((!patient && ['confirmed','completed'].includes(item.status)) || item.hasPrescription) &&
          <button className="secondary" onClick={()=>open('chart',item)}>{item.hasPrescription?'View approved prescription':'Assessment and prescription'}</button>}
        {__CONNECTED_RELEASE__ && patient && !featured && (item.status==='completed'||item.hasPrescription) && <button className="link" onClick={()=>
          open('book',{id:item.therapist,name:item.partner,followUpOf:item.id})}>Book follow-up</button>}
        {canCall && (
          <button className="primary" onClick={() => open('call', item)}>
            <Video />
            Join call
          </button>
        )}
        {item.status === 'requested' && !patient && (
          <button className="primary" onClick={() => open('accept', item)}>
            <Check />
            Confirm
          </button>
        )}
        {item.status === 'confirmed' && !patient && (
          <button className="secondary" onClick={() => open('summary', item)}>
            Complete visit
          </button>
        )}
        {active(item) && !featured && (
          <button className="link danger" onClick={() => open('cancel', item)}>
            {!patient && item.status === 'requested' ? 'Decline' : 'Cancel'}
          </button>
        )}
        {featured && !canCall && (patient || item.status === 'confirmed') && <Details />}
      </div>
    </article>
  )
}
function Details() {
  const { go } = useStudio()
  return (
    <button className="link" onClick={() => go('Appointments')}>
      View details <ArrowRight />
    </button>
  )
}

export function StatusForm({ mode, item }) {
  const { close, save, go, setPeer } = useStudio()
  const [note, writeNote] = useState('')
  const [reschedule, setReschedule] = useState(false)
  const [status, title] = {
    cancel: ['cancelled', 'Cancel appointment'],
    accept: ['confirmed', 'Confirm appointment'],
    summary: reschedule ? ['reschedule requested', 'Request new time'] : ['completed', 'Complete visit'],
  }[mode]
  return (
    <Modal title={title} close={close}>
      <Form
        label={title}
        icon={mode === 'cancel' ? X : Check}
        submit={async (fields) => {
          await save('status', { summary: fields.summary, id: item.id, status }, 'Appointment ' + status)
          close()
          if (__CONNECTED_RELEASE__ && status === 'completed' && fields.reviewPlan === 'on') {
            setPeer(item.patient)
            go('Patients')
          }
        }}
      >
        <p>
          {item.partner} · {fullDate(item.start)} IST
        </p>
        <div>
          {types[item.kind][0]} · {item.reason}
        </div>
        {item.address && <div>{item.address}</div>}
        {mode === 'summary' && (
          <>
            {__CONNECTED_RELEASE__ && <fieldset className="visit-outcomes"><legend>Visit outcome</legend>
              {[['Visit completed', 'Consultation completed.'], ['Follow-up needed', 'Consultation completed. Please arrange a follow-up visit.'], ['Reschedule', 'Please request a new appointment time.']].map(([label, value]) =>
                <button type="button" key={label} className="secondary small" onClick={() => { setReschedule(label === 'Reschedule'); writeNote(value) }}>{label}</button>)}
            </fieldset>}
            {reschedule && <p>This releases the original time. The patient can book a new appointment.</p>}
            <label>Notes shared with the patient
              <textarea required name="summary" maxLength="800" value={note} onChange={e => writeNote(e.target.value)}/>
            </label>
            {__CONNECTED_RELEASE__ && !reschedule && <label className="intake-consent">
              <input type="checkbox" name="reviewPlan" />Open this patient’s exercise plan after completing the visit
            </label>}
          </>
        )}
        {mode === 'cancel' && (
          <p>This releases the time for both people and closes any open call.</p>
        )}
      </Form>
    </Modal>
  )
}
export function Appointments() {
  const { data, patient } = useStudio()
  const [filter, pick] = useState('Open')
  const visits = data.bookings.filter((b) => (filter === 'Open' ? active(b) : !active(b)))
  if (filter === 'History') visits.reverse()
  return (
    <section className="panel">
      <div className="bar wrap">
        <div className="switch">
          {['Open', 'History'].map((v) => (
            <button key={v} aria-pressed={filter === v} onClick={() => pick(v)}>
              {v}
            </button>
          ))}
        </div>
        <small>All times in India · IST</small>
      </div>
      {visits.length ? (
        visits.map((i) => <Visit key={i.id} item={i} />)
      ) : (
        <Empty>
          {filter === 'History'
            ? 'Completed and cancelled visits will appear here.'
            : 'No open appointments.'}
          {patient && filter === 'Open' && <BookButton />}
        </Empty>
      )}
    </section>
  )
}
