import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  coreSpecifierFrom,
  hasUseClientDirective,
  leftoverFoggleFiles,
  rewriteCoreSpecifiers,
  cleanCompiledOutputs,
  stageNpmPackage,
} from './build-npm-package.mjs'

function writeTree(root: string, files: Record<string, string>): void {
  Object.entries(files).forEach(([rel, content]) => {
    const file = join(root, rel)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  })
}

function fixtureRepo(overrides: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'foggle-stage-'))
  writeTree(root, {
    'README.md': '# foggle\n',
    LICENSE: 'MIT\n',
    'packages/core/dist/index.js': "export const core = true\n",
    'packages/core/dist/index.d.ts': 'export declare const core: true\n',
    'packages/core/dist/index.js.map': '{}\n',
    'packages/core/dist/index.d.ts.map': '{}\n',
    'packages/core/dist/.tsbuildinfo': '{"stale":true}\n',
    'packages/web/dist/index.js': "export { resolveProfile } from './order.js'\n",
    'packages/web/dist/index.d.ts': 'export declare function resolveProfile(): unknown\n',
    'packages/web/dist/order.js': "import { hashUnit } from '@foggle/core'\nexport function resolveProfile() { return hashUnit }\n",
    'packages/web/dist/index.js.map': '{}\n',
    'packages/web/dist/index.d.ts.map': '{}\n',
    'packages/web/dist/.tsbuildinfo': '{"stale":true}\n',
    'packages/react/dist/index.js': '"use client";\nexport { FoggleSlot } from \'./slot.js\'\nexport type { FoggleConfig } from \'@foggle/web\'\n',
    'packages/react/dist/index.d.ts': "export type { FoggleConfig } from '@foggle/web'\n",
    'packages/react/dist/index.js.map': '{}\n',
    'packages/react/dist/index.d.ts.map': '{}\n',
    'packages/react/dist/slot.js': "import { resolveProfile } from '@foggle/web'\nexport function FoggleSlot() { return resolveProfile }\n",
    'packages/react/dist/nested/deep.js': 'import { resolveProfile } from "@foggle/core"\nexport { resolveProfile }\n',
    'packages/react/dist/.tsbuildinfo': '{"stale":true}\n',
    'packages/audit/dist/index.js': "export { analyze } from './analyze.js'\n",
    'packages/audit/dist/index.d.ts': 'export { analyze } from \'./analyze.js\'\n',
    'packages/audit/dist/analyze.js': "import { correctedRates } from '@foggle/web'\nexport function analyze() { return correctedRates }\n",
    'packages/audit/dist/analyze.d.ts': "import type { FoggleEvent } from '@foggle/core'\nexport declare function analyze(): FoggleEvent\n",
    'packages/audit/dist/cli.js': '#!/usr/bin/env node\nexport function runCli() { return 0 }\n',
    'packages/audit/dist/cli.d.ts': '#!/usr/bin/env node\nexport declare function runCli(): number\n',
    'packages/audit/dist/.tsbuildinfo': '{"stale":true}\n',
    ...overrides,
  })
  return root
}

describe('npm staging rewrite', () => {
  it('rewrites @foggle/core to a relative path that matches file depth', () => {
    const stageRoot = '/stage'
    expect(coreSpecifierFrom(stageRoot, '/stage/dist/react/index.js')).toBe('../core/index.js')
    expect(coreSpecifierFrom(stageRoot, '/stage/dist/audit/analyze.d.ts')).toBe('../core/index.js')
    expect(coreSpecifierFrom(stageRoot, '/stage/dist/react/nested/deep.js')).toBe('../../core/index.js')
    expect(rewriteCoreSpecifiers("from '@foggle/core'", '../core/index.js')).toBe("from '../core/index.js'")
    expect(rewriteCoreSpecifiers('from "@foggle/core"', '../../core/index.js')).toBe(
      'from "../../core/index.js"',
    )
  })

  it('detects a use client directive as the first statement', () => {
    expect(hasUseClientDirective('"use client";\nexport {}\n')).toBe(true)
    expect(hasUseClientDirective("'use client'\nexport {}\n")).toBe(true)
    expect(hasUseClientDirective('export {}\n')).toBe(false)
  })
})

