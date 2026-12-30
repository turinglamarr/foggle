import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  MARKETING_ASSET_HASH_LENGTH,
  applyMarketingAssetCacheBusting,
  shortContentHash,
  shortContentHashForFile,
} from './marketing-asset-cache-bust.mjs'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publishRoot = join(repoRoot, 'publish')

const sha256Prefix = (filePath: string): string =>
  createHash('sha256').update(readFileSync(filePath)).digest('hex').slice(0, MARKETING_ASSET_HASH_LENGTH)

const hashedAssetUrl = (html: string, attribute: 'href' | 'src', assetPath: string): string => {
  const escapedAssetPath = assetPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(attribute + '="' + escapedAssetPath + '\\?v=([0-9a-f]+)"')
  return html.match(pattern)?.[1] ?? ''
}

const ensurePublishBundle = (): void => {
  if (existsSync(join(publishRoot, 'index.html'))) return
  execSync('node scripts/build-pages.mjs', { cwd: repoRoot, stdio: 'inherit' })
}

const writeFixtureFile = (root: string, relativePath: string, contents: string): void => {
  const filePath = join(root, relativePath)
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, contents)
}

const populatePublishFixture = (fixtureRoot: string): void => {
  writeFixtureFile(
    fixtureRoot,
    'index.html',
    [
      '<!doctype html>',
      '<link rel="stylesheet" href="./styles.css">',
      '<link rel="stylesheet" href="https://cdn.example.test/external.css">',
      '<script src="./chat-showcase.js"></script>',
      '<script src="./connect-host-picker.js"></script>',
      '<script src="./cards.js" defer></script>',
      '<script src="https://cdn.example.test/external.js"></script>',
      '<a href="./studio/">Studio</a>',
    ].join('\n'),
  )
  writeFixtureFile(fixtureRoot, 'styles.css', 'body { color: black; }\n')
  writeFixtureFile(fixtureRoot, 'chat-showcase.js', 'console.log("showcase")\n')
  writeFixtureFile(fixtureRoot, 'connect-host-picker.js', 'console.log("picker")\n')
  writeFixtureFile(fixtureRoot, 'cards.js', 'console.log("cards")\n')
  writeFixtureFile(
    fixtureRoot,
    'docs/index.html',
    '<link rel="stylesheet" href="./docs.css">\n<script src="./docs.js" defer></script>\n',
  )
  writeFixtureFile(fixtureRoot, 'docs/docs.css', 'body { color: navy; }\n')
  writeFixtureFile(fixtureRoot, 'docs/docs.js', 'console.log("docs")\n')
  writeFixtureFile(
    fixtureRoot,
    'studio/index.html',
    [
      '<link rel="stylesheet" href="./bundle.css" />',
      '<link rel="stylesheet" href="./assets/index-deadbeef.css" />',
      '<script type="module" src="./bundle.js"></script>',
      '<script type="module" src="./assets/index-deadbeef.js"></script>',
    ].join('\n'),
  )
  writeFixtureFile(fixtureRoot, 'studio/bundle.css', 'body { color: white; }\n')
  writeFixtureFile(fixtureRoot, 'studio/bundle.js', 'console.log("studio")\n')
  writeFixtureFile(fixtureRoot, 'studio/assets/index-deadbeef.css', 'body { color: gray; }\n')
  writeFixtureFile(fixtureRoot, 'studio/assets/index-deadbeef.js', 'console.log("vite")\n')
}

const withPublishFixture = (run: (fixtureRoot: string) => void): void => {
  const fixtureRoot = mkdtempSync(join(tmpdir(), 'foggle-cache-bust-'))
  try {
    populatePublishFixture(fixtureRoot)
    run(fixtureRoot)
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true })
  }
}

