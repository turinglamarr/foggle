import { readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, describe, expect, it } from 'vitest'

// Browser checks for the centered sticky hero, the four hero pills, and the
// Connect card motion, served under the same strict self CSP as the live site.

const siteDirectory = resolve(fileURLToPath(new URL('../site', import.meta.url)))
const SITE_ORIGIN = 'https://foggle.test'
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
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

type Viewport = { readonly width: number; readonly height: number }
type MotionPreference = 'reduce' | 'no-preference'

const DESKTOP: Viewport = { width: 1440, height: 900 }
const MOBILE: Viewport = { width: 390, height: 844 }
const HEADER_HEIGHT = 64
const SETTLE_MILLISECONDS = 280
const CONNECT_HOSTS = ['cursor', 'claude', 'chatgpt', 'opencode', 'grok-bot', 'other-mcp'] as const
const SWITCH_SEQUENCE = ['claude', 'chatgpt', 'opencode', 'cursor'] as const
const HERO_PILLS = [
  { sample: 'slowest', label: "What's slowest today?", card: 'foggle-highlights-card' },
  { sample: 'usage', label: 'What are people actually using?', card: 'foggle-conformance-card' },
  { sample: 'checkout', label: "Why did checkout drop after yesterday's deploy?", card: 'foggle-path-card' },
  { sample: 'integrations', label: 'Are any integrations failing?', card: 'foggle-dependency-impact-card' },
] as const

const browserReady: Promise<Browser> = chromium.launch()
afterAll(async () => (await browserReady).close())

async function inSequence<Item, Result>(items: readonly Item[], step: (item: Item) => Promise<Result>): Promise<readonly Result[]> {
  return items.reduce<Promise<readonly Result[]>>(
    async (earlier, item) => [...(await earlier), await step(item)],
    Promise.resolve([]),
  )
}

// Records every layout shift and policy violation on the root element so tests can read them back.
function recordPageStability(): void {
  const append = (attribute: string, value: string): void => {
    const root = document.documentElement
    root.setAttribute(attribute, [root.getAttribute(attribute), value].filter(Boolean).join(' '))
  }
  new PerformanceObserver((list) =>
    list.getEntries().forEach((entry) => {
      const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean }
      append('data-test-layout-shifts', (shift.hadRecentInput ? 'input:' : 'shift:') + shift.value)
    }),
  ).observe({ type: 'layout-shift', buffered: true })
  document.addEventListener('securitypolicyviolation', (event) => append('data-test-policy-violations', event.violatedDirective))
}

