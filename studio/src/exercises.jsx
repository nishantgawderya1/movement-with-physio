import { Recovery } from './recovery'
import { PatientBrief } from './consultation'
import { useState, useEffect, useRef } from 'react'
import {
  Play,
  Check,
  Camera,
  ScanLine,
  Square,
  Maximize,
  Minimize,
  PenLine,
  RotateCcw,
  ChevronRight,
  PersonStanding,
  BicepsFlexed,
  Armchair,
  Plus,
  Archive,
  MessageCircle,
} from 'lucide-react'
import { exercises, startMotion } from '/motion/index.js'
import { bodyAreas, movements, movementById } from '../../connect/catalogue.mjs'
import { Avatar, dayStart, dayKey, deviceApp, Empty, Form, fullDate, Modal, today, useStudio, when } from './common'
import { InvitationList } from './invitations'

const icons = { curl: BicepsFlexed, raise: PersonStanding, knee: Armchair }
export const exercise = (id) => __CONNECTED_RELEASE__ ? movementById(id) : exercises.find(item => item.id === id)
export function sourceLabel(source) {
  if (source === 'camera') return 'Camera'
  if (source === 'manual') return 'Manual'
  if (!__CONNECTED_RELEASE__ && source === 'replay') return 'Sample replay'
  if (!__CONNECTED_RELEASE__ && source === 'sample') return 'Example'
  return 'Unknown source'
}
export const completed = (plan, results) =>
  results.filter(r => r.plan === plan.id && today(r.at) && r.source !== 'replay')
    .reduce((count,r) => count + r.reps, 0) >= plan.reps
export function PlanList({ plans, showArea = true }) {
  const { open, patient, data } = useStudio()
  return (
    <div>
      {plans.length ? (
        plans.map((p) => {
          const Icon = icons[p.exercise] || PersonStanding,
            done = completed(p, data.results)
          return (
            <article key={p.id} className="plan row">
              <div className={'type-icon ' + p.exercise}>
                <Icon />
              </div>
              <div className="grow">
                {__CONNECTED_RELEASE__ && showArea && <small>{exercise(p.exercise)?.region}</small>}
                <h3>{exercise(p.exercise).name}</h3>
                <p>
                  {p.reps} {p.reps === 1 ? 'rep' : 'reps'} daily{done ? ' · Completed today' : ''}
                </p>
                {p.instructions && <p className="note">{p.instructions}</p>}
              </div>
              {patient ? (
                <button className="secondary small" onClick={() => open('track', p)}>
                  {done ? 'Repeat' : 'Start'}
                  <ChevronRight />
                </button>
              ) : (
                <button
                  className="icon"
                  aria-label={'Retire ' + exercise(p.exercise).name}
                  onClick={() => open('retire', p)}
                >
                  <Archive />
                </button>
              )}
            </article>
          )
        })
      ) : (
        <Empty>
          {patient
            ? 'Your exercises will appear here when your therapist assigns a plan.'
            : 'No active exercises for this patient.'}
        </Empty>
      )}
    </div>
  )
}

