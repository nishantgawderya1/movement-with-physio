import {checkGoogle,installGoogleFixture,clientId,googleKeys} from './browser-google.mjs'
// Two independent Chromium contexts. No hardware capture. The default site uses an
// isolated database. Hosted tests are opt-in and consume two test invitations.
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { strict as assert } from 'node:assert'
import { randomBytes } from 'node:crypto'
import { createClient } from '@libsql/client'
import { createStore } from '../server/store.mjs'
import { execute } from '../server/service.mjs'
import { invitation } from '../server/auth.mjs'
import { navigate, retryCommittedWrite, verifyCameraHandoff, verifyOtherVisits, verifyPlanAndProfile } from './browser-care.mjs'

const { chromium } = createRequire(new URL('../../studio/package.json', import.meta.url))(
  'playwright',
)
const hosted = process.env.CONNECT_QA_URL
const relayOnly = process.env.CONNECT_TEST_TURN === '1'
if (relayOnly && hosted)
  throw Error('Relay checks require the local fixture. Unset CONNECT_QA_URL.')
const relayEnv = {}
const relayNames = ['TURN_KEY_ID', 'TURN_KEY_API_TOKEN', 'TURN_URLS', 'TURN_SHARED_SECRET']
if (relayOnly) {
  for (const name of relayNames) if (process.env[name]) relayEnv[name] = process.env[name]
  if (!(relayEnv.TURN_KEY_ID && relayEnv.TURN_KEY_API_TOKEN) && !(relayEnv.TURN_URLS && relayEnv.TURN_SHARED_SECRET))
    throw Error('Missing server-only relay configuration.')
}
// Keep provider secrets out of Chrome even when the parent shell has configured them.
for (const name of relayNames) delete process.env[name]
delete process.env.CONNECT_MASTER
const secret = hosted ? Buffer.from(process.env.CONNECT_QA_SECRET || '', 'hex') : randomBytes(32)
delete process.env.CONNECT_QA_SECRET
if (secret.length !== 32) throw Error('Missing disposable test secret')
const roles = ['patient', 'therapist']
let db, server
async function fixture() {
  const types = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.css': 'text/css',
    '.woff2': 'font/woff2',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.mp4': 'video/mp4',
    '.html': 'text/html',
    '.task': 'application/octet-stream',
    '.wasm': 'application/wasm',
  }
  db = createClient({ url: 'file::memory:' })
  const runtime = {
    secret,
    expires: Date.now() + 600000,
    env: {...relayEnv, GOOGLE_WEB_CLIENT_ID:clientId}, googleKeys,
    store: createStore({ secret, client: db, space: 'ff' }),
  }
  server = createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname
      if (path.startsWith('/api/')) {
        const parts = []
        for await (const chunk of req) parts.push(chunk)
        const token = req.headers.authorization?.slice(7)
        const result = await execute(
          runtime,
          path.slice(5),
          JSON.parse(Buffer.concat(parts)),
          token,
          '127.0.0.1',
        )
        // The two local peers share a host. Avoid external STUN lookups in the fixture.
        if (path === '/api/ice' && !relayOnly) result.iceServers = []
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(result))
      } else {
        const file = path === '/' ? 'index.html' : path.slice(1)
        if (!types[extname(file)] || file.includes('..') || file.includes('%'))
          throw Error('unknown')
        res.setHeader('Content-Type', types[extname(file)])
        res.end(await readFile(new URL('../dist/public/' + file, import.meta.url)))
      }
    } catch (err) {
      res.writeHead(err.status || 500, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: err.status ? err.message : 'Fixture error' }))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return 'http://127.0.0.1:' + server.address().port
}

