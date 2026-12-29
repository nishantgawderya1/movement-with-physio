import test from 'node:test'
import assert from 'node:assert/strict'
import { reviewVisit, appendDraftText } from '../../studio/src/visit-review.mjs'
import { availableDictation, prepareDictation } from '../../studio/src/local-dictation.mjs'

const visit = { id: 15, start: Date.UTC(2026, 1, 2), careRegion: 'Knee' }
const intake = { updated: visit.start - 1000, region: 'Knee', side: 'Right', pain: 0, concern: 'Difficulty on stairs' }

test('the review attributes facts and preserves zero. A missing history remains a question', () => {
  const input = { intake, visits: [] }, original = structuredClone(input)
  const review = reviewVisit(visit, input)
  assert.match(review.summary, /Patient intake · 2 Feb 2026[\s\S]*Knee · Right[\s\S]*0\/10/)
  assert.match(review.prompts.join(' '), /medical history/)
  assert.match(review.prompts.join(' '), /daily activity/)
  assert.deepEqual(input, original)
})

test('a saved interview wins over later intake, excludes clinician decisions and other visits', () => {
  const interview = {
    intake: {...intake, goal: 'Take the stairs', history: 'History already discussed'},
    questions: [{id:'onset',label:'Onset'}, {id:'plan',label:'Plan'}, {id:'activity',label:'Activity'}],
    answers: { onset:'Gradually', plan:'Clinician-only choice' },
  }
  const review = reviewVisit(visit, {
    intake: { ...intake, region: 'Shoulder', concern: 'New visit concern' },
    visits: [{visit:16, interview:{...interview, answers:{onset:'Other visit'}}}, {visit:15, interview}],
  })
  assert.match(review.summary, /Patient interview · this visit\nOnset: Gradually/)
  assert.doesNotMatch(review.summary, /Other visit|Clinician-only|New visit concern|Activity:/)
  assert.deepEqual(review.prompts, [])
})

test('an unrelated, future or undated intake never gets proposed for an older visit', () => {
  for (const changed of [{region:'Shoulder'},{updated: visit.start + 1},{updated: null}]) {
    const review = reviewVisit(visit, { intake:{...intake, ...changed}, visits:[] })
    assert.equal(review.summary, '')
    assert(review.notice)
    assert.deepEqual(review.prompts, [])
  }
  assert.equal(reviewVisit(visit, { intake, visits:[{visit:15, interview:{ intake:null, answers:{} }}] }).summary, '')
})

test('adding text preserves existing content, rejects overflow and blank text', () => {
  assert.equal(appendDraftText('Original', ' New '), 'Original\n\nNew')
  assert.equal(appendDraftText('', 'a'.repeat(1200)).length, 1200)
  assert.equal(appendDraftText('A', 'x'.repeat(1198)), null)
  assert.equal(appendDraftText('Original',' '), null)
})

test('dictation requires a secure context, verified local processing and an available pack', async () => {
  const checks = []
  let state = 'available'
  class Recognition {
    static async available(options) { checks.push(options); return state }
    get processLocally() { return this.local || false }
    set processLocally(value) { this.local = value }
    static install() { assert.fail('A language pack must never be downloaded') }
  }
  const env = { SpeechRecognition: Recognition, isSecureContext: true }
  assert.equal(await availableDictation({ ...env, isSecureContext: false }, 'hi-IN'), null)
  assert.equal(await availableDictation({ ...env, SpeechRecognition: class {} }, 'hi-IN'), null)
  for (state of ['downloadable','downloading','unavailable']) assert.equal(await availableDictation(env, 'hi-IN'), null)
  state = 'available'
  assert.equal(await availableDictation(env, 'hi-IN'), Recognition)
  assert.deepEqual(checks.at(-1), {langs:['hi-IN'],processLocally:true,quality:'dictation'})
  const instance = prepareDictation(Recognition,'hi-IN')
  assert.equal(instance.processLocally, true)
  assert.equal(instance.lang, 'hi-IN')
  assert.equal(instance.continuous, false)
  class NoLocal extends Recognition {
    get processLocally() { return false }
    set processLocally(value) {}
  }
  assert.throws(() => prepareDictation(NoLocal, 'hi-IN'))
  class Blocked extends Recognition { static async available() { throw new Error('blocked') } }
  assert.equal(await availableDictation({...env, SpeechRecognition:Blocked},'en-IN'), null)
})
