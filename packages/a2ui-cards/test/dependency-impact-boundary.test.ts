import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'

const packageRoot = join(process.cwd(), 'packages/a2ui-cards')
const read = (path: string) => readFileSync(join(packageRoot, path), 'utf8')

async function importedModules(entryPoint: string): Promise<readonly string[]> {
  const result = await build({ absWorkingDir: packageRoot, entryPoints: [entryPoint], bundle: true, write: false, format: 'esm', metafile: true, logLevel: 'silent' })
  return Object.keys(result.metafile.inputs)
}

describe('dependency-impact subpath', () => {
  it('is exported separately and stays out of the root import graph', async () => {
    const manifest = JSON.parse(read('package.json')) as { exports: Record<string, { import: string }> }
    expect(manifest.exports['./dependency-impact']?.import).toBe('./dist/entries/dependencyImpact.js')
    const [root, subpath] = await Promise.all([importedModules('src/index.ts'), importedModules('src/entries/dependencyImpact.ts')])
    expect(root.filter((path) => path.includes('dependencyImpact'))).toEqual([])
    expect(subpath).toContain('src/elements/dependencyImpactCard.ts')
    expect(subpath.filter((path) => path.includes('security/compiled'))).toEqual([])
  })

  it('uses no unsafe DOM sinks, inline styles, or remote assets', () => {
    const sources = ['entries/dependencyImpact', 'elements/dependencyImpactCard', 'elements/dependencyImpactMarks', 'elements/dependencyImpactModel', 'styles/dependencyImpactStyles']
      .map((name) => read(`src/${name}.ts`)).join('\n')
    expect(sources).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|unsafeHTML|unsafeSVG|unsafeCSS|styleMap|style=|<img|url\(|https?:/)
  })
})
