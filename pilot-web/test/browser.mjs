import { strict as assert } from 'node:assert'
import { readFile, readdir } from 'node:fs/promises'
import { extname } from 'node:path'
import { chromium } from 'playwright'
import initSqlJs from 'sql.js'
import { checkPassword } from '../../studio/server/store.mjs'

const origin = 'https://appassets.androidplatform.net'
const assets = new Set(await readdir('dist'))
const studio = await readFile('../studio/public/index.html', 'utf8')
const child = studio.replace('<script type="module"', '<script src="/portal.js"></script><script type="module"')
const host = `<!doctype html><script src="/offline.js"></script>
<iframe name="patient" width="540" height="850" src="/client.html?portal=patient"></iframe>
<iframe name="therapist" width="540" height="850" src="/client.html?portal=therapist"></iframe>`
const errors = []
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' })
const ctx = await browser.newContext({ viewport: { width: 1180, height: 930 } })
ctx.setDefaultTimeout(15000)
const content = {
  '.woff2': 'font/woff2', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.js': 'text/javascript', '.wasm': 'application/octet-stream', '.task': 'application/octet-stream',
}
const headers = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; media-src 'self' blob:; img-src 'self' blob: data:",
  'X-Content-Type-Options': 'nosniff',
}

// All network requests are intercepted. Even the HTTPS origin is synthetic.
await ctx.route('**/*', async route => {
  const url = new URL(route.request().url())
  const name = url.pathname.slice(1)
  if (url.origin === origin && !name.includes('..')) {
    if (name === '' || name === 'client.html') {
      return route.fulfill({ status: 200, headers, contentType: 'text/html; charset=utf-8', body: name ? child : host })
    }
    if (name === 'favicon.ico') return route.fulfill({ status: 204 })
    const mime = content[extname(name)]
    if (mime) {
      const file = (assets.has(name) ? 'dist/' : '../studio/public/') + name
      const body = await readFile(file)
      return route.fulfill({ status: 200, headers, contentType: mime, body })
    }
  }
  errors.push('Unexpected network request to ' + url.pathname)
  return route.abort()
})
ctx.on('page', page => {
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
})

const credentials = {
  patient: { role: 'patient', email: 'aarav@example.test', password: 'Aarav-demo-27' },
  therapist: { role: 'therapist', email: 'meera@example.test', password: 'Meera-demo-27' },
}
const signup = {
  role: 'patient', name: 'Pilot fixture', email: 'pilot@example.test',
  goal: 'Try the local pilot', password: 'Synthetic-example-28',
}

async function post(frame, action, payload = {}, token, status = 200) {
  const response = await frame.evaluate(async ({ action, payload, token }) => {
    const ticket = token === undefined ? sessionStorage.getItem('ticket') : token
    const res = await fetch('/api/' + action, {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { 'Content-Type': 'application/json', ...(ticket ? { Authorization: 'Bearer ' + ticket } : {}) },
      signal: AbortSignal.timeout(12000),
    })
    return { status: res.status, data: await res.json() }
  }, { action, payload, token })
  assert.equal(response.status, status, action + ' ' + response.status + ' ' + (response.data.error || ''))
  return response.data
}

async function opened(page, role) {
  const frame = page.frame({ name: role })
  await frame.getByRole('button', { name: 'Open ' + role + ' demo' }).click()
  await frame.getByRole('heading', { name: /Hello,/ }).waitFor()
  assert.equal((await post(frame, 'state')).user.role, role)
  return frame
}

async function inspectLocalDb(page) {
  const bytes = await page.evaluate(() => new Promise((ok, fail) => {
    const request = indexedDB.open('movement-pilot-v1')
    request.onerror = () => fail(request.error)
    request.onsuccess = () => {
      const store = request.result.transaction('sqlite').objectStore('sqlite')
      const read = store.get('pilot')
      read.onsuccess = () => {
        request.result.close()
        ok([...read.result.snapshot])
      }
    }
  }))
  const SQL = await initSqlJs()
  const db = new SQL.Database(new Uint8Array(bytes))
  const hash = db.exec("SELECT hash FROM users WHERE email='pilot@example.test'")[0].values[0][0]
  assert.equal(checkPassword(signup.password, hash), true, 'Parity with Studio scrypt verification')
  assert.equal(db.exec('PRAGMA integrity_check')[0].values[0][0], 'ok')
  db.close()
  return Buffer.from(bytes)
}