describe('marketing asset content hashes', () => {
  it('uses a deterministic SHA-256 prefix of the file bytes', () => {
    withPublishFixture((fixtureRoot) => {
      const stylesPath = join(fixtureRoot, 'styles.css')
      expect(shortContentHashForFile(stylesPath)).toBe(sha256Prefix(stylesPath))
      expect(shortContentHash(readFileSync(stylesPath))).toHaveLength(MARKETING_ASSET_HASH_LENGTH)
      expect(shortContentHashForFile(stylesPath)).toBe(shortContentHashForFile(stylesPath))
    })
  })

  it('appends ?v=<hash> to local marketing CSS and JS in emitted HTML', () => {
    withPublishFixture((fixtureRoot) => {
      applyMarketingAssetCacheBusting(fixtureRoot)
      const html = readFileSync(join(fixtureRoot, 'index.html'), 'utf8')
      expect(hashedAssetUrl(html, 'href', './styles.css')).toBe(sha256Prefix(join(fixtureRoot, 'styles.css')))
      expect(hashedAssetUrl(html, 'src', './cards.js')).toBe(sha256Prefix(join(fixtureRoot, 'cards.js')))
      expect(hashedAssetUrl(html, 'src', './chat-showcase.js')).toBe(sha256Prefix(join(fixtureRoot, 'chat-showcase.js')))
      expect(hashedAssetUrl(html, 'src', './connect-host-picker.js')).toBe(
        sha256Prefix(join(fixtureRoot, 'connect-host-picker.js')),
      )
      expect(existsSync(join(fixtureRoot, 'styles.css'))).toBe(true)
      expect(existsSync(join(fixtureRoot, 'cards.js'))).toBe(true)
    })
  })

  it('changes the published hash when an asset\'s bytes change', () => {
    withPublishFixture((fixtureRoot) => {
      applyMarketingAssetCacheBusting(fixtureRoot)
      const firstHash = hashedAssetUrl(readFileSync(join(fixtureRoot, 'index.html'), 'utf8'), 'href', './styles.css')
      writeFileSync(join(fixtureRoot, 'styles.css'), 'body { color: tomato; }\n')
      applyMarketingAssetCacheBusting(fixtureRoot)
      const secondHtml = readFileSync(join(fixtureRoot, 'index.html'), 'utf8')
      const secondHash = hashedAssetUrl(secondHtml, 'href', './styles.css')
      expect(firstHash).toMatch(/^[0-9a-f]+$/)
      expect(secondHash).toBe(sha256Prefix(join(fixtureRoot, 'styles.css')))
      expect(secondHash).not.toBe(firstHash)
      expect(secondHtml).not.toContain('?v=' + firstHash)
    })
  })

  it('leaves external URLs and Studio bundle assets untouched', () => {
    withPublishFixture((fixtureRoot) => {
      const studioHtmlBefore = readFileSync(join(fixtureRoot, 'studio/index.html'), 'utf8')
      applyMarketingAssetCacheBusting(fixtureRoot)
      const html = readFileSync(join(fixtureRoot, 'index.html'), 'utf8')
      const studioHtml = readFileSync(join(fixtureRoot, 'studio/index.html'), 'utf8')
      const docsHtml = readFileSync(join(fixtureRoot, 'docs/index.html'), 'utf8')
      expect(html).toContain('href="https://cdn.example.test/external.css"')
      expect(html).toContain('src="https://cdn.example.test/external.js"')
      expect(html).not.toContain('https://cdn.example.test/external.css?v=')
      expect(html).not.toContain('https://cdn.example.test/external.js?v=')
      expect(studioHtml).toBe(studioHtmlBefore)
      expect(studioHtml).toContain('href="./assets/index-deadbeef.css"')
      expect(studioHtml).toContain('src="./assets/index-deadbeef.js"')
      expect(studioHtml).not.toContain('?v=')
      expect(hashedAssetUrl(docsHtml, 'href', './docs.css')).toBe(sha256Prefix(join(fixtureRoot, 'docs/docs.css')))
      expect(hashedAssetUrl(docsHtml, 'src', './docs.js')).toBe(sha256Prefix(join(fixtureRoot, 'docs/docs.js')))
    })
  })
})

