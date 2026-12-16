import { spawn } from 'node:child_process'
import { start } from './server.mjs'

const port = 4173
const url = 'http://127.0.0.1:' + port + '/'
let server
try {
  server = await start({ port })
} catch (err) {
  if (err.code !== 'EADDRINUSE') throw err
  const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
  if (!response.ok || !(await response.text()).includes('<title>Movement With Physios</title>')) {
    throw new Error(
      'Port 4173 is already in use. Close the other service or set STUDIO_PORT and run node server.mjs.',
    )
  }
}
console.log('Movement With Physios · Local rehearsal')
console.log(url)
console.log('Use fictional records only.')
if (server) console.log('Keep this window open during your demo. Press Ctrl+C to stop.')
else console.log('The demo is already running.')
if (process.platform === 'win32' && !process.argv.includes('--no-browser')) {
  const open = spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore', detached: true })
  open.once('error', () => console.log('Open the link above in Chrome.'))
  open.unref()
}
