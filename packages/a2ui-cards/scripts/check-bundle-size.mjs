import { gzipSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const outfile = join(packageRoot, 'dist', 'a2ui-cards.bundle.js')
const BUDGET_BYTES = 402_000
const BUDGET_GZIP_BYTES = 90_000

const DYNAMIC_SURFACE_ENTRY = 'src/entries/dynamicSurface.ts'
const DYNAMIC_SURFACE_BUDGET_BYTES = 351_100
const DYNAMIC_SURFACE_BUDGET_GZIP_BYTES = 50_200
const DYNAMIC_SURFACE_MODULE = /dynamic-?surface/i

const bundleOptions = (entryPoint) => ({
  absWorkingDir: packageRoot,
  entryPoints: [entryPoint],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  minify: true,
  external: [],
  metafile: true,
  logLevel: 'silent',
})

async function checkDynamicSurfaceBundle() {
  const [subpath, root] = await Promise.all(
    [DYNAMIC_SURFACE_ENTRY, 'src/index.ts'].map((entryPoint) => esbuild.build({ ...bundleOptions(entryPoint), write: false })),
  )
  const [output] = subpath.outputFiles
  const subpathBytes = output.contents.length
  const subpathGzipBytes = gzipSync(output.contents).length
  console.log(`a2ui-cards/dynamic-surface bundle ${subpathBytes} bytes (${subpathGzipBytes} gzip); budget ${DYNAMIC_SURFACE_BUDGET_BYTES} / ${DYNAMIC_SURFACE_BUDGET_GZIP_BYTES} gzip`)
  const failures = [
    ...(subpathBytes > DYNAMIC_SURFACE_BUDGET_BYTES || subpathGzipBytes > DYNAMIC_SURFACE_BUDGET_GZIP_BYTES ? ['a2ui-cards/dynamic-surface bundle exceeds the size budget'] : []),
    ...Object.keys(root.metafile.inputs).filter((input) => DYNAMIC_SURFACE_MODULE.test(input)).map((input) => `root a2ui-cards entry must not import ${input}`),
  ]
  failures.forEach((failure) => console.error(failure))
  process.exit(failures.length > 0 ? 1 : 0)
}

if (process.argv[2] === 'dynamic-surface') await checkDynamicSurfaceBundle()

mkdirSync(dirname(outfile), { recursive: true })

const result = await esbuild.build({ ...bundleOptions('src/index.ts'), outfile, write: true })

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

const leakedModules = Object.keys(result.metafile.inputs).filter((input) => DYNAMIC_SURFACE_MODULE.test(input))
leakedModules.forEach((input) => console.error(`root a2ui-cards entry must not import ${input}`))
if (leakedModules.length > 0) process.exitCode = 1

if (bytes > BUDGET_BYTES || gzipBytes > BUDGET_GZIP_BYTES) {
  console.error('a2ui-cards bundle exceeds the size budget')
  process.exitCode = 1
}
