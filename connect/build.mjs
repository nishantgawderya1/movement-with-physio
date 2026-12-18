import { build } from 'esbuild'
import { cp, mkdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const studio = resolve(root, '../studio')
const output = resolve(process.argv[2] || join(root, 'dist'))
const site = join(output, 'public')
const api = join(output, 'api')
await Promise.all([mkdir(api, { recursive: true }), mkdir(site, { recursive: true })])
const options = {
  absWorkingDir: root,
  bundle: true,
  format: 'esm',
  legalComments: 'linked',
  nodePaths: [join(studio, 'node_modules')],
  logLevel: 'warning',
}
await build({
  ...options,
  entryPoints: ['client/entry.jsx'],
  outfile: join(site, 'app.js'),
  jsx: 'automatic',
  define: { __CONNECTED_RELEASE__: 'true' },
  minify: true,
  external: ['/motion/*', '/*.woff2', '/*.png'],
  target: 'es2022',
  plugins: [
    {
      name: 'connected-workspace',
      setup(builder) {
        builder.onResolve({ filter: /^\.\/(call|auth)$/ }, (args) => ({
          path: join(root, 'client', args.path + '.jsx'),
        }))
      },
    },
  ],
})
const client = await readFile(join(site, 'app.js'), 'utf8')
if (
  /Open patient demo|@example\.test|Aarav-demo|Meera-demo|Join with test feed|Try sample replay|Save as replay|Sample analysis|Private pilot|Use a fictional address|Local demo/i.test(client) ||
  !client.includes('Activate invitation')
) {
  throw new Error('Connected client is missing enrollment or includes a rehearsal control.')
}
await build({
  ...options,
  platform: 'node',
  target: 'node24',
  packages: 'external',
  entryPoints: ['server/handler.mjs'],
  outfile: join(api, '[action].js'),
})
const html = (await readFile(join(studio, 'public/index.html'), 'utf8')).replace(
  'Movement With Physios',
  'Movement Connect',
)
await writeFile(join(site, 'index.html'), html)
await cp(join(root, 'client/therapy.webp'), join(site, 'therapy.webp'))
for (const name of [
  'therapy.png',
  'lora.woff2',
  'nunito.woff2',
  'lora-LICENSE.txt',
  'nunito-LICENSE.txt',
  'mark.svg',
]) {
  await cp(join(studio, 'public', name), join(site, name), { recursive: true })
}
const motion = join(site, 'motion')
const motionSource = join(studio, 'public/motion')
await mkdir(motion, { recursive: true })
// Previous Connect releases copied these Studio modules as individual files.
// Only clean known build products in the default dist. Custom destinations
// with previous assets must use a fresh staging directory.
for (const legacy of ['replay.js', 'render.js', 'counter.js']) {
  const old = join(motion, legacy)
  try {
    await realpath(old)
  } catch (err) {
    if (err.code === 'ENOENT') continue
    throw err
  }
  if (await realpath(motion) !== join(await realpath(root), 'dist/public/motion'))
    throw new Error('Use a fresh staging directory for the connected release.')
  await unlink(old)
}
await build({
  ...options,
  entryPoints: [join(motionSource, 'camera.js')],
  outfile: join(motion, 'index.js'),
  external: ['./vendor/*'],
  minify: true,
  target: 'es2022',
})
await cp(join(motionSource, 'vendor'), join(motion, 'vendor'), { recursive: true })
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
delete manifest.scripts
delete manifest.devDependencies
await writeFile(join(output, 'package.json'), JSON.stringify(manifest, null, 2))
await cp(join(root, 'package-lock.json'), join(output, 'package-lock.json'))
await cp(join(root, 'vercel.json'), join(output, 'vercel.json'))
// Vercel link can create a local environment file in the staging directory.
await writeFile(join(output, '.vercelignore'), '.env*\n.vercel\n.git*\nnode_modules\n')
console.log('Prepared the connected client and isolated API deployment.')
