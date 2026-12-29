import { useEffect, useRef, useState } from 'react'
import { api, deviceApp, Modal, useStudio } from './common'
import { PatientBrief } from './consultation'
import { NoteDictation } from './note-dictation'
import { appendDraftText, reviewVisit } from './visit-review.mjs'
import { movements } from '../../connect/catalogue.mjs'
import './clinical-record.css'

const fields = [
  ['subjective', 'Patient report'],
  ['objective', 'Clinician observations'],
  ['assessment', 'Clinical assessment'],
  ['instructions', 'Prescription instructions for the patient'],
  ['followUp', 'Follow-up instructions'],
]
const emptyDraft = { ...Object.fromEntries(fields.map(([k]) => [k, ''])), exercises: [] }
const stamp = (t) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(t) + ' IST'

function Issued({ record }) {
  return (
    <article className="prescription-sheet">
      <p>Revive · Physiotherapy</p>
      <h2>Approved prescription and exercise plan</h2>
      <dl>
        {[
          ['Patient', record.patient],
          ['Clinician', record.clinician],
          ['Visit', stamp(record.visitAt)],
          ['Approved', stamp(record.approvedAt)],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      <h3>Clinician instructions</h3>
      <p>{record.instructions}</p>
      <h3>Home exercise plan</h3>
      {record.exercises.length === 0 && <p>No new exercises were prescribed at this visit.</p>}
      <ol>
        {record.exercises.map((r) => (
          <li key={r.exercise}>
            <strong>{r.name}</strong> · {r.reps} daily repetitions
            {r.instructions && <p>{r.instructions}</p>}
          </li>
        ))}
      </ol>
      <h3>Follow-up</h3>
      <p>{record.followUp}</p>
    </article>
  )
}
export function PrintVisit({ id }) {
  const [issued, setIssued] = useState(null),
    [error, fail] = useState('')
  useEffect(() => {
    let active = true
    api('prescription', { id }).then(
      (r) => {
        if (active) setIssued(r.issued)
      },
      (e) => {
        if (active) fail(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [id])
  return (
    <main className="prescription-page">
      <a className="print-control" href="/">
        Return to Revive
      </a>
      {error ? (
        <p role="alert">{error}</p>
      ) : issued ? (
        <>
          <Issued record={issued} />
          <div className="print-control">
            {deviceApp ? (
              navigator.userAgent.includes('ReviveNativePrint') ? (
                <a className="primary" href="/android/print-prescription">
                  Print prescription
                </a>
              ) : (
                <p>To print, open this visit in Revive in your web browser.</p>
              )
            ) : (
              <button className="primary" onClick={() => window.print()}>
                Print prescription
              </button>
            )}
          </div>
        </>
      ) : (
        <p role="status">Loading approved prescription…</p>
      )}
    </main>
  )
}
export function ClinicalRecord({ item }) {
  return <VisitRecord key={item.id} item={item} />
}

function ReportReview({ item, history, report, change, disabled }) {
  const { summary, prompts, notice } = reviewVisit(item, history)
  const next = appendDraftText(report, summary)
  const included = Boolean(summary && report.includes(summary))
  return <section className="report-review chart-tool-body" aria-label="Visit documentation review">
    <h3>History for this visit</h3>
    {notice && <p>{notice}</p>}
    {summary && <>
      <p className="report-excerpt">{summary}</p>
      <button type="button" className="secondary" disabled={disabled || !next || included}
        onClick={() => change('subjective', next)}>
        {included ? 'Included in patient report' : 'Add history to patient report'}
      </button>
      {!next && !included && <p>The patient report has limited space. Select the relevant details and enter them below.</p>}
    </>}
    {prompts.length > 0 && <div><h4>Points to clarify</h4><ul>{prompts.map(p => <li key={p}>{p}</li>)}</ul></div>}
  </section>
}

function VisitRecord({ item }) {
  const { patient, close, save } = useStudio()
  const [view, show] = useState(null),
    [draft, edit] = useState(null),
    [reviewed, review] = useState(false)
  const [busy, wait] = useState(false),
    [status, inform] = useState(''),
    [error, fail] = useState('')
  const [retry, refresh] = useState(0)
  const [showIntake, setShowIntake] = useState(false)
  const [dictationPending, setDictationPending] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    let active = true
    api('chartview', { id: item.id }).then(
      (v) => {
        if (active) {
          show(v)
          edit(v.draft || emptyDraft)
        }
      },
      (e) => {
        if (active) fail(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [item.id, retry])
  const dirty = view && draft && JSON.stringify(view.draft || emptyDraft) !== JSON.stringify(draft)
  const change = (k, value) => {
    edit((d) => ({ ...d, [k]: value }))
    review(false)
    inform('')
  }
  const updateRow = (i, k, value) =>
    change(
      'exercises',
      draft.exercises.map((r, n) => (n === i ? { ...r, [k]: value } : r)),
    )
  async function submit(approve) {
    if (lock.current || dictationPending) return
    lock.current = true
    wait(true)
    fail('')
    inform('')
    try {
      if (approve) {
        await save(
          'chartapprove',
          { id: item.id, revision: view.revision, reviewed },
          'Prescription released to the patient',
        )
        show(await api('chartview', { id: item.id }))
      } else {
        const saved = await api('chartdraft', { ...draft, id: item.id, revision: view.revision })
        // Use the normalized fields that were actually saved for the approval review.
        const current = await api('chartview', { id: item.id })
        show(current)
        edit(current.draft)
        review(false)
        inform(
          saved.revision === current.revision
            ? 'Draft saved.'
            : 'A newer revision is displayed. Review it before approval.',
        )
      }
    } catch (e) {
      fail(e.message)
    } finally {
      lock.current = false
      wait(false)
    }
  }
  return (
    <Modal title={patient ? 'Prescription' : 'Clinical record'} close={close} wide>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {!view &&
        (error ? (
          <button
            onClick={() => {
              fail('')
              refresh((n) => n + 1)
            }}
            className="secondary"
          >
            Retry
          </button>
        ) : (
          <p role="status">Loading visit record…</p>
        ))}
      {view?.issued ? (
        <>
          <Issued record={view.issued} />
          <a className="secondary" href={'/?printVisit=' + item.id}>
            Open printable prescription
          </a>
          {!patient && view.draft && (
            <details className="private-notes">
              <summary>Private clinical notes</summary>
              {fields.slice(0, 3).map(([k, label]) => (
                <div key={k}>
                  <h3>{label}</h3>
                  <p>{view.draft[k] || 'Not recorded'}</p>
                </div>
              ))}
            </details>
          )}
        </>
      ) : (
        view &&
        !patient &&
        draft && (
          <div className="chart-editor stack">
            <p>
              {item.partner} · {stamp(item.start)}
            </p>
            <details className="chart-tool" onToggle={e => setShowIntake(e.currentTarget.open)}>
              <summary>Review intake and interview history</summary>
              {showIntake && <PatientBrief patient={item.patient} renderVisitReview={history =>
                <ReportReview item={item} history={history} report={draft.subjective} change={change} disabled={busy}/>
              }/>}
            </details>
            <h3>Private assessment</h3>
            <NoteDictation fields={fields} draft={draft} change={change} onPending={setDictationPending} disabled={busy}/>
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                submit(false)
              }}
            >
              <fieldset disabled={busy} className="stack">
                {fields.map(([k, label], i) => (
                  <div key={k}>
                    {i === 3 && (
                      <>
                        <h3>Patient prescription</h3>
                        <p>
                          The patient receives the instructions and exercises after you approve them.
                        </p>
                      </>
                    )}
                    <label htmlFor={'chart-' + k}>{label}</label>
                    <textarea
                      id={'chart-' + k}
                      maxLength={1200}
                      value={draft[k]}
                      onChange={(e) => change(k, e.target.value)}
                    />
                  </div>
                ))}
                <h3>Exercises</h3>
                {draft.exercises.map((r, i) => (
                  <fieldset className="chart-exercise" key={i}>
                    <legend>Exercise {i + 1}</legend>
                    <label htmlFor={'chart-move-' + i}>Movement</label>
                    <select
                      id={'chart-move-' + i}
                      required
                      value={r.exercise}
                      onChange={(e) => updateRow(i, 'exercise', e.target.value)}
                    >
                      <option value="">Choose a movement</option>
                      {movements.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} · {m.region}
                        </option>
                      ))}
                    </select>
                    <label htmlFor={'chart-reps-' + i}>Daily repetitions</label>
                    <input
                      id={'chart-reps-' + i}
                      required
                      type="number"
                      min="1"
                      max="30"
                      value={r.reps}
                      onChange={(e) =>
                        updateRow(i, 'reps', e.target.value === '' ? '' : +e.target.value)
                      }
                    />
                    <label htmlFor={'chart-tip-' + i}>Exercise instructions</label>
                    <input
                      id={'chart-tip-' + i}
                      maxLength={300}
                      value={r.instructions}
                      onChange={(e) => updateRow(i, 'instructions', e.target.value)}
                    />
                    <button
                      type="button"
                      className="link"
                      onClick={() =>
                        change(
                          'exercises',
                          draft.exercises.filter((_, n) => i !== n),
                        )
                      }
                    >
                      Remove exercise {i + 1}
                    </button>
                  </fieldset>
                ))}
                <button
                  type="button"
                  className="secondary"
                  disabled={draft.exercises.length >= 15}
                  onClick={() =>
                    change('exercises', [
                      ...draft.exercises,
                      { exercise: '', reps: '', instructions: '' },
                    ])
                  }
                >
                  Add exercise
                </button>
              </fieldset>
              {dictationPending && <p role="status">Finish dictation and add or discard the transcript before saving.</p>}
              <button className="secondary" disabled={busy || !dirty || dictationPending}>
                Save clinical draft
              </button>
            </form>
            {draft.exercises.length ? <p>
              Approval adds these exercises to the patient’s active plan. For a movement you already
              assigned, the new target takes effect and the practice history is retained.
            </p> : <p>You are releasing instructions without assigning new exercises for this visit.</p>}
            <label className="intake-consent">
              <input
                type="checkbox"
                checked={reviewed}
                disabled={busy || dirty || dictationPending || !view.draft}
                onChange={(e) => review(e.target.checked)}
              />
              I have reviewed the saved assessment, exercise targets and follow-up.
            </label>
            <button
              className="primary"
              disabled={busy || !reviewed || dirty || dictationPending}
              onClick={() => submit(true)}
            >
              Approve and release prescription
            </button>
          </div>
        )
      )}
    </Modal>
  )
}
