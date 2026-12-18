import { useState } from 'react'
import { Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { api, Brand, Form } from '../../studio/src/common.jsx'
import './auth.css'

const activated = 'mwp.connect.activated'

function firstVisit() {
  if (new URLSearchParams(window.location.search).get('signin') === '1') return false
  try {
    return localStorage.getItem(activated) !== '1'
  } catch {
    return true
  }
}

function credentials(fields, activating) {
  const username = fields.username.trim().toLowerCase()
  const password = fields.password
  const code = fields.code?.replace(/[\s\u2010-\u2015-]/g, '').toUpperCase()
  const name = fields.name?.trim()
  if (activating && !/^[A-Z0-9]{16}$/.test(code))
    throw new Error('Enter all 16 letters and numbers from your invitation.')
  if (activating && (!name || name.length < 2 || name.length > 40))
    throw new Error('Choose a screen name with 2 to 40 characters.')
  if (!/^[a-z0-9_.-]{3,32}$/.test(username))
    throw new Error('Use 3 to 32 letters, numbers, dots, hyphens or underscores for your username.')
  if (password.length < 12 || password.length > 128)
    throw new Error('Your password must be 12 to 128 characters.')
  return activating ? { code, name, username, password } : { username, password }
}

function message(error, activating) {
  if (error.status === 429) return 'Too many attempts. Wait a few minutes before trying again.'
  if (!error.status || error.status >= 500)
    return 'Could not reach the service. Check your connection and try again.'
  if (!activating) return 'Check your username and password and try again.'
  if (error.status === 409) return 'That username may already be in use. Try another or sign in.'
  return 'Check the invitation code. If you already used it, sign in with your username.'
}

export function Auth({ authenticate, notice }) {
  const [activating, setActivating] = useState(firstVisit)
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
    setBusy(true)
    try {
      const result = await api(activating ? 'activate' : 'login', body, null)
      if (!result?.token) throw new Error()
      try {
        // Remember only which form to show on this device.
        localStorage.setItem(activated, '1')
      } catch {
        // Storage can be disabled in private browsing.
      }
      try {
        await authenticate(result.token)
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
      <div className="connect-cover">
        <Brand />
        <div className="cover-body">
          <div className="cover-title">
            Movement <em>Connect</em>
          </div>
          <p>A shared space for your visits, exercises and progress.</p>
        </div>
        <div className="cover-image">
          <img
            src="/therapy.webp"
            alt="A physiotherapist guiding a shoulder exercise"
            fetchPriority="high"
          />
        </div>
      </div>
      <div className="auth-side">
        <div className="auth-switch">
          {activating ? 'Already activated?' : 'Have an invitation?'}
          <button className="link" disabled={busy} onClick={() => change(!activating)}>
            {activating ? 'Sign in instead' : 'Use an invitation'}
          </button>
        </div>
        <div className="auth-form">
          <h1>{activating ? 'Set up your account' : 'Welcome back'}</h1>
          <p>
            {activating
              ? 'Use your personal invitation to set up a screen name.'
              : 'Sign in for video visits, exercise plans and live camera tracking.'}
          </p>
          {info && <p role="alert">{info}</p>}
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
                  <small id="invite-hint">Use the 16-character code from your organizer.</small>
                </div>
                <label>
                  Screen name
                  <input
                    name="name"
                    autoComplete="nickname"
                    placeholder="Sam"
                    autoCorrect="off"
                    minLength={2}
                    maxLength={40}
                    required
                  />
                </label>
              </>
            )}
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
          <div className="pilot-note">
            <ShieldCheck aria-hidden="true" />
            <div>
              <strong>Private pilot</strong>
              <small>Use a screen name and keep medical history private.</small>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
