// Keep the native app, invitations, print views and returning web sessions on
// the original pathname. Only a new public visit gets the lightweight website.
;(() => {
  const params = new URLSearchParams(location.search)
  const hasInvitation = () => new URLSearchParams(location.hash.slice(1)).has('code')
  let hasSession = false
  try {
    hasSession = Boolean(sessionStorage.getItem('ticket'))
  } catch {}
  const workspace =
    hasSession ||
    /\bMovementConnect\/\d/.test(navigator.userAgent) ||
    ['signin', 'activate', 'printVisit', 'portal'].some((key) => params.has(key)) ||
    hasInvitation()
  const style = document.createElement('link')
  style.rel = 'stylesheet'
  style.href = workspace ? '/app.css' : '/welcome.css'
  document.head.append(style)
  if (workspace) {
    // The static page is also the no-JS fallback; keep it out of the first
    // workspace paint and the accessibility tree before React mounts.
    document.documentElement.hidden = true
    document.title = 'ReVive'
  }
  addEventListener(
    'DOMContentLoaded',
    () => {
      if (workspace) {
        document.getElementById('root').replaceChildren()
        document.documentElement.hidden = false
        const module = document.createElement('script')
        module.type = 'module'
        module.src = '/app.js'
        document.head.append(module)
      } else {
        addEventListener('hashchange', () => {
          if (hasInvitation()) location.reload()
        })
      }
    },
    { once: true },
  )
})()
