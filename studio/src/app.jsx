import { createRoot } from 'react-dom/client'
import { useEffect, useState, useRef } from 'react'
import {
  House,
  CalendarDays,
  UsersRound,
  ChartNoAxesColumnIncreasing,
  MessageCircle,
  LogOut,
  ExternalLink,
  Activity,
  Menu,
  X,
} from 'lucide-react'
import { api, Avatar, BookButton, Brand, longDate, Studio } from './common'
import { Auth } from './auth'
import { Appointments, BookingForm, StatusForm } from './appointments'
import { PatientHome, TherapistHome, Messages, Profile } from './home'
import { Assignment, History, Patients, PlanList, Retire, Tracker, Week } from './exercises'
import { Call } from './call'
import './style.css'
import './responsive.css'

function App() {
  const [data, setData] = useState(null),
    [loading, load] = useState(!!sessionStorage.getItem('ticket'))
  const [notice, inform] = useState(''),
    [offline, warn] = useState(''),
    [toast, notify] = useState('')
  const [page, navigate] = useState('Home'),
    [dialog, show] = useState(null),
    [peerId, setPeer] = useState(null),
    [menu, expand] = useState(false)
  const version = useRef(0),
    timer = useRef()
  function go(page) {
    navigate(page)
    expand(false)
    window.scrollTo(0, 0)
  }
  function open(kind, item) {
    show({ kind, item })
    expand(false)
  }
  function close() {
    show(null)
  }
  function clear(message = '') {
    version.current++
    sessionStorage.removeItem('ticket')
    close()
    go('Home')
    setData(null)
    setPeer(null)
    inform(message)
    warn('')
    notify('')
  }
  async function authenticate(token) {
    const state = await api('state', {}, token)
    sessionStorage.setItem('ticket', token)
    setData(state)
    inform('')
  }
  async function logout() {
    const token = sessionStorage.getItem('ticket')
    clear()
    try {
      await api('logout', {}, token)
    } catch {
      inform('Signed out locally. The server could not confirm session revocation.')
    }
  }
  async function save(action, fields, message) {
    const ticket = sessionStorage.getItem('ticket')
    try {
      const result = await api(action, fields, ticket)
      if (sessionStorage.getItem('ticket') !== ticket) return
      version.current++
      setData(result)
      warn('')
      if (message) {
        notify(message)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => notify(''), 3500)
      }
    } catch (e) {
      if (e.status === 401) clear(e.message)
      throw e
    }
  }
  useEffect(() => {
    const token = sessionStorage.getItem('ticket')
    if (!token) return
    authenticate(token)
      .catch((e) => clear(e.message))
      .finally(() => load(false))
  }, [])
  useEffect(() => {
    if (!data) return
    const token = sessionStorage.getItem('ticket')
    let done = false,
      refresh
    const poll = async () => {
      if (document.hidden) {
        refresh = setTimeout(poll, 2500)
        return
      }
      const current = version.current
      try {
        const next = await api('state', {}, token)
        if (!done && current === version.current) {
          setData(next)
          warn('')
        }
      } catch (e) {
        if (done || current !== version.current) return
        if (e.status === 401) clear(e.message)
        else warn('Sync paused. Trying to reconnect…')
      }
      if (!done) refresh = setTimeout(poll, 2200)
    }
    refresh = setTimeout(poll, 2200)
    return () => {
      done = true
      clearTimeout(refresh)
    }
  }, [data?.user.id])
  if (loading)
    return (
      <main className="loading">
        <Brand />
        <p>Opening your workspace…</p>
      </main>
    )
  if (!data) return <Auth authenticate={authenticate} notice={notice} />
  const { user, contacts } = data
  const patient = user.role === 'patient',
    other = patient ? 'therapist' : 'patient'
  const peer = contacts.find((c) => c.id === peerId) || contacts[0]
  const tabs = {
    Home: House,
    Appointments: CalendarDays,
    ...(patient
      ? { Exercises: Activity, Progress: ChartNoAxesColumnIncreasing }
      : { Patients: UsersRound }),
    Messages: MessageCircle,
  }
  const screens = {
    Home: patient ? <PatientHome /> : <TherapistHome />,
    Appointments: <Appointments />,
    Patients: <Patients />,
    Messages: <Messages />,
    Exercises: (
      <section className="panel">
        <h2>Daily plan</h2>
        <PlanList plans={data.plans.filter((p) => p.active)} />
      </section>
    ),
    Progress: (
      <div className="dashboard progress">
        <section className="panel">
          <History results={data.results} />
        </section>
        <section className="panel">
          <Week results={data.results} />
        </section>
      </div>
    ),
  }
  const item = dialog?.item
  const dialogs = {
    profile: <Profile />,
    book: <BookingForm />,
    assign: <Assignment peer={item} />,
    retire: <Retire plan={item} />,
    track: <Tracker plan={item} />,
    call: <Call item={item} />,
  }
  const linked = typeof data.paired === 'boolean'
  const otherPortal = linked ? (
    <strong>{patient ? 'Patient' : 'Therapist'} workspace</strong>
  ) : (
    <a className="other" href={'/?portal=' + other} target="_blank" rel="noopener noreferrer">
      Open {other} portal <ExternalLink />
    </a>
  )
  return (
    <Studio.Provider value={{ patient, peer, setPeer, open, close, go, save, data }}>
      <div className="shell">
        <header className="mobile bar">
          <Brand />
          <button
            className="icon"
            aria-label="Menu"
            aria-expanded={menu}
            onClick={() => expand(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
        </header>
        <aside className={menu ? 'shown' : ''}>
          <Brand />
          <button className="profile row" onClick={() => open('profile')}>
            <Avatar name={user.name} />
            <span>
              {user.name}
              <small>{patient ? 'Patient' : 'Physiotherapist'}</small>
            </span>
          </button>
          <nav aria-label="Main">
            {Object.entries(tabs).map(([id, Icon]) => (
              <button
                key={id}
                aria-current={id === page ? 'page' : undefined}
                onClick={() => go(id)}
              >
                <Icon />
                {id}
              </button>
            ))}
          </nav>
          <div className="aside-foot">
            <button onClick={logout}>
              <LogOut />
              Sign out
            </button>
            <div>
              {otherPortal}
              <small>
                {linked ? 'Private test · Use fictional data' : 'Local demo · Fictional data'}
              </small>
            </div>
          </div>
        </aside>
        {menu && (
          <button className="backdrop" aria-label="Close menu" onClick={() => expand(false)} />
        )}
        <main className="workspace">
          <header className="bar wrap page-title">
            <div>
              <h1>
                {page === 'Home'
                  ? 'Hello, ' + (patient ? user.name.split(' ')[0] : user.name)
                  : page}
              </h1>
              <p>{longDate(Date.now())} · IST</p>
            </div>
            {patient && data.paired !== false && <BookButton />}
          </header>
          {offline && <p role="alert">{offline}</p>}
          {data.paired === false ? (
            <section className="panel stack" role="status">
              <h2>Waiting for your {patient ? 'therapist' : 'patient'}</h2>
              <p>
                You’re signed in as the {user.role}. When the other person activates their own
                invitation, your shared video visit will appear here automatically.
              </p>
              <p>
                Keep your username <b>{user.username}</b> for the next time you sign in.
              </p>
              <button className="secondary" onClick={logout}>
                Sign out
              </button>
            </section>
          ) : (
            screens[page]
          )}
          <footer>
            {otherPortal}
            <small>
              {linked ? 'Private test · Use fictional data' : 'Local demo · Fictional data'}
            </small>
          </footer>
        </main>
      </div>
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
      {dialog && (dialogs[dialog.kind] || <StatusForm mode={dialog.kind} item={item} />)}
    </Studio.Provider>
  )
}
createRoot(document.getElementById('root')).render(<App />)
