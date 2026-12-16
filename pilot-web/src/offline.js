// Installed synchronously on the outer WebView before either portal is loaded.
const nativeFetch = window.fetch.bind(window)
const pending = new Map()
let worker
let counter = 0

const reply = (status, data) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
const failure = (status, error) => reply(status, { error })
const unavailable = () => failure(503, 'Local storage unavailable. Reopen the pilot and retry.')

// Some Android WebViews route worker subrequests outside shouldInterceptRequest.
// Load both assets on the trusted document, then transfer SQLite to the worker.
async function loadWorker() {
  const [source, machine] = await Promise.all([
    nativeFetch('/offline-worker.js'), nativeFetch('/sql-wasm.wasm'),
  ])
  if (!source.ok || !machine.ok) throw new Error('assets')
  const [js, bytes] = await Promise.all([source.text(), machine.arrayBuffer()])
  const url = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }))
  try {
    worker = new Worker(url)
    worker.postMessage(bytes, [bytes])
  } finally {
    URL.revokeObjectURL(url)
  }
}
window.offlineReady = new Promise((resolve, reject) => {
  function stop(reason) {
    worker?.terminate()
    worker = null
    reject(new Error(reason))
    for (const finish of pending.values()) finish(unavailable())
    pending.clear()
  }
  loadWorker().then(() => {
    worker.onerror = () => stop('worker')
    worker.onmessageerror = () => stop('transfer')
    worker.onmessage = ({ data }) => {
      if (data.ready === true) return resolve()
      if (data.ready === false) return stop(data.stage)
      pending.get(data.id)?.(reply(data.status, data.data))
    }
  }).catch(() => stop('assets'))
})
// Sign-in can surface an initialization error even if the host has no status UI.
window.offlineReady.catch(() => {})

async function route(request, action) {
  if (request.method !== 'POST') return failure(405, 'POST required.')
  if (request.headers.get('content-type') !== 'application/json')
    return failure(415, 'JSON required.')
  const token = request.headers.get('authorization')?.match(/^Bearer ([\w-]+)$/)?.[1]
  const bytes = await request.arrayBuffer()
  if (bytes.byteLength > 64000) return failure(413, 'Request too large.')
  let payload
  try {
    payload = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return failure(400, 'Invalid JSON.')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return failure(400, 'Invalid request.')

  const portal = request.headers.get('X-Pilot-Portal')
  if ((action === 'login' || action === 'register') && portal && payload.role !== portal)
    return failure(403, 'Choose the matching portal to continue.')

  try {
    await window.offlineReady
  } catch {
    return unavailable()
  }
  if (!worker) return unavailable()
  const { signal } = request
  if (signal.aborted) throw signal.reason
  return new Promise((resolve, reject) => {
    const id = ++counter
    const cancel = () => {
      pending.delete(id)
      reject(signal.reason)
    }
    signal.addEventListener('abort', cancel, { once: true })
    pending.set(id, (response) => {
      pending.delete(id)
      signal.removeEventListener('abort', cancel)
      resolve(response)
    })
    worker.postMessage({ id, action, token, payload })
  })
}

window.fetch = (input, init) => {
  const url = new URL(input?.url || input, location.href)
  if (!url.pathname.startsWith('/api/')) return nativeFetch(input, init)
  if (url.origin !== location.origin) return Promise.resolve(failure(403, 'Wrong origin.'))
  return route(new Request(input, init), url.pathname.slice(5))
}