async function withSitePage(
  viewport: Viewport,
  run: (page: Page) => Promise<void>,
  reducedMotion: MotionPreference = 'no-preference',
): Promise<void> {
  const browser = await browserReady
  const page = await browser.newPage({ viewport, reducedMotion })
  try {
    await page.route(SITE_ORIGIN + '/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname
      const filePath = join(siteDirectory, pathname === '/' ? 'index.html' : pathname)
      await route.fulfill({
        body: await readFile(filePath),
        contentType: CONTENT_TYPES[extname(filePath)] ?? 'application/octet-stream',
        headers: { 'content-security-policy': LIVE_SITE_CSP },
      })
    })
    await page.addInitScript(recordPageStability)
    await page.goto(SITE_ORIGIN + '/', { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    await run(page)
  } finally {
    await page.close()
  }
}

async function resetLayoutShifts(page: Page): Promise<void> {
  await page.waitForTimeout(150)
  await page.evaluate(() => document.documentElement.removeAttribute('data-test-layout-shifts'))
}

// Counts every shift, including the ones right after a click that the official score ignores.
async function readLayoutShifts(page: Page): Promise<{ readonly cumulativeLayoutShift: number; readonly shiftCount: number }> {
  await page.waitForTimeout(100)
  const recorded = (await page.getAttribute('html', 'data-test-layout-shifts')) ?? ''
  const shifts = recorded.split(' ').filter(Boolean)
  const cumulativeLayoutShift = shifts
    .filter((shift) => shift.startsWith('shift:'))
    .reduce((total, shift) => total + Number(shift.slice('shift:'.length)), 0)
  return { cumulativeLayoutShift, shiftCount: shifts.length }
}

const NO_LAYOUT_SHIFTS = { cumulativeLayoutShift: 0, shiftCount: 0 }

async function scrollPageTo(page: Page, top: number): Promise<void> {
  await page.evaluate((target) => window.scrollTo({ top: target, behavior: 'instant' }), top)
}

async function scrollElementToTop(page: Page, selector: string): Promise<void> {
  await page.evaluate((target) => document.querySelector(target)?.scrollIntoView({ block: 'start', behavior: 'instant' }), selector)
}

async function clickInPlace(page: Page, selector: string): Promise<void> {
  const box = await page.locator(selector).boundingBox()
  if (box === null) throw new Error(selector + ' is not visible')
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

const hostTab = (host: string): string => '#connect-host-tab-' + host

const readHeroGeometry = (page: Page) =>
  page.evaluate(() => {
    const copy = document.querySelector('.hero-copy') as HTMLElement
    const copyBox = copy.getBoundingClientRect()
    const showcaseBox = (document.querySelector('.hero-showcase') as HTMLElement).getBoundingClientRect()
    return {
      position: getComputedStyle(copy).position,
      copyTop: copyBox.top,
      copyBottom: copyBox.bottom,
      copyCenter: copyBox.top + copyBox.height / 2,
      showcaseBottom: showcaseBox.bottom,
      showcaseBottomInPage: showcaseBox.bottom + window.scrollY,
    }
  })

const readPageLayout = (page: Page) =>
  page.evaluate(() => {
    const topOf = (selector: string): number => (document.querySelector(selector) as HTMLElement).getBoundingClientRect().top
    return {
      scrollY: window.scrollY,
      findOutTop: topOf('#what-you-can-find-out'),
      pricingTop: topOf('#pricing'),
      footerTop: topOf('footer'),
      pageHeight: document.documentElement.scrollHeight,
    }
  })

const readConnectState = (page: Page) =>
  page.evaluate(() => {
    const panels = [...document.querySelectorAll<HTMLElement>('.connect-host-panel')]
    const hostOf = (panel: HTMLElement): string => panel.dataset.connectHost ?? ''
    const indicator = (document.querySelector('.connect-host-rail-active-indicator') as HTMLElement).getBoundingClientRect()
    const tab = (document.querySelector('.connect-host-rail-tab[aria-selected="true"]') as HTMLElement).getBoundingClientRect()
    return {
      visibleHosts: panels.filter((panel) => getComputedStyle(panel).visibility === 'visible').map(hostOf),
      opaqueHosts: panels.filter((panel) => Number(getComputedStyle(panel).opacity) > 0).map(hostOf),
      interactiveHosts: panels.filter((panel) => !panel.inert && panel.getAttribute('aria-hidden') !== 'true').map(hostOf),
      indicatorOffset: Math.round(
        Math.max(
          Math.abs(indicator.left - tab.left),
          Math.abs(indicator.top - tab.top),
          Math.abs(indicator.width - tab.width),
          Math.abs(indicator.height - tab.height),
        ),
      ),
    }
  })

const onlyHost = (host: string) => ({ visibleHosts: [host], opaqueHosts: [host], interactiveHosts: [host], indicatorOffset: 0 })

const readPanelMotion = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.connect-host-panel, .connect-host-rail-active-indicator')].map((element) => {
      const computed = getComputedStyle(element)
      return { transform: computed.transform, durations: [...new Set(computed.transitionDuration.split(', '))], running: element.getAnimations().length }
    }),
  )

const readHorizontalOverflow = (page: Page) =>
  page.evaluate(() => ({
    page: document.documentElement.scrollWidth - window.innerWidth,
    codeBlocks: [...document.querySelectorAll('.connect-code-well-body, .connect-terminal-scroll')]
      .map((block) => block.scrollWidth - block.clientWidth)
      .filter((overflow) => overflow > 0),
  }))