const origin = hosted || (await fixture())
const chromeDevices = process.env.CHROME_FAKE_MEDIA === '1'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    ...(chromeDevices
      ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
      : ['--deny-permission-prompts']),
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required',
  ],
})
const pages = []
const btn = (page, name) => page.getByRole('button', { name, exact: true }).first()
const click = (page, name) => btn(page, name).click()
const identifier = (role) => 'test_' + role
const password = (role) => 'private-test-' + invitation(secret, role).slice(0, 9)
async function bookVisit(patient, therapist) {
  // A hosted rerun can contain unfinished visits from prior attempts.
  const reason = 'Video check ' + randomBytes(8).toString('hex')
  const patientViewport = patient.viewportSize()
  const therapistViewport = therapist.viewportSize()
  if (!hosted) {
    await patient.setViewportSize({ width: 1440, height: 900 })
    await therapist.setViewportSize({ width: 1440, height: 900 })
  }
  await click(patient, 'Book appointment')
  const form = patient.getByRole('dialog', { name: 'Book an appointment' })
  await form.getByRole('button', { name: 'Video', exact: true }).click()
  await form.getByLabel('Reason for visit').fill(reason)
  const day = form.getByLabel('Date', { exact: true })
  const slots = form.locator('.times button:enabled')
  const days = await day.locator('option').count()
  for (let index = 1; index < days; index++) {
    await day.selectOption({ index })
    if (await slots.count()) break
  }
  assert.ok(await slots.count(), 'Expected an available future slot for the test visit')
  await slots.first().click()
  await click(form, 'Request appointment')
  if (hosted) await navigate(therapist, 'Appointments')
  else {
    await therapist.getByRole('button', {name: 'Review request', exact: true}).waitFor()
    await snapshot(therapist, 'requested-visit-desktop')
    await therapist.setViewportSize(therapistViewport)
    await snapshot(therapist, 'requested-visit-mobile')
    await therapist.setViewportSize({width:1440, height:900})
    await click(therapist, 'Review request')
    await therapist.getByRole('button', {name: 'Requested', pressed: true, exact:true}).waitFor()
  }
  const visits = [patient, therapist].map((page) =>
    page.locator('article.visit').filter({ hasText: reason }),
  )
  for (const [index, visit] of visits.entries()) {
    const status = index === 1 && !hosted ? therapist.locator('.desk-visit-summary[aria-expanded=true]') : visit
    await status.getByText(/^requested$/i).waitFor()
    assert.equal(await visit.getByRole('button', { name: 'Join call' }).count(), 0)
  }
  await click(visits[1], 'Confirm')
  const confirmation = therapist.getByRole('dialog', { name: 'Confirm appointment' })
  await confirmation.getByText(reason, { exact: false }).waitFor()
  await click(confirmation, 'Confirm appointment')
  if (!hosted) {
    await therapist.getByText('No visits awaiting confirmation.', {exact:true}).waitFor()
    await navigate(therapist, 'Appointments')
    await patient.setViewportSize(patientViewport)
    await therapist.setViewportSize(therapistViewport)
  }
  for (const visit of visits) {
    await visit.getByText(/^confirmed$/i).waitFor()
    await btn(visit, 'Join call').waitFor()
  }
  console.log('PASS patient video request, therapist confirmation and synchronized call access')
  return visits
}
const snapshot = async (page, name) => {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' fits viewport')
  if (process.env.CONNECT_QA_SHOTS)
    await page.screenshot({ path: process.env.CONNECT_QA_SHOTS + '/' + name + '.png' })
}
async function checkPhoneCallControls(page, role) {
  const original = page.viewportSize()
  const largeText = await page.addStyleTag({content: ':root {font-size: 150%}'})
  try {
    for (const [width, height] of [[320,568], [360,640], [568,320], [740,360], [844,390]]) {
      await page.setViewportSize({width,height})
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const buttons = await page.locator('.visit-controls button').evaluateAll(buttons => buttons.map(button => {
        const {x,y,width,height,right,bottom} = button.getBoundingClientRect()
        const viewport = window.visualViewport
        const hit = document.elementFromPoint(x + width / 2, y + height / 2)
        return { label:button.innerText, fits: x >= 0 && y >= 0 && right <= viewport.width + 1 &&
          bottom <= viewport.height + 1 && width >= 44 && height >= 44 && button.contains(hit) }
      }))
      assert.equal(buttons.length, 4)
      for (const button of buttons) assert.ok(button.fits, role + ' ' + width + '×' + height + ' ' + button.label + ' must be visible and tappable')
      if (width === 568 && process.env.CONNECT_QA_SHOTS) await page.screenshot({path:process.env.CONNECT_QA_SHOTS + '/' + role + '-landscape-call.png'})
    }
  } finally {
    await largeText.evaluate(style => style.remove())
    await page.setViewportSize(original)
  }
}

