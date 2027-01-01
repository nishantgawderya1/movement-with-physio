import '../../studio/src/app.jsx'
import './session.css'
import './care-design.css'
import './dashboard-shell.css'
import './patient-home.css'
import './therapist-home.css'
import './clinical-views.css'

function measureViewport() {
  const height = window.innerHeight || document.documentElement.clientHeight
  if (height <= 0) return
  // Some Android WebViews overlay the keyboard without resizing the layout viewport.
  const viewport = window.visualViewport
  const atNormalZoom = viewport && Math.abs(viewport.scale - 1) < 0.01 && viewport.height > 0
  const style = document.documentElement.style
  style.setProperty('--viewport-height', height + 'px')
  style.setProperty('--visible-height', (atNormalZoom ? Math.min(viewport.height, height) : height) + 'px')
  style.setProperty('--visible-top', (atNormalZoom ? Math.max(0, viewport.offsetTop) : 0) + 'px')
}
measureViewport()
window.addEventListener('resize', measureViewport)
window.addEventListener('pageshow', measureViewport)
window.visualViewport?.addEventListener('resize', measureViewport)
window.visualViewport?.addEventListener('scroll', measureViewport)

// Android delegates hardware back and pause to this same first-party page.
window.stopMedia = () => {
  // A recorded test handles this itself, so that nothing asks to keep a lost clip.
  if (!window.dispatchEvent(new Event('revive:background', { cancelable: true }))) return
  document
    .querySelector('dialog[open] video')
    ?.closest('dialog')
    ?.querySelector('[aria-label="Close"]')
    ?.click()
}
window.dismissTop = () => {
  const dismiss = document.querySelector('dialog[open] [aria-label="Close"]')
  if (dismiss) {
    dismiss.click()
    return true
  }
  const inbox = document.querySelector('button[aria-label="Back to conversations"]')
  if (inbox) {
    inbox.click()
    return true
  }
  const home = document.querySelector('nav button:first-child')
  if (home && !home.hasAttribute('aria-current')) {
    home.click()
    return true
  }
  return false
}
