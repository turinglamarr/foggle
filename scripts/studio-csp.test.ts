import { execSync } from 'node:child_process'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { beforeAll, describe, expect, it } from 'vitest'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publishDir = join(repoRoot, 'publish')
const cloudConfigPath = join(publishDir, 'studio/cloud-config.json')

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
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/markdown; charset=utf-8',
}

const LIVE_CONFIG = {
  ingestUrl: 'https://ingest.example.test/',
  writeKey: 'test-write-key',
  apiUrl: 'https://api.example.test',
  cognitoDomain: 'https://cognito.example.test',
  clientId: 'test-client',
  projectId: '',
}

const SAMPLE_ROLLUPS = {
  projectId: 'proj_689b3f8250db7522838c60b9f1525cea',
  startDate: '2026-12-20',
  endDate: '2026-12-26',
  rollups: [
    {
      date: '2026-12-26',
      metric: 'widget',
      dimension: 'wallet.balance',
      counts: 8,
      uniqueUsers: 2,
      minUsers: 2,
      updatedAt: 1_767_000_100_000,
    },
  ],
}

function inlineScriptTags(html: string): readonly string[] {
  return [...html.matchAll(/<script\b([^>]*)>/gi)]
    .map((match) => match[0])
    .filter((tag) => !/\bsrc\s*=/.test(tag))
}

