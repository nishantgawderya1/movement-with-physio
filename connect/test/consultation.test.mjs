import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initialState } from '../server/auth.mjs'
import { handleCare } from '../server/care.mjs'
import { interviewFor, regions } from '../server/consultation.mjs'

function setup() {
  const db = initialState()
  db.users[0].therapistId = 2
  db.users.push({id: 3, role:'therapist', name:'Other therapist'})
  db.auth = db.users.map(u => ({ id: u.id }))
  db.chatLinks = [[1,3]]
  const visit = { id:5, kind:'video', start:Date.now(), status:'confirmed', patient:1, therapist:2 }
  db.bookings.push(visit)
  function as(index) {
    return (action, body = {}) => handleCare(db, db.users[index], action, body, String(index+1).repeat(64))
  }
  return { db, p:as(0), t:as(1), third:as(2) }
}
const initial = { concern:'A private concern', region:'Shoulder', pain:0, age:null, history:'A private history',
  goal:'Resume activities', revision:0, share:true }
const denied = status => e => e.status === status

test('patient intake requires permission, valid selections and a current revision', () => {
  const {p,t} = setup()
  for (const change of [{side:'Unknown'}, {age:-1}, {pain:11}, {pain:null}, {region:'Unsupported'}, {concern:' '}, {share:false}]) {
    assert.throws(() => p('intakesave', {...initial,...change}), denied(400))
  }
  assert.equal(p('intakeview').intake, null)
  assert.equal(p('intakesave', initial).hasIntake, true)
  assert.throws(() => p('intakesave', initial), denied(409))
  assert.throws(() => t('intakesave', initial), denied(403))
  assert.equal(t('intakeview', {patient:1}).intake.pain, 0)
  assert.equal(t('intakeview', {patient:1}).intake.age, null)
  assert.equal(p('intakeview').intake.sharing,'treating-therapists-v1')
})

test('clinical details stay out of routine responses and unrelated clinicians cannot read them', () => {
  const {p,t,third,db} = setup()
  p('intakesave', initial)
  db.bookings.push({...db.bookings[0],id:6,therapist:3,status:'requested'})
  for(const action of ['intakeview','interview','answer']) {
    assert.throws(() => third(action, {id:5,patient:1}), denied(action === 'intakeview' ? 403 : 404))
  }
  assert.equal(third('state').bookings.find(b=>b.id===6).careRegion,undefined)
  assert.throws(() => p('interview', {id:5}), denied(403))
  assert.ok(!JSON.stringify([p('state'),t('state'),third('state')]).includes(initial.history))
  assert.equal(p('intakeview').visits.length, 0)
})

test('answers remain tied to the visit, detect conflicting edits and survive intake or status changes', () => {
  const {db,p,t,third} = setup()
  assert.throws(() => t('interview',{id:5}),denied(409))
  p('intakesave', initial)
  const select = {id:5, question:'activity', value:'Reaching overhead', previous:null, intakeRevision:1, region:'Shoulder'}
  assert.throws(() => t('answer', {...select, intakeRevision:0}), denied(409))
  assert.throws(() => t('answer', {...select, value:'Using stairs'}), denied(400))
  const saved = t('answer',select)
  assert.deepEqual(t('answer',select),saved)
  assert.throws(() => t('answer',{...select,value:'Getting dressed'}),denied(409))
  p('intakesave', {...initial,revision:1,region:'Knee',age:50})
  assert.deepEqual(t('interview',{id:5}), saved)
  db.bookings.push({...db.bookings[0],id:6,interview:undefined,therapist:3})
  const second = third('interview',{id:6})
  assert.equal(second.region, 'Knee')
  assert.ok(second.questions.find(q=>q.id==='activity').options.includes('Using stairs'))
  assert.deepEqual(second.answers,{})
  assert.deepEqual(third('intakeview',{patient:1}).visits,[])
  db.bookings[0].status = 'completed'
  assert.throws(() => t('answer',select),denied(409))
  assert.deepEqual(t('intakeview',{patient:1}).visits[0].interview,saved)
  assert.equal(t('intakeview',{patient:1}).intake.region,'Knee')
  assert.ok(!JSON.stringify(p('state')).includes('Reaching overhead'))
})

test('all supported regions have activity prompts, a general fallback and a clinician decision', () => {
  const prompts = new Set()
  for (const region of Object.keys(regions)) {
    const { questions } = interviewFor({region,revision:1})
    const situation = questions.find(q => q.id === 'situation')
    prompts.add(situation.prompt)
    assert.ok(situation.options.includes('Unsure or not discussed'))
    assert.equal(new Set(questions.map(q => q.id)).size,questions.length)
    assert.ok(questions.find(q => q.id === 'plan').options.includes('Review further before assigning'))
  }
  assert.equal(prompts.size, Object.keys(regions).length)
})

test('an attended video visit starts one interview per patient and area, across therapists', () => {
  const {db,p,t,third} = setup()
  p('intakesave',initial)
  const add = (id, therapist, region, status='confirmed') => db.bookings.push({
    id, therapist, patient:1, kind:'video', start:Date.now(), careRegion:region, status,
  })
  function attend(id, clinician) {
    const {key} = p('room',{id,op:'join'})
    assert.equal(clinician('room',{id,op:'join'}).key,key)
    return clinician('room',{id,op:'poll',key,after:0}).initialConsultation
  }
  add(6,3,'Shoulder')
  // Only the patient came to the earlier appointment.
  const early = p('room',{id:5,op:'join'})
  p('room',{id:5,op:'leave',key:early.key})
  assert.equal(attend(6,third),true)
  assert.equal(attend(5,t),false)
  assert.equal(third('interview',{id:6}).region,'Shoulder')
  assert.throws(()=>t('interview',{id:5}),denied(409))
  p('intakesave',{...initial,region:'Knee',revision:1})
  add(7,2,'Knee','cancelled')
  add(11,3,'Knee')
  third('status',{id:11,status:'completed',summary:'Appointment closed before joining'})
  add(8,2,'Knee')
  assert.equal(attend(8,t),true)
  assert.equal(t('interview',{id:8}).region,'Knee')
  add(9,3,'Knee')
  assert.equal(attend(9,third),false)
  p('intakesave',{...initial,revision:2})
  add(10,2,'Shoulder')
  assert.equal(attend(10,t),false)
})

test('a shared prescription and its conversation item survive a retry together', () => {
  const {p,t,third} = setup()
  const request = {patient:1, exercise:'raise', reps:4, instructions:'Demo', shareInChat:true,
    requestId:'b3187522-70ab-40d9-adf1-8be0dac7f54c'}
  t('assign',request)
  t('assign',request)
  const state = p('state')
  assert.equal(state.plans.length,1)
  assert.equal(state.messages.length,1)
  assert.equal(state.messages[0].plan,state.plans[0].id)
  assert.equal(state.messages[0].body,'Shoulder raise · 4 reps daily')
  assert.equal(third('state').messages.length,0)
})