async function desktopSnapshot(page, name) {
  if (!process.env.CONNECT_QA_SHOTS) return
  const phoneSize = page.viewportSize()
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.evaluate(() => document.fonts.ready)
  await snapshot(page, name + '-desktop')
  await page.setViewportSize(phoneSize)
}
const errors = []
async function verifyAdditionalPatient(patient, therapist, originalPlanNote) {
  const name = hosted ? 'Rowan ' + randomBytes(3).toString('hex') : 'Rowan'
  const username = 'patient_' + randomBytes(6).toString('hex')
  const passphrase = randomBytes(18).toString('base64url')
  await navigate(therapist, 'Patients')
  await click(therapist, 'Invite patient')
  const invite = therapist.getByRole('dialog')
  await invite.getByLabel('Patient name or reference').fill(name)
  await click(invite, 'Create invitation')
  const link = new URL(await invite.getByLabel('Invitation link').inputValue())
  assert.equal(link.origin, new URL(origin).origin)
  assert.ok(link.hash.startsWith('#code='))
  await click(invite, 'Done')

  const context = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true })
  try {
    const second = await context.newPage()
    second.setDefaultTimeout(20000)
    // A replacement invitation opened in the same tab changes only the fragment.
    const earlier = new URL(link)
    earlier.hash = 'code=BBBBBBBBBBBBBBBB'
    await second.goto(earlier.href)
    const invitationIsReady = (code) =>
      location.hash === '' && document.querySelector('input[name=code]')?.value === code
    await second.waitForFunction(invitationIsReady, 'BBBBBBBBBBBBBBBB')
    await second.goto(link.href)
    await second.waitForFunction(invitationIsReady, new URLSearchParams(link.hash.slice(1)).get('code'))
    await btn(second, 'Activate invitation').waitFor()
    console.log('PASS same-tab replacement invitation refreshes the form and clears its URL fragment')
    await second.locator('[name=name]').fill(name)
    await second.locator('[name=username]').fill(username)
    await second.locator('[name=password]').fill(passphrase)
    await click(second, 'Activate invitation')
    await second.getByRole('heading', { name: 'Your care today', exact: true }).waitFor()
    await click(second.getByRole('dialog', { name: 'Your consultation intake' }), 'Close')
    await navigate(therapist, 'Home')
    const quickSearch = therapist.getByRole('searchbox', {name: 'Find a patient'})
    await quickSearch.fill('No matching fixture')
    await therapist.getByText('No patients match this name.').waitFor()
    await quickSearch.fill(name)
    await therapist.getByRole('button', {name:new RegExp(name)}).click()
    await therapist.getByRole('heading', { name, exact: true }).waitFor()
    const search = therapist.getByRole('searchbox', {name:'Search patients'})
    await search.fill(name)
    assert.equal(await btn(therapist, 'Priya').count(), 0)
    await click(therapist, name)
    await search.fill('')
    await therapist.getByRole('heading', { name, exact: true }).waitFor()
    assert.equal(await therapist.getByText(originalPlanNote, { exact: true }).count(), 0)
    await click(therapist, 'Assign exercise')
    assert.equal(await therapist.locator('.recovery').count(), 1)
    await therapist.getByLabel('Body area', {exact:true}).selectOption('Shoulder')
    await therapist.getByRole('dialog').getByRole('combobox', { name: /Movement/ }).selectOption('shoulder-pendulum')
    const video = therapist.getByRole('dialog').locator('video[controls]')
    await video.evaluate(async el => { await el.play(); el.pause() })
    await snapshot(therapist, 'assignment-shoulder')
    await therapist.getByLabel('Daily repetitions').fill('2')
    const secondPlanNote = 'Assignment for ' + name
    await therapist.locator('textarea[name=instructions]').fill(secondPlanNote)
    await click(therapist, 'Send to patient')
    await second.getByText(secondPlanNote, { exact: true }).waitFor()
    await navigate(second, 'Exercises')
    const newPlan = second.locator('.plan').filter({hasText: secondPlanNote})
    await newPlan.getByRole('heading', {name: 'Shoulder pendulum'}).waitFor()
    await click(newPlan, 'Start')
    const practice = second.getByRole('dialog')
    await practice.locator('video[controls]').evaluate(async el => { await el.play(); el.pause() })
    assert.equal(await btn(practice, 'Start camera').count(), 0)
    await snapshot(second, 'patient-demonstration')
    await click(practice, 'Log by hand')
    await practice.getByLabel('Repetitions completed').fill('2')
    await click(practice, 'Save result')
    await newPlan.getByText(/Completed today/).waitFor()
    await therapist.locator('.history article').filter({hasText:'Shoulder pendulum'}).waitFor()
    console.log('PASS shoulder assignment, video playback on both sides, manual log and therapist history')
    if (process.env.CONNECT_QA_LIBRARY_ONLY) return
    assert.equal(await second.getByText(originalPlanNote, { exact: true }).count(), 0)
    await navigate(patient, 'Exercises')
    await patient.getByText(originalPlanNote, { exact: true }).waitFor()
    assert.equal(await patient.getByText(secondPlanNote, { exact: true }).count(), 0)
    await navigate(second, 'Messages')
    await click(second, 'Mira')
    const message = 'Message from ' + name
    await second.getByPlaceholder('Write a message').fill(message)
    await click(second, 'Send')
    await navigate(therapist, 'Messages')
    const inboxSearch = therapist.getByRole('searchbox', { name: 'Search conversations' })
    await inboxSearch.fill(name)
    assert.equal(await btn(therapist, 'Priya').count(), 0)
    await click(therapist, name)
    await therapist.getByRole('log').getByText(message, { exact: true }).waitFor()
    await navigate(patient, 'Messages')
    assert.equal(await patient.getByText(message, { exact: true }).count(), 0)
    if (!hosted) {
      await navigate(therapist, 'Patients')
      await click(therapist, 'Priya')
      const history = therapist.locator('.history article').filter({ hasText: 'Camera ' + originalPlanNote })
      await click(history, 'Discuss this result')
      const draft = therapist.getByRole('textbox', { name: 'Message' })
      assert.match(await draft.inputValue(), /reviewed your shoulder raise/)
      await click(therapist, 'Back to conversations')
      await click(therapist, name)
      assert.equal(await draft.inputValue(), '')
      assert.equal(await second.getByRole('log').getByText(/reviewed your shoulder raise/).count(), 0)
      await therapist.locator('summary').filter({hasText:'Care tools'}).click()
      await click(therapist,'How did your last practice session feel?')
      assert.equal(await draft.inputValue(),'How did your last practice session feel?')
      assert.equal(await second.getByRole('log').getByText('How did your last practice session feel?',{exact:true}).count(),0)
      await therapist.locator('summary').filter({hasText:'Care tools'}).click()
      await click(therapist,'Assign an exercise')
      const assignment = therapist.getByRole('dialog')
      await assignment.getByRole('combobox', {name:'Movement'}).selectOption('knee')
      await assignment.getByLabel('Daily repetitions').fill('3')
      await assignment.locator('summary').filter({hasText:'Therapist video references'}).click()
      assert.match(await assignment.getByRole('link',{name:/Oxford/}).getAttribute('href'),/www\.ouh\.nhs\.uk/)
      await click(assignment,'Assign and share in chat')
      await second.getByRole('log').getByText('Seated knee extension · 3 reps daily',{exact:false}).waitFor()
      await click(second,'View my plan')
      await second.getByRole('heading',{name:'Seated knee extension'}).waitFor()
      console.log('PASS clinician quick-reply draft, video references and assigned exercise card in the patient chat')

      // Two assignments, one saved session and an open request should all be
      // visible together. Exercise and visit priority must survive a resize.
      await navigate(second,'Home')
      await click(second,'Book appointment')
      const booking = second.getByRole('dialog', {name:'Book an appointment'})
      await booking.getByLabel('Purpose of visit').selectOption('Follow-up')
      await booking.getByLabel('Reason for visit').fill('Review home practice')
      await booking.locator('.times button:enabled').first().click()
      await click(booking, 'Request appointment')
      await second.getByRole('heading', {name:'Appointments',exact:true}).waitFor()
      await navigate(second,'Home')
      await second.getByRole('button',{name:'Start exercise: Seated knee extension'}).waitFor()
      await second.getByText('Next visit',{exact:true}).waitFor()
      await navigate(therapist,'Home')
      await therapist.getByRole('button',{name:'Review request',exact:true}).waitFor()
      for (const [page, role] of [[second,'patient'], [therapist,'therapist']]) {
        await snapshot(page, role + '-dashboard-mobile')
        await desktopSnapshot(page, role + '-dashboard')
      }
      console.log('PASS both populated dashboards, next exercise, visit queue and next visit')
    }
    await navigate(second, 'Sign out')
    console.log('PASS therapist invitation, independent patient plans and private conversations')
  } finally {
    await context.close()
  }
}
async function verifyNearbyTherapist(patient, lead) {
  await navigate(lead, 'Patients')
  await click(lead, 'Invite therapist')
  const invite = lead.getByRole('dialog')
  await invite.getByLabel('Therapist name or reference').fill('Local colleague')
  await click(invite, 'Create invitation')
  const link = await invite.getByLabel('Invitation link').inputValue()
  await click(invite, 'Done')
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  try {
    const colleague = await context.newPage()
    await colleague.goto(link)
    await colleague.getByLabel('Display name').fill('Local clinician')
    await colleague.getByLabel('City (optional)').fill('Pune')
    await colleague.getByLabel('Username', { exact:true }).fill('local_clinician')
    await colleague.locator('[name=password]').fill(randomBytes(16).toString('hex'))
    const activation = colleague.waitForResponse(r => r.url().endsWith('/api/activate'))
    await click(colleague, 'Activate invitation')
    assert.equal((await activation).status(), 200)
    await colleague.getByRole('heading', {name:'Practice desk', exact:true}).waitFor()
    await click(colleague.getByRole('dialog',{name:'My profile'}),'Save changes')
    await navigate(patient, 'Messages')
    await click(patient, 'Edit city and area')
    await patient.getByLabel('City', {exact:true}).fill('Pune')
    const saving = patient.waitForResponse(r => r.url().endsWith('/api/profile'))
    await click(patient, 'Save changes')
    const saved = await (await saving).json()
    assert.equal(saved.user.city, 'Pune')
    assert.ok(saved.directory.some(person => person.name === 'Local clinician'))
    await click(patient, 'Message Local clinician')
    await patient.getByLabel('Message', {exact:true}).fill('Checking my visit')
    await click(patient, 'Send')
    await navigate(colleague, 'Messages')
    await colleague.getByRole('button',{name:'Priya',exact:true}).locator('.unread-count').waitFor()
    await click(colleague, 'Priya')
    await colleague.getByRole('log').getByText('Checking my visit').waitFor()
    await click(colleague, 'Back to conversations')
    await colleague.waitForFunction(() => !document.querySelector('.inbox-person[aria-label="Priya"] .unread-count'))
    await click(patient, 'Book visit')
    const booking = patient.getByRole('dialog')
    await booking.getByLabel('Request a video consultation now').check()
    await booking.getByLabel('Reason for visit').fill('Directory booking')
    await click(booking, 'Request appointment')
    await navigate(colleague, 'Appointments')
    const visit = colleague.locator('article.visit').filter({hasText:'Directory booking'})
    await click(visit,'Confirm')
    await click(colleague.getByRole('dialog'),'Confirm appointment')
    await click(visit,'Complete visit')
    await click(colleague.getByRole('dialog'),'Reschedule')
    await click(colleague.getByRole('dialog'),'Request new time')
    await click(patient,'History')
    await patient.locator('article.visit').filter({hasText:'Directory booking'}).getByText('Reschedule requested').waitFor()
    console.log('PASS clinician enrollment, same-city discovery, booking, unread badge, back to inbox and reschedule outcome')
  } finally { await context.close() }
}
async function run() {
  for (const role of roles) {
    const context = await browser.newContext({
      viewport: { width: 393, height: 852 },
      isMobile: true,
      hasTouch: true,
    })
    if (!hosted) await installGoogleFixture(context,role)
    const page = await context.newPage()
    pages.push(page)
    page.setDefaultTimeout(23000)
    page.on('pageerror', (e) => errors.push(e.name))
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('/api/'))
        console.log('HTTP', r.status(), new URL(r.url()).pathname)
    })
    await page.addInitScript(
      ({ site, chromeDevices, role, relayOnly }) => {
        if (location.origin !== site) return
        const Peer = window.RTCPeerConnection
        window.RTCPeerConnection = class extends Peer {
          constructor(options) {
            super(relayOnly ? { ...options, iceTransportPolicy: 'relay' } : options)
            window.testPeer = this
          }
        }
        if (chromeDevices) return
        // Only the input devices are synthetic. Signaling, RTP and decoding stay real.
        navigator.mediaDevices.getUserMedia = async ({ audio }) => {
          const canvas = document.createElement('canvas')
          canvas.width = 480
          canvas.height = 270
          const ctx = canvas.getContext('2d')
          const stream = canvas.captureStream(15)
          const camera = stream.getVideoTracks()[0]
          const tick = setInterval(() => {
            if (camera.readyState === 'ended') {
              clearInterval(tick)
              return
            }
            ctx.fillStyle = role === 'patient' ? '#145648' : '#163e55'
            ctx.fillRect(0, 0, 480, 270)
            ctx.fillStyle = 'white'
            ctx.font = '24px sans-serif'
            ctx.fillText('Simulated ' + role + ' · ' + performance.now().toFixed(0), 50, 135)
          }, 65)
          if (audio) {
            const sound = new AudioContext()
            const tone = sound.createOscillator()
            const gain = sound.createGain()
            gain.gain.value = 0.03
            tone.frequency.value = role === 'patient' ? 440 : 660
            const destination = sound.createMediaStreamDestination()
            tone.connect(gain).connect(destination)
            tone.start()
            const mic = destination.stream.getAudioTracks()[0]
            stream.addTrack(mic)
            const cleanup = setInterval(() => {
              if (mic.readyState === 'ended') {
                clearInterval(cleanup)
                tone.stop()
                sound.close()
              }
            }, 100)
          }
          return stream
        }
      },
      { site: new URL(origin).origin, chromeDevices, role, relayOnly },
    )
    if (role === 'patient') {
      await page.goto(origin)
      await page.getByRole('link', { name: 'Sign in', exact: true }).click()
      await btn(page, 'Sign in').waitFor()
      await snapshot(page, 'sign-in')
      await desktopSnapshot(page, 'sign-in')
    }
    await page.goto(new URL('/?activate=1', origin).href)
    await btn(page, 'Activate invitation').waitFor()
    await snapshot(page, 'activation')
    if (role === 'patient') await desktopSnapshot(page, 'activation')
    if (process.env.CONNECT_QA_RETURNING) {
      await click(page, 'Sign in instead')
    } else {
      await page.locator('[name=code]').fill(invitation(secret, role).match(/.{4}/g).join('-'))
      await page.locator('[name=name]').fill(role === 'patient' ? 'Priya' : 'Mira')
    }
    await page.locator('[name=username]').fill(identifier(role))
    await page.locator('[name=password]').fill(password(role))
    await click(page, process.env.CONNECT_QA_RETURNING ? 'Sign in' : 'Activate invitation')
    await page
      .getByText(role === 'patient' ? 'Your care today' : 'Practice desk', { exact: true })
      .waitFor()
    if (role === 'patient') {
      if (process.env.CONNECT_QA_RETURNING) {
        await page.getByRole('button', {name: /^(Add|Review) intake$/}).click()
      }
      const intake = page.getByRole('dialog', { name: 'Your consultation intake' })
      await intake.getByLabel('What brings you to physiotherapy?').fill('Overhead reach is difficult')
      await intake.getByLabel('Main body area').selectOption('Shoulder')
      await intake.getByLabel('Side (optional)').selectOption('Left')
      await intake.getByLabel('Pain right now').selectOption('4')
      await intake.getByLabel('Age in years').fill('42')
      await click(intake,'Continue')
      await intake.getByLabel('Relevant medical history').fill('Fictional intake history')
      await intake.getByRole('checkbox').check()
      await snapshot(page, 'intake')
      await click(intake, 'Save intake')
      await page.getByRole('button', {name:'Review intake'}).waitFor()
    }
    if (role === 'therapist' && !process.env.CONNECT_QA_RETURNING) {
      const profile = page.getByRole('dialog',{name:'My profile'})
      await profile.getByLabel('Qualification').fill('Physiotherapy')
      await click(profile,'Save changes')
    }
    console.log('PASS account', role)
  }
  const [p, t] = pages
  if (process.env.CONNECT_QA_LIBRARY_ONLY) return verifyAdditionalPatient(p, t, 'Unrelated assignment')
  if (process.env.CONNECT_QA_DIRECTORY_ONLY) return verifyNearbyTherapist(p, t)
  await btn(p, 'Book appointment').waitFor()
  if (!process.env.CONNECT_QA_RETURNING) {
    for (const page of pages) assert.equal(await page.locator('article.visit').count(), 0)
  }
  for (const [i, page] of pages.entries()) {
    await snapshot(page, roles[i])
    await desktopSnapshot(page, roles[i])
  }
  if (!process.env.CONNECT_QA_RETURNING) {
    await click(t, 'Requested')
    await t.getByText('No visits awaiting confirmation.').waitFor()
    await click(t, 'Open')
    await p.setViewportSize({width:320, height:655})
    await p.emulateMedia({colorScheme:'dark', reducedMotion:'reduce'})
    await snapshot(p, 'patient-dark-compact')
    await p.getByRole('button', {name:'Book appointment', exact:true}).click()
    await p.getByRole('dialog', {name:'Book an appointment'}).waitFor()
    await click(p, 'Close')
    await p.setViewportSize({width:900,height:730})
    const rail = await p.getByRole('navigation',{name:'Workspace navigation'}).boundingBox()
    assert.ok(rail.width < 120 && rail.height > 600)
    await p.emulateMedia({colorScheme:'light', reducedMotion:'no-preference'})
    await p.setViewportSize({width:393,height:852})
    console.log('PASS therapist queue, narrow dark patient layout, booking and tablet navigation')
  }
  // A temporary service interruption during reload must preserve this session.
  await p.route('**/api/state', route => route.fulfill({ status: 503, json: {} }))
  await p.reload()
  await btn(p, 'Try again').waitFor()
  await p.unroute('**/api/state')
  await click(p, 'Try again')
  await p.getByRole('heading', { name: 'Your care today' }).waitFor()
  for (const [role, page] of [['patient', p], ['therapist', t]]) {
    const nav = page.getByRole('navigation', {name:'Workspace navigation'})
    assert.equal(await nav.getByRole('button').last().textContent(), 'Profile')
    const previousSize = page.viewportSize()
    for (const [width, height] of [[320, 568], [667, 375]]) {
      await page.setViewportSize({width, height})
      const tabs = await nav.getByRole('button').evaluateAll(buttons => buttons.map(button => {
        const bounds = button.getBoundingClientRect()
        const label = button.querySelector('span').getBoundingClientRect()
        const icon = button.querySelector('svg').getScreenCTM()
        return bounds.width >= 48 && bounds.height >= 48 && icon.a * 24 >= 24 &&
          label.left >= bounds.left - 0.5 && label.right <= bounds.right + 0.5
      }))
      assert.deepEqual(tabs, Array(5).fill(true), role + ' navigation at ' + width + 'px')
    }
    await page.setViewportSize(previousSize)
    await navigate(page, 'Profile')
    await page.getByRole('heading', {name:'Profile',exact:true}).waitFor()
    await page.getByRole('heading', {name:role === 'patient' ? 'My care' : 'My practice'}).waitFor()
    await page.emulateMedia({colorScheme:'dark'})
    const appearance = page.getByLabel('Appearance', {exact:true})
    assert.equal(await appearance.inputValue(), 'warm')
    assert.equal(await page.locator('html[data-charcoal]').count(), 0)
    await appearance.selectOption('charcoal')
    await page.locator('html[data-charcoal]').waitFor()
    await page.reload()
    await page.locator('html[data-charcoal]').waitFor()
    await navigate(page, 'Profile')
    assert.equal(await appearance.inputValue(), 'charcoal')
    await appearance.selectOption('warm')
    await page.locator('html[data-charcoal]').waitFor({state:'detached'})
    await snapshot(page, role + '-profile')
    await click(page, 'City and area')
    const profile = page.getByRole('dialog', {name:'My profile'})
    assert.ok(await profile.getByLabel('City',{exact:true}).evaluate(el => el === document.activeElement))
    await page.keyboard.press('Escape')
    assert.equal(await profile.count(), 0)
    assert.ok(await page.evaluate(() => window.dismissTop()))
    await nav.getByRole('button', {name:'Home',exact:true,current:'page'}).waitFor()
  }
  console.log('PASS profile tabs, role-specific options, city editor focus, keyboard dismissal and Android Back')
  const visits = await bookVisit(p, t)
  for (const visit of visits) await click(visit, 'Join call')
  // In optional Chrome device mode the two contexts share one fake camera.
  await click(p, 'Use camera and microphone')
  await p.getByText('Waiting for the other person…', { exact: true }).waitFor()
  await p.waitForFunction(() => document.querySelector('video.self')?.currentTime > 0.2)
  await click(t, 'Use camera and microphone')
  for (const page of pages) {
    await page.getByText('Connected', { exact: true }).waitFor({ timeout: 42000 })
    if (!hosted) await page.getByText(relayOnly ? 'Via relay' : 'Direct', { exact: true }).waitFor()
    await page.waitForFunction(async () => {
      const stats = Array.from((await window.testPeer.getStats()).values()).filter(
        (r) => r.type === 'inbound-rtp',
      )
      return (
        stats.some((r) => r.kind === 'video' && r.framesDecoded > 4) &&
        stats.some((r) => r.kind === 'audio' && r.totalAudioEnergy > 0)
      )
    })
  }
  console.log('PASS WebRTC, remote video frames and inbound audio energy on both peers' + (relayOnly ? ' via forced TURN relay' : ''))
  for (const page of pages) assert.ok(await page.getByRole('dialog').evaluate(el =>
    Math.abs(el.offsetHeight - innerHeight) <= 2 && Math.abs(el.offsetWidth - innerWidth) <= 2))
  assert.equal(await p.getByRole('button', {name:'Consultation questions'}).count(), 0)
  await t.getByRole('button',{name:'Hide questions'}).waitFor()
  const interview = t.getByRole('region', {name:'Consultation questions'})
  await interview.getByRole('heading', {name:'Shoulder interview'}).waitFor()
  await interview.getByLabel('Question', {exact:true}).selectOption('2')
  await interview.getByRole('radio', {name:'Reaching overhead'}).check()
  await interview.getByText('1 of 7 recorded').waitFor()
  await checkPhoneCallControls(p, 'patient')
  await checkPhoneCallControls(t, 'therapist')
  console.log('PASS phone call controls fit and accept taps in portrait and landscape with enlarged text')
  await t.bringToFront()
  for (const [width, height, shot] of [[1365, 768, 'therapist-interview'], [393, 852, 'therapist-interview-mobile']]) {
    await t.setViewportSize({ width, height })
    // Mobile emulation can deliver the layout and visual viewport resizes in separate
    // frames. Read both elements together once the intended viewport is in effect.
    await t.waitForFunction(async ({ width, height }) => {
      function fits() {
        if (innerWidth !== width || innerHeight !== height) return false
        const stage = document.querySelector('.visit-screen').getBoundingClientRect()
        const sheet = document.querySelector('.interview-panel').getBoundingClientRect()
        const portrait = height > width
        const fraction = portrait ? sheet.height / stage.height : sheet.width / stage.width
        return fraction >= .26 && fraction <= .31 && Math.abs(sheet.right - stage.right) < 2 &&
          (portrait ? Math.abs(sheet.bottom - stage.bottom) < 2 && Math.abs(sheet.width - stage.width) < 2
            : Math.abs(sheet.height - stage.height) < 2)
      }
      if (!fits()) return false
      await new Promise(requestAnimationFrame)
      return fits()
    }, { width, height }, { polling: 80 })
    await snapshot(t, shot)
  }
  await click(t, 'Hide questions')
  await click(t, 'Consultation questions')
  await interview.getByLabel('Question', {exact:true}).selectOption('2')
  assert.ok(await interview.getByRole('radio', {name:'Reaching overhead'}).isChecked())
  assert.ok(await t.locator('video.remote').evaluate(v => !v.paused && v.currentTime > 0))
  console.log('PASS full-screen mobile call, desktop and mobile interview overlays, therapist-only MCQs and saved answer')
  await snapshot(p, 'call')
  await click(p, 'Mute')
  assert.equal(await p.locator('video.self').evaluate(v => v.srcObject.getAudioTracks()[0].enabled), false)
  await click(p, 'Unmute')
  assert.equal(await p.locator('video.self').evaluate(v => v.srcObject.getAudioTracks()[0].enabled), true)
  await click(p, 'Stop video')
  assert.equal(await p.locator('video.self').evaluate(v => v.srcObject.getVideoTracks()[0].enabled), false)
  await click(p, 'Start video')
  assert.equal(await p.locator('video.self').evaluate(v => v.srcObject.getVideoTracks()[0].enabled), true)
  await click(p, 'Mute speaker')
  assert.equal(await p.locator('video.remote').evaluate(v => v.muted), true)
  await click(p, 'Hear audio')
  assert.equal(await p.locator('video.remote').evaluate(v => v.muted), false)
  await p.setViewportSize({width:568, height:320})
  await p.getByRole('button', {name:'Leave', exact:true}).tap()
  await p.getByRole('dialog').waitFor({state:'hidden'})
  await p.setViewportSize({width:393, height:852})
  await t.locator('dialog [role=alert]').waitFor()
  await click(t, 'Close')
  if (process.env.CONNECT_QA_CALL_ONLY === '1') {
    assert.deepEqual(errors, [])
    return
  }
  // Finish only this run's visit and check that it reaches patient history.
  await click(visits[1], 'Complete visit')
  const summary = t.getByRole('dialog', { name: 'Complete visit' })
  await summary.getByLabel('Notes shared with the patient').fill('Video check finished')
  await summary.getByRole('checkbox', {name:/Open this patient/}).check()
  await click(summary, 'Complete visit')
  await click(p, 'History')
  await visits[0].getByText(/^completed$/i).waitFor()
  await visits[0].getByText('Video check finished', { exact: false }).waitFor()
  console.log('PASS completed visit and patient history')
  await navigate(p, 'Home')
  await t.getByRole('heading', {name:'Patients',exact:true}).waitFor()
  await t.locator('.patient-brief > .intake-details').getByText('Fictional intake history', {exact:true}).waitFor()
  await t.locator('summary').filter({hasText:'Shoulder interview'}).first().click()
  await t.getByText('Reaching overhead', {exact:true}).waitFor()
  await click(t, 'Assign exercise')
  const movement = t.getByRole('dialog').getByRole('combobox', {name:/Movement/})
  assert.equal(await movement.inputValue(), '')
  assert.equal(await t.getByLabel('Daily repetitions').inputValue(), '')
  await movement.selectOption('raise')
  await t.getByLabel('Daily repetitions').fill('1')
  const note = hosted ? 'QA ' + Date.now() : 'Use the setup we reviewed together.'
  await t.locator('textarea[name=instructions]').fill(note)
  if (hosted) await click(t, 'Send to patient')
  else await retryCommittedWrite(t, 'assign', 'Send to patient')
  await p.getByText(note, { exact: true }).waitFor()
  await navigate(p,'Exercises')
  await click(p,'Completed')
  await p.getByText('No exercises completed today.').waitFor()
  await click(p,'To do')
  await p.getByText(note,{exact:true}).waitFor()
  await navigate(p,'Home')
  assert.equal(await p.locator('main img[src*="therapy"]').count(), 0)
  await p.locator('.daily-lead').getByText(note, {exact:true}).waitFor()
  assert.equal(await p.locator('main .plan').filter({hasText:note}).count(), 0)
  await snapshot(p, 'patient-practice')
  await desktopSnapshot(p, 'patient-practice')
  await snapshot(t, 'patient-file')
  if (!hosted) {
    const original = p.viewportSize()
    await p.setViewportSize({ width: 1440, height: 900 })
    await click(p, 'Start exercise: Shoulder raise')
    await btn(p.getByRole('dialog'), 'Log by hand').waitFor()
    await click(p.getByRole('dialog'), 'Close')
    await p.setViewportSize(original)
  }
  await click(p, 'Start exercise: Shoulder raise')
  const practice = p.getByRole('dialog')
  await btn(practice, 'Start camera').waitFor()
  assert.equal(await practice.getByRole('button', { name: /sample|replay|simulat/i }).count(), 0)
  await click(p, 'Log by hand')
  await p.locator('input[name=reps]').fill('1')
  await p.locator('textarea[name=note]').fill('Saved ' + note)
  if (hosted) await click(p, 'Save result')
  else await retryCommittedWrite(p, 'record', 'Save result')
  await t.getByText('Saved ' + note, { exact: true }).waitFor()
  console.log('PASS therapist assignment, patient completion and therapist history')
  if (!hosted) {
    await navigate(p, 'Home')
    await p.getByRole('heading', {name:'Daily plan complete', exact:true}).waitFor()
    await click(p, 'See progress')
    await p.getByText('Saved ' + note, {exact:true}).waitFor()
    await navigate(p, 'Exercises')
    await verifyCameraHandoff(p, t, note)
    await verifyOtherVisits(p, t)
  }
  await navigate(p, 'Messages')
  await navigate(t, 'Messages')
  await p.waitForFunction(() => document.activeElement?.textContent === 'Conversations')
  await click(p, 'Mira')
  await p.waitForFunction(() => document.activeElement?.textContent === 'Mira')
  await p.getByPlaceholder('Write a message').fill('Message ' + note)
  if (hosted) await click(p, 'Send')
  else await retryCommittedWrite(p, 'message', 'Send')
  await t.locator('.inbox-person').filter({hasText:'Priya'}).locator('.unread-count').waitFor()
  await click(t, 'Priya')
  await t.getByRole('log').getByText('Message ' + note, { exact: true }).waitFor()
  await t.getByPlaceholder('Write a message').fill('Reply ' + note)
  await click(t, 'Send')
  await p.getByRole('log').getByText('Reply ' + note, { exact: true }).waitFor()
  await t.setViewportSize({width:1365,height:768})
  await t.locator('.message-workspace.has-thread .inbox-list').waitFor()
  await t.getByRole('log').getByText('Reply ' + note, {exact:true}).waitFor()
  await snapshot(t, 'therapist-inbox')
  await t.setViewportSize({width:393,height:852})
  assert.equal(await t.getByRole('heading', {name:'Conversations'}).count(), 0)
  assert.equal(await t.evaluate(() => window.dismissTop()),true)
  await t.getByRole('heading',{name:'Conversations'}).waitFor()
  await click(t,'Priya')
  if (process.env.CONNECT_QA_CHAT_TIMING) {
    const times = []
    for (let index = 0; index < 8; index++) {
      const [from, to] = index % 2 ? [t, p] : [p, t]
      const body = 'Chat timing ' + index + ' ' + note
      await from.getByPlaceholder('Write a message').fill(body)
      const start = performance.now()
      await click(from, 'Send')
      await to.getByRole('log').getByText(body, { exact: true }).waitFor()
      times.push(Math.round(performance.now() - start))
    }
    console.log('PASS send-to-recipient render milliseconds', times.join(','))
  }
  await verifyAdditionalPatient(p, t, note)
  if (!hosted) await verifyNearbyTherapist(p,t)
  await navigate(p, 'Sign out')
  await btn(p, 'Sign in').waitFor()
  await p.locator('[name=username]').fill(identifier('patient'))
  await p.locator('[name=password]').fill(password('patient'))
  await click(p, 'Sign in')
  await p.getByRole('heading', { name: 'Your care today', exact: true }).waitFor()
  await p.getByText(note, { exact: true }).waitFor()
  if (!hosted) {
    const original = t.viewportSize()
    await t.setViewportSize({ width: 1440, height: 900 })
    await navigate(t, 'Home')
    const search = t.getByRole('searchbox', {name:'Find a patient'})
    await search.fill('Unlisted person')
    await t.getByText('No patients match this name.', {exact:true}).waitFor()
    await search.fill('Priya')
    await t.locator('main').getByRole('button', {name:/Priya/}).first().click()
    await t.setViewportSize(original)
    const record = t.getByRole('region',{name:'Patient analytics'})
    await record.getByText('28 days').click()
    await record.getByRole('combobox').selectOption('raise')
    await record.getByText('Camera-estimated range').waitFor()
    await record.scrollIntoViewIfNeeded()
    await snapshot(t,'recovery-mobile')
    await desktopSnapshot(t,'recovery')
    await navigate(t, 'Home')
    await t.getByRole('heading', {name: 'Recent visit notes'}).waitFor()
    await snapshot(t, 'practice-desk')
    await desktopSnapshot(t, 'practice-desk')
    await verifyPlanAndProfile(p, t, note)
    await checkGoogle(p,'patient')
    await checkGoogle(t,'therapist')
  }
  await navigate(p, 'Sign out')
  await navigate(t, 'Sign out')
  assert.deepEqual(errors, [])
  console.log('PASS chat, logout, sign-in and persistence')
}
try {
  await run()
} catch (err) {
  for (const page of pages) {
    const alert = await page
      .locator('[role=alert]')
      .first()
      .textContent({ timeout: 300 })
      .catch(() => null)
    if (alert) console.log('Alert', alert.slice(0, 115))
    console.log(
      'Screen',
      await page.locator('h1, dialog h2, dialog [role=status]').allTextContents().catch(() => []),
    )
  }
  throw err
} finally {
  await browser.close()
  server?.close()
  db?.close()
}
