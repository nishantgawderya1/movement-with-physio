import initSqlJs from 'sql.js'
import { createApi } from '../../studio/server/care.mjs'
import { openStore } from '../../studio/server/store.mjs'
import { openStorage } from './persistence.js'

let stage = 'sqlite'
async function start(bytes) {
  const SQL = await initSqlJs({ wasmBinary: new Uint8Array(bytes) })
  stage = 'storage'
  const storage = await openStorage()
  stage = 'schema'
  const db = openStore({ SQL, snapshot: storage.snapshot })
  stage = 'write'
  if (db.dirty) await storage.save(db.snapshot())
  stage = 'session'
  const api = createApi(db)
  let stopped = false

  async function dispatch({ id, action, token, payload }) {
    try {
      if (stopped) throw new Error('Storage unavailable')
      const data = api(action, token, payload)
      if (db.dirty) {
        try {
          await storage.save(db.snapshot())
        } catch {
          // Do not continue using an uncommitted local state after a write error.
          stopped = true
          throw new Error('Write not committed')
        }
      }
      postMessage({ id, status: 200, data })
    } catch (error) {
      if (db.dirty) stopped = true
      const message = stopped
        ? 'Unable to save local changes. Close and reopen the pilot.'
        : error.status ? error.message : 'Unable to process this request.'
      postMessage({ id, status: stopped ? 503 : error.status || 500, data: { error: message } })
    }
  }

  // Serialize each action through IndexedDB commit before serving the next one.
  let queue = Promise.resolve()
  self.onmessage = ({ data }) => {
    queue = queue.then(() => dispatch(data))
  }
  postMessage({ ready: true })
}

self.onmessage = ({ data }) => {
  self.onmessage = null
  start(data).catch(() => postMessage({ ready: false, stage }))
}
