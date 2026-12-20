import '../../studio/src/app.jsx'
import './session.css'
import './care-design.css'

function measureViewport() {
  const height = window.innerHeight || document.documentElement.clientHeight
  if (height > 0) document.documentElement.style.setProperty('--viewport-height', height + 'px')
}
measureViewport()
window.addEventListener('resize', measureViewport)
window.addEventListener('pageshow', measureViewport)

// Android delegates hardware back and pause to this same first-party page.
window.stopMedia = () => {
  document
    .querySelector('dialog[open] video')
    ?.closest('dialog')
    ?.querySelector('[aria-label="Close"]')
    ?.click()
}
window.dismissTop = () => {
  const dismiss = document.querySelector('dialog[open] [aria-label="Close"],button.backdrop')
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
