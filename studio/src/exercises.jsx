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
  Volume2,
  VolumeX,
} from 'lucide-react'
import { exercises, startMotion } from '/motion/index.js'
import { framePrompt } from '../public/motion/prompts.js'
import { openCoachVoice } from '../public/motion/voice.js'
import './camera-practice.css'
import { bodyAreas, movements, movementById } from '../../connect/catalogue.mjs'
import { api, putPiece, Avatar, CareSearch, dayStart, dayKey, deviceApp, Empty, Form, fullDate, Modal, today, useStudio, when } from './common'
import { uploadClip } from './clip-upload.mjs'
import { TestResult, timer, Video, warningText } from './test-clip'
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
                  {p.reps} {p.reps === 1 ? 'rep' : 'reps'} daily{p.test ? ' · Recorded test' : ''}{done ? ' · Completed today' : ''}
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
            { ...fields, patient: peer.id, reps: +fields.reps,
              ...(__CONNECTED_RELEASE__ && { shoulderHeightCue: fields.shoulderHeightCue === 'on', test: fields.test === 'on' }),
              requestId, shareInChat: peer.shareInChat },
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
        {__CONNECTED_RELEASE__ && exercise(selected)?.shoulderHeightCue && <label className="intake-consent">
          <input type="checkbox" name="shoulderHeightCue" />
          Cue the patient to lower their hand if the camera sees it above shoulder height.
        </label>}
        {__CONNECTED_RELEASE__ && exercise(selected)?.tracked && <label className="intake-consent">
          <input type="checkbox" name="test" />
          Ask for a recorded test
        </label>}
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
    <video controls playsInline preload="none" src={item.video}
      aria-label={item.name + ' demonstration'} onError={() => setFailed(true)}/>
    {failed && <p role="status">Video unavailable. <SourceLink href={item.reference}>Watch at the source</SourceLink></p>}
    <figcaption><details><summary>Video credits</summary>
      <p>{item.credit} Encoded as MP4 for Revive.</p>
      <SourceLink href={item.reference}>Original and full credits</SourceLink> · <SourceLink href={item.licenseUrl}>{item.license}</SourceLink>
    </details></figcaption>
  </figure>
}

