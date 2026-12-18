import { build } from 'esbuild'
import { copyFile } from 'node:fs/promises'
await build({
  entryPoints: ['src/app.jsx'],
  bundle: true,
  jsx: 'automatic',
  define: { __CONNECTED_RELEASE__: 'false' },
  format: 'esm',
  minify: true,
  legalComments: 'linked',
  external: ['/motion/*', '/*.woff2', '/*.png'],
  outdir: 'public',
  target: 'es2022',
})
for (const name of ['lora', 'nunito']) {
  const base = 'node_modules/@fontsource-variable/' + name
  await copyFile(`${base}/files/${name}-latin-wght-normal.woff2`, `public/${name}.woff2`)
  await copyFile(base + '/LICENSE', 'public/' + name + '-LICENSE.txt')
}
