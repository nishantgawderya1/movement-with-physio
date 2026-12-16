// Same-origin sibling frames share native sessionStorage. Each Studio shell
// needs its own in-memory ticket and must forget it when its document ends.
const portal = new URLSearchParams(location.search).get('portal')
if (!['patient', 'therapist'].includes(portal) || window.parent === window)
  throw new Error('Open the patient or therapist portal inside the Android pilot.')

const session = new Map()
Object.defineProperty(window, 'sessionStorage', {
  value: {
    getItem: (key) => session.get(String(key)) ?? null,
    setItem(key, value) { session.set(String(key), String(value)) },
    removeItem(key) { session.delete(String(key)) },
    clear() { session.clear() },
    key: (index) => [...session.keys()][index] ?? null,
    get length() { return session.size },
  },
})

const nativeFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = new URL(input?.url || input, location.href)
  if (!url.pathname.startsWith('/api/')) return nativeFetch(input, init)
  const request = new Request(input, init)
  request.headers.set('X-Pilot-Portal', portal)
  return parent.fetch(request)
}

window.addEventListener('pagehide', (event) => {
  if (event.persisted) return
  const token = session.get('ticket')
  session.clear()
  if (token) {
    parent.fetch('/api/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: '{}',
    }).catch(() => {})
  }
})
