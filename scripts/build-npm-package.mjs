import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { withWorkspaceCompileLock } from './workspace-compile-lock.mjs'

const PACKAGE_SLICES = ['core', 'web', 'react', 'audit']
const COMPILED_SUFFIXES = ['.js', '.d.ts', '.js.map', '.d.ts.map']
const LEFTOVER_FOGGLE = /@foggle\//
const REACT_ENTRY_FILES = ['dist/react/index.js']

const NPM_PACKAGE = {
  name: 'foggle',
  version: '0.1.1',
  description:
    'Slot-based widget personalization for React, plus a widget audit that maps bundle bytes to usage.',
  license: 'SEE LICENSE IN LICENSE',
  author: 'June Lara',
  repository: {
    type: 'git',
    url: 'git+https://github.com/turinglamarr/foggle.git',
  },
  homepage: 'https://foggle.turinglamarr.xyz/',
  bugs: { url: 'https://github.com/turinglamarr/foggle/issues' },
  keywords: [
    'react',
    'adaptive-ui',
    'personalization',
    'ranking',
    'widget-audit',
    'esbuild',
    'core-web-vitals',
  ],
  engines: { node: '>=18.3' },
  type: 'module',
  sideEffects: false,
  main: './dist/react/index.js',
  types: './dist/react/index.d.ts',
  peerDependencies: { react: '>=18' },
  peerDependenciesMeta: { react: { optional: true } },
  files: ['dist/**/*.js', 'dist/**/*.d.ts', 'dist/**/*.map', 'README.md', 'LICENSE'],
  exports: {
    '.': { types: './dist/react/index.d.ts', import: './dist/react/index.js' },
    './react': { types: './dist/react/index.d.ts', import: './dist/react/index.js' },
    './core': { types: './dist/core/index.d.ts', import: './dist/core/index.js' },
    './core/server': { browser: null, types: './dist/core/server.d.ts', node: './dist/core/server.js', default: './dist/core/server.js' },
    './server': { browser: null, types: './dist/core/server.d.ts', node: './dist/core/server.js', default: './dist/core/server.js' },
    './web': { types: './dist/web/index.d.ts', import: './dist/web/index.js' },
    './audit': { types: './dist/audit/index.d.ts', import: './dist/audit/index.js' },
    './package.json': './package.json',
  },
  bin: { 'foggle-report': './dist/audit/cli.js' },
}

function posixRelative(fromDir, toFile) {
  const rel = relative(fromDir, toFile).split(sep).join('/')
  if (rel.startsWith('.')) return rel
  return `./${rel}`
}

export function coreSpecifierFrom(stageRoot, stagedFile) {
  return posixRelative(dirname(stagedFile), join(stageRoot, 'dist', 'core', 'index.js'))
}

