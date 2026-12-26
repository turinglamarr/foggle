import { copyFileSync, cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const dashboard = dirname(fileURLToPath(import.meta.url))
const root = resolve(dashboard, '..')
const demoRoot = resolve(root, 'demo')
const out = resolve(dashboard, 'dist')

// Keep in sync with DEMO_BUILD_ID in demo/src/config.ts.
const buildId = 'northstar-2026.12'

// Every widget entry the demo app can render. `tips.ts` deliberately exports
// two widgets so esbuild emits one shared chunk for them.
const widgetEntryPoints = [
  'src/widgets/wallet.balance.tsx',
  'src/widgets/insights.chart.tsx',
  'src/widgets/rewards.banner.tsx',
  'src/widgets/promo.carousel.tsx',
  'src/widgets/tips.ts',
  'src/widgets/help.link.tsx',
]

const widgetMap = [
  { id: 'wallet.balance', patterns: ['src/widgets/wallet.balance.tsx'] },
  { id: 'insights.chart', patterns: ['src/widgets/insights.chart.tsx'] },
  { id: 'rewards.banner', patterns: ['src/widgets/rewards.banner.tsx'] },
  { id: 'promo.carousel', patterns: ['src/widgets/promo.carousel.tsx'] },
  { id: 'tip.survey', patterns: ['src/widgets/tip.survey.tsx'] },
  { id: 'quick.tip', patterns: ['src/widgets/quick.tip.tsx'] },
  { id: 'help.link', patterns: ['src/widgets/help.link.tsx'] },
]

// 1. Generate a real esbuild metafile of the demo widget modules, in memory.
const audit = await build({
  absWorkingDir: demoRoot,
  entryPoints: widgetEntryPoints,
  bundle: true,
  splitting: true,
  format: 'esm',
  outdir: 'dist-audit',
  metafile: true,
  write: false,
  jsx: 'automatic',
  minify: true,
  logLevel: 'silent',
})

if (!audit.metafile) {
  throw new Error('esbuild did not return a metafile for the demo widgets')
}

// 2. Bundle the studio against that metafile. Start from a clean dist so stale
// artifacts from older builds (report.json, styles.css) cannot linger.
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const result = await build({
  entryPoints: [resolve(dashboard, 'src/main.tsx')],
  bundle: true,
  format: 'esm',
  outfile: resolve(out, 'bundle.js'),
  jsx: 'automatic',
  define: {
    'process.env.NODE_ENV': '"production"',
    __DEMO_METAFILE__: JSON.stringify(JSON.stringify(audit.metafile)),
    __DEMO_WIDGET_MAP__: JSON.stringify(JSON.stringify(widgetMap)),
    __DEMO_BUILD_ID__: JSON.stringify(buildId),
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
    '@foggle/audit': resolve(root, 'packages/audit/src/index.ts'),
  },
  logLevel: 'warning',
})

copyFileSync(resolve(dashboard, 'index.html'), resolve(out, 'index.html'))
cpSync(resolve(root, 'site/brand'), resolve(out, 'brand'), { recursive: true })

const authOut = resolve(dashboard, 'dist-auth')
rmSync(authOut, { recursive: true, force: true })
mkdirSync(authOut, { recursive: true })
await build({
  entryPoints: [resolve(dashboard, 'src/callback.ts')],
  bundle: true,
  format: 'esm',
  outfile: resolve(authOut, 'callback.js'),
  logLevel: 'warning',
})
copyFileSync(resolve(dashboard, 'auth-callback/index.html'), resolve(authOut, 'index.html'))

const warnings = result.warnings?.length ?? 0
console.log(
  `foggle Studio built -> ${out} (${Object.keys(audit.metafile.outputs).length} widget outputs, ${warnings} warning${warnings === 1 ? '' : 's'})`,
)