describe('centered sticky hero', () => {
  it.each([
    { width: 1440, height: 900, expectedTop: 318 },
    { width: 1024, height: 800, expectedTop: 256 },
  ])('holds the copy centered at $width x $height and releases it flush with the showcase', async ({ width, height, expectedTop }) => {
    await withSitePage({ width, height }, async (page) => {
      const start = await readHeroGeometry(page)
      await scrollPageTo(page, 300)
      const pinned = await readHeroGeometry(page)
      expect(pinned.position).toBe('sticky')
      expect(pinned.copyTop).toBeCloseTo(expectedTop, 0)
      expect(Math.abs(pinned.copyCenter - (HEADER_HEIGHT + height) / 2)).toBeLessThanOrEqual(1)

      await scrollPageTo(page, start.showcaseBottomInPage - 400)
      const released = await readHeroGeometry(page)
      expect(released.copyTop).toBeLessThan(expectedTop)
      expect(Math.abs(released.showcaseBottom - released.copyBottom)).toBeLessThanOrEqual(0.5)
    })
  })

  it.each([
    { width: 839, height: 900 },
    { width: 1440, height: 499 },
  ])('scrolls normally at $width x $height', async (viewport) => {
    await withSitePage(viewport, async (page) => {
      const start = await readHeroGeometry(page)
      await scrollPageTo(page, 300)
      const scrolled = await readHeroGeometry(page)
      expect(scrolled.position).toBe('static')
      expect(scrolled.copyTop).toBeCloseTo(start.copyTop - 300, 0)
    })
  })

  it('holds the copy centered at 871 x 553, clips nothing, and releases it flush with the showcase', async () => {
    const viewport = { width: 871, height: 553 }
    const expectedTop = 132.5
    await withSitePage(viewport, async (page) => {
      const start = await readHeroGeometry(page)
      await scrollPageTo(page, 180)
      const pinned = await readHeroGeometry(page)
      expect(pinned.position).toBe('sticky')
      expect(pinned.copyTop).toBeCloseTo(expectedTop, 0)
      expect(Math.abs(pinned.copyCenter - (HEADER_HEIGHT + viewport.height) / 2)).toBeLessThanOrEqual(1)
      expect(pinned.copyTop).toBeGreaterThanOrEqual(HEADER_HEIGHT)
      expect(pinned.copyBottom).toBeLessThanOrEqual(viewport.height)
      expect((await readHorizontalOverflow(page)).page).toBe(0)

      await scrollPageTo(page, start.showcaseBottomInPage - pinned.copyBottom)
      const released = await readHeroGeometry(page)
      expect(released.copyTop).toBeLessThan(expectedTop)
      expect(Math.abs(released.showcaseBottom - released.copyBottom)).toBeLessThanOrEqual(0.5)
      expect((await readHorizontalOverflow(page)).page).toBe(0)
    })
  })
})

const readPillRowTop = (page: Page) =>
  page.evaluate(() => Math.round((document.querySelector('.prompt-pills') as HTMLElement).getBoundingClientRect().top * 10) / 10)

const readChatFrameHug = (page: Page) =>
  page.evaluate(() => {
    const frame = (document.querySelector('.chat-frame') as HTMLElement).getBoundingClientRect()
    const shown = [...document.querySelectorAll<HTMLElement>('.chat-exchange')].filter((exchange) => exchange.getClientRects().length > 0)
    const selected = document.querySelector('.chat-exchange[data-selected="true"]') as HTMLElement
    const card = (selected.querySelector('.live-card') as HTMLElement).getBoundingClientRect()
    const bubble = (selected.querySelector('.chat-bubble') as HTMLElement).getBoundingClientRect()
    return {
      frameHeight: Math.round(frame.height),
      shownSamples: shown.map((exchange) => exchange.dataset.sample),
      selectedSample: selected.dataset.sample,
      bubbleVisible: bubble.height > 0,
      visiblePills: [...document.querySelectorAll('.prompt-pill')].filter((pill) => pill.getClientRects().length > 0).length,
      spaceBelowCard: Math.round(frame.bottom - card.bottom),
    }
  })

