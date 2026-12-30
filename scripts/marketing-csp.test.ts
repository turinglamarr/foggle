import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { describe, expect, it } from 'vitest'

// Runtime check for the marketing homepage: under the strict self CSP that
// CloudFront sends for the live site, the page must load with zero CSP
// violations and zero requests to any other origin.

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publishDirectory = join(repoRoot, 'publish')
const siteDirectory = join(repoRoot, 'site')
const serveRoot = existsSync(join(publishDirectory, 'index.html')) ? publishDirectory : siteDirectory

// Same policy as the live CloudFront response header.
const LIVE_SITE_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

function resolveSiteFile(urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/')
  if (decoded.includes('\0')) return null
  if (decoded.split(/[\\/]/).includes('..')) return null
  const relative = decoded === '/' ? 'index.html' : decoded.replace(/^\//, '')
  const filePath = resolve(join(serveRoot, relative))
  if (!filePath.startsWith(serveRoot + sep)) return null
  if (!existsSync(filePath)) return null
  return filePath
}

function sendSiteResponse(request: IncomingMessage, response: ServerResponse): void {
  const filePath = resolveSiteFile(request.url ?? '/')
  if (filePath === null) {
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
    response.end('not found')
    return
  }
  const body = readFileSync(filePath)
  response.writeHead(200, {
    'content-type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'content-length': body.byteLength,
    'content-security-policy': LIVE_SITE_CSP,
    'cache-control': 'no-cache',
  })
  response.end(body)
}

async function withSiteServer<T>(run: (origin: string) => Promise<T>): Promise<T> {
  const server = createServer(sendSiteResponse)
  await new Promise<void>((resolveListen) => {
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') {
    server.close()
    throw new Error('marketing site server did not bind a TCP port')
  }
  const origin = 'http://127.0.0.1:' + address.port
  try {
    return await run(origin)
  } finally {
    await new Promise<void>((resolveClose, rejectClose) => {
      server.close((error) => (error ? rejectClose(error) : resolveClose()))
    })
  }
}

describe('marketing homepage strict self CSP', () => {
  it('loads with zero CSP violations and zero external requests', async () => {
    await withSiteServer(async (origin) => {
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
        const requestedUrls: string[] = []
        page.on('request', (request) => {
          requestedUrls.push(request.url())
        })
        await page.addInitScript(() => {
          const pageWindow = window as Window & { __cspViolations?: readonly string[] }
          pageWindow.__cspViolations = []
          document.addEventListener('securitypolicyviolation', (event) => {
            const current = pageWindow.__cspViolations ?? []
            pageWindow.__cspViolations = [...current, event.violatedDirective + ' ' + event.blockedURI]
          })
        })
        const response = await page.goto(origin + '/', { waitUntil: 'networkidle' })
        expect(response?.ok()).toBe(true)
        expect(response?.headers()['content-security-policy']).toBe(LIVE_SITE_CSP)
        await page.waitForSelector('.chat-showcase-ready .prompt-pill')
        await page.waitForFunction(() =>
          [...document.querySelectorAll('foggle-conformance-card, foggle-highlights-card, foggle-path-card, foggle-dependency-impact-card')].every((card) =>
            card.matches(':defined'),
          ),
        )
        for (const sample of ['slowest', 'usage', 'integrations', 'checkout']) {
          await page.click('.prompt-pill[data-sample="' + sample + '"]')
          const shown = await page.evaluate(() =>
            [...document.querySelectorAll('.chat-exchange[data-selected="true"]')].map((exchange) => exchange.getAttribute('data-sample')),
          )
          expect(shown).toEqual([sample])
        }
        await page.evaluate(() => document.fonts.ready)
        const violations = await page.evaluate(
          () => (window as Window & { __cspViolations?: readonly string[] }).__cspViolations ?? [],
        )
        const externalRequests = requestedUrls.filter((url) => !url.startsWith(origin + '/'))
        const interLoaded = await page.evaluate(() =>
          [...document.fonts].some((font) => font.family === 'Inter' && font.status === 'loaded'),
        )
        expect(violations).toEqual([])
        expect(externalRequests).toEqual([])
        expect(requestedUrls.some((url) => new URL(url).pathname.endsWith('/chat-showcase.js'))).toBe(true)
        expect(requestedUrls.some((url) => new URL(url).pathname.endsWith('/brand/foggle-mascot-v2-c.svg'))).toBe(true)
        expect(requestedUrls.some((url) => new URL(url).pathname.endsWith('/cards.js'))).toBe(true)
        expect(requestedUrls.some((url) => new URL(url).pathname.endsWith('/fonts/inter-latin.woff2'))).toBe(true)
        expect(interLoaded).toBe(true)
      } finally {
        await browser.close()
      }
    })
  })
})
