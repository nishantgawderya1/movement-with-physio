import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { createClient } from '@libsql/client'
import { configure } from '../server/handler.mjs'
import { invitation } from '../server/auth.mjs'
import { createSiteHandler } from '../scripts/site.mjs'
import { movements } from '../catalogue.mjs'

// The built site against a real in-memory service. The camera is a drawn canvas.
const { chromium } = createRequire(new URL('../../studio/package.json', import.meta.url))('playwright')
const shots = process.argv[2]
const db = createClient({ url: 'file::memory:' })
const key = randomBytes(32)
const runtime = configure(
  { CONNECT_MASTER: key.toString('hex'), CONNECT_INVITE_UNTIL: String(Date.now() + 600_000) }, db)
const server = createServer()
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const origin = 'http://127.0.0.1:' + server.address().port
server.on('request', await createSiteHandler({ origin, runtime, allowAddress: (ip) => ip === '127.0.0.1' }))

async function api(action, body, token) {
  const res = await fetch(origin + '/api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  })
  const value = await res.json()
  assert.equal(res.status, 200, action + ' ' + value.error)
  return value
}
const activate = async (username, role, name) => (await api('activate', {
  username, name, password: randomBytes(16).toString('hex'), code: invitation(key, role),
})).token

const therapist = await activate('therapist', 'therapist', 'Test therapist')
const patient = await activate('patient', 'patient', 'Test patient')
await api('assign', { patient: 1, exercise: 'raise', reps: 3, test: true }, therapist)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const button = (target, name) => target.getByRole('button', { name, exact: true })
const errors = []

async function open(token, { init, clock } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } })
  if (init) await context.addInitScript(init)
  await context.addInitScript((ticket) => {
    sessionStorage.setItem('ticket', ticket)
    navigator.mediaDevices.getUserMedia = async (opts) => {
      if (opts.audio !== false) throw Error('Unexpected microphone capture')
      const frame = document.createElement('canvas')
      frame.width = 360
      frame.height = 640
      const stream = frame.captureStream(12)
      let n = 0
      const track = stream.getVideoTracks()[0]
      const timer = setInterval(() => {
        if (track.readyState !== 'live') return clearInterval(timer)
        if (window.freeze) return
        const ctx = frame.getContext('2d')
        ctx.fillStyle = n++ % 2 ? '#335544' : '#554433'
        ctx.fillRect(0, 0, frame.width, frame.height)
      }, 80)
      return stream
    }
  }, token)
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => errors.push(e.message))
  const clipRequests = []
  page.on('request', (r) => { if (r.url().includes('/api/clip')) clipRequests.push(r.url()) })
  if (clock) await page.clock.install()
  await page.goto(origin + '/?signin=1')
  const nav = page.getByRole('navigation', { name: 'Workspace navigation' })
  return { page, nav, clipRequests, context }
}

