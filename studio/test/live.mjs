// Visible, opt-in hardware rehearsal. Never grant permissions, record media or save images.
import { chromium } from 'playwright'
import { start } from '../server.mjs'
const server = await start({ port: 0, file: ':memory:' })
const origin = 'http://127.0.0.1:' + server.address().port
const browser = await chromium.launch({
  channel: 'chrome',
  headless: false,
  args: [
    '--start-maximized',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ],
})
browser.on('disconnected', () => server.close())
const ctx = await browser.newContext({ viewport: null })
const movementOnly = process.argv.includes('--movement')
ctx.setDefaultTimeout(12000)
const click = (page, name) => page.getByRole('button', { name, exact: true }).first().click()
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const p = await ctx.newPage()
const status = async (page, message) =>
  page.evaluate((text) => {
    const dialog = document.querySelector('dialog') || document.body
    const label = document.getElementById('live-instruction') || document.createElement('div')
    label.id = 'live-instruction'
    label.style.cssText =
      'position:fixed;top:5px;left:50%;transform:translateX(-50%);border-radius:12px;padding:8px 16px;background:#103f38;color:white;z-index:99999;box-shadow:0 3px 15px #0002;font:600 15px system-ui;text-align:center;pointer-events:none;width:max-content;max-width:88vw'
    label.textContent = text
    dialog.append(label)
    if (!text) label.remove()
    else
      setTimeout(() => {
        if (label.textContent === text) label.remove()
      }, 11000)
  }, message)
let t
try {
  console.log('LOCAL ONLY', origin)
  await p.goto(origin)
  await click(p, 'Open patient demo')
  ;[t] = await Promise.all([
    ctx.waitForEvent('page'),
    p.getByRole('link', { name: 'Open therapist portal' }).first().click(),
  ])
  await click(t, 'Open therapist demo')
  await p.getByText('Hello, Nishant').waitFor()
  await t.getByText('Hello, Doctor Ayush').waitFor()
  console.log('PASS independent sessions')
  await click(t, 'Patients')
  await click(t, 'Assign exercise')
  await t.getByRole('combobox', { name: /Movement/ }).selectOption('raise')
  await t.getByLabel('Daily repetitions').fill('1')
  await t
    .getByPlaceholder('What should the patient focus on?')
    .fill('Camera check · Keep shoulders, elbows and hips visible.')
  await click(t, 'Send to patient')
  await p
    .getByText('Camera check · Keep shoulders, elbows and hips visible.', { exact: true })
    .waitFor()
  console.log('PASS one-rep assignment delivered')
  if (!movementOnly) {
    await click(t, 'Home')
    await click(t, 'Join call')
    await p.bringToFront()
    await click(p, 'Join call')
    await click(p, 'Use camera and microphone')
    await status(
      p,
      'Camera check   ·   In Chrome choose Allow this time. Only this laptop receives the call.',
    )
    console.log('AWAITING camera and microphone permission')
    await p.waitForFunction(
      () =>
        document.querySelector('video.self')?.videoWidth > 0 ||
        document.querySelector('dialog [role=alert]'),
      null,
      { timeout: 240000 },
    )
    const err = await p
      .locator('dialog [role=alert]')
      .first()
      .textContent({ timeout: 200 })
      .catch(() => null)
    if (err) throw Error(err)
    const local = await p
      .locator('video.self')
      .evaluate((v) => ({
        width: v.videoWidth,
        height: v.videoHeight,
        video: v.srcObject.getVideoTracks()[0]?.readyState,
        mic: v.srcObject.getAudioTracks()[0]?.readyState,
        muted: !v.srcObject.getAudioTracks()[0]?.enabled,
      }))
    console.log('Camera input', JSON.stringify(local))
    await click(t, 'Join with test feed')
    for (const q of [p, t]) {
      await q.bringToFront()
      await q.getByText('Connected', { exact: true }).waitFor({ timeout: 20000 })
      await q.waitForFunction(() => {
        const v = document.querySelector('video.remote')
        return v?.videoWidth > 0 && v.currentTime > 0.3
      })
      const stats = await q
        .locator('video.remote')
        .evaluate((v) => ({
          width: v.videoWidth,
          height: v.videoHeight,
          frames: v.getVideoPlaybackQuality().totalVideoFrames,
          audio: v.srcObject.getAudioTracks().map((t) => t.readyState),
        }))
      console.log(
        'PASS ' + (q === t ? 'therapist receiving physical webcam' : 'patient receiving test feed'),
        JSON.stringify(stats),
      )
    }
    await status(
      t,
      'Therapist view   ·   Live video received. The movement check opens in 8 seconds.',
    )
    await wait(8000)
    await click(t, 'Leave')
    await p.bringToFront()
    await p.getByText(/The call ended/).waitFor()
    await click(p, 'Close')
    console.log('PASS hangup')
    await wait(900)
    await click(t, 'Patients')
  }
  await p.bringToFront()
  await click(p, 'Start shoulder raise')
  await status(
    p,
    'When ready, choose Start camera. Keep this tab in view. Save the result to check delivery.',
  )
  console.log('WAITING for Start camera. No movement is recorded automatically.')
  let cue,
    visible = false,
    liveReview = false
  while (!p.isClosed() && !t.isClosed()) {
    await wait(500)
    const s = await p.evaluate(() => ({
      cue: document.querySelector('dialog .bar b')?.textContent,
      live: !!document.querySelector('dialog canvas[aria-label^="Live movement tracking"]'),
      angle: document
        .querySelector('dialog canvas')
        ?.getAttribute('aria-label')
        ?.includes('degrees'),
      completed:
        !!document.querySelector('dialog form .readings') &&
        !document.querySelector('dialog form .notice'),
      error: document.querySelector('dialog [role=alert]')?.textContent,
    }))
    if (s.error && s.error !== cue) {
      cue = s.error
      console.log('CHECK', cue)
    }
    if (s.live && s.cue !== cue) {
      cue = s.cue
      console.log('Camera cue:', cue)
    }
    if (s.live && s.angle && !visible) {
      visible = true
      console.log('PASS visible joints')
    }
    if (s.completed && !liveReview) {
      liveReview = true
      console.log('PASS camera repetition counted, waiting for user review')
      await status(
        p,
        'One rep counted. Choose Save result to show it to the therapist on this laptop.',
      )
    }
    if (
      await t
        .locator('.history article')
        .filter({ hasText: /· Camera/ })
        .count()
    ) {
      console.log('PASS camera result received in therapist practice history')
      await t.bringToFront()
      await t
        .locator('.history article')
        .filter({ hasText: /· Camera/ })
        .first()
        .scrollIntoViewIfNeeded()
      await status(
        t,
        'Live result received   ·   This rehearsal clears when the test browser closes.',
      )
      break
    }
  }
} catch (e) {
  console.log('CHECK', e.message.slice(0, 360))
  if (!p.isClosed()) {
    await p.bringToFront().catch(() => {})
    for (const b of ['Leave', 'Stop'])
      await p
        .getByRole('button', { name: b, exact: true })
        .click({ timeout: 600 })
        .catch(() => {})
    await status(
      p,
      'Rehearsal paused   ·   You can retry from this screen or close the window.',
    ).catch(() => {})
  }
}
console.log('Portals open until this Chrome window closes.')
