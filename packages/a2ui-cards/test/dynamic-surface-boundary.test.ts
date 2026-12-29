import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const packageRoot = join(process.cwd(), 'packages/a2ui-cards')
const read = (path: string) => readFileSync(join(packageRoot, path), 'utf8')

async function importedModules(entryPoint: string): Promise<readonly string[]> {
  const result = await build({ absWorkingDir: packageRoot, entryPoints: [entryPoint], bundle: true, write: false, format: 'esm', metafile: true, logLevel: 'silent' })
  return Object.keys(result.metafile.inputs)
}

describe('dynamic-surface subpath', () => {
  it('stays out of the root import graph and pulls in no shared cards', async () => {
    const manifest = JSON.parse(read('package.json')) as { exports: Record<string, { import: string }> }
    expect(manifest.exports['./dynamic-surface']?.import).toBe('./dist/entries/dynamicSurface.js')
    const [root, subpath, validator] = await Promise.all(
      ['src/index.ts', 'src/entries/dynamicSurface.ts', 'src/security/dynamicSurfaceValidator.ts'].map(importedModules),
    )
    expect(root!.filter((path) => /dynamic-?surface/i.test(path))).toEqual([])
    expect(subpath).toContain('src/security/dynamicSurfaceValidator.ts')
    expect(subpath!.filter((path) => /elements\/register|elements\/.*Card|security\/markdown|markdownView/.test(path))).toEqual([])
    expect(validator).toEqual(['src/security/dynamicSurfaceValidator.ts'])
  })

  it('uses no unsafe DOM sinks, inline styles, legacy copy, or actions', () => {
    const sources = ['src/entries/dynamicSurface.ts', ...readdirSync(join(packageRoot, 'src/dynamicSurface')).map((file) => `src/dynamicSurface/${file}`)]
      .map(read).join('\n')
    expect(sources).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|unsafeHTML|unsafeSVG|unsafeCSS|styleMap|\bstyle=|execCommand|eval\(|new Function|dispatchEvent|<img|url\(|https?:/)
  })
})
