import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, linkSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs, parseEnv } from 'node:util'
import { pathToFileURL } from 'node:url'
import { createClient } from '@libsql/client'
import { configure } from '../server/handler.mjs'
import { initialState } from '../server/auth.mjs'
import { issueInvitations, privateDirectory } from './issue-invitations.mjs'
import { createSiteHandler } from './site.mjs'

function localEnvironment(root, database) {
  const path = join(root, '.env.local')
  if (!existsSync(path)) {
    if (existsSync(database)) throw Error('Restore .env.local from the backup for this database.')
    const env = {
      CONNECT_MASTER: randomBytes(32).toString('hex'),
      CONNECT_INVITE_UNTIL: String(Date.now() + 7 * 86_400_000),
    }
    const contents =
      Object.entries(env)
        .map(([key, value]) => key + '=' + value)
        .join('\n') + '\n'
    // Publish a complete key file once, even if two dev processes start together.
    const temp = join(root, '.env-' + randomUUID())
    writeFileSync(temp, contents, { flag: 'wx', mode: 0o600 })
    try {
      linkSync(temp, path)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    } finally {
      unlinkSync(temp)
    }
  }
  return parseEnv(readFileSync(path, 'utf8'))
}

async function start() {
  const { values } = parseArgs({
    options: { port: { type: 'string', default: '4176' }, 'data-dir': { type: 'string' } },
  })
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw Error('Choose a port from 1024 to 65535.')
  const host = '127.0.0.1'
  const origin = 'http://' + host + ':' + port
  const localData =
    process.env.LOCALAPPDATA || process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')
  const root = privateDirectory(
    values['data-dir'] || join(localData, 'MovementWithPhysios', 'connect-local'),
  )
  const database = join(root, 'connect.db')
  const env = localEnvironment(root, database)
  const db = createClient({ url: pathToFileURL(database).href })
  try {
    const runtime = configure(env, db)
    await runtime.store.transact(initialState, () => ({ changed: false }))
    const invitations = join(root, 'invitations-' + port)
    const handler = await createSiteHandler({
      origin,
      runtime,
      allowAddress: (address) => address === host,
    })
    if (
      Number(env.CONNECT_INVITE_UNTIL) > Date.now() &&
      !['Patient', 'Therapist'].some((role) =>
        existsSync(join(invitations, role + '-Invitation.txt')),
      )
    ) {
      issueInvitations(origin, invitations, env)
    }
    const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, handler)
    server.once('error', (error) => {
      db.close()
      console.error(
        error.code === 'EADDRINUSE'
          ? 'Port is busy. Open the existing local site or choose --port.'
          : 'Unable to open the local server.',
      )
      process.exitCode = 1
    })
    server.listen(port, host, () => {
      console.log('Movement Connect is running at ' + origin)
      console.log('Local database and .env.local: ' + root)
      console.log('Private invitation files: ' + invitations)
    })
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.once(signal, () => server.close(() => db.close()))
  } catch (error) {
    db.close()
    throw error
  }
}

start().catch((error) => {
  console.error(error.message || 'Check the private data directory and local build.')
  process.exitCode = 1
})
