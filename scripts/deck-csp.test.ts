import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { describe, expect, it } from 'vitest'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const deckDir = join(repoRoot, 'site/deck')
const deckHtmlPath = join(deckDir, 'index.html')

const STRICT_SELF_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "connect-src 'self' https://ingest.example.test https://api.example.test https://cognito.example.test",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
}

const LOCAL_ASSETS = ['./deck.css', './deck.js', './favicon.svg'] as const

function deckHtml(): string {
  return readFileSync(deckHtmlPath, 'utf8')
}

function inlineScriptTags(html: string): readonly string[] {
  return [...html.matchAll(/<script\b([^>]*)>/gi)]
    .map((match) => match[0])
    .filter((tag) => !/\bsrc\s*=/.test(tag))
}

function referencedLocalAssets(html: string): readonly string[] {
  return LOCAL_ASSETS.filter((asset) => html.includes(`"${asset}"`) || html.includes(`'${asset}'`))
}

function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

function resolveDeckFile(urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/')
  if (decoded.includes('\0')) return null
  if (decoded.split(/[\\/]/).includes('..')) return null
  const relative = decoded === '/' || decoded === '/deck' || decoded === '/deck/'
    ? 'index.html'
    : decoded.replace(/^\/deck\//, '').replace(/^\//, '')
  const filePath = resolve(join(deckDir, relative))
  if (filePath !== deckDir && !filePath.startsWith(deckDir + sep)) return null
  if (!existsSync(filePath)) return null
  return filePath
}

function sendDeckResponse(request: IncomingMessage, response: ServerResponse): void {
  const filePath = resolveDeckFile(request.url ?? '/')
  if (filePath === null) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('not found')
    return
  }
  const body = readFileSync(filePath)
  response.writeHead(200, {
    'content-type': contentTypeFor(filePath),
    'content-length': body.byteLength,
    'content-security-policy': STRICT_SELF_CSP,
    'cache-control': 'no-cache',
  })
  response.end(body)
}

async function captureDeckScreenshot(page: Page, screenshotPath: string | undefined): Promise<void> {
  if (screenshotPath === undefined || screenshotPath === '') return
  mkdirSync(dirname(screenshotPath), { recursive: true })
  await page.screenshot({ path: screenshotPath, fullPage: false })
}

async function withDeckServer<T>(run: (origin: string) => Promise<T>): Promise<T> {
  const server = createServer(sendDeckResponse)
  await new Promise<void>((resolveListen) => {
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') {
    server.close()
    throw new Error('deck CSP server did not bind a TCP port')
  }
  const origin = `http://127.0.0.1:${address.port}`
  try {
    return await run(origin)
  } finally {
    await new Promise<void>((resolveClose, rejectClose) => {
      server.close((error) => {
        if (error) rejectClose(error)
        else resolveClose()
      })
    })
  }
}

describe('site/deck strict self CSP', () => {
  it('keeps deck HTML free of inline script, style, and data URIs', () => {
    const html = deckHtml()
    expect(inlineScriptTags(html)).toEqual([])
    expect(html).not.toMatch(/<style\b/i)
    expect(html).not.toMatch(/\sstyle\s*=/i)
    expect(html).not.toMatch(/data:/i)
    expect(referencedLocalAssets(html)).toEqual([...LOCAL_ASSETS])
    LOCAL_ASSETS.forEach((asset) => {
      expect(existsSync(join(deckDir, asset.slice(2)))).toBe(true)
    })
  })

  it('renders the deck under the enforced CloudFront CSP', async () => {
    await withDeckServer(async (origin) => {
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
        await page.addInitScript(() => {
          const pageWindow = window as Window & { __cspViolations?: readonly string[] }
          pageWindow.__cspViolations = []
          document.addEventListener('securitypolicyviolation', (event) => {
            const current = pageWindow.__cspViolations ?? []
            pageWindow.__cspViolations = [...current, `${event.violatedDirective} ${event.blockedURI}`]
          })
        })
        const response = await page.goto(`${origin}/deck/`, { waitUntil: 'networkidle' })
        expect(response?.ok()).toBe(true)
        expect(response?.headers()['content-security-policy']).toBe(STRICT_SELF_CSP)
        await page.waitForSelector('.slide.active')
        const rendered = await page.evaluate(() => {
          const active = document.querySelector('.slide.active')
          const bodyBg = getComputedStyle(document.body).backgroundColor
          const title = document.querySelector('h1')?.textContent ?? ''
          const count = document.querySelector('.count')?.textContent ?? ''
          const stylesheet = [...document.styleSheets].some((sheet) => sheet.href?.includes('deck.css'))
          const script = [...document.scripts].some((tag) => tag.src.includes('deck.js'))
          const favicon = document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? ''
          const inlineStyles = document.querySelectorAll('[style]').length
          const violations = (window as Window & { __cspViolations?: string[] }).__cspViolations ?? []
          return {
            hasActiveSlide: active !== null,
            bodyBg,
            title,
            count,
            stylesheet,
            script,
            favicon,
            inlineStyles,
            violations,
          }
        })
        expect(rendered.hasActiveSlide).toBe(true)
        expect(rendered.bodyBg).toBe('rgb(10, 10, 10)')
        expect(rendered.title).toBe('foggle')
        expect(rendered.count).toBe('1 / 7')
        expect(rendered.stylesheet).toBe(true)
        expect(rendered.script).toBe(true)
        expect(rendered.favicon).toBe('./favicon.svg')
        expect(rendered.inlineStyles).toBe(0)
        expect(rendered.violations).toEqual([])
        await captureDeckScreenshot(page, process.env.DECK_CSP_SCREENSHOT_PATH)
      } finally {
        await browser.close()
      }
    })
  }, 30_000)
})
