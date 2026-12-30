import { execSync } from 'node:child_process'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Page } from 'playwright'
import { beforeAll, describe, expect, it } from 'vitest'
import { describeFullEventData } from './studio-full-event-data-browser-tests.ts'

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

const API_ONLY_CONFIG = {
  ingestUrl: '',
  writeKey: '',
  apiUrl: 'https://api.example.test',
  cognitoDomain: '',
  clientId: '',
  projectId: '',
}

interface RecordedRequest {
  readonly url: string
  readonly method: string
  readonly headers: Readonly<Record<string, string>>
}

const BANNED_GLOBAL_COPY =
  /dailyrollups|firehose|ingest|api url|proj_|dev backend|sign-in|sign in|sign out|cognito|rollup|updatedat|fixture/i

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
    decoded === '/studio' || decoded === '/studio/'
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

function computedRgbChannels(computedColor: string): readonly [number, number, number] {
  const channels = computedColor.match(/\d+/g)
  if (channels === null || channels.length < 3) {
    throw new Error(`Could not read RGB channels from ${computedColor}`)
  }
  return [Number(channels[0]), Number(channels[1]), Number(channels[2])]
}

function computedRgb(computedColor: string): string {
  const [red, green, blue] = computedRgbChannels(computedColor)
  return `rgb(${red}, ${green}, ${blue})`
}

function linearizedChannel(channel: number): number {
  const scaled = channel / 255
  if (scaled <= 0.04045) return scaled / 12.92
  return ((scaled + 0.055) / 1.055) ** 2.4
}

function relativeLuminance(computedColor: string): number {
  const [red, green, blue] = computedRgbChannels(computedColor)
  return 0.2126 * linearizedChannel(red) + 0.7152 * linearizedChannel(green) + 0.0722 * linearizedChannel(blue)
}

function contrastRatio(firstColor: string, secondColor: string): number {
  const firstLuminance = relativeLuminance(firstColor)
  const secondLuminance = relativeLuminance(secondColor)
  const lighter = Math.max(firstLuminance, secondLuminance)
  const darker = Math.min(firstLuminance, secondLuminance)
  return (lighter + 0.05) / (darker + 0.05)
}

async function openGlobalStudioPage(origin: string, viewport: { readonly width: number; readonly height: number }): Promise<{
  readonly browser: Awaited<ReturnType<typeof chromium.launch>>
  readonly page: Page
}> {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport })
  const engagementBody = readFileSync(join(repoRoot, 'fixtures/studio-public-engagement.json'), 'utf8')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.route('**/studio/cloud-config.json', (route) => route.fulfill({ json: API_ONLY_CONFIG }))
  await page.route('https://api.example.test/**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: engagementBody }),
  )
  await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Global' }).click()
  await page.locator('.studio-hifi-card').first().waitFor()
  return { browser, page }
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

