import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { api, Brand, Form, SessionPending } from '../../studio/src/common.jsx'
import './auth.css'
import {GoogleAccess} from './google.jsx'

function credentials(fields, activating) {
  const username = fields.username.trim().toLowerCase()
  const password = fields.password
  const code = fields.code?.replace(/[\s\u2010-\u2015-]/g, '').toUpperCase()
  const name = fields.name?.trim()
  if (activating && !/^[A-Z0-9]{16}$/.test(code))
    throw new Error('Enter all 16 letters and numbers from your invitation.')
  if (activating && (!name || name.length < 2 || name.length > 40))
    throw new Error('Enter a display name with 2 to 40 characters.')
  if (!/^[a-z0-9_.-]{3,32}$/.test(username))
    throw new Error('Use 3 to 32 letters, numbers, dots, hyphens or underscores for your username.')
  if (password.length < 12 || password.length > 128)
    throw new Error('Your password must be 12 to 128 characters.')
  return activating ? { code, name, username, password, city: fields.city, area: fields.area } : { username, password }
}

function message(error, activating) {
  if (error.status === 429) return 'Too many attempts. Wait a few minutes before trying again.'
  if (!error.status || error.status >= 500)
    return 'Could not reach the service. Check your connection and try again.'
  if (!activating) return 'Check your username and password and try again.'
  if (error.status === 409) return 'That username may already be in use. Try another or sign in.'
  return 'Check the invitation code. If you already used it, sign in with your username.'
}

export function Auth({ authenticate, notice, invitationCode }) {
  const [activating, setActivating] = useState(
    () => Boolean(invitationCode) || new URLSearchParams(location.search).get('activate') === '1',
  )
  const [visible, setVisible] = useState(false)
  const [busy, setBusy] = useState(false)
  const [info, setInfo] = useState(notice)

  function change(next, text = '') {
    setVisible(false)
    setInfo(text)
    setActivating(next)
  }

  async function submit(fields) {
    setInfo('')
    const body = credentials(fields, activating)
    document.activeElement?.blur()
    setBusy(true)
    try {
      const result = await api(activating ? 'activate' : 'login', body, null)
      if (!result?.token) throw new Error()
      try {
        await authenticate(result.token, activating)
      } catch {
        // Activation consumed the invitation even if the workspace fetch failed.
        change(
          false,
          activating
            ? 'Account created. Sign in to open your workspace.'
            : 'Could not load your workspace. Check your connection and sign in again.',
        )
      }
    } catch (error) {
      throw new Error(message(error, activating))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="connect-auth">
      <div className="connect-cover" inert={busy}>
        <div className="cover-body">
          <Brand />
          <p>Physiotherapy at home</p>
        </div>
        <div className="cover-image">
          <img
            src="/therapy.webp"
            alt="A woman practising a shoulder movement at home with a tablet nearby"
            fetchPriority="high"
          />
        </div>
      </div>
      <div className="auth-side" inert={busy}>
        <div className="auth-form">
          <h1>{activating ? 'Set up your account' : 'Welcome back'}</h1>
          <p>
            {activating
              ? 'Your invitation connects you to your care workspace.'
              : 'Sign in for video visits, exercise plans and live camera tracking.'}
          </p>
          {activating && <p>Patients get a code from their therapist. New therapists get a colleague invitation from the lead therapist.</p>}
          {info && <p role="alert">{info}</p>}
          {!activating && <GoogleAccess mode="login" done={authenticate}/>}
          <Form
            key={activating ? 'activate' : 'login'}
            submit={submit}
            label={activating ? 'Activate invitation' : 'Sign in'}
          >
            {activating && (
              <>
                <div>
                  <label>
                    Invitation code
                    <input
                      name="code"
                      defaultValue={invitationCode}
                      className="invite-code"
                      autoCorrect="off"
                      autoCapitalize="characters"
                      autoComplete="one-time-code"
                      spellCheck={false}
                      placeholder="XXXX-XXXX-XXXX-XXXX"
                      aria-describedby="invite-hint"
                      required
                      maxLength={64}
                    />
                  </label>
                  <small id="invite-hint">Enter the 16-character code from your invitation.</small>
                </div>
                <label>
                  Display name
                  <input
                    name="name"
                    autoComplete="name"
                    autoCorrect="off"
                    minLength={2}
                    maxLength={40}
                    required
                  />
                </label>
                <label>City (optional)<input name="city" autoComplete="address-level2" maxLength="64" /></label>
                <label>Area or neighbourhood (optional)<input name="area" maxLength="64" /></label>
                <small>Patients can find therapists by city. For therapist accounts, entering a city lists your name and practice area there.</small>
              </>
            )}
            {activating && <GoogleAccess mode="activate" done={authenticate}/>}
            <div>
              <label>
                Username
                <input
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  required
                  minLength={3}
                  maxLength={32}
                  aria-describedby={activating ? 'username-hint' : undefined}
                />
              </label>
              {activating && (
                <small id="username-hint">
                  3–32 letters, numbers, periods, hyphens or underscores.
                </small>
              )}
            </div>
            <div>
              <label htmlFor="connect-password">Password</label>
              <div className="password">
                <input
                  id="connect-password"
                  name="password"
                  autoCapitalize="none"
                  autoComplete={activating ? 'new-password' : 'current-password'}
                  type={visible ? 'text' : 'password'}
                  required
                  minLength={12}
                  maxLength={128}
                  placeholder={activating ? '12 to 128 characters' : 'Enter your password'}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </div>
          </Form>
          <div className="auth-switch">
            {activating ? 'Already activated?' : 'Have an invitation?'}
            <button className="link" disabled={busy} onClick={() => change(!activating)}>
              {activating ? 'Sign in instead' : 'Use an invitation'}
            </button>
          </div>
        </div>
      </div>
      {busy && (
        <div className="auth-transition">
          <SessionPending>{activating ? 'Setting up your account…' : 'Signing you in…'}</SessionPending>
        </div>
      )}
    </main>
  )
}