function contentTypeFor(filePath: string): string {
  return CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

function resolvePublishFile(urlPath: string): string | null {
  const decoded = decodeURIComponent(urlPath.split('?')[0] ?? '/')
  if (decoded.includes('\0')) return null
  if (decoded.split(/[\\/]/).includes('..')) return null
  const rewritten =
    decoded === '/auth/callback' || decoded === '/auth/callback/'
      ? '/auth/callback/index.html'
      : decoded === '/studio' || decoded === '/studio/'
        ? '/studio/index.html'
        : decoded.endsWith('/')
          ? `${decoded}index.html`
          : decoded
  const filePath = resolve(join(publishDir, rewritten.replace(/^\//, '')))
  if (filePath !== publishDir && !filePath.startsWith(publishDir + sep)) return null
  if (!existsSync(filePath)) return null
  return filePath
}

function sendPublishResponse(request: IncomingMessage, response: ServerResponse): void {
  const filePath = resolvePublishFile(request.url ?? '/')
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

async function captureStudioScreenshot(page: Page, screenshotPath: string | undefined): Promise<void> {
  if (screenshotPath === undefined || screenshotPath === '') return
  mkdirSync(dirname(screenshotPath), { recursive: true })
  await page.screenshot({ path: screenshotPath, fullPage: false })
}

async function withPublishServer<T>(run: (origin: string) => Promise<T>): Promise<T> {
  const server = createServer(sendPublishResponse)
  await new Promise<void>((resolveListen) => {
    server.listen(0, '127.0.0.1', () => resolveListen())
  })
  const address = server.address()
  if (address === null || typeof address === 'string') {
    server.close()
    throw new Error('studio CSP server did not bind a TCP port')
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

async function openStudioPage(origin: string): Promise<{
  readonly browser: Awaited<ReturnType<typeof chromium.launch>>
  readonly page: Page
}> {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  await page.addInitScript(() => {
    const pageWindow = window as Window & { __cspViolations?: readonly string[] }
    pageWindow.__cspViolations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      const current = pageWindow.__cspViolations ?? []
      pageWindow.__cspViolations = [...current, `${event.violatedDirective} ${event.blockedURI}`]
    })
  })
  await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
  return { browser, page }
}

async function renderedAudit(page: Page): Promise<{
  readonly inlineStyles: number
  readonly inlineScripts: number
  readonly inlineStyleTags: number
  readonly dataUris: number
  readonly violations: readonly string[]
}> {
  return page.evaluate(() => {
    const html = document.documentElement.outerHTML
    return {
      inlineStyles: document.querySelectorAll('[style]').length,
      inlineScripts: [...document.scripts].filter((tag) => !tag.src).length,
      inlineStyleTags: document.querySelectorAll('style').length,
      dataUris: [...document.querySelectorAll('*')].filter((element) =>
        [...element.attributes].some((attribute) => /^\s*data:/i.test(attribute.value)),
      ).length,
      violations: (window as Window & { __cspViolations?: string[] }).__cspViolations ?? [],
    }
  })
}

function writeLiveConfig(): void {
  writeFileSync(cloudConfigPath, `${JSON.stringify(LIVE_CONFIG)}\n`)
}

function removeLiveConfig(): void {
  if (existsSync(cloudConfigPath)) unlinkSync(cloudConfigPath)
}

beforeAll(() => {
  execSync('node scripts/build-pages.mjs', { cwd: repoRoot, stdio: 'inherit' })
  removeLiveConfig()
}, 60_000)

describe('studio and auth callback strict self CSP', () => {
  it('keeps published Studio and callback HTML free of inline script, style, and data URIs', () => {
    const studioHtml = readFileSync(join(publishDir, 'studio/index.html'), 'utf8')
    const callbackHtml = readFileSync(join(publishDir, 'auth/callback/index.html'), 'utf8')
    expect(inlineScriptTags(studioHtml)).toEqual([])
    expect(inlineScriptTags(callbackHtml)).toEqual([])
    expect(studioHtml).not.toMatch(/<style\b/i)
    expect(callbackHtml).not.toMatch(/<style\b/i)
    expect(studioHtml).not.toMatch(/\sstyle\s*=/i)
    expect(callbackHtml).not.toMatch(/\sstyle\s*=/i)
    expect(studioHtml).not.toMatch(/\b(?:src|href)\s*=\s*["']data:/i)
    expect(callbackHtml).not.toMatch(/\b(?:src|href)\s*=\s*["']data:/i)
    expect(existsSync(join(publishDir, 'studio/bundle.js'))).toBe(true)
    expect(existsSync(join(publishDir, 'auth/callback/callback.js'))).toBe(true)
    expect(callbackHtml).toContain('src="/auth/callback/callback.js"')
    expect(callbackHtml).not.toContain('src="./callback.js"')
  })

  it('renders /studio/ and /auth/callback/ under the enforced CloudFront CSP', async () => {
    await withPublishServer(async (origin) => {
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
        const studioResponse = await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
        expect(studioResponse?.ok()).toBe(true)
        expect(studioResponse?.headers()['content-security-policy']).toBe(STRICT_SELF_CSP)
        await page.waitForSelector('.studio-app')
        const studioAudit = await renderedAudit(page)
        expect(studioAudit.inlineStyles).toBe(0)
        expect(studioAudit.inlineScripts).toBe(0)
        expect(studioAudit.inlineStyleTags).toBe(0)
        expect(studioAudit.dataUris).toBe(0)
        expect(studioAudit.violations).toEqual([])

        const callbackResponse = await page.goto(`${origin}/auth/callback/`, {
          waitUntil: 'domcontentloaded',
        })
        expect(callbackResponse?.ok()).toBe(true)
        const callbackLanding = await renderedAudit(page)
        expect(callbackLanding.violations).toEqual([])
        expect(callbackLanding.inlineStyles).toBe(0)
        expect(callbackLanding.inlineScripts).toBe(0)
        expect(callbackLanding.inlineStyleTags).toBe(0)
        await page.waitForURL('**/studio/')
        await page.waitForSelector('.studio-app')
        const callbackAudit = await renderedAudit(page)
        expect(callbackAudit.violations).toEqual([])
        expect(callbackAudit.inlineStyles).toBe(0)
        await captureStudioScreenshot(page, process.env.STUDIO_CSP_SCREENSHOT_PATH)
      } finally {
        await browser.close()
      }
    })
  }, 45_000)

  it('loads /auth/callback without a trailing slash after the CloudFront rewrite', async () => {
    await withPublishServer(async (origin) => {
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
        const missing = { current: [] as readonly string[] }
        page.on('response', (response) => {
          if (response.status() !== 404) return
          missing.current = [...missing.current, response.url()]
        })
        await page.addInitScript(() => {
          const pageWindow = window as Window & { __cspViolations?: readonly string[] }
          pageWindow.__cspViolations = []
          document.addEventListener('securitypolicyviolation', (event) => {
            const current = pageWindow.__cspViolations ?? []
            pageWindow.__cspViolations = [...current, `${event.violatedDirective} ${event.blockedURI}`]
          })
          const originalSetItem = sessionStorage.setItem.bind(sessionStorage)
          sessionStorage.setItem = (key: string, value: string) => {
            if (key === 'foggle:pkce-code:v1') {
              originalSetItem('test:pkce-code', value)
            }
            originalSetItem(key, value)
          }
          if (sessionStorage.getItem('foggle:pkce:v1') === null) {
            originalSetItem(
              'foggle:pkce:v1',
              JSON.stringify({ state: 'good-state', verifier: 'verifier-1', returnTo: '/studio/' }),
            )
          }
        })
        const callbackJs = await page.request.get(`${origin}/auth/callback/callback.js`)
        expect(callbackJs.status()).toBe(200)
        const callbackResponse = await page.goto(`${origin}/auth/callback?code=auth-code&state=good-state`, {
          waitUntil: 'domcontentloaded',
        })
        expect(callbackResponse?.ok()).toBe(true)
        expect(callbackResponse?.headers()['content-security-policy']).toBe(STRICT_SELF_CSP)
        const landing = await renderedAudit(page)
        expect(landing.violations).toEqual([])
        await page.waitForURL('**/studio/')
        await page.waitForSelector('.studio-app')
        const pending = await page.evaluate(() => sessionStorage.getItem('test:pkce-code'))
        expect(pending).toContain('auth-code')
        expect(missing.current.filter((url) => !url.endsWith('/studio/cloud-config.json'))).toEqual([])
        const after = await renderedAudit(page)
        expect(after.violations).toEqual([])
      } finally {
        await browser.close()
      }
    })
  }, 45_000)

  it('shows fixture mode when cloud config is absent', async () => {
    removeLiveConfig()
    await withPublishServer(async (origin) => {
      const { browser, page } = await openStudioPage(origin)
      try {
        await page.getByRole('button', { name: 'Global' }).click()
        await page.getByText('Global is offline').waitFor()
        expect(await page.getByRole('button', { name: 'Sign in' }).count()).toBe(0)
      } finally {
        await browser.close()
      }
    })
  }, 30_000)

  it('shows signed-out state when cloud config is present', async () => {
    writeLiveConfig()
    try {
      await withPublishServer(async (origin) => {
        const { browser, page } = await openStudioPage(origin)
        try {
          await page.getByRole('button', { name: 'Global' }).click()
          await page.getByRole('button', { name: 'Sign in' }).waitFor()
          expect(await page.getByText('Sign in to read live rollups').count()).toBe(1)
        } finally {
          await browser.close()
        }
      })
    } finally {
      removeLiveConfig()
    }
  }, 30_000)

  it('renders live rollups after a mocked PKCE exchange', async () => {
    writeLiveConfig()
    try {
      await withPublishServer(async (origin) => {
        const browser = await chromium.launch()
        try {
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
          await page.route('https://cognito.example.test/**', async (route) => {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ access_token: 'memory-token', token_type: 'Bearer' }),
            })
          })
          await page.route('https://api.example.test/**', async (route) => {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(SAMPLE_ROLLUPS),
            })
          })
          await page.addInitScript(() => {
            sessionStorage.setItem(
              'foggle:pkce:v1',
              JSON.stringify({ state: 'good-state', verifier: 'verifier-1', returnTo: '/studio/' }),
            )
            sessionStorage.setItem(
              'foggle:pkce-code:v1',
              JSON.stringify({ code: 'auth-code', state: 'good-state' }),
            )
          })
          await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
          await page.getByText('Live cloud metrics').waitFor()
          expect(await page.getByText('wallet.balance').count()).toBeGreaterThan(0)
          expect(await page.getByRole('button', { name: 'Refresh' }).count()).toBe(1)
          expect(await page.getByText('60–90').count()).toBeGreaterThan(0)
          const stored = await page.evaluate(() => ({
            local: { ...localStorage },
            session: { ...sessionStorage },
          }))
          expect(JSON.stringify(stored)).not.toContain('memory-token')
        } finally {
          await browser.close()
        }
      })
    } finally {
      removeLiveConfig()
    }
  }, 45_000)

  it('shows a signed-out alert when token exchange fails and clears PKCE storage', async () => {
    writeLiveConfig()
    try {
      await withPublishServer(async (origin) => {
        const browser = await chromium.launch()
        try {
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
          await page.route('https://cognito.example.test/**', async (route) => {
            await route.fulfill({
              status: 400,
              contentType: 'application/json',
              body: JSON.stringify({ error: 'invalid_grant' }),
            })
          })
          await page.addInitScript(() => {
            sessionStorage.setItem(
              'foggle:pkce:v1',
              JSON.stringify({ state: 'good-state', verifier: 'verifier-1', returnTo: '/studio/' }),
            )
            sessionStorage.setItem(
              'foggle:pkce-code:v1',
              JSON.stringify({ code: 'auth-code', state: 'good-state' }),
            )
          })
          await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
          await page.getByRole('button', { name: 'Global' }).click()
          await page.getByRole('alert').waitFor()
          expect(await page.getByRole('alert').textContent()).toContain('Token exchange failed (400)')
          expect(await page.getByRole('button', { name: 'Sign in' }).count()).toBe(1)
          const stored = await page.evaluate(() => ({
            session: sessionStorage.getItem('foggle:pkce:v1'),
            code: sessionStorage.getItem('foggle:pkce-code:v1'),
          }))
          expect(stored.session).toBeNull()
          expect(stored.code).toBeNull()
        } finally {
          await browser.close()
        }
      })
    } finally {
      removeLiveConfig()
    }
  }, 45_000)

  it('shows an error state when rollup reads return 401', async () => {
    writeLiveConfig()
    try {
      await withPublishServer(async (origin) => {
        const browser = await chromium.launch()
        try {
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
          await page.route('https://cognito.example.test/**', async (route) => {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify({ access_token: 'memory-token', token_type: 'Bearer' }),
            })
          })
          await page.route('https://api.example.test/**', async (route) => {
            await route.fulfill({
              status: 401,
              contentType: 'application/json',
              body: JSON.stringify({ error: 'unauthorized' }),
            })
          })
          await page.addInitScript(() => {
            sessionStorage.setItem(
              'foggle:pkce:v1',
              JSON.stringify({ state: 'good-state', verifier: 'verifier-1', returnTo: '/studio/' }),
            )
            sessionStorage.setItem(
              'foggle:pkce-code:v1',
              JSON.stringify({ code: 'auth-code', state: 'good-state' }),
            )
          })
          await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
          await page.getByText('Could not read live rollups').waitFor()
          expect(await page.getByText('Rollup read failed (401)').count()).toBe(1)
        } finally {
          await browser.close()
        }
      })
    } finally {
      removeLiveConfig()
    }
  }, 45_000)
})
