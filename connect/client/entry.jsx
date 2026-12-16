import '../../studio/src/app.jsx'
import './session.css'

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
  const home = document.querySelector('nav button:first-child')
  if (home && !home.hasAttribute('aria-current')) {
    home.click()
    return true
  }
  return false
}
