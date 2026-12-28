import { build } from 'esbuild'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Bundles the three live Foggle cards for the marketing homepage into
// site/cards.js, which scripts/build-pages.mjs copies into publish/.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

await build({
  entryPoints: [resolve(root, 'scripts/marketing-cards-entry.ts')],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  minify: true,
  outfile: resolve(root, 'site/cards.js'),
  define: { 'process.env.NODE_ENV': '"production"' },
  legalComments: 'none',
})

console.log('marketing cards -> site/cards.js')
