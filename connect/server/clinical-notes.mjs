import { movementById } from '../catalogue.mjs'

const chartFields = ['subjective', 'objective', 'assessment', 'instructions', 'followUp']

export function validateChart(input) {
  function check(ok, message) {
    if (!ok) throw Object.assign(new Error(message), { status: 400 })
  }
  function text(value, max) {
    check(
      typeof value === 'string' && value.length <= max && !value.includes('\0'),
      'Check the note text and length.',
    )
    return value.trim()
  }
  const draft = Object.fromEntries(chartFields.map((k) => [k, text(input[k] ?? '', 1200)]))
  check(Array.isArray(input.exercises) && input.exercises.length <= 15, 'Choose up to 15 exercises.')
  const seen = new Set()
  draft.exercises = input.exercises.map((row) => {
    check(
      row && movementById(row.exercise) && !seen.has(row.exercise),
      'Choose a distinct catalogue movement for each exercise.',
    )
    check(
      Number.isInteger(row.reps) && row.reps >= 1 && row.reps <= 30,
      'Choose 1 to 30 daily repetitions.',
    )
    seen.add(row.exercise)
    return { exercise: row.exercise, reps: row.reps, instructions: text(row.instructions ?? '', 300) }
  })
  return draft
}

export function issuePrescription(draft, clinician, patient, visit, approvedAt) {
  if (!draft?.assessment || !draft.instructions || !draft.followUp)
    throw Object.assign(
      new Error('Save the assessment, patient instructions and follow-up before approval.'),
      { status: 400 },
    )
  return {
    visit: visit.id,
    visitAt: visit.start,
    approvedAt,
    patient: patient.name,
    clinician: clinician.name,
    instructions: draft.instructions,
    followUp: draft.followUp,
    exercises: draft.exercises.map((row) => ({ ...row, name: movementById(row.exercise).name })),
  }
}