export function rewriteCoreSpecifiers(source, specifier) {
  return source.replaceAll(/(['"])@foggle\/core\1/g, (_match, quote) => `${quote}${specifier}${quote}`)
}

export function webSpecifierFrom(stageRoot, stagedFile) {
  return posixRelative(dirname(stagedFile), join(stageRoot, 'dist', 'web', 'index.js'))
}

export function rewriteWebSpecifiers(source, specifier) {
  return source.replaceAll(/(['"])@foggle\/web\1/g, (_match, quote) => `${quote}${specifier}${quote}`)
}

export function leftoverFoggleFiles(stageRoot) {
  return listFiles(join(stageRoot, 'dist'))
    .filter((file) => file.endsWith('.js') || file.endsWith('.d.ts'))
    .filter((file) => LEFTOVER_FOGGLE.test(readFileSync(file, 'utf8')))
    .map((file) => relative(stageRoot, file).split(sep).join('/'))
}

export function hasUseClientDirective(source) {
  const withoutBom = source.replace(/^\uFEFF/, '')
  const withoutShebang = withoutBom.startsWith('#!')
    ? withoutBom.slice(withoutBom.indexOf('\n') + 1)
    : withoutBom
  const trimmed = withoutShebang.trimStart()
  return trimmed.startsWith('"use client"') || trimmed.startsWith("'use client'")
}

function isCompiledArtifact(name) {
  if (name.endsWith('.tsbuildinfo')) return false
  return COMPILED_SUFFIXES.some((suffix) => name.endsWith(suffix))
}

function isSymlink(path) {
  return existsSync(path) && lstatSync(path).isSymbolicLink()
}

function listFiles(dir) {
  if (!existsSync(dir) || isSymlink(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    if (entry.isSymbolicLink()) return []
    if (entry.isDirectory()) return listFiles(full)
    return [full]
  })
}

function removePath(path) {
  try {
    rmSync(path, { recursive: true, force: true })
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOTEMPTY') {
      rmSync(path, { recursive: true, force: true })
      return
    }
    throw error
  }
}

export function cleanCompiledOutputs(repoRoot) {
  PACKAGE_SLICES.forEach((slice) => {
    removePath(join(repoRoot, 'packages', slice, 'dist'))
    removePath(join(repoRoot, 'packages', slice, 'tsconfig.tsbuildinfo'))
  })
}

function compileWorkspaceUnlocked(repoRoot) {
  cleanCompiledOutputs(repoRoot)
  execFileSync('pnpm', ['exec', 'tsc', '-b'], { cwd: repoRoot, stdio: 'inherit' })
}

function assertCompiledSlice(sliceDir, slice) {
  if (isSymlink(sliceDir)) {
    throw new Error(`refusing symlink compiled output for ${slice}: ${sliceDir}`)
  }
  const indexJs = join(sliceDir, 'index.js')
  if (existsSync(indexJs)) return
  throw new Error(`missing compiled output for ${slice}: ${indexJs}`)
}

function copyCompiledSlice(sourceDir, destDir) {
  if (isSymlink(sourceDir)) {
    throw new Error(`refusing symlink compiled output: ${sourceDir}`)
  }
  mkdirSync(destDir, { recursive: true })
  listFiles(sourceDir)
    .filter((file) => isCompiledArtifact(basename(file)))
    .forEach((file) => {
      const dest = join(destDir, relative(sourceDir, file))
      mkdirSync(dirname(dest), { recursive: true })
      copyFileSync(file, dest)
    })
}

function rewriteStagedSpecifiers(stageRoot) {
  listFiles(join(stageRoot, 'dist'))
    .filter((file) => file.endsWith('.js') || file.endsWith('.d.ts'))
    .forEach((file) => {
      const source = readFileSync(file, 'utf8')
      const withCore = rewriteCoreSpecifiers(source, coreSpecifierFrom(stageRoot, file))
      const rewritten = rewriteWebSpecifiers(withCore, webSpecifierFrom(stageRoot, file))
      if (rewritten === source) return
      writeFileSync(file, rewritten)
    })
}

function assertNoLeftoverSpecifiers(stageRoot) {
  const leftovers = leftoverFoggleFiles(stageRoot)
  if (leftovers.length === 0) return
  throw new Error(`leftover @foggle/ specifiers in ${leftovers.join(', ')}`)
}

function assertUseClientEntries(stageRoot) {
  const missing = REACT_ENTRY_FILES.filter((rel) => {
    const file = join(stageRoot, rel)
    if (!existsSync(file)) return true
    return !hasUseClientDirective(readFileSync(file, 'utf8'))
  })
  if (missing.length === 0) return
  throw new Error(`missing "use client" directive on ${missing.join(', ')}`)
}

function copyRootDocs(repoRoot, stageRoot) {
  copyFileSync(join(repoRoot, 'README.md'), join(stageRoot, 'README.md'))
  copyFileSync(join(repoRoot, 'LICENSE'), join(stageRoot, 'LICENSE'))
}

function writePackageManifest(stageRoot) {
  writeFileSync(join(stageRoot, 'package.json'), `${JSON.stringify(NPM_PACKAGE, null, 2)}\n`)
}

function stageNpmPackageUnlocked(repoRoot, stageRoot, compile) {
  if (compile) compileWorkspaceUnlocked(repoRoot)

  PACKAGE_SLICES.forEach((slice) => {
    assertCompiledSlice(join(repoRoot, 'packages', slice, 'dist'), slice)
  })

  rmSync(stageRoot, { recursive: true, force: true })
  mkdirSync(stageRoot, { recursive: true })

  PACKAGE_SLICES.forEach((slice) => {
    copyCompiledSlice(join(repoRoot, 'packages', slice, 'dist'), join(stageRoot, 'dist', slice))
  })

  rewriteStagedSpecifiers(stageRoot)
  assertNoLeftoverSpecifiers(stageRoot)
  assertUseClientEntries(stageRoot)
  copyRootDocs(repoRoot, stageRoot)
  writePackageManifest(stageRoot)
  return stageRoot
}

export function stageNpmPackage(options = {}) {
  const repoRoot = resolve(options.repoRoot ?? join(dirname(fileURLToPath(import.meta.url)), '..'))
  const stageRoot = resolve(options.stageDir ?? join(repoRoot, 'dist-npm'))
  const compile = options.compile ?? true
  return withWorkspaceCompileLock(repoRoot, () => stageNpmPackageUnlocked(repoRoot, stageRoot, compile))
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  try {
    const stageRoot = stageNpmPackage()
    console.log(`npm package staged at ${stageRoot}`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`build-npm-package: ${message}`)
    process.exitCode = 1
  }
}
