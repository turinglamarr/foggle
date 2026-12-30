import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publishRoot = join(repoRoot, 'publish')
const sha256Prefix = (filePath: string): string =>
  createHash('sha256').update(readFileSync(filePath)).digest('hex').slice(0, 10)
const hashedUrl = (assetPath: string, filePath: string): string => `${assetPath}?v=${sha256Prefix(filePath)}`

if (!existsSync(join(publishRoot, 'index.html'))) {
  execSync('node scripts/build-pages.mjs', { cwd: repoRoot, stdio: 'inherit' })
}

describe('published marketing HTML cache busting', () => {
  it('appends the real SHA-256 prefix to homepage and subpage CSS/JS', () => {
    const homepageHtml = readFileSync(join(publishRoot, 'index.html'), 'utf8')
    const docsHtml = readFileSync(join(publishRoot, 'docs/index.html'), 'utf8')
    expect(homepageHtml).toContain(`href="${hashedUrl('./styles.css', join(publishRoot, 'styles.css'))}"`)
    expect(homepageHtml).toContain(`src="${hashedUrl('./cards.js', join(publishRoot, 'cards.js'))}"`)
    expect(homepageHtml).toContain(`src="${hashedUrl('./chat-showcase.js', join(publishRoot, 'chat-showcase.js'))}"`)
    expect(homepageHtml).toContain(`src="${hashedUrl('./connect-host-picker.js', join(publishRoot, 'connect-host-picker.js'))}"`)
    expect(docsHtml).toContain(`href="${hashedUrl('./docs.css', join(publishRoot, 'docs/docs.css'))}"`)
    expect(docsHtml).toContain(`src="${hashedUrl('./docs.js', join(publishRoot, 'docs/docs.js'))}"`)
  })

  it('leaves source site/index.html unhashed', () => {
    const sourceHtml = readFileSync(join(repoRoot, 'site/index.html'), 'utf8')
    expect(sourceHtml).toContain('<link rel="stylesheet" href="./styles.css">')
    expect(sourceHtml).toContain('<script src="./cards.js" defer></script>')
    expect(sourceHtml).not.toContain('styles.css?v=')
    expect(sourceHtml).not.toContain('cards.js?v=')
  })

  it('leaves Studio assets and external homepage URLs untouched', () => {
    const studioHtml = readFileSync(join(publishRoot, 'studio/index.html'), 'utf8')
    const homepageHtml = readFileSync(join(publishRoot, 'index.html'), 'utf8')
    expect(studioHtml).toContain('href="./bundle.css"')
    expect(studioHtml).toContain('src="./bundle.js"')
    expect(studioHtml).not.toContain('?v=')
    expect(homepageHtml).toContain('https://foggle.turinglamarr.xyz/brand/foggle-og-proposal-1200x630.png?v=2')
    expect(homepageHtml).toContain('href="https://turinglamarr.xyz"')
  })
})
