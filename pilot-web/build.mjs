import { build } from 'esbuild'
import { copyFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))

// Keep Studio's schema, seed, authorization, room signaling and actions intact.
// Only replace the Node-specific dependencies when compiling the WebView worker.
await build({
  absWorkingDir: process.cwd(),
  entryPoints: {
    offline: 'src/offline.js',
    'offline-worker': 'src/worker.js',
    portal: 'src/portal.js',
  },
  bundle: true,
  outdir: 'dist',
  format: 'iife',
  platform: 'browser',
  target: 'chrome100',
  minify: true,
  legalComments: 'linked',
  alias: {
    'node:crypto': './src/crypto.js',
    'node:sqlite': './src/database.js',
  },
  inject: ['./src/buffer.js'],
})
await Promise.all([
  copyFile('node_modules/sql.js/dist/sql-wasm-browser.wasm', 'dist/sql-wasm.wasm'),
  copyFile('node_modules/sql.js/LICENSE', 'dist/sql-LICENSE.txt'),
  copyFile('node_modules/@noble/hashes/LICENSE', 'dist/hashes-LICENSE.txt'),
])
