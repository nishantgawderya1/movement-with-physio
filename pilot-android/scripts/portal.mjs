import { mkdir, cp, readFile, writeFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, join } from 'node:path'
const root = fileURLToPath(new URL('..', import.meta.url))
const target = join(root, 'app/src/main/assets/portal')
await mkdir(target, { recursive: true })
for (const source of ['../studio/public', '../pilot-web/dist', 'web']) {
  await cp(resolve(root, source), target, { recursive: true })
}
for (const asset of [
  'offline.js',
  'offline-worker.js',
  'sql-wasm.wasm',
  'portal.js',
  'app.js',
  'motion/vendor/pose_landmarker_lite.task',
]) {
  await access(join(target, asset))
}
const file = join(target, 'index.html')
const page = await readFile(file, 'utf8')
if (!page.includes('<script type="module" src="/app.js"')) throw Error('Check Studio script order')
await writeFile(
  file,
  page
    .replace('<script type="module"', '<script src="/portal.js"></script><script type="module"')
    .replace(
      '</head>',
      '<style>.signin .switch, a.other {display:none!important} .auth-side {min-height:100dvh} button {min-height:44px}</style></head>',
    ),
)
console.log('Staged both portals, offline worker and motion assets.')
