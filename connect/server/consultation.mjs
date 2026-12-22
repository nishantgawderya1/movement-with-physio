// Prefer the actual first visit over the planned order once both people have joined.
export function regionForVisit(visit, patients) {
  if (visit.careRegion || visit.interview?.region) return visit.careRegion || visit.interview.region
  // Completed legacy visits without a recorded area cannot establish a previous knee/shoulder consultation.
  if (visit.status === 'requested' || visit.status === 'confirmed')
    return patients.find(user => user.id === visit.patient)?.intake?.region
}

export function consultationVisits(visits, patients, heldOnly = false) {
  const first = new Map()
  for (const visit of visits) {
    if (visit.kind !== 'video') continue
    const held = visit.initialConsultation === true || Boolean(visit.interview) || visit.status === 'completed'
    if (!held && (heldOnly || !['confirmed', 'requested'].includes(visit.status))) continue
    const rank = visit.initialConsultation ? 0 : held ? 1 : visit.status === 'confirmed' ? 2 : 3
    const region = regionForVisit(visit, patients)
    if (!region || visit.initialConsultation === false) continue
    const key = visit.patient + '/' + region
    const prior = first.get(key)
    if (!prior || rank < prior.rank || (rank === prior.rank &&
        (visit.start < prior.start || (visit.start === prior.start && visit.id < prior.id)))) {
      first.set(key, {id: visit.id, start: visit.start, rank})
    }
  }
  return new Set(Array.from(first.values(), visit => visit.id))
}

// Patient-reported activities. The clinician interprets the responses.
export const regions = Object.freeze({
  Shoulder: ['Reaching overhead', 'Getting dressed', 'Lying on that side'],
  'Upper arm or elbow': ['Bending the elbow', 'Lifting an object', 'Turning the forearm'],
  'Wrist or hand': ['Gripping', 'Writing or typing', 'Opening a container'],
  Neck: ['Turning to look sideways', 'Looking up or down', 'Sitting at a desk'],
  Back: ['Sitting', 'Bending', 'Standing or walking'],
  'Hip or thigh': ['Getting out of a chair', 'Walking', 'Climbing stairs'],
  Knee: ['Using stairs', 'Squatting', 'Walking'],
  'Lower leg': ['Standing', 'Walking', 'Going up on tiptoes'],
  'Ankle or foot': ['Putting on shoes', 'Walking', 'Walking on uneven ground'],
  'Other or multiple areas': ['Personal care', 'Work or study', 'Walking or changing position'],
})
const situations = {
  Shoulder: ['With the arm by the side', 'With the arm raised', 'When reaching behind the back'],
  'Upper arm or elbow': ['With the elbow bent', 'With the elbow straight', 'While pushing or pulling'],
  'Wrist or hand': ['At rest', 'With repeated hand use', 'When leaning on the hand'],
  Neck: ['At a screen', 'While driving', 'When turning in bed'],
  Back: ['Changing position', 'Staying in one position', 'Carrying something'],
  'Hip or thigh': ['Getting into a car', 'Taking a longer stride', 'Lying on one side'],
  Knee: ['Going upstairs', 'Going downstairs', 'After sitting with the knee bent'],
  'Lower leg': ['With the first few steps', 'After walking for a while', 'While resting'],
  'Ankle or foot': ['On the first steps of the day', 'When changing direction', 'After time on the feet'],
  'Other or multiple areas': ['At rest', 'During activity', 'After activity'],
}
const settingPrompts = {
  Shoulder: 'In which arm position do you usually notice the shoulder problem?',
  'Upper arm or elbow': 'Which use of the elbow tends to bring on the difficulty?',
  'Wrist or hand': 'When is your hand or wrist most troublesome?',
  Neck: 'During which part of your day does the neck problem stand out?',
  Back: 'What tends to be happening when you notice the back problem?',
  'Hip or thigh': 'Which position or movement is most difficult for your hip or thigh?',
  Knee: 'When do you most often notice the knee problem?',
  'Lower leg': 'When does the lower-leg discomfort usually appear?',
  'Ankle or foot': 'When does your ankle or foot bother you most?',
  'Other or multiple areas': 'When do you notice the difficulty most?',
}
const neutral = ['Other', 'None of these', 'Unsure or not discussed']
function question(id, label, prompt, options) {
  return { id, label, prompt, options: [...options, ...neutral] }
}
export function interviewFor(intake, region = intake?.region || 'Other or multiple areas') {
  const area = region === 'Other or multiple areas' ? 'the affected area' : 'your ' + region.toLowerCase()
  return {
    version: 2, region, intake: intake ?? null, intakeRevision: intake?.revision ?? 0, answers: {},
    questions: [
      question('onset', 'Onset', 'How did the problem with ' + area + ' begin?', ['Suddenly', 'Gradually', 'After a specific event']),
      question('course', 'Change over time', 'How has the difficulty with ' + area + ' changed since it started?', ['Improving', 'About the same', 'Worsening', 'Varies']),
      question('activity', 'Affected activity', 'Which activity is most affected by the problem with ' + area + '?', regions[region]),
      question('situation', 'When it occurs', settingPrompts[region], situations[region]),
      question('effect', 'Independence', 'How much help do you need with that activity?', ['Independent', 'Independent with changes', 'Help from another person', 'Unable at present']),
      question('priority', 'Patient priority', 'What would you most like to return to?', ['Daily activities', 'Work or study', 'Sport or recreation', 'Rest or sleep']),
      question('plan', 'Plan decision', 'What is your next step as the treating therapist?', ['Assign a home exercise', 'Review further before assigning', 'Arrange an in-person assessment', 'Schedule a follow-up']),
    ],
  }
}
export function validateIntake(body, prior) {
  function check(ok, message, status = 400) {
    if (!ok) throw Object.assign(new Error(message), { status })
  }
  const text = (name, limit) => {
    const value = body[name] ?? ''
    check(typeof value === 'string' && value.trim().length <= limit && !value.includes('\0'), 'Check the intake text and its length.')
    return value.trim()
  }
  check(body.revision === (prior?.revision || 0), 'Your intake changed. Reopen it to see the latest version.', 409)
  check(Object.hasOwn(regions, body.region), 'Select the main body area.')
  check(Number.isInteger(body.pain) && body.pain >= 0 && body.pain <= 10, 'Choose a pain level from 0 to 10.')
  check(body.age === null || (Number.isInteger(body.age) && body.age >= 0 && body.age <= 120), 'Enter age in years or leave it blank.')
  const side = body.side ?? ''
  check(['', 'Left', 'Right', 'Both sides', 'Not applicable'].includes(side), 'Choose a side or leave it blank.')
  const concern = text('concern', 600)
  check(concern && body.share === true, 'Describe your concern and confirm sharing with your treating therapist.')
  return { revision: body.revision + 1, updated: Date.now(), sharing: 'treating-therapists-v1', region: body.region, pain: body.pain,
    age: body.age, side, concern, history: text('history', 1000), goal: text('goal', 300) }
}
