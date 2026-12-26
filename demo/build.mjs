import { copyFileSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const demo = dirname(fileURLToPath(import.meta.url))
const root = resolve(demo, '..')
const out = resolve(demo, 'dist')

mkdirSync(out, { recursive: true })
// The old build copied a static stylesheet here. CSS now comes from the
// `import './styles.css'` in src/main.tsx, which esbuild writes as bundle.css.
rmSync(resolve(out, 'styles.css'), { force: true })

await build({
  entryPoints: [resolve(demo, 'src/main.tsx')],
  bundle: true,
  // A classic script (not an ES module) so dist/index.html also runs when it is
  // opened straight from disk with file://, where module scripts are blocked.
  format: 'iife',
  outfile: resolve(out, 'bundle.js'),
  jsx: 'automatic',
  define: {
    'process.env.NODE_ENV': '"production"',
    __FOGGLE_INGEST_URL__: JSON.stringify(process.env.FOGGLE_INGEST_URL ?? ''),
    __FOGGLE_WRITE_KEY__: JSON.stringify(process.env.FOGGLE_WRITE_KEY ?? ''),
    __FOGGLE_API_URL__: JSON.stringify(process.env.FOGGLE_API_URL ?? ''),
    __FOGGLE_COGNITO_DOMAIN__: JSON.stringify(process.env.FOGGLE_COGNITO_DOMAIN ?? ''),
    __FOGGLE_CLIENT_ID__: JSON.stringify(process.env.FOGGLE_CLIENT_ID ?? ''),
    __FOGGLE_PROJECT_ID__: JSON.stringify(process.env.FOGGLE_PROJECT_ID ?? ''),
  },
  alias: {
    foggle: resolve(root, 'packages/react/src/index.ts'),
    '@foggle/core': resolve(root, 'packages/core/src/index.ts'),
    '@foggle/web': resolve(root, 'packages/web/src/index.ts'),
  },
  logLevel: 'info',
})

copyFileSync(resolve(demo, 'index.html'), resolve(out, 'index.html'))

const brandOut = resolve(out, 'brand')
mkdirSync(brandOut, { recursive: true })
const demoFaviconFiles = ['foggle-icon-a.svg', 'foggle-icon-a.png', 'foggle-icon-a-64.png']
demoFaviconFiles.forEach((name) => {
  copyFileSync(resolve(root, 'site/brand', name), resolve(brandOut, name))
})

console.log(`demo built -> ${out}`)
