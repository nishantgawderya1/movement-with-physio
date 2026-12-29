import { useEffect, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { api, Form, fullDate, Modal, useStudio } from './common'
import './consultation.css'

function useVisitData(action, field, id) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  function reload() {
    setResult(null)
    setError('')
    setAttempt(n => n + 1)
  }
  useEffect(() => {
    let current = true
    api(action, field ? { [field]: id } : {}).then(
      value => { if (current) setResult(value) },
      e => { if (current) setError(e.message) },
    )
    return () => { current = false }
  }, [action, field, id, attempt])
  return { result, setResult, error, reload }
}

function LoadState({ view }) {
  return view.error
    ? <div><p role="alert">{view.error}</p><button className="secondary" onClick={view.reload}>Try again</button></div>
    : <p role="status">Loading consultation details…</p>
}

export function IntakePrompt() {
  const { data, open } = useStudio()
  return <section className="panel intake-prompt">
    <ClipboardList aria-hidden="true" />
    <div><h2>Consultation intake</h2><p>{data.hasIntake
      ? 'Update your symptoms or goals before your next visit.'
      : 'Tell your therapist what hurts and what you want to get back to.'}</p></div>
    <button className="secondary" onClick={() => open('intake')}>{data.hasIntake ? 'Review intake' : 'Add intake'}</button>
  </section>
}

export function PatientIntake() {
  const { close, save } = useStudio()
  const view = useVisitData('intakeview')
  const [step, setStep] = useState(1)
  const intake = view.result?.intake || {}
  return <Modal title="Your consultation intake" close={close}>
    {!view.result ? <LoadState view={view} /> : <Form label={step === 1 ? "Continue" : "Save intake"} className="intake-form" submit={async fields => {
      if (step === 1) { setStep(2); return }
      await save('intakesave', { ...fields, revision: intake.revision || 0, share: fields.share === 'on',
        pain: Number(fields.pain), age: fields.age === '' ? null : Number(fields.age) }, 'Consultation intake saved')
      close()
    }}>
      <div className="intake-progress" aria-live="polite"><span>Step {step} of 2</span><progress value={step} max={2} aria-label="Intake progress"/></div>
      <fieldset hidden={step !== 1} className="intake-group"><legend>Your symptoms</legend>
      <label>What brings you to physiotherapy?<textarea name="concern" required maxLength={600} defaultValue={intake.concern} /></label>
      <div className="intake-pair"><label>Main body area<select required name="region" defaultValue={intake.region || ''}>
        <option value="" disabled>Choose an area</option>
        {view.result.regions.map(region => <option key={region}>{region}</option>)}
      </select></label>
        <label>Side (optional)<select name="side" defaultValue={intake.side || ''}><option value="">Choose a side</option>
          {['Left','Right','Both sides','Not applicable'].map(side => <option key={side}>{side}</option>)}
        </select></label>
      </div>
      <div className="intake-pair">
        <label>Pain right now<select required name="pain" defaultValue={intake.pain ?? ''}>
          <option value="" disabled>Choose 0–10</option>
          {Array.from({ length: 11 }, (_, n) => <option key={n} value={n}>{n === 0 ? '0 · No pain' : n === 10 ? '10 · Worst imaginable' : n}</option>)}
        </select></label>
        <label>Age in years (optional)<input type="number" name="age" inputMode="numeric" min="0" max="120" step="1" defaultValue={intake.age ?? ''} /></label>
      </div>
      </fieldset>
      <fieldset hidden={step !== 2} className="intake-group"><legend>Background and goals</legend>
      <label>Relevant medical history (optional)<textarea name="history" maxLength={1000} placeholder="Previous injuries, operations or conditions you want to mention" defaultValue={intake.history} /></label>
      <label>What would you like to do more easily? (optional)<input name="goal" maxLength={300} defaultValue={intake.goal} /></label>
      <label className="intake-consent"><input type="checkbox" required={step === 2} name="share" />
        Share this intake with my assigned therapist and therapists who have confirmed or completed a visit with me.</label>
      </fieldset>
      {step === 2 && <button type="button" className="secondary" onClick={() => setStep(1)}>Back to symptoms</button>}
    </Form>}
  </Modal>
}