async function record(page, nav) {
  await button(nav, 'Exercises').click()
  await page.locator('article.plan').getByRole('button', { name: /^(Start|Repeat)/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('your therapist can watch this video').waitFor()
  await button(dialog, 'Record test').click()
  await dialog.locator('.camera-actions button:enabled', { hasText: 'Stop' }).waitFor()
  await page.waitForTimeout(2000)
  return dialog
}

try {
  // A hidden tab throws the recording away.
  const first = await open(patient)
  let dialog = await record(first.page, first.nav)
  await first.page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await dialog.getByText('The recording was discarded.').waitFor()
  assert.equal(first.clipRequests.length, 0)
  await first.context.close()

  // The Android app going to the background also discards, with no leftover prompt.
  const phone = await open(patient)
  let shell = await record(phone.page, phone.nav)
  await button(shell, 'Close').click()
  await shell.getByText('Discard this recording?').waitFor()
  assert.ok(await shell.evaluate((el) => el.querySelector('.camera-stage').getBoundingClientRect().height > 150),
    'the camera stays visible behind the prompt')
  await phone.page.evaluate(() => window.stopMedia())
  await shell.getByText('The recording was discarded.').waitFor()
  assert.equal(await shell.getByText('Discard this recording?').count(), 0)
  await button(shell, 'Close').click()
  await shell.waitFor({ state: 'detached' })

  // Discarding while the video is uploading stops it reaching the therapist.
  await phone.page.route('**/api/clipput', async (route) => {
    await new Promise((done) => setTimeout(done, 1500))
    await route.continue()
  })
  shell = await record(phone.page, phone.nav)
  await button(shell, 'Stop').click()
  await shell.locator('video[src^="blob:"]').waitFor()
  await phone.page.evaluate(() => window.stopMedia())
  assert.equal(await shell.getByText('Discard this recording?').count(), 0, 'review survives backgrounding')
  await button(shell, 'Send to therapist').click()
  await phone.page.waitForRequest('**/api/clipput')
  await button(shell, 'Discard recording').click()
  await phone.page.waitForTimeout(4000)
  assert.equal((await api('state', {}, therapist)).results.length, 0, 'a discarded video is never sent')
  await phone.context.close()

  // Record, review and send.
  const second = await open(patient)
  await second.page.route('**/api/record', (route) => route.continue({
    // A drawn camera has no body, so add one marker for the therapist to open.
    postData: JSON.stringify({ ...route.request().postDataJSON(), flags: '1:side', flagTotals: 'side:1' }),
  }))
  dialog = await record(second.page, second.nav)
  await button(dialog, 'Stop').click()
  await dialog.locator('video[src^="blob:"]').waitFor()
  await button(dialog, 'Close').click()
  await dialog.getByText('Discard this recording?').waitFor()
  await button(dialog, 'Keep it').click()
  assert.equal(second.clipRequests.length, 0, 'nothing uploads before Send')
  if (shots) await second.page.screenshot({ path: resolve(shots, 'recorded-test-review.png') })
  await button(dialog, 'Send to therapist').click()
  await dialog.waitFor({ state: 'detached' })
  assert.ok(second.clipRequests.length >= 2)
  let state = await api('state', {}, therapist)
  assert.equal(state.results.length, 1)
  assert.ok(state.results[0].clip)
  assert.equal(state.results[0].reps, 0)
  await second.context.close()

  // The therapist can only ask for a test of a tracked exercise, and can watch it.
  const third = await open(therapist)
  await button(third.nav, 'Patients').click()
  await button(third.page, 'Assign exercise').click()
  const assignment = third.page.getByRole('dialog')
  const checkbox = assignment.getByRole('checkbox', { name: 'Ask for a recorded test' })
  await assignment.getByLabel('Movement', { exact: true }).selectOption('raise')
  await checkbox.waitFor()
  await assignment.getByLabel('Movement', { exact: true }).selectOption(movements.find((m) => !m.tracked).id)
  await checkbox.waitFor({ state: 'detached' })
  await button(assignment, 'Close').click()
  const entry = third.page.locator('.history article')
  await entry.getByText('Recorded test').waitFor()
  await button(entry, 'Watch video').click()
  await third.page.waitForFunction(() => {
    const v = document.querySelector('.history video')
    return v?.videoWidth > 0 && Number.isFinite(v.duration) && v.duration >= 1.5
  })
  await button(entry, '0:01 · Trunk leaning sideways').click()
  await third.page.waitForFunction(() => document.querySelector('.history video').currentTime >= 0.9)
  assert.equal(await entry.getByRole('button', { name: 'Delete video' }).count(), 0)
  if (shots) await third.page.screenshot({ path: resolve(shots, 'recorded-test-therapist.png'), fullPage: true })

  // Only the patient deletes the video; the numbers stay for both.
  const fourth = await open(patient)
  await button(fourth.nav, 'Exercises').click()
  await fourth.page.getByRole('button', { name: 'Practice history' }).click()
  const mine = fourth.page.locator('.history article')
  await button(mine, 'Delete video').click()
  await button(mine, 'Delete for good').click()
  await mine.getByText('Video removed').waitFor()
  state = await api('state', {}, therapist)
  assert.equal(state.results[0].clip, undefined)
  assert.equal(state.results[0].flags, '1:side')
  await third.page.reload()
  await button(third.nav, 'Patients').click()
  await third.page.locator('.history article').getByText('Video removed').waitFor()

  // A recorder that produces nothing offers the count instead of waiting for ever.
  const recorderThat = (behaviour) => `window.MediaRecorder = class {
    static isTypeSupported() { return true }
    state = 'inactive'
    start() { this.state = 'recording'; ${behaviour} }
    stop() { this.state = 'inactive'; setTimeout(() => this.onstop()) }
  }`
  const empty = await open(patient, { init: recorderThat('') })
  let broken = await record(empty.page, empty.nav)
  await button(broken, 'Stop').click()
  await broken.getByText('The video could not be recorded.').waitFor()
  await button(broken, 'Save without video').click()
  await broken.getByLabel('Repetitions completed').waitFor()
  await empty.context.close()

  // A recorder that fails says so instead of carrying on.
  const failing = await open(patient, { init: recorderThat('setTimeout(() => this.onerror(), 500)') })
  await button(failing.nav, 'Exercises').click()
  await failing.page.locator('article.plan').getByRole('button', { name: /^(Start|Repeat)/ }).click()
  await button(failing.page.getByRole('dialog'), 'Record test').click()
  await failing.page.getByRole('dialog').getByText('Recording failed.').waitFor()
  await failing.context.close()

  // A video that cannot be sent does not take the count with it.
  const full = await open(patient)
  await full.page.route('**/api/clipstart', (route) => route.fulfill({
    status: 429, json: { error: 'You have reached today’s video limit.' },
  }))
  broken = await record(full.page, full.nav)
  await button(broken, 'Stop').click()
  await broken.locator('video[src^="blob:"]').waitFor()
  assert.equal(await button(broken, 'Save without video').count(), 0)
  await button(broken, 'Send to therapist').click()
  await broken.getByText('video limit').waitFor()
  await button(broken, 'Save without video').click()
  await broken.getByLabel('Repetitions completed').waitFor()
  await full.context.close()

  // A frozen camera keeps the timer and still stops at the limit.
  const stalled = await open(patient, { clock: true })
  broken = await record(stalled.page, stalled.nav)
  await stalled.page.evaluate(() => { window.freeze = true })
  await broken.getByText('Feed paused').waitFor()
  assert.doesNotMatch(await broken.locator('.recording-timer').textContent(), /0:00 /)
  await stalled.page.clock.fastForward(61000)
  await button(broken, 'Send to therapist').waitFor()
  await stalled.context.close()

  assert.deepEqual(errors, [])
  console.log('Recorded test: patient and therapist flows passed.')
} finally {
  await browser.close()
  server.close()
  db.close()
}
