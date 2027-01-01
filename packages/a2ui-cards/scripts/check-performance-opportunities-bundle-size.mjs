import { gzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const BUDGET_BYTES = 60_000
const BUDGET_GZIP_BYTES = 19_000
const CARD_MODULE = /performanceOpportunities/

async function measureEntry(entryPoint) {
  const result = await esbuild.build({
    absWorkingDir: packageRoot,
    entryPoints: [entryPoint],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    minify: true,
    write: false,
    metafile: true,
    logLevel: 'silent',
  })
  const [output] = result.outputFiles
  return {
    bytes: output.contents.length,
    gzipBytes: gzipSync(output.contents).length,
    inputs: Object.keys(result.metafile.inputs),
  }
}

const [subpath, root] = await Promise.all([
  measureEntry('src/entries/performanceOpportunities.ts'),
  measureEntry('src/index.ts'),
])
console.log(
  `a2ui-cards/performance-opportunities bundle ${subpath.bytes} bytes (${subpath.gzipBytes} gzip); budget ${BUDGET_BYTES} / ${BUDGET_GZIP_BYTES} gzip`,
)

const failures = [
  ...(subpath.bytes > BUDGET_BYTES || subpath.gzipBytes > BUDGET_GZIP_BYTES
    ? ['a2ui-cards/performance-opportunities bundle exceeds the size budget']
    : []),
  ...root.inputs
    .filter((input) => CARD_MODULE.test(input))
    .map((input) => `root a2ui-cards entry must not import ${input}`),
]
failures.forEach((failure) => console.error(failure))
if (failures.length > 0) process.exitCode = 1
