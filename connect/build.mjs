import { build } from 'esbuild'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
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
  /Open patient demo|@example\.test|Aarav-demo|Meera-demo|Join with test feed/.test(client) ||
  !client.includes('Activate invitation')
) {
  throw new Error('Wrong authentication or video module in connected build')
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
  'motion',
]) {
  await cp(join(studio, 'public', name), join(site, name), { recursive: true })
}
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
delete manifest.scripts
delete manifest.devDependencies
await writeFile(join(output, 'package.json'), JSON.stringify(manifest, null, 2))
await cp(join(root, 'package-lock.json'), join(output, 'package-lock.json'))
await cp(join(root, 'vercel.json'), join(output, 'vercel.json'))
// Vercel link can create a local environment file in the staging directory.
await writeFile(join(output, '.vercelignore'), '.env*\n.vercel\n.git*\nnode_modules\n')
console.log('Prepared the connected client and isolated API deployment.')
