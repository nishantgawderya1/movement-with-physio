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
  CalendarClock,
  UserRoundCheck,
  Ellipsis,
  X,
} from 'lucide-react'
import { api, currentTicket, saveTicket, forgetTicket, useStudio, Avatar, BookButton, Brand, SessionPending, longDate, Studio } from './common'
import { Auth } from './auth'
import { IntakePrompt, PatientIntake } from './consultation'
import { Appointments, BookingForm, StatusForm } from './appointments'
import { PatientHome, TherapistHome, Messages, Profile } from './home'
import { Assignment, ExercisePlan, History, Patients, PlanList, Retire, Tracker, Week } from './exercises'
import { Call } from './call'
import { InvitePatient, RevokeInvitation } from './invitations'
import './style.css'
import './responsive.css'

function appendMessages(state, incoming) {
  if (!state) return state
  const cursor = state.messages.at(-1)?.id || 0
  const newer = incoming.filter((message) => message.id > cursor)
  return newer.length ? { ...state, messages: [...state.messages, ...newer] } : state
}

function unreadFor(data, id) {
  return data.messages.filter(m => m.author !== data.user.id && (!id || m.author === id) && m.id > (data.readThrough?.[m.author] || 0)).length
}
function ConversationList({ openThread, selected, discover }) {
  const { data, save, open } = useStudio()
  const contacts = data.chatContacts || data.contacts
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const directoryHeading = useRef(null)
  useEffect(() => {
    if (discover && !selected) directoryHeading.current?.focus()
  }, [discover, selected])
  const matching = contacts.filter(c => c.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const latest = new Map()
  for (const m of data.messages) {
    const id = m.author !== data.user.id ? m.author : m.recipient ?? (m.patient === data.user.id ? m.therapist : m.patient)
    latest.set(id, m)
  }
  async function start(person) {
    try {
      await save('startchat', { peer: person.id })
      openThread(person.id)
    } catch (e) { setError(e.message) }
  }
  return <section className="inbox-list">
    <h2>Conversations</h2>
    {contacts.length > 1 && <input className="care-search" type="search" aria-label="Search conversations" placeholder="Search conversations" value={query} onChange={e => setQuery(e.target.value)} />}
    {contacts.length > 0 && !matching.length && <p role="status">No conversations match your search.</p>}
    {matching.sort((a,b) => (latest.get(b.id)?.id || 0) - (latest.get(a.id)?.id || 0)).map(person => {
      const count = unreadFor(data, person.id)
      return <button className="inbox-person" aria-current={selected === person.id ? "true" : undefined} aria-label={person.name} key={person.id} onClick={() => openThread(person.id)}>
        <Avatar name={person.name} /><span><strong>{person.name}</strong><small>{latest.get(person.id)?.body || (person.role === 'patient' ? 'Patient' : 'Physiotherapist')}</small></span>
        {count > 0 && <b className="unread-count">{count}</b>}
      </button>
    })}
    {!contacts.length && <p>No conversations yet.</p>}
    <h3 ref={directoryHeading} tabIndex={-1}>Find a therapist nearby</h3>
    <p>{data.user.city ? 'Showing therapists in ' + data.user.city : 'Add your city to find local therapists.'}</p>
    <button className="link" onClick={() => open('profile')}>Edit city and area</button>
    {data.user.city && !data.directory?.length && <p>No therapists are listed in this city yet.</p>}
    {data.directory?.map(person => <button className="inbox-person" key={person.id}
      aria-label={'Message ' + person.name} onClick={() => contacts.some(c => c.id === person.id) ? openThread(person.id) : start(person)}>
      <Avatar name={person.name}/><span><strong>{person.name}</strong><small>{[person.area,person.city].filter(Boolean).join(', ')}</small></span>
    </button>)}
    {error && <p role="alert">{error}</p>}
  </section>
}

function App() {
  const [invitationCode, setInvitationCode] = useState(() =>
    __CONNECTED_RELEASE__ ? new URLSearchParams(location.hash.slice(1)).get('code') || '' : '',
  )
  useEffect(() => {
    if (!__CONNECTED_RELEASE__) return
    const receiveInvitation = () => {
      const code = new URLSearchParams(location.hash.slice(1)).get('code')
      if (!code) return
      history.replaceState(history.state, '', location.pathname + location.search)
      setInvitationCode(code)
    }
    receiveInvitation()
    window.addEventListener('hashchange', receiveInvitation)
    return () => window.removeEventListener('hashchange', receiveInvitation)
  }, [])
  const [data, setData] = useState(null),
    [loading, load] = useState(!!currentTicket())
  const [restoreError, setRestoreError] = useState('')
  const [notice, inform] = useState(''),
    [offline, warn] = useState(''),
    [toast, notify] = useState('')
  const [page, navigate] = useState('Home'),
    [dialog, show] = useState(null),
    [peerId, setPeer] = useState(null),
    [menu, expand] = useState(false)
  const [chatId, openThread] = useState(null)
  const [splitInbox, setSplitInbox] = useState(() => window.matchMedia('(min-width: 1021px)').matches)
  useEffect(() => {
    if (!__CONNECTED_RELEASE__) return
    const desktop = window.matchMedia('(min-width: 1021px)')
    const update = () => setSplitInbox(desktop.matches)
    desktop.addEventListener('change', update)
    return () => desktop.removeEventListener('change', update)
  }, [])
  const [messageDraft, setMessageDraft] = useState(null)
  const version = useRef(0),
    timer = useRef()
  const menuButton = useRef(null)
  const menuClose = useRef(null)
  useEffect(() => {
    if (!menu) return
    menuClose.current?.focus()
    const onEscape = (event) => {
      if (event.key === 'Escape') expand(false)
    }
    const desktop = window.matchMedia('(min-width: 1021px)')
    const onResize = () => {
      if (desktop.matches) expand(false)
    }
    document.addEventListener('keydown', onEscape)
    desktop.addEventListener('change', onResize)
    return () => {
      document.removeEventListener('keydown', onEscape)
      desktop.removeEventListener('change', onResize)
      menuButton.current?.focus()
    }
  }, [menu])
  function selectPeer(id) {
    setMessageDraft(null)
    setPeer(id)
  }
  function go(page, draft = null) {
    openThread(draft?.peerId ?? null)
    setMessageDraft(draft)
    if (draft?.peerId) setPeer(draft.peerId)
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
    forgetTicket()
    close()
    go('Home')
    setData(null)
    setRestoreError('')
    setPeer(null)
    openThread(null)
    inform(message)
    warn('')
    notify('')
  }
  async function authenticate(token, newAccount = false) {
    const state = await api('state', {}, token)
    saveTicket(token)
    setInvitationCode('')
    if (__CONNECTED_RELEASE__) {
      const url = new URL(location.href)
      if (url.searchParams.has('activate')) {
        url.searchParams.delete('activate')
        history.replaceState(history.state, '', url.pathname + url.search)
      }
    }
    setData(state)
    if (__CONNECTED_RELEASE__ && newAccount && state.user.role === 'patient' && !state.hasIntake) open('intake')
    inform('')
  }
  async function logout() {
    const token = currentTicket()
    clear()
    try {
      await api('logout', {}, token)
    } catch {
      inform('Signed out locally. The server could not confirm session revocation.')
    }
  }
  async function save(action, fields, message) {
    const ticket = currentTicket()
    try {
      const delta = __CONNECTED_RELEASE__ && action === 'message'
      const payload = delta ? { ...fields, after: lastMessageId.current } : fields
      const result = await api(action, payload, ticket)
      if (currentTicket() !== ticket) return
      version.current++
      // The invitation code belongs only in the issuing dialog until it is dismissed.
      const { issuedInvitation, ...workspace } = result
      if (action === 'markread') {
        setData(state => state && ({ ...state, readThrough: { ...state.readThrough,
          [fields.peer]: Math.max(state.readThrough?.[fields.peer] || 0, result.through) } }))
      } else if (delta) setData((state) => appendMessages(state, result.messages))
      else setData(workspace)
      warn('')
      if (message) {
        notify(message)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => notify(''), 3500)
      }
      return issuedInvitation
    } catch (e) {
      if (e.status === 401 && currentTicket() === ticket) clear(e.message)
      throw e
    }
  }
  async function restore() {
    const token = currentTicket()
    if (!token) return
    load(true)
    setRestoreError('')
    try {
      const state = await api('state', {}, token)
      if (currentTicket() === token) setData(state)
    } catch (e) {
      if (currentTicket() !== token) return
      if (e.status === 401) clear(e.message)
      else
        setRestoreError('Your workspace could not be loaded. Check your connection and try again.')
    } finally {
      load(false)
    }
  }
  useEffect(() => {
    restore()
  }, [])
  const lastMessageId = useRef(0)
  lastMessageId.current = data?.messages.at(-1)?.id || 0
  const chatOpen = __CONNECTED_RELEASE__ && page === 'Messages'
  const inboxOpen = chatOpen && !chatId
  useEffect(() => {
    if (!data) return
    const token = currentTicket()
    let done = false, inFlight = false, timer, lastFull = inboxOpen ? 0 : Date.now(), failures = 0
    const interval = chatOpen ? 650 : 2200
    async function poll() {
      clearTimeout(timer)
      if (done || document.hidden || inFlight) return
      inFlight = true
      const current = version.current
      const delta = chatOpen && Date.now() - lastFull < (inboxOpen ? 10000 : 30000)
      try {
        let next = delta
          ? await api('inbox', { after: lastMessageId.current }, token)
          : await api('state', {}, token)
        const missingContact = delta && next.messages.some(m => m.author !== data.user.id && !(data.chatContacts || data.contacts).some(c => c.id === m.author))
        if (missingContact) next = await api('state', {}, token)
        if (!done && current === version.current) {
          if (!delta || missingContact) {
            setData(next)
            lastFull = Date.now()
          } else if (next.messages.length) {
            setData((previous) => {
              if (!previous || current !== version.current) return previous
              return appendMessages(previous, next.messages)
            })
          }
          warn('')
        }
        failures = 0
      } catch (e) {
        failures++
        if (!done && current === version.current) {
          if (e.status === 401) clear(e.message)
          else warn('Sync paused. Trying to reconnect…')
        }
      } finally {
        inFlight = false
        if (!done && !document.hidden) timer = setTimeout(poll, Math.min(10000, interval * 2 ** Math.min(failures, 4)))
      }
    }
    timer = setTimeout(poll, chatOpen ? 0 : interval)
    document.addEventListener('visibilitychange', poll)
    window.addEventListener('online', poll)
    return () => {
      done = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', poll)
      window.removeEventListener('online', poll)
    }
  }, [data?.user.id, chatOpen, inboxOpen])
  if (loading || restoreError)
    return (
      <main className="loading">
        {restoreError ? (
          <>
            <Brand />
            <p role="alert">{restoreError}</p>
            <button className="primary" onClick={restore}>
              Try again
            </button>
            <button className="link" onClick={logout}>
              Sign out
            </button>
          </>
        ) : (
          <SessionPending>Opening your workspace…</SessionPending>
        )}
      </main>
    )
  if (!data) return <Auth key={invitationCode} authenticate={authenticate} notice={notice} invitationCode={invitationCode} />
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
  const mobileTabs = ['Home', patient ? 'Exercises' : 'Patients', 'Appointments', 'Messages']
  const screens = {
    Home: patient ? <PatientHome /> : <TherapistHome />,
    Appointments: <Appointments />,
    Patients: <Patients />,
    Messages: __CONNECTED_RELEASE__ ? (
      <div className={'message-workspace' + (chatId ? ' has-thread' : '')}>
        {(!chatId || splitInbox) && <ConversationList selected={chatId} discover={messageDraft?.directory} openThread={id => {
          setMessageDraft(null)
          openThread(id)
        }}/>}
        {chatId ? <Messages key={chatId} chatPeer={(data.chatContacts || contacts).find(c => c.id === chatId)}
          back={() => { setMessageDraft(null); openThread(null) }}
          initialText={messageDraft?.peerId === chatId ? messageDraft.text : ''} /> :
          <div className="conversation-placeholder"><MessageCircle aria-hidden="true"/><h2>Select a conversation</h2></div>}
      </div>
    ) : <Messages key={peer?.id} chatPeer={peer}/>,
    Exercises: __CONNECTED_RELEASE__ ? <ExercisePlan /> : (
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
  const unread = __CONNECTED_RELEASE__ ? unreadFor(data) : 0
  const badge = unread > 0 ? <b className="unread-count" aria-label={unread + ' unread messages'}>{unread}</b> : null
  const item = dialog?.item
  const dialogs = {
    profile: <Profile />,
    intake: __CONNECTED_RELEASE__ && patient && <PatientIntake />,
    book: <BookingForm selected={item} />,
    assign: <Assignment peer={item} />,
    retire: <Retire plan={item} />,
    track: <Tracker plan={item} />,
    call: <Call item={item} />,
    ...(__CONNECTED_RELEASE__ && !patient && {
      invite: <InvitePatient colleague={Boolean(item?.colleague)} />,
      revokeinvite: <RevokeInvitation invitation={item} />,
    }),
  }
  const otherPortal = __CONNECTED_RELEASE__ ? (
    <strong>{patient ? 'Patient' : 'Therapist'} workspace</strong>
  ) : (
    <a className="other" href={'/?portal=' + other} target="_blank" rel="noopener noreferrer">
      Open {other} portal <ExternalLink />
    </a>
  )
  return (
    <Studio.Provider value={{ patient, peer, setPeer: selectPeer, open, close, go, save, data }}>
      <div className={page === 'Messages' ? 'shell chat-shell' : 'shell'}>
        <header className="mobile bar" inert={menu}>
          <Brand />
          {__CONNECTED_RELEASE__ && <button className="mobile-profile" aria-label="My profile" onClick={() => open('profile')}><Avatar name={user.name}/></button>}
        </header>
        <aside
          id="workspace-menu"
          className={menu ? 'shown' : ''}
          role={menu ? 'dialog' : undefined}
          aria-label={menu ? 'Workspace menu' : undefined}
          aria-modal={menu || undefined}
          onKeyDown={(event) => {
            if (!menu || event.key !== 'Tab') return
            const items = event.currentTarget.querySelectorAll('button:not(:disabled), a[href]')
            const first = items[0],
              last = items[items.length - 1]
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault()
              first.focus()
            }
          }}
        >
          <div className="bar">
            <Brand />
            {menu && (
              <button
                ref={menuClose}
                className="icon"
                aria-label="Close menu"
                onClick={() => expand(false)}
              >
                <X />
              </button>
            )}
          </div>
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
                aria-label={id === 'Messages' ? 'Messages' : undefined}
                disabled={data.paired === false && id !== 'Home'}
                aria-current={id === page ? 'page' : undefined}
                onClick={() => go(id)}
              >
                <Icon />
                {id}{id === 'Messages' && badge}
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
              {!__CONNECTED_RELEASE__ && <small>Local demo · Fictional data</small>}
            </div>
          </div>
        </aside>
        {menu && (
          <button
            className="backdrop"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => expand(false)}
          />
        )}
        <main className="workspace" inert={menu}>
          <header className="bar wrap page-title">
            <div>
              <h1>
                {page === 'Home'
                  ? 'Hello, ' + (patient ? user.name.split(' ')[0] : user.name)
                  : page}
              </h1>
              {(!__CONNECTED_RELEASE__ || page === 'Home' || page === 'Appointments') && <p>
                <CalendarClock aria-hidden="true" /> {longDate(Date.now())} · IST
              </p>}
            </div>
            {patient && data.paired !== false && (!__CONNECTED_RELEASE__ || page === 'Appointments') && <BookButton />}
          </header>
          {__CONNECTED_RELEASE__ && patient && data.paired === false && page === 'Home' && <IntakePrompt />}
          {offline && <p role="alert">{offline}</p>}
          {__CONNECTED_RELEASE__ && invitationCode && (
            <section className="panel stack" role="status">
              <p>You’re signed in as {user.name}. To activate this invitation, sign out of this account first.</p>
              <button className="secondary" onClick={logout}>Sign out to use invitation</button>
            </section>
          )}
          {data.paired === false ? (
            <section className="panel stack pairing" role="status">
              <UserRoundCheck className="pair-icon" aria-hidden="true" />
              <h2>Waiting for your {patient ? 'therapist' : 'patient'}</h2>
              <p>
                {patient
                  ? 'Once your therapist accepts their invitation, you can request your first appointment.'
                  : 'Once your patient accepts their invitation, they can request an appointment for you to confirm.'}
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
            {!__CONNECTED_RELEASE__ && <small>Local demo · Fictional data</small>}
          </footer>
        </main>
        <nav className="bottom-tabs" aria-label="Workspace navigation" inert={menu}>
          {mobileTabs.map((id) => {
            const Icon = tabs[id]
            return (
              <button
                key={id}
                aria-label={id === 'Messages' ? 'Messages' : undefined}
                disabled={data.paired === false && id !== 'Home'}
                aria-current={id === page ? 'page' : undefined}
                onClick={() => go(id)}
              >
                <Icon aria-hidden="true" />
                <span>{id === 'Appointments' ? 'Visits' : id}</span>{id === 'Messages' && badge}
              </button>
            )
          })}
          <button
            aria-expanded={menu}
            aria-controls="workspace-menu"
            aria-current={!mobileTabs.includes(page) ? 'true' : undefined}
            ref={menuButton}
            onClick={() => expand(true)}
          >
            <Ellipsis aria-hidden="true" /><span>Menu</span>
          </button>
        </nav>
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
