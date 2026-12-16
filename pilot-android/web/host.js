// The RN role tabs switch between two documents, each with its own short-lived session.
let current = 'patient'
const frames = new Map()
function localDoc(role) {
  return frames.get(role)?.contentDocument
}

window.switchPortal = (role) => {
  if (!['patient', 'therapist'].includes(role)) return
  if (current !== role) {
    const doc = localDoc(current)
    // A hidden camera exercise cannot run in the background. Calls can span both tabs.
    doc
      ?.querySelector('dialog .tracking')
      ?.closest('dialog')
      ?.querySelector('[aria-label="Close"]')
      ?.click()
    doc?.querySelector('.backdrop')?.click()
  }
  current = role
  for (const [name, frame] of frames) {
    frame.setAttribute('aria-hidden', String(name !== current))
    frame.inert = name !== current
  }
}

window.stopMedia = () => {
  for (const frame of frames.values()) {
    frame.contentDocument
      ?.querySelector('dialog video')
      ?.closest('dialog')
      ?.querySelector('[aria-label="Close"]')
      ?.click()
  }
}

window.dismissTop = () => {
  const doc = localDoc(current)
  const close = doc?.querySelector('dialog[open] [aria-label="Close"], button.backdrop')
  if (close) {
    close.click()
    return true
  }
  const home = doc?.querySelector('nav button:first-child')
  if (home && !home.hasAttribute('aria-current')) {
    home.click()
    return true
  }
  return false
}

const main = document.querySelector('main')
const retry = main.querySelector('button')
retry.addEventListener('click', () => location.reload())
function failed(error) {
  clearTimeout(timer)
  const codes = ['sqlite','storage','schema','write','session','assets','transfer','worker']
  const stage = codes.includes(error?.message) ? error.message : 'startup'
  main.querySelector('p').textContent =
    'Unable to start local storage (' + stage + '). Update Android System WebView and check free space, then reopen the pilot.'
  retry.hidden = false
}
const timer = setTimeout(failed, 25000)
Promise.resolve(window.offlineReady || Promise.reject())
  .then(() => {
    clearTimeout(timer)
    main.hidden = true
    for (const role of ['patient', 'therapist']) {
      const frame = document.createElement('iframe')
      frame.src = '/index.html?portal=' + role
      frame.title = role + ' workspace'
      frame.allow = "camera 'self'; microphone 'self'; autoplay 'self'"
      frames.set(role, frame)
      document.body.append(frame)
    }
    window.switchPortal(current)
  })
  .catch(failed)
