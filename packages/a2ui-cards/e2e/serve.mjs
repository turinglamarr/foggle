import { createServer } from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { extname, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as esbuild from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = join(root, 'e2e', 'dist')

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['e2e/harness.ts'],
  bundle: true,
  format: 'esm',
  outfile: join(outDir, 'harness.js'),
  platform: 'browser',
})

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['e2e/dependencyImpactHarness.ts'],
  bundle: true,
  format: 'esm',
  outfile: join(outDir, 'dependency-impact-harness.js'),
  platform: 'browser',
})

const dependencyImpactFiles = new Map([
  ['/dependency-impact-harness.html', {
    file: join(root, 'e2e', 'dependency-impact-harness.html'),
    headers: { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'" },
  }],
  ['/dependency-impact-harness.js', { file: join(outDir, 'dependency-impact-harness.js'), headers: {} }],
  ['/dependency-impact-harness.css', { file: join(root, 'e2e', 'dependency-impact-harness.css'), headers: {} }],
])

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['e2e/dynamicSurfaceHarness.ts'],
  bundle: true,
  format: 'esm',
  outfile: join(outDir, 'dynamic-surface-harness.js'),
  platform: 'browser',
})

const dynamicSurfaceFiles = new Map([
  ['/dynamic-surface-harness.html', {
    file: join(root, 'e2e', 'dynamic-surface-harness.html'),
    headers: { 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; object-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
  }],
  ['/dynamic-surface-harness.js', { file: join(outDir, 'dynamic-surface-harness.js'), headers: {} }],
  ['/dynamic-surface-harness.css', { file: join(root, 'e2e', 'dynamic-surface-harness.css'), headers: {} }],
  ['/dynamic-surface-vectors.json', { file: join(root, '..', '..', 'fixtures', 'v2-shared-fixture.json'), headers: {} }],
])

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['e2e/performanceOpportunitiesHarness.ts'],
  bundle: true,
  format: 'esm',
  outfile: join(outDir, 'performance-opportunities-harness.js'),
  platform: 'browser',
})

const performanceOpportunitiesFiles = new Map([
  ['/performance-opportunities-harness.html', {
    file: join(root, 'e2e', 'performance-opportunities-harness.html'),
    headers: { 'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; object-src 'none'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
  }],
  ['/performance-opportunities-harness.js', { file: join(outDir, 'performance-opportunities-harness.js'), headers: {} }],
  ['/performance-opportunities-harness.css', { file: join(root, 'e2e', 'performance-opportunities-harness.css'), headers: {} }],
  ['/fonts/inter-latin.woff2', { file: join(root, '..', '..', 'site', 'fonts', 'inter-latin.woff2'), headers: {} }],
])

const harnessFiles = new Map([...dependencyImpactFiles, ...dynamicSurfaceFiles, ...performanceOpportunitiesFiles])

const types = {
  '.json': 'application/json',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
}

createServer((request, response) => {
  const raw = request.url ?? '/harness.html'
  const path = raw.split('?')[0] ?? '/harness.html'
  const file = fileFor(path)
  if (!existsSync(file)) {
    response.writeHead(404)
    response.end('missing')
    return
  }
  response.writeHead(200, { 'content-type': types[extname(file)] ?? 'text/plain', ...harnessFiles.get(path)?.headers })
  response.end(readFileSync(file))
}).listen(Number(process.env.FOGGLE_E2E_PORT ?? '4177'), '127.0.0.1')

function fileFor(path) {
  if (harnessFiles.has(path)) return harnessFiles.get(path).file
  if (path.endsWith('.js')) return join(outDir, 'harness.js')
  if (path.endsWith('.css')) return join(root, 'e2e', 'harness.css')
  return join(root, 'e2e', 'harness.html')
}
