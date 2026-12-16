# Android pilot data service

This package adapts Studio's SQLite store, seeded fictional records, HTTP actions and two-party signaling for a single Android WebView. The code in `../studio/server` is bundled directly. No laptop server, remote database, cloud token or network API is needed. Use fictional data and unique test passwords only. Local records are readable by anyone with access to the application's web storage. They are not synchronized across devices.

## Build

The Android host reads the worker script and SQLite bytes from packaged assets through the WebView document. It starts a dedicated blob worker and transfers the bytes to it. Keep the host's `worker-src 'self' blob:` and WebAssembly script policy in sync with the checks in `test/browser.mjs` and `../pilot-android/scripts/smoke.mjs`. Loading SQLite by fetching from the dedicated worker failed on the Android 15 emulator running WebView 124. Passing it the bytes fixed cold start.

Run these commands from `pilot-web` with Node 24. The browser test also needs the built `../studio/public` UI and a local Chrome installation.

```sh
npm ci --ignore-scripts
npm run build
node test/browser.mjs
```

Copy all of `dist/` to the HTTPS WebView asset root, including license notices. The host must serve JS with a JavaScript MIME type and permit same-origin scripts, frames, workers, WebAssembly and IndexedDB. Both frames share this one host. Its HTML loads `<script src="/offline.js"></script>` before any frames. `window.offlineReady` resolves after the first durable save or an existing database load. An initialization failure rejects the promise and the API returns HTTP 503.

- The child pages use `?portal=patient` and `?portal=therapist`. Each loads `<script src="/portal.js"></script>` before Studio's `/app.js`. Hide the in-frame sign-in role switch when the parent supplies role navigation.
- Requests to `/api/*` stay local. One dedicated worker serializes actions and waits for IndexedDB commits before reporting success. The browser SQLite adapter restores foreign key checks after export. A stale host or failed save stops new operations until reload.
- A frame keeps its ticket in memory. Reloading the host clears all sessions and call rooms. Reopening retains fictional data in WebView site storage. Clearing the app's stored data permanently removes this device's pilot database.
- The sample patient is `aarav@example.test` with password `Aarav-demo-27`. The sample therapist is `meera@example.test` with password `Meera-demo-27`. Both are public fixtures. Only patients can register locally. Browser hashing matches [Node scrypt parameters](https://nodejs.org/api/crypto.html#cryptoscryptsyncpassword-salt-keylen-options) and uses Web Crypto for random salts and tickets.

The automated test serves only local intercepted assets to two real Studio frames in Chrome. It exercises sign-in, permissions, appointment conflicts, plan assignment, result logging, shared messages, call signaling, logout and reload. It checks SQLite integrity and verifies a new hash with the Node implementation. This test does not establish Android hardware capture, remote call connectivity or production authentication.
