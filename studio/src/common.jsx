import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { X, CalendarDays, Video, House, Hospital, ArrowRight, Search } from 'lucide-react'
export const Studio = createContext(null)
export function useStudio() {
  return useContext(Studio)
}

export const deviceApp = __CONNECTED_RELEASE__ && /\bMovementConnect\/\d/.test(navigator.userAgent)
const deviceHandleKey = 'movement.deviceSession'
export function currentTicket() {
  return sessionStorage.getItem('ticket') || (deviceApp && localStorage.getItem(deviceHandleKey)) || null
}
export function saveTicket(token) {
  if (deviceApp && token.startsWith('device.')) {
    // The bearer secret lives only in the HttpOnly cookie. This handle selects it.
    localStorage.setItem(deviceHandleKey, token)
    sessionStorage.removeItem('ticket')
  } else sessionStorage.setItem('ticket', token)
}
export function forgetTicket() {
  sessionStorage.removeItem('ticket')
  if (deviceApp) localStorage.removeItem(deviceHandleKey)
}

function sessionHeaders(action, token) {
  const remember = deviceApp && ['activate','login','googlefinish'].includes(action)
  const session = remember ? 'remember' : token?.startsWith('device.') ? token : null
  return session ? { 'X-Movement-Session': session } : token ? { Authorization: 'Bearer ' + token } : {}
}

// Video pieces travel as bytes; a failure still carries a JSON message.
async function videoRequest(action, body, headers) {
  let res
  try {
    res = await fetch('/api/' + action, {
      method: 'POST',
      headers: { ...headers, ...sessionHeaders(action, currentTicket()) },
      body,
      signal: AbortSignal.timeout(30000),
    })
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.')
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw Object.assign(new Error(data?.error || 'The service did not respond. Please try again.'), { status: res.status })
  }
  return res
}
export const putPiece = async (id, seq, data) => {
  await videoRequest('clipput', data,
    { 'Content-Type': 'application/octet-stream', 'X-Clip-Id': id, 'X-Clip-Seq': String(seq) })
}
export async function getPiece(result, seq) {
  const res = await videoRequest('clipget', JSON.stringify({ result, seq }), { 'Content-Type': 'application/json' })
  return {
    data: await res.arrayBuffer(),
    mime: res.headers.get('X-Clip-Mime'),
    chunks: Number(res.headers.get('X-Clip-Chunks')),
  }
}

export async function api(action, payload = {}, token = currentTicket()) {
  let res
  try {
    res = await fetch('/api/' + action, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...sessionHeaders(action, token),
      },
      body: JSON.stringify(payload),
      keepalive: payload.op === 'leave',
      signal: AbortSignal.timeout(12000),
    })
  } catch {
    throw new Error('Cannot reach the server. Check your connection and try again.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data || typeof data !== 'object' || Array.isArray(data)) {
    const message = data?.error || 'The service did not respond. Please try again.'
    throw Object.assign(new Error(message), { status: res.ok ? 502 : res.status })
  }
  if (__CONNECTED_RELEASE__ && Array.isArray(data.results)) {
    data.results = data.results.filter((r) => r.source === 'camera' || r.source === 'manual')
  }
  return data
}

export function Brand() {
  if (__CONNECTED_RELEASE__) return <div className="brand revive-brand" aria-label="Revive">
    <img className="revive-symbol" src="/revive-mark.png" alt="" width="42" height="42"/>
    <img className="revive-wordmark" src="/revive-wordmark.png" alt="Revive" width="94" height="29"/>
  </div>
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" width="42" height="42" />
      <span className="brand-name">
        Movement <span className="brand-edition">{__CONNECTED_RELEASE__ ? 'Connect' : 'With Physios'}</span>
      </span>
    </div>
  )
}
export function SessionPending({ children }) {
  return (
    <div className="session-pending" role="status">
      <div className="pending-mark" aria-hidden="true"><img src={__CONNECTED_RELEASE__ ? "/revive-mark.png" : "/mark.svg"} alt="" width="58" height="58" /></div>
      <p>{children}</p>
    </div>
  )
}
export function CareSearch({ label, value, onChange }) {
  return <label className="roster-search">
    <Search aria-hidden="true"/>
    <input type="search" aria-label={label} placeholder={label} value={value} onChange={e => onChange(e.target.value)} />
  </label>
}

export function VisitDate({ start }) {
  return <span className="care-date" aria-hidden="true">
    <b>{when(start, { day: '2-digit' })}</b><small className="rv-measure">{when(start, { month: 'short' })}</small>
  </span>
}

export function Avatar({ name }) {
  return (
    <span className="avatar" aria-hidden>
      {name
        .replace(/^Dr /, '')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((n) => n[0])
        .join('')
        .toUpperCase()}
    </span>
  )
}
export function Modal({ title, children, close, wide, fullScreen = false }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-labelledby="dialog-heading"
      className={fullScreen ? 'practice-screen' : wide ? 'wide' : ''}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <header className="bar">
        <h2 id="dialog-heading">{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}
export function Form({
  submit, children, label, icon: Icon = ArrowRight, className = '', retryable = false,
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const sending = useRef(false)
  const submission = useRef(null)
  async function handle(event) {
    event.preventDefault()
    if (sending.current) return
    sending.current = true
    setBusy(true)
    setError('')
    try {
      const fields = Object.fromEntries(new FormData(event.currentTarget))
      if (retryable) {
        const values = JSON.stringify(fields)
        if (submission.current?.values !== values)
          submission.current = { values, id: crypto.randomUUID() }
      }
      await submit(fields, submission.current?.id)
      submission.current = null
    } catch (err) {
      setError(err.message)
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  return (
    <form className={'stack ' + className} onSubmit={handle}>
      {children}
      {error && <p role="alert">{error}</p>}
      {label && (
        <button disabled={busy} type="submit" className="primary">
          {busy ? 'One moment…' : label}
          <Icon size={18} />
        </button>
      )}
    </form>
  )
}
export const types = {
  video: ['Video consultation', Video],
  home: ['Home visit', House],
  clinic: ['Clinic visit', Hospital],
}
export const zone = 'Asia/Kolkata'
export const when = (t, opts = { day: 'numeric', month: 'short' }) =>
  new Date(t).toLocaleString('en-IN', { timeZone: zone, ...opts })
export const dayKey = (t) => new Date(t + 19800000).toISOString().slice(0, 10)
export {dayStart} from './recovery.mjs'
export const time = (t) => when(t, { hour: 'numeric', minute: '2-digit', hour12: true })
export const longDate = (t) => when(t, { day: 'numeric', weekday: 'long', month: 'long' })
export const fullDate = (t) =>
  when(t, { day: 'numeric', weekday: 'short', month: 'short' }) + ' · ' + time(t)
export const today = (t) => dayKey(t) === dayKey(Date.now())
export const byPeer = (item, id) => item.patient === id || item.therapist === id
export const active = (b) => ['requested', 'confirmed'].includes(b.status)
export function Empty({ children }) {
  return <div className="empty">{children}</div>
}
export function BookButton({ compact = false }) {
  const { open } = useStudio()
  return (
    <button className="primary rv-action" onClick={() => open('book')}>
      <CalendarDays />
      {compact ? 'Book' : 'Book appointment'}
    </button>
  )
}
export function Status({ value }) {
  return <span className={'status rv-chip ' + value}>{value[0].toUpperCase() + value.slice(1)}</span>
}
