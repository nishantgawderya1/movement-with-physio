import { build } from 'esbuild'
import { writeBrandAssets } from './scripts/brand-assets.mjs'
import { createHash } from 'node:crypto'
import { cp, mkdir, readdir, readFile, realpath, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { asset as coachingAudio } from '../studio/public/motion/voice-cues.js'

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
        builder.onResolve({ filter: /^\.\/(call|auth|home)$/ }, (args) => ({
          path: join(root, 'client', args.path + '.jsx'),
        }))
      },
    },
  ],
})
// Remove obsolete rehearsal and decorative photo assets from rebuilt connected output.
for (const name of ['team-demo.html', 'team-demo.js', 'team-demo.css', 'team-demo.js.LEGAL.txt', 'therapy.png', 'therapy.webp', 'welcome.js', 'movement-study.svg',
  'home-steps.webp', 'home-steps-small.webp', 'clinic-visit.webp', 'clinic-visit-small.webp']) {
  try { await unlink(join(site, name)) } catch (err) { if (err.code !== 'ENOENT') throw err }
}
const client = await readFile(join(site, 'app.js'), 'utf8')
if (
  /team-demo\.html|Open team demo|Open patient demo|@example\.test|Aarav-demo|Meera-demo|Join with test feed|Try sample replay|Save as replay|Sample analysis|Private pilot|Use a fictional address|Local demo/i.test(client) ||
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
for (const [source,destination] of [['google-browser.js','google.js'],['google.html','google.html'],['google-button.html','google-button.html'],['google-g.png','google-g.png'],['revive-mark.png','revive-mark.png'],['revive-wordmark.png','revive-wordmark.png']]) await cp(join(root,'client',source), join(site,destination))
await writeBrandAssets(join(root, 'client'), site)
const welcome = join(root, 'client/welcome')
await cp(join(root, 'client/design-system.css'), join(site, 'design-system.css'))
await cp(join(studio, 'node_modules/@fontsource-variable/lora/files/lora-latin-wght-italic.woff2'), join(site, 'lora-italic.woff2'))
for (const name of [
  'index.html', 'site-entry.js', 'welcome.css', 'practice-overview.html', 'home-practice.html', 'practice-print.js',
  'instrument-sans.woff2', 'instrument-sans-license.txt',
  'movement-study.webp', 'movement-study-small.webp', 'clinic-study.webp', 'clinic-study-small.webp',
]) {
  await cp(join(welcome,name),join(site,name))
}
await cp(join(root, 'media/exercises'), join(site, 'exercise-media'), { recursive: true })
for (const name of [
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
// A runtime update gets a new URL for the model, JS and WASM together.
const vendorSource = join(motionSource, 'vendor')
const digest = createHash('sha256')
for (const name of (await readdir(vendorSource)).sort()) {
  const bytes = await readFile(join(vendorSource, name))
  digest.update(name + '\0').update(createHash('sha256').update(bytes).digest())
}
const runtimeId = digest.digest('hex').slice(0, 24)
const versionedVendor = '/motion/assets/' + runtimeId
await mkdir(motion, { recursive: true })
await cp(join(motionSource, coachingAudio), join(motion, coachingAudio))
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
  define: { __MOTION_RUNTIME_DIR__: JSON.stringify(versionedVendor) },
  minify: true,
  target: 'es2022',
})
await cp(vendorSource, join(motion, 'assets', runtimeId), { recursive: true })
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
delete manifest.scripts
delete manifest.devDependencies
await writeFile(join(output, 'package.json'), JSON.stringify(manifest, null, 2))
await cp(join(root, 'package-lock.json'), join(output, 'package-lock.json'))
const deployment = JSON.parse(await readFile(join(root, 'vercel.json'), 'utf8'))
deployment.rewrites = [{ source: '/motion/vendor/:file', destination: versionedVendor + '/:file' }]
await writeFile(join(output, 'vercel.json'), JSON.stringify(deployment, null, 2))
// Vercel link can create a local environment file in the staging directory.
await writeFile(join(output, '.vercelignore'), '.env*\n.vercel\n.git*\nnode_modules\n')
console.log('Built the local web app and API bundle in ' + output)
