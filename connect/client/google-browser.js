const status = document.querySelector('#status'), box = document.querySelector('#google')
const nonce = location.hash.slice(1)
async function post(action,body) {
  const response = await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,nonce})})
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Please start again.')
  return result
}
try {
  const {clientId,mode} = await post('googleoptions',{})
  status.textContent = mode === 'link' ? 'Choose the Google account you want to link to your Movement Connect profile.' : 'Choose your Google account to continue to Movement Connect.'
  await new Promise((resolve,reject)=>{
    const script = document.createElement('script')
    script.src='https://accounts.google.com/gsi/client';script.onload=resolve
    script.onerror=()=>reject(Error('Google could not load. Check your connection and try again.'))
    document.head.append(script)
  })
  google.accounts.id.initialize({client_id:clientId,nonce,callback:async ({credential})=>{
    try {
      const {code} = await post('googleverify',{credential})
      if ('BroadcastChannel' in window) {
        const channel = new BroadcastChannel('movement-google-' + nonce)
        channel.postMessage(code)
        channel.close()
      }
      box.replaceChildren()
      status.textContent='Return to the Movement Connect screen where you started and enter this code. Keep it private.'
      document.querySelector('#confirmation').textContent=code
    } catch(e) {status.textContent=e.message}
  }})
  google.accounts.id.renderButton(box,{type:'standard',theme:'outline',size:'large'})
} catch(e) {status.textContent=e.message}