describe('published marketing HTML cache busting', () => {
  it('appends the real SHA-256 prefix of each emitted homepage asset', () => {
    ensurePublishBundle()
    const html = readFileSync(join(publishRoot, 'index.html'), 'utf8')
    const sourceHtml = readFileSync(join(repoRoot, 'site/index.html'), 'utf8')
    expect(sourceHtml).toContain('<link rel="stylesheet" href="./styles.css">')
    expect(sourceHtml).toContain('<script src="./cards.js" defer></script>')
    expect(sourceHtml).not.toContain('styles.css?v=')
    expect(hashedAssetUrl(html, 'href', './styles.css')).toBe(sha256Prefix(join(publishRoot, 'styles.css')))
    expect(hashedAssetUrl(html, 'src', './cards.js')).toBe(sha256Prefix(join(publishRoot, 'cards.js')))
    expect(hashedAssetUrl(html, 'src', './chat-showcase.js')).toBe(sha256Prefix(join(publishRoot, 'chat-showcase.js')))
    expect(hashedAssetUrl(html, 'src', './connect-host-picker.js')).toBe(
      sha256Prefix(join(publishRoot, 'connect-host-picker.js')),
    )
    expect(existsSync(join(publishRoot, 'styles.css'))).toBe(true)
    expect(existsSync(join(publishRoot, 'cards.js'))).toBe(true)
    expect(existsSync(join(publishRoot, 'chat-showcase.js'))).toBe(true)
    expect(existsSync(join(publishRoot, 'connect-host-picker.js'))).toBe(true)
  })

  it('hashes CSS and JS on the other published marketing pages', () => {
    ensurePublishBundle()
    const docsHtml = readFileSync(join(publishRoot, 'docs/index.html'), 'utf8')
    const deckHtml = readFileSync(join(publishRoot, 'deck/index.html'), 'utf8')
    const engineersHtml = readFileSync(join(publishRoot, 'engineers/index.html'), 'utf8')
    const lightHtml = readFileSync(join(publishRoot, 'light/index.html'), 'utf8')
    expect(hashedAssetUrl(docsHtml, 'href', './docs.css')).toBe(sha256Prefix(join(publishRoot, 'docs/docs.css')))
    expect(hashedAssetUrl(docsHtml, 'src', './docs.js')).toBe(sha256Prefix(join(publishRoot, 'docs/docs.js')))
    expect(hashedAssetUrl(deckHtml, 'href', './deck.css')).toBe(sha256Prefix(join(publishRoot, 'deck/deck.css')))
    expect(hashedAssetUrl(deckHtml, 'src', './deck.js')).toBe(sha256Prefix(join(publishRoot, 'deck/deck.js')))
    expect(hashedAssetUrl(engineersHtml, 'href', '../styles.css')).toBe(sha256Prefix(join(publishRoot, 'styles.css')))
    expect(engineersHtml).toContain('src="../main.js"')
    expect(hashedAssetUrl(lightHtml, 'href', './styles.css')).toBe(sha256Prefix(join(publishRoot, 'light/styles.css')))
    expect(hashedAssetUrl(lightHtml, 'src', './main.js')).toBe(sha256Prefix(join(publishRoot, 'light/main.js')))
  })

  it('leaves published Studio HTML and external homepage URLs unchanged', () => {
    ensurePublishBundle()
    const studioHtml = readFileSync(join(publishRoot, 'studio/index.html'), 'utf8')
    const dashboardHtml = readFileSync(join(repoRoot, 'dashboard/index.html'), 'utf8')
    const homepageHtml = readFileSync(join(publishRoot, 'index.html'), 'utf8')
    expect(studioHtml).toBe(dashboardHtml)
    expect(studioHtml).toContain('href="./bundle.css"')
    expect(studioHtml).toContain('src="./bundle.js"')
    expect(studioHtml).not.toContain('bundle.css?v=')
    expect(studioHtml).not.toContain('bundle.js?v=')
    expect(homepageHtml).toContain('https://foggle.turinglamarr.xyz/brand/foggle-og-proposal-1200x630.png?v=2')
    expect(homepageHtml).toContain('href="https://turinglamarr.xyz"')
  })

  it('is wired into the site build', () => {
    const buildScript = readFileSync(join(repoRoot, 'scripts/build-pages.mjs'), 'utf8')
    expect(buildScript).toContain("from './marketing-asset-cache-bust.mjs'")
    expect(buildScript).toContain('applyMarketingAssetCacheBusting(out)')
  })
})