export function ExercisePlan() {
  const { data, go } = useStudio()
  const [filter, setFilter] = useState('All')
  const plans = data.plans.filter(p => p.active)
  const finished = plans.filter(p => completed(p, data.results))
  const visible = filter === 'All' ? plans : plans.filter(p => completed(p, data.results) === (filter === 'Completed'))
  return <section className="panel exercise-library">
    <div className="section-head"><h2>Daily plan</h2>
      <button className="link" onClick={() => go('Progress')}>Practice history <ChevronRight/></button>
    </div>
    {plans.length > 0 && <>
      <p>{finished.length} of {plans.length} exercises completed today.</p>
      <div className="queue-filters" aria-label="Filter exercises">{['All','To do','Completed'].map(value =>
        <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div>
    </>}
    {plans.length && !visible.length ? <Empty>{filter === 'Completed' ? 'No exercises completed today.' : 'Your daily plan is complete.'}</Empty> :
      __CONNECTED_RELEASE__ && visible.length ? bodyAreas.map(area => {
        const group = visible.filter(plan => exercise(plan.exercise)?.region === area)
        return group.length > 0 && <section key={area} className="plan-area" aria-label={area}>
          <h3>{area}</h3><PlanList plans={group} showArea={false}/>
        </section>
      }) : <PlanList plans={visible}/>}
  </section>
}

export function Assignment({ peer }) {
  const { close, save } = useStudio()
  const [area, setArea] = useState('')
  const [selected, select] = useState(__CONNECTED_RELEASE__ ? '' : 'curl')
  return (
    <Modal title="Assign exercise" close={close}>
      <Form
        label={peer.shareInChat ? "Assign and share in chat" : "Send to patient"}
        retryable={__CONNECTED_RELEASE__}
        submit={async (fields, requestId) => {
          await save(
            'assign',
            { ...fields, patient: peer.id, reps: +fields.reps, requestId, shareInChat: peer.shareInChat },
            'Exercise assigned to ' + peer.name,
          )
          close()
        }}
      >
        <div className="row">
          <Avatar name={peer.name} />
          <b>{peer.name}</b>
        </div>
        {__CONNECTED_RELEASE__ && <label>Body area
          <select aria-label="Body area" value={area} onChange={event => { setArea(event.target.value); select('') }}>
            <option value="">All body areas</option>
            {bodyAreas.map(region => <option key={region}>{region}</option>)}
          </select>
        </label>}
        <label>
          Movement
          <select aria-label="Movement" name="exercise" required value={selected} onChange={event => select(event.target.value)}>
            {__CONNECTED_RELEASE__ && <option disabled value="">Choose a movement</option>}
            {(__CONNECTED_RELEASE__ ? movements.filter(item => !area || item.region === area) : exercises).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </label>
        {__CONNECTED_RELEASE__ && selected && <Demonstration key={selected} item={exercise(selected)}/>}
        <label>
          Daily repetitions
          <input name="reps" type="number" min="1" max="30" required defaultValue={__CONNECTED_RELEASE__ ? '' : '4'} />
        </label>
        <label>
          Instructions <small>(optional)</small>
          <textarea
            name="instructions"
            maxLength="300"
            placeholder="What should the patient focus on?"
          />
        </label>
        {__CONNECTED_RELEASE__ && <details className="exercise-references"><summary>Therapist video references</summary>
          <p>Review a demonstration before choosing what to prescribe.</p>
          <a href="https://www.ouh.nhs.uk/physiotherapy/outpatients/videos/" target={deviceApp ? "_self" : "_blank"} rel="noreferrer">Oxford University Hospitals exercise videos</a>
        </details>}
        <p className="muted">
          Assigning the same exercise again replaces its target. Previous results stay in the history.
        </p>
      </Form>
    </Modal>
  )
}
export function Retire({ plan }) {
  const { save, close } = useStudio()
  return (
    <Modal title="Retire exercise" close={close}>
      <Form
        label="Remove from plan"
        submit={async () => {
          await save('retire', { id: plan.id }, 'Plan updated')
          close()
        }}
      >
        <p>
          Remove {exercise(plan.exercise).name.toLowerCase()} from the daily plan? Previous results will
          stay in the history.
        </p>
      </Form>
    </Modal>
  )
}

// Rehearsal assets and copy are dropped from the connected release.
function rehearsalMode(mode) {
  if (__CONNECTED_RELEASE__ || (mode !== 'inference' && mode !== 'replay')) return null
  const model = mode === 'inference'
  return {
    title: model ? 'Sample analysis' : null,
    source: 'replay',
    canvas: 'Sample motion replay',
    status: model ? 'Pose model · Sample animation' : 'Sample replay',
    review: model ? 'Model estimate from animation' : 'Sample replay',
    submit: 'Save as replay',
    saved: 'Replay saved separately',
    notice: 'Excluded from daily completion and personal results.',
  }
}

// The points highlight the three landmarks used for this exercise.
const frames = {
  raise: {
    head: [51, 20],
    body: 'M41 37 Q51 31 62 37 L60 66 Q51 71 43 66 Z M41 37 L29 54 L22 57 M43 66 L41 84 M60 66 L65 84 M73 50 L78 58',
    joints: [[60, 66], [62, 37], [73, 50]],
  },
  curl: {
    head: [49, 20],
    body: 'M46 34 Q54 32 57 39 L57 66 Q49 71 41 65 Z M41 65 L36 84 M56 66 L59 84',
    joints: [[52, 38], [57, 58], [73, 55]],
  },
  knee: {
    head: [43, 17],
    body: 'M39 29 Q43 26 48 31 L48 46 L60 49 M39 29 L38 54 M69 78 L79 78 M33 44 L33 62 L58 62 M36 62 L35 82 M56 62 L57 82',
    joints: [[42, 55], [67, 55], [69, 78]],
  },
}

function SourceLink({ href, children }) {
  return <a href={href} target={deviceApp ? '_self' : '_blank'} rel="noreferrer">{children}</a>
}

function Demonstration({ item }) {
  const [failed, setFailed] = useState(false)
  if (!item.reference) return null
  if (!item.video) return <div className="movement-reference">
    <SourceLink href={item.reference}>Watch demonstration ↗</SourceLink>
    <small>{item.publisher}</small>
  </div>
  return <figure className="movement-demo">
    <video controls playsInline preload="none" poster={item.poster} src={item.video}
      aria-label={item.name + ' demonstration'} onError={() => setFailed(true)}/>
    {failed && <p role="status">Video unavailable. <SourceLink href={item.reference}>Watch at the source</SourceLink></p>}
    <figcaption><details><summary>Video credits</summary>
      <p>{item.credit} Encoded as MP4 for Revive.</p>
      <SourceLink href={item.reference}>Original and full credits</SourceLink> · <SourceLink href={item.licenseUrl}>{item.license}</SourceLink>
    </details></figcaption>
  </figure>
}

function CameraSetup({ item }) {
  const frame = frames[item.id]
  return (
    <section className="camera-setup" aria-label="Camera setup">
      <svg viewBox="0 0 100 96" aria-hidden="true" fill="none">
        <path className="frame-corners" d="M12 25V10H27 M73 10H88V25 M88 71V86H73 M27 86H12V71" />
        <g className="frame-body">
          <circle cx={frame.head[0]} cy={frame.head[1]} r="7" />
          <path d={frame.body} />
        </g>
        <polyline className="frame-limb" points={frame.joints.map(point => point.join(',')).join(' ')} />
        {frame.joints.map(([x, y]) => <circle className="frame-joint" key={x + ',' + y} cx={x} cy={y} r="3.4" />)}
      </svg>
      <div>
        <h3>Camera setup</h3>
        <p>{item.setup}</p>
      </div>
    </section>
  )
}

export function Tracker({ plan }) {
  const { data, close, save } = useStudio()
  const item = exercise(plan.exercise)
  const [mode, setMode] = useState(''),
    [stats, report] = useState({}),
    [error, fail] = useState(''),
    [review, finish] = useState(false)
  const [fillPreview, setFillPreview] = useState(false)
  const [previewReady, setPreviewReady] = useState(false)
  const video = useRef(),
    canvas = useRef()
  function reset(next) {
    setFillPreview(false)
    setPreviewReady(false)
    setMode(next)
    report({})
    fail('')
    finish(next === 'manual')
  }
  useEffect(() => {
    if (!mode || review || error) return
    let active = true
    const tracker = startMotion({
      exercise: item.id,
      target: !__CONNECTED_RELEASE__ && mode === 'inference' ? 1 : plan.reps,
      video: video.current,
      canvas: canvas.current,
      mode,
      onFrame: (s) => {
        if (active) {
          report(s)
          if (s.done) finish(true)
        }
      },
      onError: (m) => {
        if (active) fail(m)
      },
    })
    const stop = () => {
      active = false
      tracker.stop()
    }
    window.addEventListener('pagehide', stop)
    return () => {
      stop()
      window.removeEventListener('pagehide', stop)
    }
  }, [mode, review, error, plan.id, item.id])
  const rehearsal = rehearsalMode(mode)
  const live = mode === 'camera' && !review && !error
  let trackerStatus = previewReady ? 'Preparing motion tracking' : 'Starting camera'
  if (stats.stalled) trackerStatus = 'Feed paused'
  else if (stats.cue) trackerStatus = stats.angle == null ? 'Finding joints' : 'Joints in view'
  return (
    <Modal
      title={
        rehearsal?.title && !error
          ? item.name + ' · ' + rehearsal.title
          : item.name + ' · ' + plan.reps + (plan.reps === 1 ? ' rep' : ' reps')
      }
      close={close}
      wide={!!mode && !review && !error}
      fullScreen={live}
    >
      {!mode || error ? (
        <div className="stack">
          {error && <p role="alert">{error}</p>}
          {plan.instructions && (
            <p>
              <b>Therapist note</b> · {plan.instructions}
            </p>
          )}
          {__CONNECTED_RELEASE__ && <Demonstration item={item}/>}
          {(!__CONNECTED_RELEASE__ || item.tracked) && <><CameraSetup item={item} />
          <p className="muted">
            Rest your device on a steady surface. Video stays on this device. After your set, you
            can review the count and choose whether to share it with your therapist.
          </p>
          <button className="primary" onClick={() => reset('camera')}>
            <Camera />
            Start camera
          </button></>}
          {!__CONNECTED_RELEASE__ && (
            <>
              <button className="secondary" onClick={() => reset('replay')}>
                <Play />
                Try sample replay
              </button>
              {item.id === 'raise' && (
                <button className="secondary" onClick={() => reset('inference')}>
                  <ScanLine />
                  Run pose model on one sample rep
                </button>
              )}
            </>
          )}
          <button className={__CONNECTED_RELEASE__ ? 'secondary' : 'link'} onClick={() => reset('manual')}>
            <PenLine />
            Log by hand
          </button>
        </div>
      ) : review ? (
        <Form
          label={rehearsal?.submit || 'Save result'}
          icon={Check}
          retryable={typeof data.paired === 'boolean'}
          submit={async (f, requestId) => {
            await save(
              'record',
              {
                plan: plan.id,
                requestId,
                reps: stats.reps || +f.reps,
                tempo: stats.tempo,
                range: stats.range,
                source: rehearsal?.source || mode,
                pain: f.pain ? +f.pain : null,
                note: f.note,
              },
              rehearsal?.saved || 'Practice saved',
            )
            close()
          }}
        >
          {!rehearsal && (
            <div className="review-summary">
              <h3>{mode === 'manual' ? 'Your own count' : 'Camera estimate'}</h3>
              <p>{mode === 'manual'
                ? 'Enter the repetitions you completed. Saving shares your count and feedback with your therapist.'
                : 'Review your measured repetitions, average range and time per rep before sharing with your therapist.'}</p>
            </div>
          )}
          {rehearsal && (
            <p className="notice">
              {rehearsal.review} · {rehearsal.notice}
            </p>
          )}
          {mode === 'manual' ? (
            <label>
              Repetitions completed
              <input
                type="number"
                name="reps"
                min="1"
                max={plan.reps}
                defaultValue={__CONNECTED_RELEASE__ ? undefined : plan.reps}
                placeholder={__CONNECTED_RELEASE__ ? 'Enter your count' : undefined}
                required
              />
            </label>
          ) : (
            <Readings stats={stats} />
          )}
          {!rehearsal && (
            <label>
              Pain after practice <small>(optional, 0 to 10)</small>
              <input type="number" name="pain" min="0" max="10" />
            </label>
          )}
          <label>
            Note for your therapist <small>(optional)</small>
            <textarea name="note" maxLength="300" />
          </label>
          <button type="button" className="link" onClick={() => reset('')}>
            <RotateCcw />
            Start over
          </button>
          {__CONNECTED_RELEASE__ && mode === 'camera' && <button type="button" className="link" onClick={()=>reset('manual')}>Use my own count</button>}
        </Form>
      ) : (
        <div className={live ? 'live-practice' : 'stack'}>
          <div className={live ? 'camera-stage' : 'tracking'} data-fill={live && fillPreview}>
            <video ref={video} muted playsInline hidden={!live} aria-hidden="true" onPlaying={() => setPreviewReady(true)} />
            <canvas
              ref={canvas}
              width="960"
              height="540"
              aria-label={
                (rehearsal?.canvas || 'Live movement tracking') +
                (stats.angle == null ? '' : ', angle ' + stats.angle + ' degrees')
              }
            />
            {live && (
              <button
                className="camera-fit"
                onClick={() => setFillPreview(!fillPreview)}
                type="button"
              >
                {fillPreview ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
                {fillPreview ? 'Fit full frame' : 'Fill preview'}
              </button>
            )}
          </div>
          <div className={live ? 'camera-controls' : 'stack'}>
            {live ? (
              <div className="camera-feedback">
                <div>
                  <small className="camera-state" role="status">{trackerStatus}</small>
                  <b aria-live="polite">{stats.cue || (previewReady ? 'Move into view while tracking starts…' : 'Getting your camera ready…')}</b>
                </div>
                <div className="camera-count" aria-label={`${stats.reps || 0} of ${plan.reps} repetitions`}>
                  <strong>{stats.reps || 0}<span> / {plan.reps}</span></strong>
                  <small>Reps</small>
                </div>
              </div>
            ) : (
              <>
                <div className="bar wrap">
                  <b>{stats.cue || 'Preparing the tracker…'}</b>
                  <small role="status" className="tracker-state">{rehearsal?.status || trackerStatus}</small>
                </div>
                <Readings stats={stats} live />
              </>
            )}
            <div className={live ? 'camera-actions' : 'row wrap'}>
              {__CONNECTED_RELEASE__ && live && (stats.angle == null || stats.stalled) && <button type="button" className="secondary" onClick={()=>reset('manual')}>Log by hand</button>}
              <button className="secondary" onClick={() => reset('')}>
                {live && <Square aria-hidden="true" />} Stop
              </button>
              <button className="primary" disabled={!stats.reps} onClick={() => finish(true)}>
                Review result
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}

function Readings({ stats, live }) {
  return (
    <div className="readings">
      {[
        [stats.reps || 0, 'Reps'],
        ...(live ? [[stats.side ? (stats.side === 'left' ? 'Left' : 'Right') : '—', 'Side']] : []),
        [degrees(stats.range), 'Range'],
        [seconds(stats.tempo), 'Sec / rep'],
      ].map(([value, label]) => (
        <div key={label}>
          <strong>{value}</strong>
          <small>{label}</small>
        </div>
      ))}
    </div>
  )
}
const degrees = (v) => (v == null ? '—' : Math.round(v) + '°')
const seconds = (v) => (v == null ? '—' : Number(v).toFixed(1))

export function Week({ results }) {
  const days = Array.from({ length: 7 }, (_, i) => dayStart() - (6 - i) * 86400000)
  const totals = days.map((day) =>
    results
      .filter((r) => r.source !== 'replay' && dayKey(day) === dayKey(r.at))
      .reduce((sum, r) => sum + r.reps, 0),
  )
  const peak = Math.max(...totals, 1)
  const hasPractice = totals.some(Boolean)
  return (
    <div className="week">
      <h2>Weekly activity</h2>
      <p>{hasPractice ? 'Repetitions over the last seven days' : 'Your saved repetitions will appear here as you practice.'}</p>
      {__CONNECTED_RELEASE__ && hasPractice && <div className="week-totals">
        <span><strong>{totals.reduce((sum,n) => sum+n, 0)}</strong> reps</span>
        <span><strong>{totals.filter(n => n > 0).length} / 7</strong> days practised</span>
      </div>}
      {(!__CONNECTED_RELEASE__ || hasPractice) && <div className={'plot' + (hasPractice ? '' : ' no-activity')} aria-label="Repetitions by day">
        {days.map((d, i) => (
          <div key={d} className={i === 6 ? 'current' : ''}>
            <b>{totals[i]}</b>
            <div className="column" style={{ height: Math.max(3, (totals[i] / peak) * 94) }} />
            <small>{when(d, { weekday: 'short' })}</small>
          </div>
        ))}
      </div>}
    </div>
  )
}

export function History({ results }) {
  const { patient, go } = useStudio()
  function discuss(result) {
    const name = exercise(result.exercise).name
    const session = fullDate(result.at) + ' IST'
    const text = patient
      ? 'I have a question about my ' + name.toLowerCase() + ' practice on ' + session + '. '
      : 'I reviewed your ' + name.toLowerCase() + ' practice on ' + session + '. '
    go('Messages', { peerId: patient ? result.therapist : result.patient, text })
  }
  return (
    <div className="history">
      <h2>Practice history</h2>
      {!results.length ? (
        <Empty>Saved practice sessions will appear here.</Empty>
      ) : (
        results.map((r) => (
          <article key={r.id}>
            <div className="bar wrap">
              <h3>{exercise(r.exercise).name}</h3>
              <small>
                {fullDate(r.at)} · {sourceLabel(r.source)}
              </small>
            </div>
            <p>
              {r.reps} of {r.target} {r.target === 1 ? 'rep' : 'reps'}
              {r.range != null && ' · ' + degrees(r.range) + ' range'}
              {r.tempo != null && ' · ' + seconds(r.tempo) + ' s/rep'}
              {r.pain != null && ' · Pain ' + r.pain + '/10'}
            </p>
            {r.note && <p className="note">{r.note}</p>}
            {__CONNECTED_RELEASE__ && (
              <button type="button" className="link" onClick={() => discuss(r)}>
                <MessageCircle aria-hidden="true" />
                Discuss this result
              </button>
            )}
          </article>
        ))
      )}
    </div>
  )
}
export function Patients() {
  const fileHeading = useRef(null)
  const { data, peer, setPeer, open, go } = useStudio()
  const [query, setQuery] = useState('')
  const roster = data.contacts.filter(c => c.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  if (__CONNECTED_RELEASE__ && !peer)
    return (
      <div className="stack">
        <InvitationList />
        <section className="panel">
          <h2>Patient list</h2>
          <Empty>Your patients will appear here when they accept their invitations.</Empty>
        </section>
      </div>
    )
  if (!peer)
    return (
      <section className="panel">
        <Empty>
          Confirm a patient’s first appointment to start their care plan.
          <button className="link" onClick={() => go('Appointments')}>View appointments</button>
        </Empty>
      </section>
    )
  const plans = data.plans.filter((p) => p.patient === peer.id && p.active)
  const results = data.results.filter((r) => r.patient === peer.id)
  return (
    <div className="directory">
      <div className="stack patient-roster">
        <div className="panel compact">
          <h2>{__CONNECTED_RELEASE__ ? 'Patient roster' : 'Patients'}</h2>
          {__CONNECTED_RELEASE__ && data.contacts.length > 1 && <input className="care-search" type="search" aria-label="Search patients" placeholder="Search patients" value={query} onChange={e => setQuery(e.target.value)} />}
          {!roster.length && <p role="status">No matching patients.</p>}
          {roster.map((c) => (
            <button
              key={c.id}
              className="person"
              aria-pressed={peer.id === c.id}
              onClick={() => {
                setPeer(c.id)
                if (matchMedia('(max-width: 770px)').matches) fileHeading.current?.focus()
              }}
            >
              <Avatar name={c.name} />
              {c.name}
            </button>
          ))}
        </div>
        {__CONNECTED_RELEASE__ && <InvitationList />}
      </div>
      <div className="stack">
        <section className="panel">
          <div className="bar wrap">
            <h2 ref={fileHeading} tabIndex={-1}>{peer.name}</h2>
            <button className="link" onClick={() => go('Messages', { peerId: peer.id, text: '' })}>
              <MessageCircle />
              Message
            </button>
          </div>
          {peer.goal && <p>Goal · {peer.goal}</p>}
          {__CONNECTED_RELEASE__ && <Recovery key={'recovery-'+peer.id} patient={peer.id} />}
          {__CONNECTED_RELEASE__ && <PatientBrief key={peer.id} patient={peer.id} />}
          <div className="bar wrap divided">
            <h3>Current plan</h3>
            <button className="primary small" onClick={() => open('assign', peer)}>
              <Plus />
              Assign exercise
            </button>
          </div>
          <PlanList plans={plans} />
        </section>
        <section className="panel">
          <History results={results} />
        </section>
      </div>
    </div>
  )
}
