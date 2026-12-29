// Target an already running *test* Android WebView Shell on about:blank.
// The caller supplies a loopback CDP port and an adb-reversed HTTP port.
// No app installation, device webcam, production service or stored database.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { createSiteHandler } from '../scripts/site.mjs'
import { handleCare } from '../server/care.mjs'

const [cdpPort, sitePort] = process.argv.slice(2).map(Number)
if (![cdpPort, sitePort].every(p => Number.isInteger(p) && p >= 1024 && p <= 65535))
  throw Error('Supply the forwarded WebView Shell port and the reversed site port.')
const origin = 'http://127.0.0.1:' + sitePort
const pages = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json()
const target = pages.find(p => p.type === 'page' && p.url === 'about:blank')
if (!target) throw Error('Open the dedicated Android test shell on about:blank first.')
const ws = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail })
let id = 0
const waiting = new Map(), blocked = []
function cdp(method, params = {}) {
  const seq = ++id
  return new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN) return reject(Error('Android test shell disconnected'))
    const timer = setTimeout(() => { waiting.delete(seq); reject(Error('Android test shell timed out: ' + method)) }, 20000)
    waiting.set(seq, {
      resolve: value => { clearTimeout(timer); resolve(value) },
      reject: error => { clearTimeout(timer); reject(error) },
    })
    ws.send(JSON.stringify({id:seq, method, params}))
  })
}
ws.onclose = () => {
  for (const {reject} of waiting.values()) reject(Error('Android test shell disconnected'))
  waiting.clear()
}
ws.onmessage = async event => {
  const m = JSON.parse(event.data)
  if (waiting.has(m.id)) {
    const {resolve, reject} = waiting.get(m.id)
    waiting.delete(m.id)
    if (m.error) reject(Error(m.error.message))
    else resolve(m.result)
  } else if (m.method === 'Fetch.requestPaused') {
    const {requestId, request} = m.params
    if (new URL(request.url).origin === origin) await cdp('Fetch.continueRequest', {requestId})
    else {
      blocked.push(new URL(request.url).origin)
      await cdp('Fetch.failRequest', {requestId, errorReason:'BlockedByClient'})
    }
  }
}
async function evaluate(expression) {
  const m = await cdp('Runtime.evaluate', {expression, returnByValue:true, awaitPromise:true, userGesture:true})
  if (m.exceptionDetails) throw Error(m.exceptionDetails.exception?.description || m.exceptionDetails.text)
  return m.result.value
}
const users = [{id:1, name:'Android QA', role:'patient', therapistId:2}, {id:2, name:'Clinician QA', role:'therapist'}]
const db = {users, auth:[], bookings:[], plans:[], messages:[], results:[], rooms:{}}
for (const exercise of ['curl', 'knee'])
  handleCare(db, users[1], 'assign', {patient:1, exercise, reps:1})
const serve = await createSiteHandler({origin, allowAddress:ip => ip === '127.0.0.1'})
const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, origin).pathname
    if (path.startsWith('/__test_motion__/')) {
      const file = path.split('/').pop()
      assert(['render.js','counter.js','replay.js'].includes(file))
      res.writeHead(200, {'Content-Type':'text/javascript'})
      return res.end(await readFile(new URL('../../studio/public/motion/' + file, import.meta.url)))
    }
    if (path.startsWith('/api/')) {
      const action = path.slice(5)
      assert(['state','record'].includes(action))
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}')
      const state = handleCare(db, users[0], action, body)
      res.writeHead(200, {'Content-Type':'application/json'})
      return res.end(JSON.stringify({...state, paired:true}))
    }
    await serve(req, res)
  } catch (err) {
    res.writeHead(400); res.end('Test request rejected')
  }
})
await new Promise(ok => server.listen(sitePort, '127.0.0.1', ok))
async function until(expression, timeout = 25000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await evaluate(expression)) return
    await new Promise(ok => setTimeout(ok, 220))
  }
  const screen = await evaluate('document.body.innerText.slice(0,700)')
  throw Error('Android test timed out waiting for ' + expression + '\n' + screen)
}
try {
  const ua = await evaluate('navigator.userAgent')
  assert.match(ua, /Android.*\bwv\b/)
  await cdp('Fetch.enable', {patterns:[{urlPattern:'http*', requestStage:'Request'}]})
  await cdp('Page.enable')
  const setup = await cdp('Page.addScriptToEvaluateOnNewDocument', {source:
    "if (location.origin === " + JSON.stringify(origin) + ") sessionStorage.setItem('ticket','in-memory-android-qa')"})
  await cdp('Page.navigate', {url:origin + '/?signin=1'})
  await until("!!document.querySelector('button[aria-label=Exercises]')")
  await evaluate(`(()=>{
    window.choose = (name, root=document) => [...root.querySelectorAll('button')].find(b => b.offsetWidth && (b.getAttribute('aria-label') === name || b.innerText.trim() === name))?.click()
    choose('Exercises')
  })()`)
  await evaluate(`(async()=>{
    const { drawSubject } = await import('/__test_motion__/render.js')
    const { samplePose } = await import('/__test_motion__/replay.js')
    navigator.mediaDevices.getUserMedia = async options => {
      if (options.audio !== false) throw Error('Exercise requested a microphone')
      const source = document.createElement('canvas')
      source.width=480; source.height=270
      const ctx=source.getContext('2d',{willReadFrequently:true}), movement=window.expectedMovement
      function paint(t) {
        ctx.save(); ctx.scale(.5,.5)
        drawSubject(ctx,movement,samplePose(movement,t))
        ctx.restore()
      }
      paint(0)
      const stream=source.captureStream(12)
      window.qaTrack=stream.getVideoTracks()[0]
      let elapsed=0
      const timer=setInterval(()=>{
        if(window.qaTrack.readyState==='ended') return clearInterval(timer)
        paint(elapsed)
        if(['Joints in view','Finding joints'].includes(document.querySelector('.camera-state')?.textContent) || elapsed>0) elapsed+=90
      },90)
      return stream
    }
  })()`)
  for (const [exercise, name] of [['curl','Elbow curl'], ['knee','Seated knee extension']]) {
    await until("document.querySelectorAll('article.plan').length===2")
    await evaluate('window.expectedMovement=' + JSON.stringify(exercise))
    await evaluate("choose('Start',[...document.querySelectorAll('article.plan')].find(p=>p.innerText.includes(" + JSON.stringify(name) + ")))")
    await until("!!document.querySelector('dialog[open]')")
    await evaluate("choose('Start camera',document.querySelector('dialog'))")
    await until("!!document.querySelector('dialog.practice-screen video')")
    await until("!!document.querySelector('dialog form textarea[name=note]')", 80000)
    assert.equal(await evaluate('window.qaTrack.readyState'), 'ended')
    await evaluate("choose('Save result',document.querySelector('dialog'))")
    await until("!document.querySelector('dialog[open]')")
    const result = handleCare(db, users[1], 'state', {}).results.find(x => x.exercise === exercise)
    assert.equal(result?.source, 'camera')
    assert.equal(result.reps, 1)
    assert.ok(result.range > 0 && result.tempo > 0)
    console.log('PASS Android WebView estimated and saved', name, {reps:result.reps, range:result.range, tempo:result.tempo})
  }
  assert.deepEqual(blocked, [])
  console.log('PASS Android WebView', ua, 'all requests local')
  await cdp('Page.removeScriptToEvaluateOnNewDocument', {identifier:setup.identifier})
} finally {
  await cdp('Page.navigate', {url:'about:blank'}).catch(() => {})
  ws.close()
  server.close()
}