describe('npm staging package', () => {
  it('stages the compiled workspace packages from this repo', () => {
    const stageDir = mkdtempSync(join(tmpdir(), 'foggle-real-stage-'))
    mkdirSync(join(process.cwd(), 'packages/core/dist'), { recursive: true })
    writeFileSync(join(process.cwd(), 'packages/core/dist/stale-leak.js'), 'export const stale = true\n')
    stageNpmPackage({ stageDir, compile: true })
    expect(existsSync(join(process.cwd(), 'packages/core/dist/stale-leak.js'))).toBe(false)
    expect(existsSync(join(stageDir, 'dist/core/stale-leak.js'))).toBe(false)

    const reactIndex = readFileSync(join(stageDir, 'dist/react/index.js'), 'utf8')
    const reactTypes = readFileSync(join(stageDir, 'dist/react/index.d.ts'), 'utf8')
    const reactProvider = readFileSync(join(stageDir, 'dist/react/provider.js'), 'utf8')
    const auditAnalyze = readFileSync(join(stageDir, 'dist/audit/engagementAggregates.js'), 'utf8')
    const cli = readFileSync(join(stageDir, 'dist/audit/cli.js'), 'utf8')

    expect(reactIndex.startsWith('"use client"')).toBe(true)
    expect(reactProvider.startsWith('"use client"')).toBe(true)
    expect(reactTypes).toContain('../web/index.js')
    expect(reactProvider).toContain('../web/index.js')
    expect(auditAnalyze).toContain('../web/index.js')
    expect(cli.startsWith('#!/usr/bin/env node')).toBe(true)
    expect(leftoverFoggleFiles(stageDir)).toEqual([])
    expect(() => readFileSync(join(stageDir, 'dist/core/.tsbuildinfo'), 'utf8')).toThrow()
    const manifest = JSON.parse(readFileSync(join(stageDir, 'package.json'), 'utf8')) as {
      private?: boolean
      version: string
      license: string
    }
    expect(manifest.private).toBeUndefined()
    expect(manifest.version).toBe('0.1.1')
    expect(manifest.license).toBe('SEE LICENSE IN LICENSE')
    expect(readFileSync(join(stageDir, 'LICENSE'), 'utf8')).toContain('MITNC-1.0')
    expect(readFileSync(join(stageDir, 'README.md'), 'utf8')).not.toContain('dudenamedjune')
    expect(() => readFileSync(join(stageDir, 'dist/react/.tsbuildinfo'), 'utf8')).toThrow()
    expect(() => readFileSync(join(stageDir, 'dist/audit/.tsbuildinfo'), 'utf8')).toThrow()
  })

  it('stages compiled files, rewrites specifiers, and drops tsbuildinfo', () => {
    const repoRoot = fixtureRepo()
    const stageDir = join(repoRoot, 'out')
    stageNpmPackage({ repoRoot, stageDir, compile: false })

    const reactIndex = readFileSync(join(stageDir, 'dist/react/index.js'), 'utf8')
    const reactTypes = readFileSync(join(stageDir, 'dist/react/index.d.ts'), 'utf8')
    const nested = readFileSync(join(stageDir, 'dist/react/nested/deep.js'), 'utf8')
    const auditJs = readFileSync(join(stageDir, 'dist/audit/analyze.js'), 'utf8')
    const auditTypes = readFileSync(join(stageDir, 'dist/audit/analyze.d.ts'), 'utf8')
    const manifest = JSON.parse(readFileSync(join(stageDir, 'package.json'), 'utf8')) as {
      name: string
      version: string
      license: string
      repository: { type: string; url: string }
      homepage: string
      bugs: { url: string }
      bin: { 'foggle-report': string }
      exports: Record<string, unknown>
    }

    expect(reactIndex.startsWith('"use client"')).toBe(true)
    expect(reactIndex).toContain("from '../web/index.js'")
    expect(reactTypes).toContain("from '../web/index.js'")
    expect(nested).toContain('from "../../core/index.js"')
    expect(auditJs).toContain("from '../web/index.js'")
    expect(auditTypes).toContain("from '../core/index.js'")
    expect(leftoverFoggleFiles(stageDir)).toEqual([])
    expect(readFileSync(join(stageDir, 'README.md'), 'utf8')).toBe('# foggle\n')
    expect(readFileSync(join(stageDir, 'LICENSE'), 'utf8')).toBe('MIT\n')
    expect(manifest.name).toBe('foggle')
    expect(manifest.version).toBe('0.1.1')
    expect(manifest.license).toBe('SEE LICENSE IN LICENSE')
    expect(manifest.repository.url).toBe('git+https://github.com/turinglamarr/foggle.git')
    expect(manifest.homepage).toBe('https://foggle.turinglamarr.xyz/')
    expect(manifest.bugs.url).toBe('https://github.com/turinglamarr/foggle/issues')
    expect(manifest.bin['foggle-report']).toBe('./dist/audit/cli.js')
    expect(manifest.exports['./audit']).toEqual({
      types: './dist/audit/index.d.ts',
      import: './dist/audit/index.js',
    })

    const staged = [
      'dist/core/.tsbuildinfo',
      'dist/react/.tsbuildinfo',
      'dist/audit/.tsbuildinfo',
    ]
    staged.forEach((rel) => {
      expect(() => readFileSync(join(stageDir, rel), 'utf8')).toThrow()
    })
  })

  it('hard-fails when a staged file still contains an @foggle/ specifier', () => {
    const repoRoot = fixtureRepo({
      'packages/audit/dist/analyze.js': "import { analyze } from '@foggle/audit'\nexport { analyze }\n",
    })
    expect(() =>
      stageNpmPackage({ repoRoot, stageDir: join(repoRoot, 'out'), compile: false }),
    ).toThrow(/leftover @foggle\/ specifiers/)
  })

  it('removes stale files in packages/*/dist before staging a compiled rebuild', () => {
    const repoRoot = fixtureRepo({
      'packages/core/dist/stale-leak.js': 'export const stale = true\n',
      'packages/react/dist/stale-leak.js': 'export const stale = true\n',
      'packages/audit/dist/stale-leak.js': 'export const stale = true\n',
      'packages/core/tsconfig.tsbuildinfo': '{"stale":true}\n',
    })
    cleanCompiledOutputs(repoRoot)
    expect(existsSync(join(repoRoot, 'packages/core/dist/stale-leak.js'))).toBe(false)
    expect(existsSync(join(repoRoot, 'packages/react/dist/stale-leak.js'))).toBe(false)
    expect(existsSync(join(repoRoot, 'packages/audit/dist/stale-leak.js'))).toBe(false)
    expect(existsSync(join(repoRoot, 'packages/core/dist'))).toBe(false)
    expect(existsSync(join(repoRoot, 'packages/core/tsconfig.tsbuildinfo'))).toBe(false)
  })

  it('excludes a symlink inside a slice dist when staging without compile', () => {
    const repoRoot = fixtureRepo()
    const secret = join(repoRoot, 'secret.js')
    writeFileSync(secret, 'export const leaked = true\n')
    symlinkSync(secret, join(repoRoot, 'packages/core/dist/stale-link.js'))
    const stageDir = join(repoRoot, 'out')
    stageNpmPackage({ repoRoot, stageDir, compile: false })
    expect(existsSync(join(stageDir, 'dist/core/stale-link.js'))).toBe(false)
    expect(existsSync(join(stageDir, 'dist/core/index.js'))).toBe(true)
  })

  it('refuses a symlinked slice dist directory', () => {
    const repoRoot = fixtureRepo()
    const realDist = join(repoRoot, 'packages/core/dist')
    const linked = join(repoRoot, 'linked-core-dist')
    mkdirSync(linked, { recursive: true })
    writeFileSync(join(linked, 'index.js'), 'export const core = true\n')
    rmSync(realDist, { recursive: true, force: true })
    symlinkSync(linked, realDist)
    expect(() =>
      stageNpmPackage({ repoRoot, stageDir: join(repoRoot, 'out'), compile: false }),
    ).toThrow(/symlink/)
  })

  it('hard-fails when the React entry is missing the use client directive', () => {
    const repoRoot = fixtureRepo({
      'packages/react/dist/index.js': "export { FoggleSlot } from './slot.js'\n",
    })
    expect(() =>
      stageNpmPackage({ repoRoot, stageDir: join(repoRoot, 'out'), compile: false }),
    ).toThrow(/missing "use client" directive/)
  })
})
