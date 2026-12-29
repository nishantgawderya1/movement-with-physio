import { useState } from 'react'
import { UserRound, Stethoscope, Eye, EyeOff, ArrowUpRight } from 'lucide-react'
import { api, Brand, Form } from './common'
const demo = {
  patient: ['aarav@example.test', 'Aarav-demo-27'],
  therapist: ['meera@example.test', 'Meera-demo-27'],
}

export function Auth({ authenticate, notice }) {
  const [role, setRole] = useState(
    new URLSearchParams(location.search).get('portal') === 'therapist' ? 'therapist' : 'patient',
  )
  const [creating, create] = useState(false),
    [visible, show] = useState(false)
  const [email, mail] = useState(''),
    [password, pass] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  function change(next, signup = false) {
    setRole(next)
    create(signup)
    mail('')
    pass('')
    show(false)
    setError('')
  }
  async function signIn(fields, sample = false) {
    try {
      setBusy(true)
      setError('')
      const result = await api(creating ? 'register' : 'login', { ...fields, role }, null)
      await authenticate(result.token)
    } catch (e) {
      if (sample) setError(e.message)
      else throw e
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="signin">
      <div className="auth-side">
        <Brand />
        <div className="auth-form">
          <h1>{creating ? 'Create an account' : 'Welcome back'}</h1>
          <p>
            {creating
              ? 'Use fictional details for this local demo.'
              : 'Sign in to your ' + role + ' workspace.'}
          </p>
          {!creating && (
            <div className="switch">
              {Object.entries({ patient: UserRound, therapist: Stethoscope }).map(([id, Icon]) => (
                <button key={id} aria-pressed={role === id} onClick={() => change(id)} disabled={busy}>
                  <Icon />
                  {id === 'patient' ? 'Patient' : 'Therapist'}
                </button>
              ))}
            </div>
          )}
          <Form
            key={role + creating}
            submit={signIn}
            label={creating ? 'Create patient account' : 'Sign in'}
          >
            {creating && (
              <label>
                Full name
                <input required name="name" maxLength="60" autoComplete="name" />
              </label>
            )}
            <label>
              Email address
              <input
                name="email"
                required
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                maxLength="150"
                value={email}
                onChange={(e) => mail(e.target.value)}
              />
            </label>
            <label>
              Password
              <div className="password">
                <input
                  name="password"
                  autoComplete={creating ? 'new-password' : 'current-password'}
                  type={visible ? 'text' : 'password'}
                  required
                  placeholder={creating ? 'At least 10 characters' : 'Enter your password'}
                  minLength="10"
                  maxLength="128"
                  value={password}
                  onChange={(e) => pass(e.target.value)}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={visible ? 'Hide password' : 'Show password'}
                  onClick={() => show(!visible)}
                >
                  {visible ? <EyeOff /> : <Eye />}
                </button>
              </div>
            </label>
            {creating && (
              <label>
                Movement goal <small>(optional)</small>
                <input name="goal" maxLength="180" placeholder="What would you like to get back to?" />
              </label>
            )}
          </Form>
          {!creating && (
            <button
              className="secondary demo"
              disabled={busy}
              onClick={() => signIn({ email: demo[role][0], password: demo[role][1] }, true)}
            >
              Open {role} demo <ArrowUpRight />
            </button>
          )}
          {(error || notice) && <p role="alert">{error || notice}</p>}
          {role === 'patient' && (
            <div className="center">
              {creating ? 'Already registered?' : 'New patient?'}{' '}
              <button className="link" onClick={() => change('patient', !creating)}>
                {creating ? 'Sign in' : 'Create an account'}
              </button>
            </div>
          )}
        </div>
        <small className="local-note">Local demo · Fictional records only</small>
      </div>
      <div
        className="art"
        style={{ background: '#c3dfbb url(/therapy.png) 50% 39% / cover no-repeat' }}
        role="img"
        aria-label="A physiotherapist guiding a patient's shoulder movement"
      ></div>
    </main>
  )
}