function CameraSetup({ item }) {
  return (
    <section className="practice-setup" aria-label="Camera setup">
      <h3>Position your phone</h3>
      <p>{item.setup}</p>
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
  const voice = useRef(null)
  const [sound, setSound] = useState('off')
  const video = useRef(),
    canvas = useRef()
  // A recorded test keeps its clip here until the patient presses Send.
  const testing = __CONNECTED_RELEASE__ && plan.test === true
  const [recording, setRecording] = useState(null),
    [clip, keepClip] = useState(null),
    [discarding, askDiscard] = useState(false),
    [saving, setSaving] = useState(false),
    [unsent, setUnsent] = useState(false)
  const attempt = useRef(0)
  // Closing the dialog abandons any upload still running.
  useEffect(() => () => { attempt.current++ }, [])
  const recorded = testing && mode === 'camera' && recording === true
  const noVideo = clip?.empty === true
  const holding = Boolean(clip?.blob) || (review && recorded && !noVideo)
  useEffect(() => {
    if (!holding) return
    // Backgrounding the app must not close a review.
    const keepOpen = (event) => event.preventDefault()
    window.addEventListener('revive:background', keepOpen)
    return () => window.removeEventListener('revive:background', keepOpen)
  }, [holding])
  function requestClose() {
    if (saving) return
    if ((recorded && !noVideo) || clip?.blob) askDiscard(true)
    else close()
  }
  function silence() {
    voice.current?.close()
    voice.current = null
    setSound('off')
  }
  function toggleVoice() {
    if (voice.current) return silence()
    setSound('on')
    voice.current = openCoachVoice(() => {
      voice.current = null
      setSound('unavailable')
    })
  }
  useEffect(() => {
    const hidden = () => { if (document.hidden) silence() }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      voice.current?.close()
    }
  }, [])
  function reset(next) {
    silence()
    attempt.current++
    keepClip(null)
    setRecording(null)
    askDiscard(false)
    setUnsent(false)
    setFillPreview(false)
    setPreviewReady(false)
    setMode(next)
    report(next === 'manual' && stats.reps ? { suggestedReps: stats.reps } : {})
    fail('')
    finish(next === 'manual')
  }
  useEffect(() => {
    if (!mode || review || error) return
    let active = true
    const current = attempt.current
    const tracker = startMotion({
      record: testing && mode === 'camera',
      onRecording: (ok) => { if (active) setRecording(ok) },
      // Arrives after the camera stops, when this effect has already been cleaned up.
      onClip: (made) => {
        if (attempt.current === current)
          keepClip(made ? { ...made, requestId: crypto.randomUUID() } : { empty: true })
      },
      exercise: item.id,
      target: !__CONNECTED_RELEASE__ && mode === 'inference' ? 1 : plan.reps,
      shoulderHeightCue: plan.shoulderHeightCue,
      video: video.current,
      canvas: canvas.current,
      mode,
      onFrame: (s) => {
        if (active) {
          if (mode === 'camera') {
            if (s.done) voice.current?.finish()
            else voice.current?.update(framePrompt(item, s), performance.now())
          }
          report(s)
          if (s.done) finish(true)
        }
      },
      onError: (m) => {
        if (!active) return
        silence()
        setRecording(null)
        askDiscard(false)
        fail(m)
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
  }, [mode, review, error, plan.id, plan.reps, plan.shoulderHeightCue, item.id, testing])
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
      close={requestClose}
      wide={!!mode && !review && !error}
      fullScreen={live}
    >
      {discarding && (
        <div className="notice discard-prompt" role="alertdialog" aria-label="Discard this recording?">
          <p>Discard this recording?</p>
          <div className="row wrap">
            <button type="button" className="secondary" onClick={() => askDiscard(false)}>Keep it</button>
            <button type="button" className="secondary" onClick={close}>Discard and close</button>
          </div>
        </div>
      )}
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
            Follow the range your therapist gave you. If a rep is missed, you can log it by hand.
            {!testing && ' Video stays on this device.'}
          </p>
          {testing && <p className="notice">If you press Send, your therapist can watch this video. It is deleted after 30 days.</p>}
          {plan.shoulderHeightCue && <p>Your therapist enabled a cue if your hand passes shoulder height.</p>}
          <button className="primary" onClick={() => reset('camera')}>
            <Camera />
            {testing ? 'Record test' : 'Start camera'}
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
          label={rehearsal?.submit || (recorded ? 'Send to therapist' : 'Save result')}
          icon={Check}
          retryable={typeof data.paired === 'boolean'}
          submit={async (f, requestId) => {
            const current = attempt.current
            const discarded = () => attempt.current !== current
            let sent
            if (recorded) {
              if (noVideo) throw new Error('There is no video to send.')
              if (!clip) throw new Error('Your video is still being prepared. Try again in a moment.')
              const id = await uploadClip({ blob: clip.blob, mime: clip.mime, plan: plan.id,
                requestId: clip.requestId, call: api, put: putPiece, cancelled: discarded })
                .catch((error) => { setUnsent(true); throw error })
              if (id === null) return
              // From here the result is being saved and can no longer be discarded.
              setSaving(true)
              sent = { test: true, clip: id, flags: clip.flags, flagTotals: clip.flagTotals }
            }
            try {
              await save(
              'record',
              {
                plan: plan.id,
                requestId,
                reps: mode === 'manual' ? +f.reps : stats.reps || 0,
                tempo: stats.tempo ?? null,
                range: stats.range ?? null,
                ...sent,
                source: rehearsal?.source || mode,
                pain: f.pain ? +f.pain : null,
                note: f.note,
              },
              sent ? 'Test sent to your therapist' : rehearsal?.saved || 'Practice saved',
              )
            } catch (error) {
              if (sent) setUnsent(true)
              throw error
            } finally {
              setSaving(false)
            }
            if (!discarded()) close()
          }}
        >
          {recorded && (noVideo ? <p role="alert">The video could not be recorded.</p> : clip
            ? <Video blob={clip.blob} flags={clip.flags} totals={clip.flagTotals} />
            : <p role="status">Preparing your video…</p>)}
          {recorded && (noVideo || unsent) && (
            <button type="button" className="secondary" disabled={saving} onClick={() => reset('manual')}>
              Save without video
            </button>
          )}
          {!rehearsal && (
            <div className="review-summary">
              <h3>{mode === 'manual' ? 'Your own count' : 'Camera estimate'}</h3>
              <p>{mode === 'manual'
                ? 'Enter the repetitions you completed. Saving shares your count and feedback with your therapist.'
                : 'The angle is an estimate from this camera view. Check the count before you share it with your therapist.'}</p>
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
                defaultValue={stats.suggestedReps ?? (__CONNECTED_RELEASE__ ? undefined : plan.reps)}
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
          <button type="button" className="link" disabled={saving} onClick={() => reset('')}>
            <RotateCcw />
            {recorded ? 'Discard recording' : 'Start over'}
          </button>
          {__CONNECTED_RELEASE__ && mode === 'camera' && !recorded && <button type="button" className="link" onClick={()=>reset('manual')}>Use my own count</button>}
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
              <div className="practice-tools">
              <button type="button" className="practice-audio" aria-pressed={sound === 'on'} onClick={toggleVoice}>
                {sound === 'on' ? <Volume2 aria-hidden="true"/> : <VolumeX aria-hidden="true"/>}
                {sound === 'on' ? 'Voice on' : 'Voice off'}
              </button>
              <button
                className="camera-fit"
                onClick={() => setFillPreview(!fillPreview)}
                type="button"
              >
                {fillPreview ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
                {fillPreview ? 'Fit full frame' : 'Fill preview'}
              </button>
              </div>
            )}
          </div>
          <div className={live ? 'camera-controls' : 'stack'}>
            {live ? (
              <div className="camera-feedback" role="region" aria-label="Movement cue and repetitions" tabIndex={0}>
                <div>
                  <small className="camera-state" role="status">{trackerStatus}</small>
                  <b aria-live="polite">{stats.cue ? framePrompt(item, stats) : (previewReady ? 'Move into view.' : 'Starting your camera…')}</b>
                  {sound === 'unavailable' && <small role="status">Voice unavailable. Follow the on-screen cue.</small>}
                  {recorded && <small className="recording-timer">Recording {timer(stats.seconds || 0)}</small>}
                  {stats.warnings?.map((code) => <small key={code} className="camera-warning" role="status">{warningText[code]}</small>)}
                  {testing && recording === false && <small role="status">This browser can’t record video. You can still practise and save your numbers.</small>}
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
              {__CONNECTED_RELEASE__ && live && <button type="button" className="secondary" onClick={()=>reset('manual')}>Log by hand</button>}
              <button className="secondary" onClick={() => reset('')}>
                {live && !recorded && <Square aria-hidden="true" />} {recorded ? 'Cancel' : 'Stop'}
              </button>
              <button className="primary" disabled={!recorded && !stats.reps} onClick={() => { silence(); finish(true) }}>
                {recorded ? <><Square aria-hidden="true" /> Stop</> : 'Review result'}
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
  const { patient, go, save } = useStudio()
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
            {__CONNECTED_RELEASE__ && r.test && <TestResult result={r}
              remove={patient ? () => save('clipdelete', { result: r.id }, 'Video deleted') : null} />}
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
          {__CONNECTED_RELEASE__ && data.contacts.length > 1 && <CareSearch label="Search patients" value={query} onChange={setQuery} />}
          {!roster.length && <p role="status">No matching patients.</p>}
          {roster.map((c) => (
            <button
              key={c.id}
              className="person"
              aria-pressed={peer.id === c.id}
              onClick={() => {
                setPeer(c.id)
                if (__CONNECTED_RELEASE__ && matchMedia('(max-width: 770px)').matches) {
                  requestAnimationFrame(() => fileHeading.current?.focus())
                }
              }}
            >
              <Avatar name={c.name} />
              {c.name}
            </button>
          ))}
        </div>
        {__CONNECTED_RELEASE__ && <InvitationList />}
      </div>
      <div className="stack patient-file">
        <section className="panel">
          <div className="bar wrap patient-file-heading">
            <h2 id="patient-file-heading" ref={fileHeading} tabIndex={-1}>{__CONNECTED_RELEASE__ && <Avatar name={peer.name}/>}{peer.name}</h2>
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
