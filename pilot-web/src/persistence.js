// The two portals share one worker. A revision check also protects against
// stale writes from a second host (e.g. an Activity being recreated).
const storeName = 'sqlite'
const key = 'pilot'

export function openStorage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('movement-pilot-v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Storage busy'))
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => db.close()
      const tx = db.transaction(storeName, 'readonly')
      const read = tx.objectStore(storeName).get(key)
      tx.onabort = () => reject(tx.error)
      tx.oncomplete = () => {
        let revision = read.result?.revision ?? 0
        resolve({
          snapshot: read.result?.snapshot,
          save(snapshot) {
            return new Promise((ok, fail) => {
              const write = db.transaction(storeName, 'readwrite')
              const store = write.objectStore(storeName)
              const latest = store.get(key)
              latest.onsuccess = () => {
                if ((latest.result?.revision ?? 0) !== revision) return write.abort()
                store.put({ revision: revision + 1, snapshot }, key)
              }
              write.onabort = () => fail(write.error || new Error('Stale data'))
              write.oncomplete = () => {
                revision++
                ok()
              }
            })
          },
        })
      }
    }
  })
}