function IntakeDetails({ intake }) {
  if (!intake) return <p>The patient hasn’t added an intake yet.</p>
  return <dl className="intake-details">
    {[['Main concern', intake.concern], ['Body area', [intake.region, intake.side].filter(Boolean).join(' · ')], ['Pain reported', intake.pain + ' / 10'],
      ['Age', intake.age == null ? 'Not provided' : intake.age + ' years'],
      ['Medical history', intake.history || 'Not provided'], ['Patient’s goal', intake.goal || 'Not provided']].map(([key,value]) =>
      <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
  </dl>
}

export function PatientBrief({ patient, renderVisitReview }) {
  const view = useVisitData('intakeview', 'patient', patient)
  return <section className="patient-brief">
    {!renderVisitReview && <h3>Consultation intake</h3>}
    {!view.result ? <LoadState view={view}/> : <>
      {renderVisitReview && <>{renderVisitReview(view.result)}<h4>Latest intake on file</h4></>}
      <IntakeDetails intake={view.result.intake} />
      {view.result.visits.map(({visit, start, interview}) =>
        <details className="visit-record" key={visit}><summary>{fullDate(start)} IST · {interview.region} interview</summary>
          <dl className="intake-details">{interview.questions.filter(q => Object.hasOwn(interview.answers, q.id)).map(q =>
            <div key={q.id}><dt>{q.prompt}</dt><dd>{interview.answers[q.id]}</dd></div>)}</dl>
          <details><summary>Intake at this visit</summary><IntakeDetails intake={interview.intake} /></details>
        </details>)}
    </>}
  </section>
}

export function VisitInterview({ visit }) {
  const view = useVisitData('interview', 'id', visit)
  const [index, setIndex] = useState(0)
  const [pending, setPending] = useState(null)
  const saving = pending !== null
  const [error, setError] = useState('')
  const record = view.result
  if (!record) return <section className="interview-panel"><LoadState view={view}/></section>
  const q = record.questions[index]
  async function choose(value) {
    if (saving) return
    setPending(value)
    setError('')
    try {
      view.setResult(await api('answer', { id: visit, question: q.id, value, previous: record.answers[q.id] ?? null,
        region: record.region, intakeRevision: record.intakeRevision }))
    } catch (e) { setError(e.message) }
    finally { setPending(null) }
  }
  return <section className="interview-panel" aria-label="Consultation questions">
    <div className="interview-heading"><h3>{record.intake ? record.region : 'General'} interview</h3>
      <small aria-live="polite">{saving ? 'Saving…' : Object.keys(record.answers).length + ' of ' + record.questions.length + ' recorded'}</small></div>
    <div className="interview-steps">
      <label htmlFor="interview-question">Question</label><select id="interview-question" value={index} disabled={saving} onChange={e => { setIndex(Number(e.target.value)); setError('') }}>
        {record.questions.map((q,i) => <option key={q.id} value={i}>{i+1} · {q.label || q.prompt}</option>)}
      </select>
    </div>
    <fieldset className="visit-options" disabled={saving}><legend>{q.prompt}</legend>
      {q.options.map(value => <label key={value}>
        <input type="radio" name={q.id} checked={(pending ?? record.answers[q.id]) === value} onChange={() => choose(value)}/>{value}
      </label>)}
    </fieldset>
    {error && <div><p role="alert">{error}</p><button className="secondary" onClick={() => {setError(''); view.reload()}}>Reload answers</button></div>}
    {q.id === 'plan' && <p>To prescribe after the visit, open this patient’s profile and choose Assign exercise.</p>}
    <div className="question-nav"><button className="secondary" disabled={saving || index === 0} onClick={() => setIndex(index-1)}>Previous</button>
      <button className="secondary" disabled={saving || index === record.questions.length-1} onClick={() => setIndex(index+1)}>Next question</button></div>
    <details className="call-intake"><summary>Patient’s intake</summary><IntakeDetails intake={record.intake}/></details>
  </section>
}