try {
  const page = await ctx.newPage()
  await page.goto(origin)
  await page.evaluate(() => window.offlineReady)
  await post(page, 'state', {}, null, 401)
  await post(page, 'login', { ...credentials.patient, role: 'therapist' }, null, 403)
  await post(page, 'login', { ...credentials.patient, password: 'IncorrectPassword' }, null, 401)
  await post(page.frame({ name: 'patient' }), 'login', credentials.therapist, null, 403)
  const [p, t] = await Promise.all([opened(page, 'patient'), opened(page, 'therapist')])
  const [patientTicket, therapistTicket] = await Promise.all([p, t].map(
    frame => frame.evaluate(() => sessionStorage.getItem('ticket')),
  ))
  assert(patientTicket && therapistTicket && patientTicket !== therapistTicket)
  assert.equal(await page.evaluate(() => sessionStorage.length), 0)
  assert.equal((await post(p, 'state')).user.role, 'patient')
  console.log('PASS both Studio portals, isolated sessions and role checks')

  const { token } = await post(page, 'register', signup, null)
  const account = await post(page, 'state', {}, token)
  const patient = account.user.id
  assert.deepEqual(account.bookings, [])
  await post(page, 'message', { peer: 2, body: 'Unrelated' }, token, 403)
  await post(t, 'assign', { patient, exercise: 'raise', reps: 3, instructions: '' }, undefined, 403)
  const start = new Date(Date.now() + 3 * 86400000)
  start.setUTCHours(9, 30, 0, 0)
  const request = { start: start.valueOf(), therapist: 2, kind: 'home', address: 'Fictional address', reason: 'Demo' }
  const visit = (await post(page, 'book', request, token)).bookings[0]
  await post(p, 'book', request, undefined, 409)
  await post(p, 'status', { id: visit.id, status: 'cancelled' }, undefined, 404)
  await post(t, 'status', { id: visit.id, status: 'confirmed' })
  await post(t, 'assign', { patient, exercise: 'raise', reps: 3, instructions: 'Fictional plan' })
  const plan = (await post(page, 'state', {}, token)).plans[0]
  await post(page, 'record', { plan: plan.id, source: 'replay', reps: 2, pain: 3, note: 'Sample' }, token)
  assert.equal((await post(t, 'state')).results.find(row => row.plan === plan.id).pain, null)
  await post(t, 'retire', { id: plan.id })
  await post(page, 'record', { plan: plan.id, source: 'manual', reps: 1, note: '' }, token, 409)
  await post(t, 'status', { id: visit.id, status: 'completed', summary: 'Synthetic feedback' })
  await Promise.all([
    post(p, 'message', { peer: 2, body: 'Patient message' }),
    post(t, 'message', { peer: 1, body: 'Therapist message' }),
  ])
  assert.equal((await post(p, 'state')).messages.filter(m => m.body.endsWith(' message')).length, 2)
  assert.deepEqual((await post(page, 'state', {}, token)).messages, [])
  console.log('PASS enrollment, authorization, overlapping visits, assignments, results and simultaneous writes')

  const id = (await post(p, 'state')).bookings.find(b => b.kind === 'video').id
  const { key } = await post(p, 'room', { id, op: 'join' })
  assert.equal((await post(t, 'room', { id, op: 'join' })).key, key)
  await post(p, 'room', { id, key, op: 'send', signal: { description: { type: 'offer' } } })
  const { messages } = await post(t, 'room', { id, key, op: 'poll' })
  assert.equal(messages[0].signal.description.type, 'offer')
  assert.equal((await post(t, 'room', { id, key, op: 'poll', ack: messages[0].id })).messages.length, 0)
  await post(p, 'logout')
  await post(page, 'state', {}, patientTicket, 401)
  assert.equal((await post(t, 'room', { id, key, op: 'poll' })).ended, true)
  assert.equal((await post(t, 'state')).user.role, 'therapist')
  console.log('PASS shared call-room signaling, acknowledgments, logout and room teardown')

  const bytes = await inspectLocalDb(page)
  for (const secret of [signup.password, token, patientTicket, therapistTicket, key])
    assert(!bytes.includes(secret), 'No plaintext passwords, tokens or room keys in SQLite')
  await page.reload()
  await page.evaluate(() => window.offlineReady)
  await post(page, 'state', {}, therapistTicket, 401)
  await post(page, 'state', {}, token, 401)
  const fresh = await post(page, 'login', signup, null)
  const restored = await post(page, 'state', {}, fresh.token)
  assert.equal(restored.bookings[0].summary, 'Synthetic feedback')
  assert.equal(restored.results[0].note, 'Sample')
  assert.equal(restored.plans[0].active, 0)
  const reloaded = await opened(page, 'patient')
  assert.equal((await post(reloaded, 'state')).messages.filter(m => m.body.endsWith(' message')).length, 2)
  assert.deepEqual(errors, [])
  console.log('PASS SQLite integrity, Node scrypt compatibility, data persistence, no persisted sessions or network API calls')
} finally {
  await browser.close()
}
