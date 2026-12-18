import { chromium } from 'playwright'
import { start } from '../server.mjs'
import { strict as assert } from 'node:assert'
import { mkdir } from 'node:fs/promises'

const server = await start({ port: 0, file: ':memory:' })
const url = 'http://127.0.0.1:' + server.address().port
const folder = process.env.STUDIO_SCREENSHOTS || 'test-results'
await mkdir(folder, { recursive: true })
let browser
const problems = []
const button = (p, name) => p.getByRole('button', { name, exact: true }).first()
const click = (p, name) => button(p, name).click()
async function screenshot(p, name) {
  await p.evaluate(() => document.fonts.ready)
  await p.screenshot({ path: folder + '/' + name + '.png', fullPage: true, animations: 'disabled' })
  assert.ok(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + ' overflow',
  )
}
try {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL || 'chrome',
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--autoplay-policy=no-user-gesture-required',
    ],
  })
  const context = await browser.newContext({ viewport: { width: 1366, height: 850 } })
  context.setDefaultTimeout(30000)
  // Keep peer connections, SDP, ICE and stream decoding real. By default
  // inject only input devices, avoiding platform-dependent camera drivers.
  await context.addInitScript((useChromeDevices) => {
    if (location.hostname !== '127.0.0.1') return
    const NativePeer = window.RTCPeerConnection
    window.RTCPeerConnection = class extends NativePeer {
      constructor(...args) {
        super(...args)
        window.peerForTest = this
      }
    }
    if (useChromeDevices) return
    navigator.mediaDevices.getUserMedia = async ({ audio, video }) => {
      const surface = document.createElement('canvas')
      surface.width = 480
      surface.height = 270
      const ctx = surface.getContext('2d')
      const stream = surface.captureStream(15)
      const tick = setInterval(() => {
        if (stream.getVideoTracks()[0].readyState === 'ended') {
          clearInterval(tick)
          return
        }
        ctx.fillStyle = '#145648'
        ctx.fillRect(0, 0, 480, 270)
        ctx.fillStyle = 'white'
        ctx.font = '24px sans-serif'
        ctx.fillText('Simulated camera ' + performance.now().toFixed(0), 60, 135)
      }, 65)
      if (audio) {
        const sound = new AudioContext()
        const tone = sound.createOscillator()
        const dest = sound.createMediaStreamDestination()
        tone.connect(dest)
        tone.start()
        const track = dest.stream.getAudioTracks()[0]
        stream.addTrack(track)
        const cleanup = setInterval(() => {
          if (track.readyState === 'ended') {
            clearInterval(cleanup)
            tone.stop()
            sound.close()
          }
        }, 100)
      }
      return stream
    }
  }, process.env.CHROME_FAKE_MEDIA === '1')
  context.on('page', (p) => {
    p.on('pageerror', (e) => problems.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') console.log('console', m.text().slice(0, 180))
    })
    p.on('request', (r) => {
      if (!r.url().startsWith(url + '/') && !r.url().startsWith('blob:'))
        problems.push('nonlocal request')
    })
  })
  const p = await context.newPage()
  await p.goto(url)
  await button(p, 'Open patient demo').waitFor()
  await screenshot(p, 'login')
  await click(p, 'Open patient demo')
  const [t] = await Promise.all([
    context.waitForEvent('page'),
    p.getByRole('link', { name: 'Open therapist portal' }).first().click(),
  ])
  await click(t, 'Open therapist demo')
  await p.getByText('Hello, Nishant').waitFor()
  await t.getByText('Hello, Doctor Ayush').waitFor()
  await screenshot(p, 'patient')
  await screenshot(t, 'therapist')
  await p.reload()
  await p.getByText('Hello, Nishant').waitFor()
  console.log('PASS separate account sessions & reload')
  const camera = 'Use camera and microphone',
    demo = 'Join with test feed'
  for (const [patientFeed, therapistFeed] of [
    [demo, demo],
    [camera, demo],
    [camera, camera],
  ]) {
    await click(p, 'Join call')
    await click(t, 'Join call')
    await click(p, patientFeed)
    await click(t, therapistFeed)
    for (const page of [p, t]) {
      await page.bringToFront()
      await page.getByText('Connected', { exact: true }).waitFor()
      await page.waitForFunction(
        () =>
          document.querySelector('video.remote')?.videoWidth > 0 &&
          document.querySelector('video.remote').currentTime > 0.15,
      )
      const getsAudio = (page === p ? therapistFeed : patientFeed) === camera
      if (getsAudio) {
        const sender = page === p ? t : p
        await click(sender, 'Unmute')
        await page.waitForFunction(async () => {
          const stats = await window.peerForTest.getStats()
          return Array.from(stats.values()).some(
            (r) => r.type === 'inbound-rtp' && r.kind === 'audio' && r.totalAudioEnergy > 0,
          )
        })
        await click(sender, 'Mute')
      }
      if (patientFeed === camera && therapistFeed === camera) {
        await click(page, 'Unmute')
        await page.waitForFunction(() =>
          document
            .querySelector('video.remote')
            .srcObject.getAudioTracks()
            .some((t) => t.readyState === 'live'),
        )
        await click(page, 'Mute')
      }
    }
    await screenshot(
      p,
      patientFeed !== therapistFeed
        ? 'mixed-call'
        : patientFeed === camera
          ? 'camera-call'
          : 'test-call',
    )
    await click(t, 'Stop video')
    await click(t, 'Start video')
    await click(p, 'Leave')
    await t.getByText(/The call ended/).waitFor()
    await click(t, 'Close')
    console.log('PASS WebRTC media and hangup · ' + patientFeed + ' / ' + therapistFeed)
  }
  await click(t, 'Patients')
  await click(t, 'Assign exercise')
  await t.getByRole('combobox', { name: /Movement/ }).selectOption('knee')
  await t.getByLabel('Daily repetitions').fill('1')
  await t.getByPlaceholder('What should the patient focus on?').fill('Test assignment')
  await click(t, 'Send to patient')
  await p.getByText('Test assignment', { exact: true }).waitFor()
  await screenshot(t, 'roster')
  await click(p, 'Start seated knee extension')
  await p.bringToFront()
  await click(p, 'Try sample replay')
  await p.waitForTimeout(1500)
  await screenshot(p, 'replay')
  await click(p, 'Save as replay')
  await p.getByText('Replay saved separately').waitFor()
  await p.getByText('0 of 3 exercises complete').waitFor()
  await click(p, 'Start seated knee extension')
  await click(p, 'Log by hand')
  await p.getByRole('textbox').fill('Felt easier today')
  await click(p, 'Save result')
  await p.getByText('1 of 3 exercises complete').waitFor()
  await t.getByText('Felt easier today').waitFor()
  console.log('PASS assignment, replay isolation, result sync')
  await p
    .locator('article.plan')
    .filter({ hasText: 'Shoulder raise' })
    .getByRole('button', { name: 'Start' })
    .click()
  await click(p, 'Run pose model on one sample rep')
  await p.getByText(/Model estimate from animation/).waitFor({ timeout: 60000 })
  await screenshot(p, 'model-sample')
  await click(p, 'Save as replay')
  await p.getByText('1 of 3 exercises complete').waitFor()
  await p.getByText('Replay saved separately').waitFor()
  console.log('PASS bundled pose inference with synthetic pixels in the patient workflow')
  await click(p, 'Book appointment')
  await p.locator('dialog').getByRole('button', { name: 'Home', exact: true }).click()
  await p.getByPlaceholder('Use a fictional address').fill('Test location')
  await p.locator('.times button:enabled').last().click()
  await p.getByPlaceholder('e.g. Review shoulder movement').fill('Test visit')
  await screenshot(p, 'book')
  await click(p, 'Request appointment')
  await click(t, 'Appointments')
  const visit = t.locator('article').filter({ hasText: 'Test visit' })
  await visit.getByRole('button', { name: 'Confirm' }).click()
  await click(t, 'Confirm appointment')
  const back = p.locator('article').filter({ hasText: 'Test visit' })
  await back.getByText('Confirmed').waitFor()
  await visit.getByRole('button', { name: 'Complete visit' }).click()
  await t.locator('textarea').fill('Your test summary')
  await t.locator('dialog').getByRole('button', { name: 'Complete visit' }).click()
  await click(p, 'History')
  await p.getByText('Your test summary', { exact: false }).waitFor()
  console.log('PASS home booking, approval, shared visit notes')
  await click(p, 'Messages')
  await click(t, 'Messages')
  await p.getByPlaceholder('Write a message').fill('Test message')
  await click(p, 'Send')
  await t.getByText('Test message', { exact: true }).waitFor()
  await t.getByPlaceholder('Write a message').fill('Received')
  await click(t, 'Send')
  await p.getByText('Received', { exact: true }).waitFor()
  await click(p, 'Home')
  await p.setViewportSize({ width: 390, height: 844 })
  await screenshot(p, 'phone')
  await click(p, 'Menu')
  await click(p, 'Exercises')
  await screenshot(p, 'phone-plan')
  await click(p, 'Menu')
  await click(p, 'Sign out')
  await click(p, 'Create an account')
  await p.getByLabel('Full name').fill('Test Patient')
  await p.getByLabel('Email address').fill('new.patient@example.test')
  await p.getByPlaceholder('At least 10 characters').fill('Trial-account-123')
  await click(p, 'Create patient account')
  await p.getByText('Hello, Test').waitFor()
  await screenshot(p, 'new-account')
  await click(p, 'Menu')
  await click(p, 'Sign out')
  await click(p, 'Therapist')
  const credentials = async () => {
    await p.getByLabel('Email address').fill('new.patient@example.test')
    await p.getByPlaceholder('Enter your password').fill('Trial-account-123')
    await click(p, 'Sign in')
  }
  await credentials()
  await p.getByText(/belongs to the other portal/).waitFor()
  await click(p, 'Patient')
  await credentials()
  await p.getByText('Hello, Test').waitFor()
  console.log('PASS new patient refused in therapist portal and admitted in patient portal')
  console.log('PASS two-way chat, phone navigation, logout & registration')
  assert.deepEqual(problems, [])
} catch (e) {
  for (const [i, p] of (browser?.contexts()[0]?.pages() || []).entries()) {
    await p.screenshot({ path: folder + '/error-' + i + '.png' }).catch(() => {})
  }
  console.error(problems)
  throw e
} finally {
  await browser?.close()
  server.close()
}
