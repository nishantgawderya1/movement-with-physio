import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { handleCare } from '../server/care.mjs'

const { chromium } = createRequire(new URL('../../studio/package.json', import.meta.url))('playwright')
const origin = 'http://127.0.0.1:4183'
const users = [
  { id: 1, name: 'Patient A', role: 'patient', therapistId: 2, city: 'City A' },
  { id: 3, name: 'Clinician B', role: 'therapist', city: 'City A', area: 'Central' },
  { id: 2, name: 'Enrolling clinician', role: 'therapist' },
]
const db = {
  users,
  auth: users.map((u) => ({ id: u.id })),
  bookings: [],
  plans: [],
  messages: [],
  results: [],
  rooms: {},
}
const types = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
}
const requests = [],
  errors = []
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const button = (p, name) => p.getByRole('button', { name, exact: true })
  async function pageAs(actor, width) {
    const c = await browser.newContext({ viewport: { width, height: 800 } })
    // A test marker selects the signed-in UI in this disposable context. No login or remote API is used.
    await c.addInitScript(() => sessionStorage.setItem('ticket', 'memory-only-ui-marker'))
    if (actor.role === 'therapist') await c.addInitScript(() => {
      class LocalRecognition {
        static async available({langs, processLocally}) {
          return langs[0] === 'en-IN' && processLocally ? 'available' : 'downloadable'
        }
        get processLocally() { return this.local === true }
        set processLocally(value) { this.local = value }
        start() { if (!this.processLocally) throw new Error('Local processing required') }
        stop() {
          this.onresult?.({results:[{isFinal:true, 0:{transcript:'Spoken observation for review'}}]})
          this.onend?.()
        }
        abort() { this.onend?.() }
      }
      Object.defineProperty(window, 'SpeechRecognition', {value:LocalRecognition, configurable:true})
    })
    await c.route('**/*', async (route) => {
      const u = new URL(route.request().url())
      if (u.origin !== origin) {
        requests.push(u.origin)
        return route.abort()
      }
      if (u.pathname.startsWith('/api/')) {
        const op = u.pathname.slice(5)
        const body = route.request().postDataJSON() || {}
        try {
          const data = handleCare(db, actor, op, body)
          if (data.user) data.paired = true
          return route.fulfill({ json: data })
        } catch (e) {
          return route.fulfill({ status: e.status || 500, json: { error: e.message } })
        }
      }
      const file = u.pathname === '/' ? 'index.html' : u.pathname.slice(1)
      if (!/^[\w.-]+$/.test(file) && file !== 'motion/index.js') return route.fulfill({ status: 404 })
      try {
        return route.fulfill({
          body: await readFile(new URL('../dist/public/' + file, import.meta.url)),
          contentType: types[extname(file)],
        })
      } catch {
        return route.fulfill({ status: 404 })
      }
    })
    const p = await c.newPage()
    p.setDefaultTimeout(9000)
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(origin)
    return p
  }
  const p = await pageAs(users[0], 360),
    t = await pageAs(users[1], 1200)
  const nav = (p, name) => p.getByRole('navigation').getByRole('button', { name, exact: true }).click()
  await nav(p, 'Profile')
  await button(p, 'City and area').click()
  await p.getByLabel('Area or neighbourhood').fill('Central')
  await button(p, 'Save changes').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  await button(p, 'Consultation intake').click()
  await p.getByLabel('What brings you to physiotherapy?').fill('Fictional intake for an isolated test')
  await p.getByLabel('Main body area').selectOption('Shoulder')
  await p.getByLabel('Pain right now').selectOption('3')
  await p.getByLabel('Age in years').fill('36')
  await button(p, 'Continue').click()
  await p.getByLabel('Relevant medical history').fill('Intake history for this test only')
  await p.getByRole('checkbox', {name: /Share this intake/}).check()
  await button(p, 'Save intake').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  await nav(p, 'Messages')
  await p.getByLabel('Search therapists by area or name').fill('Not available')
  await p.getByText('No matching therapists in this city.').waitFor()
  await p.getByLabel('Search therapists by area or name').fill('Central')
  await button(p, 'Request visit with Clinician B').click()
  assert.equal(db.chatLinks?.length || 0, 0)
  await p.getByLabel('Purpose of visit').selectOption('Prescription review')
  await p.getByLabel('Date', { exact: true }).selectOption({ index: 1 })
  await p.locator('.times button:not([disabled])').first().click()
  await p.locator('textarea[name=reason],input[name=reason]').fill('Review the exercise plan')
  await button(p, 'Request appointment').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  await t.reload()
  await nav(t, 'Appointments')
  await button(t, 'Confirm').click()
  await t.getByRole('dialog').getByRole('button', { name: 'Confirm appointment' }).click()
  await button(t, 'Assessment and prescription').click()
  await t.getByText('Review intake and interview history').click()
  await t.getByText('Intake history for this test only', {exact:true}).waitFor()
  await button(t, 'Add history to patient report').click()
  assert.match(await t.getByLabel('Patient report', {exact:true}).inputValue(), /Fictional intake/)
  assert(await button(t, 'Included in patient report').isDisabled())
  assert.equal(db.bookings[0].chart, undefined)
  await t.getByText('Dictate a note', {exact:true}).click()
  await t.getByLabel('Dictation language').selectOption('hi-IN')
  await t.getByText(/On-device dictation is unavailable/).waitFor()
  await t.getByLabel('Dictation language').selectOption('en-IN')
  await t.getByLabel('Dictate into').selectOption('objective')
  await button(t, 'Start on-device dictation').click()
  await button(t, 'Stop dictation').click()
  assert.equal(await t.getByLabel('Clinician observations', { exact: true }).inputValue(), '')
  assert(await button(t, 'Save clinical draft').isDisabled())
  await button(t, 'Discard transcript').click()
  await button(t, 'Start on-device dictation').click()
  await button(t, 'Stop dictation').click()
  await t.getByLabel('Review transcript').fill('Private observation for testing')
  await button(t, 'Add to draft').click()
  assert.equal(await t.getByLabel('Clinician observations', {exact:true}).inputValue(), 'Private observation for testing')
  assert.equal(db.bookings[0].chart, undefined)
  await t.getByLabel('Clinical assessment', { exact: true }).fill('Assessment recorded by clinician')
  await t
    .getByLabel('Prescription instructions for the patient')
    .fill('Clinician-reviewed instructions')
  await t.getByLabel('Follow-up instructions').fill('Arrange a review')
  await button(t, 'Add exercise').click()
  await t.getByLabel('Movement', { exact: true }).selectOption('raise')
  await t.getByLabel('Daily repetitions', { exact: true }).fill('2')
  await button(t, 'Save clinical draft').click()
  await t.getByText('Draft saved.', { exact: true }).waitFor()
  await t.getByLabel('Clinical assessment', { exact: true }).fill('Amended private assessment')
  await button(t, 'Save clinical draft').click()
  await t.getByRole('checkbox', { name: /I have reviewed/ }).check()
  await button(t, 'Approve and release prescription').click()
  await t.getByRole('link', { name: 'Open printable prescription' }).waitFor()
  await p.reload()
  await nav(p, 'Visits')
  await button(p, 'View approved prescription').click()
  await p.getByRole('link', { name: 'Open printable prescription' }).click()
  await p.getByRole('heading', { name: 'Approved prescription and exercise plan' }).waitFor()
  await p.emulateMedia({ media: 'print' })
  assert(!(await p.locator('body').innerText()).includes('Private observation'))
  assert(!(await p.getByRole('button', { name: 'Print prescription' }).isVisible()))
  assert.equal((await p.pdf({ format: 'A4' })).subarray(0, 5).toString(), '%PDF-')
  await p.emulateMedia({ media: 'screen' })
  await p.getByRole('link', { name: 'Return to Revive' }).click()
  await nav(p, 'Exercises')
  await button(p, 'Start').click()
  await button(p, 'Log by hand').click()
  await p.getByLabel('Repetitions completed').fill('2')
  await button(p, 'Save result').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  await nav(p, 'Profile')
  await button(p, 'Practice progress').click()
  await p.getByText('2 of 2 reps', {exact:true}).waitFor()
  await button(p, 'Discuss this result').click()
  const message = 'I logged the session and would like a review.'
  await p.getByRole('textbox', {name:'Message'}).fill(message)
  await button(p, 'Send').click()
  await p.locator('article:not(.pending)').getByText(message, {exact:true}).waitFor()
  await t.reload()
  await nav(t, 'Messages')
  await button(t, 'Patient A').click()
  await t.locator('article').getByText(message, {exact:true}).waitFor()
  await nav(p, 'Visits')
  await button(p, 'Book follow-up').click()
  assert.equal(await p.getByLabel('Purpose of visit').inputValue(), 'Follow-up')
  assert(await p.getByLabel('Physiotherapist', { exact: false }).isDisabled())
  await p.getByLabel('Date', { exact: true }).selectOption({ index: 2 })
  await p.locator('.times button:not([disabled])').first().click()
  await p.getByLabel('Reason for visit').fill('Review the approved plan')
  await button(p, 'Request appointment').click()
  await p.getByRole('dialog').waitFor({ state: 'hidden' })
  assert.equal(db.bookings.length, 2)
  assert.equal(db.bookings[1].followUpOf, db.bookings[0].id)
  assert.equal(db.results[0].source, 'manual')
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  console.log(
    'PASS patient/clinician UI with in-memory records: profile, intake consent and history, area search, request, slot, confirmation, assessment, approved PDF, progress, messages and linked follow-up.',
  )
} finally {
  await browser.close()
}
