import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publishRoot = join(repoRoot, 'publish')
const siteOrigin = 'https://foggle.turinglamarr.xyz'

if (!existsSync(join(publishRoot, 'index.html'))) {
  execSync('node scripts/build-pages.mjs', { cwd: repoRoot, stdio: 'inherit' })
}

const decodeEntities = (text: string): string =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')

const visibleText = (source: string): string =>
  decodeEntities(
    source
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim()

const publishedIndexHtmlFiles = (): readonly string[] =>
  readdirSync(publishRoot, { recursive: true })
    .map(String)
    .filter((relativePath) => relativePath === 'index.html' || relativePath.endsWith('/index.html'))

const canonicalUrlForPublishedIndex = (relativePath: string): string => {
  if (relativePath === 'index.html') return siteOrigin + '/'
  return siteOrigin + '/' + relativePath.replace(/\/index\.html$/, '') + '/'
}

const publishedPublicPageUrls = (): readonly string[] =>
  publishedIndexHtmlFiles().map(canonicalUrlForPublishedIndex)

const sitemapLocs = (sitemapXml: string): readonly string[] =>
  [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] ?? '')

const tagAttribute = (html: string, tagPattern: RegExp): string | undefined => html.match(tagPattern)?.[1]

const pageFaqEntries = (html: string): readonly { readonly question: string; readonly answer: string }[] => {
  const faqSection = /<section\b[^>]*\sid=["']faq["'][\s\S]*?<\/section>/i.exec(html)?.[0] ?? ''
  if (faqSection === '') return []
  return [...faqSection.matchAll(/<details\b[\s\S]*?<\/details>/gi)].map((detailMatch) => {
    const detailHtml = detailMatch[0] ?? ''
    const questionHtml = /<summary\b[^>]*>([\s\S]*?)<\/summary>/i.exec(detailHtml)?.[1] ?? ''
    const answerHtml =
      /<div class="faq-body">([\s\S]*?)<\/div>/i.exec(detailHtml)?.[1] ??
      /<\/summary>([\s\S]*)$/i.exec(detailHtml)?.[1] ??
      ''
    return { question: visibleText(questionHtml), answer: visibleText(answerHtml) }
  })
}

const executableInlineScriptPattern = /<script\b(?![^>]*\ssrc=)(?![^>]*\stype=["']application\/ld\+json["'])[^>]*>/i

const jsonLdGraphNodes = (html: string): readonly Record<string, unknown>[] => {
  const jsonText = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/i.exec(html)?.[1] ?? ''
  const parsed: unknown = JSON.parse(jsonText)
  if (parsed === null || typeof parsed !== 'object') return []
  const graph = (parsed as { '@graph'?: unknown })['@graph']
  if (!Array.isArray(graph)) return [parsed as Record<string, unknown>]
  return graph.filter((node): node is Record<string, unknown> => node !== null && typeof node === 'object')
}

const faqPageEntries = (html: string): readonly { readonly question: string; readonly answer: string }[] => {
  const faqPage = jsonLdGraphNodes(html).find((node) => node['@type'] === 'FAQPage')
  const mainEntity = faqPage?.mainEntity
  if (!Array.isArray(mainEntity)) return []
  return mainEntity
    .filter((entry): entry is Record<string, unknown> => entry !== null && typeof entry === 'object')
    .map((entry) => {
      const acceptedAnswer = entry.acceptedAnswer
      const answerText =
        acceptedAnswer !== null && typeof acceptedAnswer === 'object'
          ? String((acceptedAnswer as { text?: unknown }).text ?? '')
          : ''
      return { question: String(entry.name ?? ''), answer: answerText }
    })
}

describe('published SEO and AEO files', () => {
  it('publishes robots.txt with the required crawl and sitemap lines', () => {
    const robots = readFileSync(join(publishRoot, 'robots.txt'), 'utf8')
    expect(robots).toBe(
      [
        'User-agent: *',
        'Allow: /',
        'Sitemap: https://foggle.turinglamarr.xyz/sitemap.xml',
        'Host: https://foggle.turinglamarr.xyz',
        '',
      ].join('\n'),
    )
  })

  it('publishes a sitemap of every real public HTML page with trailing-slash canonical URLs', () => {
    const sitemapXml = readFileSync(join(publishRoot, 'sitemap.xml'), 'utf8')
    expect(sitemapXml).toContain('xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"')
    expect(sitemapXml).toContain('<urlset')
    const publishedUrls = publishedPublicPageUrls()
    expect(publishedUrls.length).toBeGreaterThan(0)
    expect(new Set(sitemapLocs(sitemapXml))).toEqual(new Set(publishedUrls))
    expect(sitemapLocs(sitemapXml).every((url) => url.startsWith(siteOrigin + '/') && url.endsWith('/'))).toBe(true)
  })

  it('publishes a factual llms.txt with the real install command and public links', () => {
    const llms = readFileSync(join(publishRoot, 'llms.txt'), 'utf8')
    const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')
    expect(readme).toContain('npm install foggle')
    expect(llms).toContain('npm install foggle')
    expect(llms).toContain('https://www.npmjs.com/package/foggle')
    expect(llms).toContain('https://github.com/turinglamarr/foggle')
    expect(llms).toContain('https://turinglamarr.xyz/')
    expect(llms).toContain('Turing Lamarr')
    expect(llms).not.toMatch(/\blab\b/i)
    publishedPublicPageUrls().forEach((url) => {
      expect(llms).toContain(url)
    })
  })
})

describe('published per-page SEO tags', () => {
  it('puts canonical, sitemap, twitter, and og:url tags on every public HTML page', () => {
    const pages = publishedIndexHtmlFiles().map((relativePath) => ({
      relativePath,
      html: readFileSync(join(publishRoot, relativePath), 'utf8'),
      canonicalUrl: canonicalUrlForPublishedIndex(relativePath),
    }))
    expect(pages.length).toBeGreaterThan(0)
    pages.forEach(({ html, canonicalUrl }) => {
      expect(tagAttribute(html, /<link rel="canonical" href="([^"]+)"\s*\/?>/)).toBe(canonicalUrl)
      expect(html).toMatch(/<link rel="sitemap" type="application\/xml" href="\/sitemap.xml"\s*\/?>/)
      expect(tagAttribute(html, /<meta name="twitter:title" content="([^"]+)"\s*\/?>/)).toBeTruthy()
      expect(tagAttribute(html, /<meta name="twitter:description" content="([^"]+)"\s*\/?>/)).toBeTruthy()
      expect(tagAttribute(html, /<meta property="og:url" content="([^"]+)"\s*\/?>/)).toBe(canonicalUrl)
    })
  })
})

describe('homepage JSON-LD', () => {
  it('publishes Organization and SoftwareApplication and no empty FAQPage', () => {
    const homepageHtml = readFileSync(join(publishRoot, 'index.html'), 'utf8')
    const graph = jsonLdGraphNodes(homepageHtml)
    const organization = graph.find((node) => node['@type'] === 'Organization')
    const software = graph.find((node) => node['@type'] === 'SoftwareApplication')
    const faqPage = graph.find((node) => node['@type'] === 'FAQPage')
    expect(organization).toMatchObject({
      '@type': 'Organization',
      name: 'Turing Lamarr',
      url: 'https://turinglamarr.xyz/',
    })
    expect(software?.['@type']).toBe('SoftwareApplication')
    expect(software?.name).toBe('Foggle')
    expect(software?.url).toBe('https://foggle.turinglamarr.xyz/')
    expect(faqPage).toBeUndefined()
    expect(homepageHtml).not.toContain('"mainEntity": []')
    expect(homepageHtml).toContain('<script type="application/ld+json">')
    expect(homepageHtml).not.toMatch(executableInlineScriptPattern)
  })
})

describe('engineers JSON-LD', () => {
  it('publishes a non-empty FAQPage matching the engineers FAQ and no executable inline scripts', () => {
    const engineersHtml = readFileSync(join(publishRoot, 'engineers/index.html'), 'utf8')
    const faqPage = jsonLdGraphNodes(engineersHtml).find((node) => node['@type'] === 'FAQPage')
    const faqEntries = pageFaqEntries(engineersHtml)
    expect(faqPage?.['@type']).toBe('FAQPage')
    expect(faqEntries.length).toBeGreaterThan(0)
    expect(faqPageEntries(engineersHtml).length).toBeGreaterThan(0)
    expect(faqPageEntries(engineersHtml)).toEqual(faqEntries)
    expect(engineersHtml).toContain('<script type="application/ld+json">')
    expect(engineersHtml).not.toMatch(executableInlineScriptPattern)
  })
})