// Below 600px the frame hugs the selected card, so its height follows the card. The pill row must still stay put.
describe('landing page at 390 x 844', () => {
  it('hugs the selected card on each of the four hero pills, keeps the user bubble, and keeps the pill row in place', async () => {
    await withSitePage(MOBILE, async (page) => {
      expect(await page.locator('.prompt-pill').count()).toBe(4)
      const checkout = await readChatFrameHug(page)
      expect(checkout.frameHeight).toBeLessThan(800)
      await scrollElementToTop(page, '.prompt-pills')
      await resetLayoutShifts(page)
      const pillRowTop = await readPillRowTop(page)
      const scrollY = await page.evaluate(() => window.scrollY)
      const hugs = await inSequence([{ sample: 'checkout' }, ...HERO_PILLS], async ({ sample }) => {
        await clickInPlace(page, '.prompt-pill[data-sample="' + sample + '"]')
        expect(await readPillRowTop(page)).toBe(pillRowTop)
        expect(await page.evaluate(() => window.scrollY)).toBe(scrollY)
        expect((await readHorizontalOverflow(page)).page).toBe(0)
        return readChatFrameHug(page)
      })
      expect(hugs.map(({ shownSamples, selectedSample }) => ({ shownSamples, selectedSample }))).toEqual(
        ['checkout', 'slowest', 'usage', 'checkout', 'integrations'].map((sample) => ({ shownSamples: [sample], selectedSample: sample })),
      )
      hugs.forEach((hug) => expect(hug).toMatchObject({ bubbleVisible: true, visiblePills: 4, spaceBelowCard: 49 }))
      expect(hugs.map((hug) => hug.frameHeight)).toEqual([751, 902, 1089, 751, 1033])
      // The frame grows and shrinks with the tapped card, which moves content below it. Those shifts follow the tap, so the CLS score stays 0.
      const recordedShifts = ((await page.getAttribute('html', 'data-test-layout-shifts')) ?? '').split(' ').filter(Boolean)
      expect((await readLayoutShifts(page)).cumulativeLayoutShift).toBe(0)
      expect(recordedShifts.filter((shift) => !shift.startsWith('input:'))).toEqual([])
      const card = page.locator('.chat-frame foggle-dependency-impact-card')
      expect((await card.locator('article').innerText()).replace(/\s+/g, ' ')).toContain('Plaid Identity API')
    })
  })
})

describe('landing page at 1440 x 900', () => {
  const viewport = DESKTOP

  it('switches all four hero pills, ending on the Plaid 503 card, without moving the chat frame', async () => {
    await withSitePage(viewport, async (page) => {
      expect(await page.locator('.prompt-pill').count()).toBe(4)
      await scrollElementToTop(page, '.prompt-pills')
      await resetLayoutShifts(page)
      const readFrame = () => page.evaluate(() => (document.querySelector('.chat-frame') as HTMLElement).getBoundingClientRect().height)
      const frameHeight = await readFrame()
      const layout = await readPageLayout(page)
      const pillRowTop = await readPillRowTop(page)
      await inSequence(HERO_PILLS, async ({ sample, label, card }) => {
        await clickInPlace(page, '.prompt-pill[data-sample="' + sample + '"]')
        expect(await page.locator('.prompt-pill[aria-pressed="true"]').allTextContents()).toEqual([label])
        expect(await page.locator('.chat-exchange:visible ' + card).count()).toBe(1)
        expect(await readFrame()).toBe(frameHeight)
        expect(await readPageLayout(page)).toEqual(layout)
        expect(await readPillRowTop(page)).toBe(pillRowTop)
      })
      expect(await readFrame()).toBe(984)
      expect(await readLayoutShifts(page)).toEqual(NO_LAYOUT_SHIFTS)
      const card = page.locator('.chat-frame foggle-dependency-impact-card')
      const text = (await card.locator('article').innerText()).replace(/\s+/g, ' ')
      ;['Plaid Identity API', '503', 'Service Unavailable', '38.4%', '412', '4.8s', 'Onboarding & ID Verification', 'Bank Link', 'Account Activation', 'Copy prompt for your AI']
        .forEach((expected) => expect(text).toContain(expected))
      const barWidths = await card.locator('rect.dependency-impact-bar-fill').evaluateAll((bars) => bars.map((bar) => bar.getAttribute('width')))
      expect(barWidths).toEqual(['82%', '58%', '36%'])
    })
  })

})

