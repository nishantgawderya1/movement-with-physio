const status = document.querySelector('#status'), box = document.querySelector('#google')
const nonce = location.hash.slice(1)
const embedded = location.pathname === '/google-button.html' && window.parent !== window
function notifyParent(detail) {window.parent.postMessage({nonce,...detail},location.origin)}
function failed(message) {
  status.textContent = message
  if (embedded) notifyParent({error:message})
}
async function post(action,body) {
  const response = await fetch('/api/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,nonce})})
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Please start again.')
  return result
}
try {
  const {clientId,mode} = await post('googleoptions',{})
  if (!embedded) status.textContent = mode === 'link' ? 'Choose the Google account to link to your Revive profile.' : 'Choose your Google account to continue to Revive.'
  await new Promise((resolve,reject)=>{
    const script = document.createElement('script')
    script.src='https://accounts.google.com/gsi/client'
    script.onload=resolve
    script.onerror=()=>reject(Error('Google could not load. Check your connection and try again.'))
    document.head.append(script)
  })
  google.accounts.id.initialize({client_id:clientId,nonce,auto_select:false,callback:async ({credential})=>{
    try {
      const {code} = await post('googleverify',{credential})
      if (embedded) {notifyParent({code}); return}
      if ('BroadcastChannel' in window) {
        const channel = new BroadcastChannel('movement-google-' + nonce)
        channel.postMessage(code)
        channel.close()
      }
      box.replaceChildren()
      status.textContent='Return to the Revive screen where you started and enter this code.'
      document.querySelector('#confirmation').textContent=code
    } catch(e) {failed(e.message)}
  }})
  if (embedded) status.textContent=''
  let buttonWidth = 0
  function sizeButton() {
    const width = Math.min(400, box.clientWidth)
    if (!width || width === buttonWidth) return
    buttonWidth = width
    box.replaceChildren()
    const type = width < 180 ? 'icon' : 'standard'
    google.accounts.id.renderButton(box, {type,theme:'outline',size:'large',text:'continue_with',width})
  }
  sizeButton()
  if (embedded) window.addEventListener('resize', sizeButton)
} catch(e) {failed(e.message)}

