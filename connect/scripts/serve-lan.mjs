// Local Android rehearsal, with a dedicated, app-trusted TLS certificate.
// The hosted build never bundles this entry point or the local SQLite driver.
import { createServer } from 'node:https'
import { readFile } from 'node:fs/promises'
import { isIPv4 } from 'node:net'
import { resolve, join, isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { X509Certificate } from 'node:crypto'
import { createClient } from '@libsql/client'
import { configure } from '../server/handler.mjs'

import { createSiteHandler } from './site.mjs'

const [host, folder] = process.argv.slice(2)
const port = 4543
const privateIP = (value) =>
  isIPv4(value) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(value)
if (!privateIP(host) || !folder || !isAbsolute(folder))
  throw new Error('Expected a private IPv4 address and an absolute data directory.')
const root = resolve(folder)
const cert = await readFile(join(root, 'server.pem'))
const identity = new X509Certificate(cert)
if (!identity.checkIP(host) || Date.parse(identity.validTo) <= Date.now())
  throw new Error('Check the server certificate and laptop IP address.')
const key = await readFile(join(root, 'server-key.pem'))
const db = createClient({ url: pathToFileURL(join(root, 'private.db')).href })
const runtime = configure(process.env, db)

const server = createServer(
  {
    cert,
    key,
    passphrase: process.env.LAN_CERT_PASSWORD,
    minVersion: 'TLSv1.2',
    requestTimeout: 15_000,
    headersTimeout: 10_000,
  },
  await createSiteHandler({
    origin: 'https://' + host + ':' + port,
    runtime,
    allowAddress: privateIP,
  }),
)
server.on('error', (e) => {
  console.error(
    e.code === 'EADDRINUSE'
      ? 'The rehearsal port is already in use.'
      : 'Cannot bind the rehearsal address. Check the laptop Wi-Fi and address.',
  )
  db.close()
  process.exitCode = 1
})
server.listen(port, host, () =>
  console.log(
    'Movement LAN is listening on ' +
      host +
      ':' +
      port +
      '. Keep this window open. Press Ctrl+C to stop.',
  ),
)
process.once('SIGINT', () => server.close(() => db.close()))
