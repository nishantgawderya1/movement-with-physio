import {useEffect, useRef, useState} from 'react'
import {api, currentTicket} from '../../studio/src/common.jsx'
import {LegacyGoogleAccess} from './google-legacy.jsx'

const native = /\bReviveCredentialManager\b/.test(navigator.userAgent)
const oldApk = /\bMovementConnect\//.test(navigator.userAgent) && !native

function enrollmentFor(section, mode) {
  if (mode !== 'activate') return undefined
  const fields = new FormData(section.closest('.auth-form').querySelector('form'))
  const enrollment = Object.fromEntries(['code','name','city','area'].map(key=>[key,fields.get(key)]))
  if (!/^[A-Z0-9]{16}$/i.test(enrollment.code.replace(/[\s-]/g,'')) || enrollment.name.trim().length < 2)
    throw Error('Enter your invitation code and display name first.')
  return enrollment
}

function DirectGoogleAccess({mode, done}) {
  const section = useRef(null), frame = useRef(null), signing = useRef(false)
  const callback = useRef(done)
  callback.current = done
  const [enabled,setEnabled] = useState(false), [attempt,retry] = useState(0)
  const [request,setRequest] = useState(null), [busy,setBusy] = useState(false)
  const [complete,setComplete] = useState(false), [error,setError] = useState('')
  const [enrollmentReady,setEnrollmentReady] = useState(mode !== 'activate')
  useEffect(() => {
    if (!enabled || mode !== 'activate' || complete) return
    const form = section.current.closest('form')
    const validate = () => {
      try { enrollmentFor(section.current,mode); setEnrollmentReady(true) }
      catch { setEnrollmentReady(false) }
    }
    validate()
    form.addEventListener('input',validate)
    return () => form.removeEventListener('input',validate)
  },[enabled,mode,complete])
  const ready = mode !== 'activate' || enrollmentReady
  const token = mode === 'link' ? currentTicket() : null
  useEffect(() => {
    let alive = true
    api('googleconfig',{},null).then(config => {if (alive) setEnabled(config.enabled)}).catch(()=>{})
    return () => {alive = false}
  },[])
  useEffect(() => {
    if (!enabled || !ready || complete) return
    let active = true, refresh
    let challenge, consuming = false
    setRequest(null)
    setError('')
    setBusy(false)
    signing.current = false
    api('googlestart',{mode},token).then(value=>{
      if (!active) return
      challenge = value
      setRequest(value)
      refresh = setTimeout(()=>{
        if (!signing.current) retry(n=>n+1)
      },9*60*1000)
    }).catch(e=>{if(active) setError(e.message)})

    async function receive(detail) {
      if (!active || consuming || !challenge || detail?.nonce !== challenge.nonce) return
      if (detail.error) {setError(detail.error); setBusy(false); signing.current = false; return}
      if (!(typeof detail.credential === 'string' || typeof detail.code === 'string')) return
      consuming = true
      signing.current = true
      setBusy(true)
      setError('')
      try {
        const enrollment = enrollmentFor(section.current,mode)
        const proof = native ? {credential:detail.credential} : {code:detail.code}
        const result = await api(mode === 'link' ? 'googlelink' : 'googlefinish',
          {nonce:challenge.nonce, verifier:challenge.verifier, enrollment, ...proof},token)
        if (!active) return
        if (mode === 'link') setComplete(true)
        else await callback.current(result.token,mode === 'activate')
      } catch(e) {
        if (active) setError(e.message)
      } finally {if (active) setBusy(false)}
    }
    function fromWeb(event) {
      if (event.origin === location.origin && event.source === frame.current?.contentWindow) receive(event.data)
    }
    function fromAndroid(event) {receive(event.detail)}
    window.addEventListener(native ? 'revive-google' : 'message',native ? fromAndroid : fromWeb)
    return () => {
      active = false
      clearTimeout(refresh)
      window.removeEventListener(native ? 'revive-google' : 'message',native ? fromAndroid : fromWeb)
    }
  },[enabled,ready,mode,token,attempt,complete])

  function choose() {
    try {
      enrollmentFor(section.current,mode)
      setError('')
      signing.current = true
      setBusy(true)
      location.assign('/android/google?client='+encodeURIComponent(request.clientId)+'#'+request.nonce)
    } catch(e) {setError(e.message)}
  }
  if (!enabled) return null
  if (complete) return <p role="status">Google account linked</p>
  return <section ref={section} className="google-access" aria-label={mode === 'link' ? 'Link Google account' : 'Google sign-in'}>
    {mode === 'link' && <h3>Link Google account</h3>}
    {mode === 'activate' && <p>Use your invitation and display name above to join with Google.</p>}
    {ready && !request && !error && <small role="status">Preparing Google sign-in…</small>}
    {busy && <p role="status">{mode === 'link' ? 'Linking your account…' : 'Signing in…'}</p>}
    {error ? <><p role="alert">{error}</p><button type="button" className="secondary" onClick={()=>retry(n=>n+1)}>Try Google again</button></> :
      !ready ? null : native ? <button type="button" className="google-native" disabled={!request || busy} onClick={choose}>
        <img src="/google-g.png" width="20" height="20" alt=""/>{mode === 'link' ? 'Link with Google' : 'Continue with Google'}
      </button> : request && !busy && <iframe ref={frame} src={'/google-button.html#'+request.nonce}
        title={mode === 'link' ? 'Link with Google' : 'Continue with Google'} allow="identity-credentials-get"/>}
  </section>
}

export function GoogleAccess(props) {
  if (props.linked) return <p>Google account linked</p>
  return oldApk ? <LegacyGoogleAccess {...props}/> : <DirectGoogleAccess {...props}/>
}

