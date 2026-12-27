import { gzipSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const outfile = join(packageRoot, 'dist', 'a2ui-cards.bundle.js')
const BUDGET_BYTES = 402_000
const BUDGET_GZIP_BYTES = 90_000

mkdirSync(dirname(outfile), { recursive: true })

const result = await esbuild.build({
  absWorkingDir: packageRoot,
  entryPoints: ['src/index.ts'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  outfile,
  minify: true,
  external: [],
  write: true,
  metafile: true,
  logLevel: 'silent',
})

const raw = result.metafile.outputs[outfile.replaceAll('\\', '/')] ?? Object.values(result.metafile.outputs)[0]
const bytes = raw?.bytes ?? 0
const gzipBytes = gzipSync(await (await import('node:fs/promises')).readFile(outfile)).length

const report = {
  bytes,
  gzipBytes,
  budgetBytes: BUDGET_BYTES,
  budgetGzipBytes: BUDGET_GZIP_BYTES,
}

writeFileSync(join(packageRoot, 'dist', 'bundle-size.json'), `${JSON.stringify(report, null, 2)}\n`)
console.log(`a2ui-cards bundle ${bytes} bytes (${gzipBytes} gzip); budget ${BUDGET_BYTES} / ${BUDGET_GZIP_BYTES} gzip`)

if (bytes > BUDGET_BYTES || gzipBytes > BUDGET_GZIP_BYTES) {
  console.error('a2ui-cards bundle exceeds the size budget')
  process.exitCode = 1
}
