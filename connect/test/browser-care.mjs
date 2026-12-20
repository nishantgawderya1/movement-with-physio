import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'

const click = (page, name) => page.getByRole('button', { name, exact: true }).first().click()
export async function navigate(page, name) {
  const mobile = page.getByRole('navigation', { name: 'Workspace navigation' })
  if (await mobile.isVisible()) {
    if (name === 'Progress' || name === 'Sign out') {
      await click(mobile, 'Profile')
      return click(page.locator('main'), name === 'Progress' ? 'Practice progress' : name)
    }
    return click(mobile, name === 'Appointments' ? 'Visits' : name)
  }
  return click(page.locator('aside'), name)
}

export async function retryCommittedWrite(page, action, submitLabel) {
  const pattern = '**/api/' + action
  const ids = []
  const intercept = async route => {
    ids.push(route.request().postDataJSON().requestId)
    if (ids.length > 1) return route.continue()
    const response = await route.fetch()
    assert.equal(response.status(), 200)
    await route.fulfill({ status: 503, json: { error: 'Connection interrupted in QA.' } })
  }
  await page.route(pattern, intercept)
  try {
    await click(page, submitLabel)
    await page.getByRole('alert').filter({ hasText: 'Connection interrupted in QA.' }).waitFor()
    const reply = page.waitForResponse(r => new URL(r.url()).pathname === '/api/' + action && r.status() === 200)
    await click(page, submitLabel)
    await reply
    assert.ok(ids[0])
    assert.deepEqual(ids, [ids[0], ids[0]])
    console.log('PASS lost acknowledgement and same-request retry:', action)
  } finally {
    await page.unroute(pattern, intercept)
  }
}

// Only used against the disposable loopback fixture. Supply changing pixels as
// camera input while keeping Connect's shipped tracker, model and save path intact.
export async function verifyCameraHandoff(patient, therapist, note) {
  const route = '**/__test_motion__/*.js'
  const modules = ['replay.js', 'render.js', 'counter.js']
  await patient.route(route, async (request) => {
    const file = new URL(request.request().url()).pathname.split('/').pop()
    assert.ok(modules.includes(file))
    const body = await readFile(new URL('../../studio/public/motion/' + file, import.meta.url))
    await request.fulfill({ contentType: 'text/javascript', body })
  })
  await patient.evaluate(async () => {
    const { samplePose } = await import('/__test_motion__/replay.js')
    const { drawSubject } = await import('/__test_motion__/render.js')
    let denied = false
    navigator.mediaDevices.getUserMedia = async ({ audio, video }) => {
      if (audio !== false || !video) throw Error('Expected video-only exercise capture')
      if (!denied) {
        denied = true
        throw new DOMException('Denied', 'NotAllowedError')
      }
      const surface = document.createElement('canvas')
      surface.width = 960
      surface.height = 540
      const ctx = surface.getContext('2d')
      drawSubject(ctx, 'raise', samplePose('raise', 0))
      const stream = surface.captureStream(20)
      window.exerciseTrack = stream.getVideoTracks()[0]
      let elapsed = 0
      const timer = setInterval(() => {
        if (window.exerciseTrack.readyState === 'ended') return clearInterval(timer)
        drawSubject(ctx, 'raise', samplePose('raise', elapsed))
        elapsed += 50
      }, 50)
      return stream
    }
  })
  await click(patient.locator('article.plan').filter({ hasText: note }), 'Repeat')
  await click(patient, 'Start camera')
  await patient.getByRole('alert').filter({ hasText: /permission was denied/i }).waitFor()
  await click(patient, 'Start camera')
  const form = patient.getByRole('dialog')
  await patient.waitForFunction(() => {
    const screen = document.querySelector('dialog.practice-screen')
    const stage = screen?.querySelector('.camera-stage')
    const video = stage?.querySelector('video')
    const controls = screen?.querySelector('.camera-actions')
    if (!video?.videoWidth || !controls) return false
    const frame = screen.getBoundingClientRect()
    return Math.abs(frame.width - innerWidth) < 2 && Math.abs(frame.height - innerHeight) < 2 &&
      stage.clientHeight > innerHeight / 2 && controls.getBoundingClientRect().bottom <= innerHeight &&
      getComputedStyle(video).objectFit === 'contain'
  })
  await form.locator('[name=note]').waitFor({ timeout: 60000 })
  assert.equal(await patient.evaluate(() => window.exerciseTrack.readyState), 'ended')
  const cameraNote = 'Camera ' + note
  await form.locator('[name=note]').fill(cameraNote)
  await click(form, 'Save result')
  await navigate(patient, 'Progress')
  for (const page of [patient, therapist]) {
    const result = page.locator('.history article').filter({ hasText: cameraNote })
    await result.waitFor()
    assert.match(await result.innerText(), /· Camera/)
    assert.match(await result.innerText(), /1 of 1 rep.*range.*s\/rep/)
    await click(result, 'Discuss this result')
    const draft = await page.getByRole('textbox', { name: 'Message' }).inputValue()
    assert.match(draft, page === patient ? /question about my shoulder raise/ : /reviewed your shoulder raise/)
    assert.ok(draft.includes('IST'))
    assert.equal(await page.getByRole('log').getByText(draft.trim(), { exact: true }).count(), 0)
    await page.getByRole('heading', { name: page === patient ? 'Mira' : 'Priya', exact: true }).waitFor()
    await page.getByRole('textbox', { name: 'Message' }).fill(draft + 'Edited question from QA.')
    await click(page, 'Send')
    await page.getByRole('log').getByText(draft + 'Edited question from QA.', { exact: true }).waitFor()
  }
  await patient.getByRole('log').getByText(/reviewed your shoulder raise.+Edited question from QA/).waitFor()
  await therapist.getByRole('log').getByText(/question about my shoulder raise.+Edited question from QA/).waitFor()
  await patient.unroute(route)
  console.log('PASS denied camera, retry, synthetic camera repetition, automatic release, reviewed result, explicit two-way result discussion')
}