describe.each([DESKTOP, MOBILE])('landing page at $width x $height', (viewport) => {
  it('switches hosts, slowly and in rapid 50ms clicks, without moving the page', async () => {
    await withSitePage(viewport, async (page) => {
      await scrollElementToTop(page, '.connect-host-rail')
      await resetLayoutShifts(page)
      const layout = await readPageLayout(page)
      expect(await readConnectState(page)).toEqual(onlyHost('cursor'))
      await inSequence([...CONNECT_HOSTS.slice(1), 'cursor'], async (host) => {
        await clickInPlace(page, hostTab(host))
        expect(await readPageLayout(page)).toEqual(layout)
        await page.waitForTimeout(SETTLE_MILLISECONDS)
        expect(await readConnectState(page)).toEqual(onlyHost(host))
        expect(await readPageLayout(page)).toEqual(layout)
      })
      await inSequence([...SWITCH_SEQUENCE, 'grok-bot', 'claude', 'opencode'], async (host) => {
        await clickInPlace(page, hostTab(host))
        await page.waitForTimeout(50)
      })
      await page.waitForTimeout(SETTLE_MILLISECONDS)
      expect(await readConnectState(page)).toEqual(onlyHost('opencode'))
      expect(await readPageLayout(page)).toEqual(layout)
      expect(await readLayoutShifts(page)).toEqual(NO_LAYOUT_SHIFTS)
    })
  })

  it('enters over 180ms from below and exits over 120ms upward', async () => {
    await withSitePage(viewport, async (page) => {
      const motion = await page.evaluate(() => {
        const read = (host: string) => {
          const computed = getComputedStyle(document.getElementById('connect-host-panel-' + host) as HTMLElement)
          return { duration: computed.transitionDuration.split(', ')[0], easing: computed.transitionTimingFunction.split('), ')[0] + ')' }
        }
        const offsetOf = (host: string): number =>
          new DOMMatrix(getComputedStyle(document.getElementById('connect-host-panel-' + host) as HTMLElement).transform).f
        const restingOffset = offsetOf('claude')
        ;(document.getElementById('connect-host-tab-claude') as HTMLElement).click()
        const exitKeyframes = (document.getElementById('connect-host-panel-cursor') as HTMLElement)
          .getAnimations()
          .filter((animation) => (animation as CSSTransition).transitionProperty === 'transform')
          .flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes())
        return { restingOffset, enter: read('claude'), exit: read('cursor'), exitOffset: new DOMMatrix(String(exitKeyframes.at(-1)?.transform)).f }
      })
      expect(motion).toEqual({
        restingOffset: 6,
        enter: { duration: '0.18s', easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' },
        exit: { duration: '0.12s', easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)' },
        exitOffset: -4,
      })
    })
  })

  it('swaps instantly with no transform under reduced motion', async () => {
    await withSitePage(
      viewport,
      async (page) => {
        await inSequence([...CONNECT_HOSTS.slice(1), 'cursor'], async (host) => {
          await page.locator(hostTab(host)).dispatchEvent('click')
          expect(await readConnectState(page)).toEqual(onlyHost(host))
          const motion = await readPanelMotion(page)
          motion.forEach((element) => expect(element).toEqual({ transform: 'none', durations: ['0s'], running: 0 }))
        })
      },
      'reduce',
    )
  })

  it('has no inline styles, policy violations, or console errors while in use', async () => {
    await withSitePage(viewport, async (page) => {
      await inSequence(HERO_PILLS, ({ sample }) => page.locator('.prompt-pill[data-sample="' + sample + '"]').click())
      await inSequence(SWITCH_SEQUENCE, (host) => page.locator(hostTab(host)).click())
      await page.waitForTimeout(SETTLE_MILLISECONDS)
      const inlineStyles = await page.evaluate(() => {
        const shadowRoots = [...document.querySelectorAll('.live-card')].flatMap((card) => (card.shadowRoot ? [card.shadowRoot] : []))
        return [document, ...shadowRoots].flatMap((root) => [...root.querySelectorAll('[style]')]).map((element) => element.outerHTML.slice(0, 120))
      })
      const consoleErrors = (await page.consoleMessages()).filter((message) => message.type() === 'error').map((message) => message.text())
      const pageErrors = (await page.pageErrors()).map((error) => error.message)
      expect(inlineStyles).toEqual([])
      expect(await page.getAttribute('html', 'data-test-policy-violations')).toBeNull()
      expect([...consoleErrors, ...pageErrors]).toEqual([])
    })
  })
})

describe('layout shift recorder', () => {
  it('notices a real shift, so the zero-shift checks mean something', async () => {
    await withSitePage(DESKTOP, async (page) => {
      await page.waitForTimeout(600)
      await resetLayoutShifts(page)
      await page.evaluate(() => document.querySelector('.hero-title')?.setAttribute('hidden', ''))
      expect((await readLayoutShifts(page)).cumulativeLayoutShift).toBeGreaterThan(0)
    })
  })
})

describe('mobile horizontal overflow', () => {
  it('fits the page and every code block inside 390px', async () => {
    await withSitePage(MOBILE, async (page) => {
      expect(await page.locator('.connect-code-well-body').count()).toBe(3)
      await inSequence(CONNECT_HOSTS, async (host) => {
        await page.locator(hostTab(host)).dispatchEvent('click')
        expect(await readHorizontalOverflow(page)).toEqual({ page: 0, codeBlocks: [] })
      })
    })
  })
})
