import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// The same self-contained mark can appear on paper, on a dark surface (#reverse),
// in a printed guide or in a browser tab. Preserve the supplied artwork's alpha.
export async function writeBrandAssets(client, site) {
  const styles = await readFile(join(client, 'design-system.css'), 'utf8')
  function ink(name) {
    const color = styles.match(new RegExp('--rv-brand-' + name + ':\\s*(#[0-9a-f]{6});', 'i'))?.[1]
    if (!color) throw new Error('Missing ReVive brand ink: ' + name)
    return color
  }
  const deep = ink('deep')
  const mint = ink('mint')
  for (const element of ['mark', 'wordmark']) {
    const name = 'revive-' + element
    const source = await readFile(join(client, name + '.png'))
    const width = source.readUInt32BE(16)
    const height = source.readUInt32BE(20)
    // The original ribbon has a low red channel and its folded face is white.
    // Use that separation to keep the folds visible when printed in one ink.
    const fold = element === 'mark' ? `
      <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -0.72 0 0 0 1"/>
      <feComposite in2="SourceAlpha" operator="in" result="ribbon"/>` : ''
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}">
  <view id="reverse" viewBox="0 0 ${width} ${height}"/>
  <style>#reverse:target ~ defs feFlood { flood-color: ${mint}; }</style>
  <defs><filter id="ink" color-interpolation-filters="sRGB">${fold}
    <feFlood flood-color="${deep}"/>
    <feComposite in2="${fold ? 'ribbon' : 'SourceAlpha'}" operator="in"/>
  </filter></defs>
  <image width="${width}" height="${height}" filter="url(#ink)" xlink:href="data:image/png;base64,${source.toString('base64')}"/>
</svg>\n`
    await writeFile(join(site, name + '.svg'), svg)
  }
}