export async function verifyOtherVisits(patient, therapist) {
  for (const kind of ['Clinic', 'Home', 'Instant']) {
    await navigate(patient, 'Home')
    await click(patient, 'Book appointment')
    const form = patient.getByRole('dialog')
    const reason = kind + ' visit QA'
    if (kind === 'Instant') {
      await form.getByLabel('Request a video consultation now').check()
    } else {
      await click(form, kind)
      if (kind === 'Home') await form.getByLabel('Visit address').fill('Fictional QA address')
      await form.locator('.times button:enabled').first().click()
    }
    await form.getByLabel('Reason for visit').fill(reason)
    await click(form, 'Request appointment')
    await navigate(therapist, 'Appointments')
    await click(therapist, 'Open')
    const visit = page => page.locator('article.visit').filter({ hasText: reason })
    await visit(therapist).waitFor()
    if (kind === 'Home') await visit(therapist).getByText('Fictional QA address').waitFor()
    const actor = kind === 'Home' ? patient : therapist
    await click(visit(actor), kind === 'Home' ? 'Cancel' : 'Decline')
    await click(actor.getByRole('dialog'), 'Cancel appointment')
    for (const page of [patient, therapist]) {
      await click(page, 'History')
      await visit(page).getByText('Cancelled', { exact: true }).waitFor()
    }
  }
  console.log('PASS clinic, home and instant video requests, patient cancellation, therapist decline and both histories')
}

export async function verifyPlanAndProfile(patient, therapist, note) {
  await navigate(therapist, 'Patients')
  await click(therapist, 'Priya')
  await click(therapist, 'Retire Shoulder raise')
  await click(therapist.getByRole('dialog'), 'Remove from plan')
  await navigate(patient, 'Exercises')
  await patient.getByText('Your exercises will appear here when your therapist assigns a plan.').waitFor()
  await navigate(patient, 'Progress')
  await patient.getByText('Camera ' + note, { exact: true }).waitFor()
  await navigate(patient, 'Profile')
  await click(patient, 'Personal details')
  const profile = patient.getByRole('dialog')
  await profile.getByLabel('Movement goal').fill('Demo movement goal')
  await click(profile, 'Save changes')
  await patient.reload()
  await navigate(patient, 'Profile')
  await click(patient, 'Personal details')
  assert.equal(await profile.getByLabel('Movement goal').inputValue(), 'Demo movement goal')
  await click(profile, 'Close')
  await click(therapist, 'Invite patient')
  const invite = therapist.getByRole('dialog')
  await invite.getByLabel('Patient name or reference').fill('Unused invitation')
  await click(invite, 'Create invitation')
  await click(invite, 'Done')
  await click(therapist, 'Revoke invitation for Unused invitation')
  await click(invite, 'Revoke invitation')
  await therapist.getByText('No pending invitations.').waitFor()
  console.log('PASS archived plan keeps past readings, edited profile survives reload, unused invitation revoked')
}
