import {useEffect,useState} from 'react'
import {api,currentTicket} from '../../studio/src/common.jsx'

export function LegacyGoogleAccess({mode,done,linked=false}) {
  const [enabled,setEnabled] = useState(false), [request,setRequest] = useState(null)
  const [code,setCode] = useState(''), [error,setError] = useState(''), [busy,setBusy] = useState(false)
  const [complete,setComplete] = useState(false)
  const mobile = /MovementConnect\//.test(navigator.userAgent)
  useEffect(() => {api('googleconfig',{},null).then(r=>setEnabled(r.enabled)).catch(()=>{})},[])
  useEffect(() => {
    if (!request || mobile || !('BroadcastChannel' in window)) return
    const channel = new BroadcastChannel('movement-google-' + request.nonce)
    channel.onmessage = ({data}) => {if (/^[A-F0-9]{12}$/.test(data)) setCode(data)}
    return () => channel.close()
  },[request,mobile])
  if (linked || complete) return <p>Google account linked</p>
  if (!enabled || (mobile && !navigator.userAgent.includes('GoogleBrowserHandoff'))) return null
  async function start(event) {
    setBusy(true); setError('')
    try {
      let enrollment
      if (mode === 'activate') {
        const form = event.currentTarget.closest('.auth-form').querySelector('form')
        const fields = new FormData(form)
        enrollment = Object.fromEntries(['code','name','city','area'].map(k=>[k,fields.get(k)]))
        if (!/^[A-Z0-9]{16}$/i.test(enrollment.code.replace(/[\s-]/g,'')) || enrollment.name.trim().length < 2)
          throw Error('Enter your invitation code and display name above.')
      }
      const challenge = await api('googlestart',{mode},mode === 'link' ? currentTicket() : null)
      setRequest({...challenge,enrollment}); setCode('')
    } catch(e) {setError(e.message)} finally {setBusy(false)}
  }
  async function finish() {
    setBusy(true); setError('')
    try {
      const result = await api(mode === 'link' ? 'googlelink' : 'googlefinish',{...request,code},mode === 'link' ? currentTicket() : null)
      if (mode === 'link') setComplete(true)
      else await done(result.token, mode === 'activate')
      setRequest(null)
    } catch(e) {setError(e.message)} finally {setBusy(false)}
  }
  return <section aria-label="Google account">
    {mode === 'activate' && !request && <p>To activate with Google, enter your invitation code and display name above.</p>}
    {!request ? <button type="button" disabled={busy} onClick={start}>{mode === 'link' ? 'Link Google account' : 'Continue with Google'}</button> :
      <><a href={'/google.html#'+request.nonce} target={mobile ? '_self' : '_blank'} rel="noopener noreferrer">Choose a Google account</a>
      <p>{mobile ? 'Return here and enter the confirmation code shown in your browser.' : 'After choosing your account, return here to confirm. If the code is blank, enter the one shown in the other tab.'}</p>
      <label>Confirmation code<input value={code} maxLength={12} autoComplete="off" onChange={e=>setCode(e.target.value)}/></label>
      <button type="button" disabled={busy || code.trim().length !== 12} onClick={finish}>{mode === 'link' ? 'Confirm link' : 'Finish sign-in'}</button>
      <button type="button" disabled={busy} onClick={()=>{setRequest(null);setError('')}}>Cancel</button></>}
    {error && <p role="alert">{error}</p>}
  </section>
}
