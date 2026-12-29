import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { createSiteHandler } from '../scripts/site.mjs'
import { handleCare } from '../server/care.mjs'
import { asset } from '../../studio/public/motion/voice-cues.js'

// Exercise the built site and the real voice decoder on loopback. Records,
// credentials, camera frames and UI state only exist for this browser session.
const { chromium } = createRequire(new URL('../../studio/package.json', import.meta.url))('playwright')
const users = [
  { id: 1, role: 'patient', name: 'Test patient', therapistId: 2 },
  { id: 2, role: 'therapist', name: 'Test therapist' },
]
const db = { users, auth: [], bookings: [], plans: [], messages: [], results: [], rooms: {} }
handleCare(db, users[1], 'assign', {patient: 1, exercise: 'lying-heel-slide', reps: 2})
const server = createServer()
await new Promise(done => server.listen(0, '127.0.0.1', done))
const origin = 'http://127.0.0.1:' + server.address().port
server.on('request', await createSiteHandler({ origin, allowAddress: ip => ip === '127.0.0.1' }))
const browser = await chromium.launch({channel: 'chrome', headless: true})
try {
  for (const viewport of [{width: 320, height: 568}, {width: 360, height: 740},
    {width: 740, height: 360}, {width: 568, height: 320}]) {
    const context = await browser.newContext({ viewport, isMobile: true, hasTouch: true })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    page.setDefaultTimeout(12000)
    await context.route('**/*', async route => {
      const url = new URL(route.request().url())
      assert.equal(url.origin, origin)
      if (!url.pathname.startsWith('/api/')) return route.continue()
      assert.equal(url.pathname, '/api/state')
      await route.fulfill({json: {...handleCare(db, users[0], 'state', {}), paired: true}})
    })
    await page.addInitScript(() => {
      sessionStorage.setItem('ticket', 'memory-only-marker')
      const start = AudioBufferSourceNode.prototype.start
      window.played = []
      AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
        const data = this.buffer.getChannelData(0)
        const from = Math.round(offset * this.buffer.sampleRate)
        const end = Math.min(data.length, from + Math.round(duration * this.buffer.sampleRate))
        let energy = 0
        for (let i = from; i < end; i++) energy += data[i] * data[i]
        window.played.push({duration, rms: Math.sqrt(energy / (end - from)), state: this.context.state})
        return start.apply(this, arguments)
      }
      navigator.mediaDevices.getUserMedia = async opts => {
        if (opts.audio !== false) throw Error('Unexpected microphone capture')
        const frame = document.createElement('canvas')
        frame.width = 360; frame.height = 640
        const stream = frame.captureStream(12)
        window.cameraTrack = stream.getVideoTracks()[0]
        const timer = setInterval(() => {
          if (window.cameraTrack.readyState !== 'live') return clearInterval(timer)
          frame.getContext('2d').fillRect(0, 0, frame.width, frame.height)
        }, 80)
        return stream
      }
    })
    await page.goto(origin + '/?signin=1')
    const button = (target, name) => target.getByRole('button', {name, exact:true})
    await button(page.getByRole('navigation', {name:'Workspace navigation'}), 'Exercises').click()
    await button(page.locator('article.plan'), 'Start').click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('Position your phone').waitFor()
    if (process.argv[2] && viewport.width === 360)
      await page.screenshot({ path:resolve(process.argv[2], 'revive-practice-setup.png') })
    await button(dialog, 'Start camera').click()
    await page.waitForFunction(() => document.querySelector('video')?.videoWidth > 0)
    const geometry = await dialog.evaluate(el => {
      const stage = el.querySelector('.camera-stage').getBoundingClientRect()
      return {
        width: el.clientWidth, height: el.clientHeight, stageHeight: stage.height,
        cueFont: parseFloat(getComputedStyle(el.querySelector('.camera-feedback b')).fontSize),
        overflow: el.scrollWidth - el.clientWidth,
        smallTargets: [...el.querySelectorAll('button')].filter(b => b.getBoundingClientRect().height < 47.9).map(b => b.textContent),
      }
    })
    assert.equal(geometry.width, viewport.width)
    assert.equal(geometry.height, viewport.height)
    assert.ok(geometry.stageHeight >= viewport.height / 2, JSON.stringify(geometry))
    assert.ok(geometry.cueFont >= 20)
    assert.equal(geometry.overflow, 0)
    assert.deepEqual(geometry.smallTargets, [])
    if (viewport.width === 568) {
      await dialog.getByText('Bring your working side into view.').waitFor()
      for (const scale of ['100%', '200%']) {
        await page.evaluate(size => { document.documentElement.style.fontSize = size }, scale)
        for (const label of ['Log by hand', 'Stop', 'Review result']) {
          const box = await button(dialog, label).boundingBox()
          assert.ok(box.y >= 0 && box.y + box.height <= viewport.height + 1, label + ' at ' + scale)
        }
        const cue = dialog.getByRole('region', {name: 'Movement cue and repetitions'})
        assert(await cue.evaluate(el => el.scrollHeight <= el.clientHeight || getComputedStyle(el).overflowY === 'auto'))
      }
      await page.evaluate(() => { document.documentElement.style.fontSize = '' })
    }
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/motion/' + asset)
    await button(dialog, 'Voice off').click()
    assert.equal((await response).headers()['content-type'], 'audio/mpeg')
    await page.waitForFunction(() => window.played.some(p => p.state === 'running' && p.rms > .01 && p.duration > .5))
    if (process.argv[2] && viewport.width === 360) {
      await dialog.getByText('Bring your working side into view.').waitFor()
      await page.screenshot({ path:resolve(process.argv[2], 'revive-camera-framing.png') })
    }
    await button(dialog, 'Voice on').click()
    assert.equal(await button(dialog, 'Voice off').getAttribute('aria-pressed'), 'false')
    await button(dialog, 'Fill preview').click()
    assert.equal(await dialog.locator('video').evaluate(v => getComputedStyle(v).objectFit), 'cover')
    await button(dialog, 'Fit full frame').click()
    await button(dialog, 'Log by hand').click()
    await dialog.getByLabel('Repetitions completed').waitFor()
    assert.equal(await page.evaluate(() => window.cameraTrack.readyState), 'ended')
    assert.deepEqual(errors, [])
    console.log('PASS', viewport, geometry, 'bundled voice decoded and played, manual exit released camera')
    await context.close()
  }
} finally {
  await browser.close()
  server.close()
}