describe('studio strict self CSP and public Global rollups', () => {
  it('keeps published Studio HTML free of inline script, style, and data URIs, and publishes no auth callback', () => {
    const studioHtml = readFileSync(join(publishDir, 'studio/index.html'), 'utf8')
    expect(inlineScriptTags(studioHtml)).toEqual([])
    expect(studioHtml).not.toMatch(/<style\b/i)
    expect(studioHtml).not.toMatch(/\sstyle\s*=/i)
    expect(studioHtml).not.toMatch(/\b(?:src|href)\s*=\s*["']data:/i)
    expect(existsSync(join(publishDir, 'studio/bundle.js'))).toBe(true)
    expect(existsSync(join(publishDir, 'auth'))).toBe(false)
  })

  it('renders /studio/ under the enforced CloudFront CSP', async () => {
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
        await captureStudioScreenshot(page, process.env.STUDIO_CSP_SCREENSHOT_PATH)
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
        expect(await page.locator('.studio-app').innerText()).not.toMatch(BANNED_GLOBAL_COPY)
      } finally {
        await browser.close()
      }
    })
  }, 30_000)

  it('reads public rollups without sign-in when only apiUrl is configured', async () => {
    writeFileSync(cloudConfigPath, `${JSON.stringify(API_ONLY_CONFIG)}\n`)
    try {
      await withPublishServer(async (origin) => {
        const browser = await chromium.launch()
        try {
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
          const rollupRequests = { current: [] as readonly RecordedRequest[] }
          await page.route('https://api.example.test/**', async (route) => {
            const request = route.request()
            rollupRequests.current = [
              ...rollupRequests.current,
              { url: request.url(), method: request.method(), headers: await request.allHeaders() },
            ]
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(SAMPLE_ROLLUPS),
            })
          })
          await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
          await page.getByRole('button', { name: 'Global' }).click()
          await page.getByRole('article', { name: 'Widget totals' }).waitFor()
          expect(await page.getByText('wallet.balance').count()).toBeGreaterThan(0)
          expect(await page.getByRole('button', { name: 'Refresh' }).count()).toBe(1)
          expect(await page.getByRole('button', { name: /sign in|sign out/i }).count()).toBe(0)
          expect(await page.getByText(/cognito|sign in/i).count()).toBe(0)
          const globalText = await page.locator('.studio-app').innerText()
          expect(globalText).toContain('Last updated')
          expect(globalText).not.toMatch(BANNED_GLOBAL_COPY)
          expect(await page.getByRole('button', { name: 'Global' }).getAttribute('title')).not.toMatch(
            BANNED_GLOBAL_COPY,
          )
          expect(rollupRequests.current.length).toBeGreaterThan(0)
          rollupRequests.current.forEach((recorded) => {
            expect(recorded.url).toBe('https://api.example.test/v1/public/studio-demo/rollups?days=7')
            expect(recorded.method).toBe('GET')
            expect(Object.keys(recorded.headers)).not.toContain('authorization')
          })
        } finally {
          await browser.close()
        }
      })
    } finally {
      removeLiveConfig()
    }
  }, 45_000)

  it('keeps the active tab across scope changes and renders Global totals without overflow', async () => {
    const snapshotBody = readFileSync(join(repoRoot, 'fixtures/studio-public-rollups.json'), 'utf8')
    await withPublishServer(async (origin) => {
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
        await page.route('**/studio/cloud-config.json', (route) => route.fulfill({ json: API_ONLY_CONFIG }))
        await page.route('https://api.example.test/**', (route) =>
          route.fulfill({ status: 200, contentType: 'application/json', body: snapshotBody }),
        )
        await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
        const navigation = page.getByRole('navigation', { name: 'Studio sections' })
        const scopeToggle = page.getByRole('group', { name: 'Data scope' })
        const badges = page.locator('.studio-nav-badge')
        const activeTab = navigation.locator('[aria-current="page"] .studio-nav-text')
        const tabs = [
          { label: 'Widgets', globalHeading: 'Global widget share vs bundle allocation' },
          { label: 'Events', globalHeading: 'Aggregate breakdown' },
          { label: 'Suggestions', globalHeading: 'Event mix' },
        ]

        for (const { label, globalHeading } of tabs) {
          await navigation.getByRole('button', { name: label }).click()
          expect(await badges.count()).toBe(3)
          await scopeToggle.getByRole('button', { name: 'Global' }).click()
          await page.getByRole('heading', { name: globalHeading }).waitFor()
          expect(await activeTab.innerText()).toBe(label)
          expect(await badges.allInnerTexts()).toEqual(['4', '7', '494'])
          expect((await renderedAudit(page)).inlineStyles).toBe(0)
          expect(await page.locator('.studio-app').innerText()).not.toMatch(BANNED_GLOBAL_COPY)
          await scopeToggle.getByRole('button', { name: 'Personalized' }).click()
          expect(await activeTab.innerText()).toBe(label)
          expect(await badges.count()).toBe(3)
        }

        await scopeToggle.getByRole('button', { name: 'Global' }).click()
        await navigation.getByRole('button', { name: 'Events' }).click()
        const reconciliation = await page.getByRole('group', { name: 'Reconciliation to the route total' }).innerText()
        expect(reconciliation.replace(/\s+/g, ' ')).toContain('Route total /studio/ 494 100.0%')

        for (const { toggleHeight, ...viewport } of [
          { width: 1440, height: 900, toggleHeight: 28 },
          { width: 390, height: 844, toggleHeight: 44 },
          { width: 360, height: 800, toggleHeight: 44 },
        ]) {
          await page.setViewportSize(viewport)
          const toggleBox = await scopeToggle.getByRole('button', { name: 'Global' }).boundingBox()
          expect(toggleBox?.height).toBe(toggleHeight)
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          )
          expect(overflow).toBe(0)
        }
      } finally {
        await browser.close()
      }
    })
  }, 45_000)

  it.each([
    { width: 1440, height: 900, toggleHeight: 28, kindColumns: 6, breakdownColumns: 2 },
    { width: 390, height: 844, toggleHeight: 44, kindColumns: 2, breakdownColumns: 1 },
  ])('renders the shared Analyze views in Global at $width px', async ({ width, height, toggleHeight, kindColumns, breakdownColumns }) => {
    const body = readFileSync(join(repoRoot, 'fixtures/studio-public-engagement.json'), 'utf8')
    await withPublishServer(async (origin) => {
      const browser = await chromium.launch()
      try {
        const page = await browser.newPage({ viewport: { width, height } })
        await page.addInitScript(() => {
          document.addEventListener('securitypolicyviolation', (event) => console.error(`CSP ${event.violatedDirective}`))
        })
        const consoleErrors = page.waitForEvent('console', { predicate: (message) => message.type() === 'error', timeout: 60_000 }).then((message) => message.text(), () => 'none')
        await page.route('**/studio/cloud-config.json', (route) => route.fulfill({ json: API_ONLY_CONFIG }))
        await page.route('https://api.example.test/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body }))
        await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
        const navigation = page.getByRole('navigation', { name: 'Studio sections' })
        const scopeToggle = page.getByRole('group', { name: 'Data scope' })
        const expectClean = async () => {
          expect((await renderedAudit(page)).inlineStyles).toBe(0)
          expect(await page.locator('.studio-app').innerText()).not.toMatch(BANNED_GLOBAL_COPY)
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
        }
        const columnCount = (selector: string) =>
          page.locator(selector).evaluateAll((elements) => new Set(elements.map((element) => Math.round(element.getBoundingClientRect().left))).size)

        await navigation.getByRole('button', { name: 'Suggestions' }).click()
        const personalizedThresholds = await page.locator('.studio-thresholds').innerText()
        await scopeToggle.getByRole('button', { name: 'Global' }).click()
        const strip = page.getByRole('region', { name: 'Global coverage and confidence' })
        expect(await strip.innerText()).toContain('All visitors')
        expect(await strip.innerText()).toContain('7/7 widgets')
        expect((await scopeToggle.getByRole('button', { name: 'Global' }).boundingBox())?.height).toBe(toggleHeight)
        expect(await page.locator('.studio-thresholds').innerText()).toBe(personalizedThresholds)
        expect(await page.getByRole('button', { name: 'Copy brief' }).count()).toBe(1)
        expect(await page.getByRole('region', { name: 'Withheld widget coverage' }).innerText()).toContain('promo.carousel')
        const cardCount = await page.locator('article.studio-sug').count()
        expect(cardCount).toBeGreaterThan(0)
        expect(await page.locator('.studio-nav-badge').allTextContents()).toEqual([String(cardCount), '7', '494'])
        await expectClean()

        await page.getByRole('button', { name: /Show in Widgets/ }).first().click()
        await page.locator('tr[data-focused="true"]').waitFor()
        const withheldRow = page.locator('tr[data-withheld="below-privacy-floor"]')
        expect(await withheldRow.count()).toBe(1)
        expect(await withheldRow.locator('.studio-col-verdict').innerText()).toContain('Split')
        expect(await withheldRow.locator('.studio-col-allocated').innerText()).toMatch(/\d\.\d kB/)
        expect(await withheldRow.locator('.studio-col-global-ctr').innerText()).toContain('Below privacy floor')
        expect(await page.getByRole('region', { name: 'Build totals' }).count()).toBe(1)
        expect(await page.getByRole('heading', { name: 'Output chunks' }).count()).toBe(1)
        expect(await page.getByRole('heading', { name: 'Shared modules' }).count()).toBe(1)
        await expectClean()

        await navigation.getByRole('button', { name: 'Events' }).click()
        expect(await page.locator('.studio-event-kind-card').count()).toBe(6)
        expect(await page.locator('.studio-ev-kind-error').innerText()).toContain('Held back')
        expect(await columnCount('.studio-event-kind-card')).toBe(kindColumns)
        expect(await columnCount('.studio-breakdown-panel')).toBe(breakdownColumns)
        expect(await page.locator('.studio-event-kind-label').evaluateAll((labels) => labels.filter((label) => label.scrollWidth > label.clientWidth).length)).toBe(0)
        await expectClean()

        const refreshed = page.waitForRequest('https://api.example.test/**')
        await page.getByRole('button', { name: 'Refresh' }).click()
        await refreshed
        await page.getByRole('button', { name: 'Switch to Personalized' }).click()
        await page.getByRole('heading', { name: 'Raw event stream' }).waitFor()
        expect(await columnCount('.studio-event-kind-card')).toBe(kindColumns)
        expect(await Promise.race([consoleErrors, Promise.resolve('none')])).toBe('none')
      } finally {
        await browser.close()
      }
    })
  }, 45_000)

  it('keeps Global cards light and the Events Refresh button on screen under prefers-color-scheme dark', async () => {
    const lightCardBackgrounds = new Set(['rgb(255, 255, 255)', 'rgb(251, 250, 247)'])
    await withPublishServer(async (origin) => {
      const { browser, page } = await openGlobalStudioPage(origin, { width: 1280, height: 800 })
      try {
        expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true)
        const card = page.locator('.studio-hifi-card').first()
        const cardTitle = page.locator('.studio-hifi-card-title').first()
        await cardTitle.waitFor()
        const cardBackground = await card.evaluate((element) => getComputedStyle(element).backgroundColor)
        const titleColor = await cardTitle.evaluate((element) => getComputedStyle(element).color)
        expect(lightCardBackgrounds.has(computedRgb(cardBackground))).toBe(true)
        expect(relativeLuminance(cardBackground)).toBeGreaterThan(0.8)
        expect(computedRgb(titleColor)).toBe('rgb(20, 23, 31)')
        expect(contrastRatio(cardBackground, titleColor)).toBeGreaterThanOrEqual(10)

        await page.getByRole('navigation', { name: 'Studio sections' }).getByRole('button', { name: 'Events' }).click()
        await page.getByRole('button', { name: 'Refresh' }).waitFor()
        for (const viewport of [
          { width: 1280, height: 800 },
          { width: 1440, height: 900 },
        ]) {
          await page.setViewportSize(viewport)
          const refreshBox = await page.getByRole('button', { name: 'Refresh' }).boundingBox()
          const refreshRight = (refreshBox?.x ?? Number.POSITIVE_INFINITY) + (refreshBox?.width ?? 0)
          expect(refreshRight).toBeLessThanOrEqual(viewport.width)
        }
      } finally {
        await browser.close()
      }
    })
  }, 45_000)

  it('shows an error state with no sign-in prompt when the public rollup read fails', async () => {
    writeLiveConfig()
    try {
      await withPublishServer(async (origin) => {
        const browser = await chromium.launch()
        try {
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
          await page.route('https://api.example.test/**', async (route) => {
            await route.fulfill({
              status: 503,
              contentType: 'application/json',
              body: JSON.stringify({ error: 'unavailable' }),
            })
          })
          await page.goto(`${origin}/studio/`, { waitUntil: 'networkidle' })
          await page.getByRole('button', { name: 'Global' }).click()
          await page.getByText('Couldn’t load public sample data').waitFor()
          expect(await page.getByText('Foggle Cloud couldn’t return the public sample data (error 503). Try Refresh in a moment.').count()).toBe(1)
          expect(await page.locator('.studio-app').innerText()).not.toMatch(BANNED_GLOBAL_COPY)
          expect(await page.getByRole('button', { name: /sign in|sign out/i }).count()).toBe(0)
        } finally {
          await browser.close()
        }
      })
    } finally {
      removeLiveConfig()
    }
  }, 45_000)
})

describeFullEventData({ withServer: withPublishServer, securityPolicy: STRICT_SELF_CSP })
