// Run after portal.mjs. Exercise the very same files and origin used by PracticeManager.
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { strict as assert } from 'node:assert'
const { chromium } = createRequire(new URL('../../pilot-web/package.json', import.meta.url))(
  'playwright',
)
const origin = 'https://appassets.androidplatform.net'
const assets = new URL('../app/src/main/assets/portal/', import.meta.url)
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.task': 'application/octet-stream',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
}
const headers = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:",
}
const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: { width: 390, height: 788 },
  isMobile: true,
  hasTouch: true,
})
const errors = []
const page = await context.newPage()
page.setDefaultTimeout(14000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') console.error(m.text().slice(0, 180))
})
await context.route('**/*', async (route) => {
  const url = new URL(route.request().url())
  if (url.origin !== origin || url.pathname.startsWith('/api/')) {
    errors.push(url.pathname)
    return route.abort()
  }
  if (url.pathname === '/favicon.ico') return route.fulfill({ status: 204 })
  const file = new URL(url.pathname.slice(1), assets)
  const type = types[extname(url.pathname)]
  if (!type || !file.href.startsWith(assets.href)) return route.abort()
  await route.fulfill({ status: 200, headers, contentType: type, body: await readFile(file) })
})
const open = async (role) => {
  await page.evaluate((role) => window.switchPortal(role), role)
  return page.frameLocator('iframe[title="' + role + ' workspace"]')
}
const click = (frame, name) => frame.getByRole('button', { name, exact: true }).first().click()
const snap = async (name) => {
  if (process.env.PILOT_PREVIEW)
    await page.screenshot({ path: process.env.PILOT_PREVIEW + '/' + name + '.png' })
}
try {
  await page.goto(origin + '/pilot.html')
  await page.locator('iframe').first().waitFor()
  const p = await open('patient')
  await p.getByText('Welcome back').waitFor()
  await snap('login')
  await click(p, 'Open patient demo')
  await p.getByText('Hello, Nishant').waitFor()
  await snap('home')
  const t = await open('therapist')
  await click(t, 'Open therapist demo')
  await t.getByText('Hello, Doctor Ayush').waitFor()
  await snap('therapist')
  console.log('PASS dual portals')
  await click(t, 'Join call')
  await click(t, 'Join with test feed')
  await open('patient')
  await click(p, 'Join call')
  await click(p, 'Join with test feed')
  for (const [name, frame] of [
    ['patient', p],
    ['therapist', t],
  ]) {
    await open(name)
    await frame.getByText('Connected', { exact: true }).waitFor()
    const video = frame.locator('video.remote')
    await video.evaluate(async (v) => {
      for (let i = 0; i < 90; i++) {
        if (v.videoWidth > 0 && v.currentTime > 0.1) return
        await new Promise((r) => setTimeout(r, 100))
      }
      throw Error('No received video')
    })
  }
  await snap('call')
  await click(t, 'Leave')
  await open('patient')
  await p.getByText(/The call ended/).waitFor()
  await click(p, 'Close')
  console.log('PASS WebRTC test video in both roles, hangup')
  await open('therapist')
  await click(t, 'Menu')
  await click(t, 'Patients')
  await click(t, 'Assign exercise')
  await t.getByRole('combobox', { name: /Movement/ }).selectOption('raise')
  await t.getByLabel('Daily repetitions').fill('1')
  await t.getByPlaceholder('What should the patient focus on?').fill('Pilot sample')
  await click(t, 'Send to patient')
  await t.getByText('Pilot sample').first().waitFor()
  await open('patient')
  await p.getByText('Pilot sample').first().waitFor()
  await click(p, 'Start shoulder raise')
  await click(p, 'Run pose model on one sample rep')
  await p.getByText(/Model estimate from animation/).waitFor({ timeout: 55000 })
  await snap('tracking')
  await click(p, 'Save as replay')
  await p.getByText('Replay saved separately').waitFor()
  await open('therapist')
  await t
    .locator('.history')
    .getByText(/Sample replay/)
    .first()
    .waitFor()
  console.log('PASS one sample rep through model and therapist history')
  await page.reload()
  await page.locator('iframe').first().waitFor()
  await open('patient')
  await click(p, 'Open patient demo')
  await p.getByText('Pilot sample').first().waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS local persistence, no unexpected network requests')
} catch (e) {
  console.error('Diagnostics', errors)
  await snap('failure')
  throw e
} finally {
  await browser.close()
}
