import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, describe, expect, it } from 'vitest'

const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const publishDirectory = join(repoRoot, 'publish')
const siteDirectory = join(repoRoot, 'site')
const serveRoot = existsSync(join(publishDirectory, 'index.html')) ? publishDirectory : siteDirectory

const STRICT_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
].join('; ')

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
}

type FoggyMetrics = {
  readonly approach: string
  readonly phase: string
  readonly squeeze: number
  readonly panicAmount: number
  readonly cracked: boolean
  readonly bridgeTiltDeg: number
  readonly impactFlash: number
  readonly repairFlash: number
  readonly activeSweatDrops: number
  readonly goggleWidth: number
  readonly goggleHeight: number
  readonly goggleAspectRatio: number
  readonly bodyTopY: number
  readonly bodyBottomY: number
  readonly bodyLeftX: number
  readonly bodyRightX: number
  readonly headerBottom: number
  readonly frameRight: number
  readonly wobbleEnergy: number
  readonly peakWobble: number
  readonly lastFrameMs: number
  readonly tuckAlpha: number
  readonly minGlobalAlpha: number
  readonly diveFactor: number
  readonly streamlineFactor: number
  readonly pitchDeg: number
  readonly dividerViewportY: number | null
  readonly ctaDividerViewportY: number | null
  readonly waveFactor: number
  readonly isVisible: boolean
  readonly isRafIdle: boolean
  readonly rafTicks: number
  readonly clipTop: number
  readonly clipBottom: number
  readonly perimeterPoints: readonly { readonly x: number; readonly y: number }[]
}

type FoggyControl = {
  readonly setManual: (enabled: boolean) => void
  readonly step: (deltaSeconds?: number) => FoggyMetrics
  readonly resetPeakWobble: () => void
  readonly remeasure: () => void
}

type TestWindow = Window & {
  __foggyMetrics?: FoggyMetrics
  __foggyControl?: FoggyControl
  __cspViolations?: readonly string[]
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
    'content-security-policy': STRICT_CSP,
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
    throw new Error('site server did not bind a TCP port')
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

async function getContactScrollY(page: Page): Promise<number> {
  return page.evaluate(() => {
    const mascot = document.querySelector('.hero-mascot')
    const header = document.querySelector('.site-header')
    if (!mascot || !header) return 0
    const mascotRect = mascot.getBoundingClientRect()
    const headerRect = header.getBoundingClientRect()
    const documentBodyTop = mascotRect.top + window.scrollY + (84 / 512) * mascotRect.width
    return Math.round(documentBodyTop - (Math.round(headerRect.bottom) + 2))
  })
}

async function scrollAndSettle(page: Page, targetScrollY: number, steps: number, settleFrames = 20): Promise<void> {
  const startScrollY = await page.evaluate(() => window.scrollY)
  for (let stepIndex = 1; stepIndex <= steps; stepIndex += 1) {
    const nextY = Math.round(startScrollY + (targetScrollY - startScrollY) * (stepIndex / steps))
    await page.evaluate((scrollY) => {
      window.scrollTo({ top: scrollY, behavior: 'instant' })
      const testWindow = window as TestWindow
      testWindow.__foggyControl?.step(1 / 60)
    }, nextY)
  }
  await page.evaluate((frames) => {
    const testWindow = window as TestWindow
    for (let settleIndex = 0; settleIndex < frames; settleIndex += 1) {
      testWindow.__foggyControl?.step(1 / 60)
    }
  }, settleFrames)
}

async function measureStageSafety(page: Page) {
  return page.evaluate(() => {
    const testWindow = window as TestWindow
    const metrics = testWindow.__foggyMetrics
    const headerRect = document.querySelector('.site-header')?.getBoundingClientRect()
    const tryAskingRect = document.querySelector('.try-asking-label')?.getBoundingClientRect()
    const pillRects = Array.from(document.querySelectorAll('.prompt-pill')).map((el) => el.getBoundingClientRect())
    const overflowPx = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    if (!metrics || !headerRect || !tryAskingRect) {
      return {
        phase: 'missing',
        goggleAspectRatio: 0,
        overflowPx,
        headerClipPx: 999,
        promptNodeOverlapCount: 999,
        tuckAlpha: 0,
        minGlobalAlpha: 0,
        isVisible: false,
        cracked: false,
        bridgeTiltDeg: 0,
        panicAmount: 0,
        activeSweatDrops: 0,
        bodyLeftX: 0,
        frameRight: 0,
      }
    }

    const isPhysicalMobileTuck = metrics.phase === 'tuck'
    const headerClipPx = isPhysicalMobileTuck
      ? Math.max(0, headerRect.bottom - metrics.clipTop - 1)
      : metrics.isVisible
        ? Math.max(0, headerRect.bottom - metrics.bodyTopY)
        : 0

    const protectedRects = [tryAskingRect, ...pillRects]
    const visiblePerimeterPoints = metrics.isVisible
      ? metrics.perimeterPoints.filter((point) => point.y >= metrics.clipTop && point.y <= metrics.clipBottom)
      : []
    const promptNodeOverlapCount = visiblePerimeterPoints.filter((point) =>
      protectedRects.some(
        (rect) => point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom,
      ),
    ).length

    return {
      phase: metrics.phase,
      goggleAspectRatio: metrics.goggleAspectRatio,
      overflowPx,
      headerClipPx,
      promptNodeOverlapCount,
      tuckAlpha: metrics.tuckAlpha,
      minGlobalAlpha: metrics.minGlobalAlpha,
      isVisible: metrics.isVisible,
      cracked: metrics.cracked,
      bridgeTiltDeg: metrics.bridgeTiltDeg,
      panicAmount: metrics.panicAmount,
      activeSweatDrops: metrics.activeSweatDrops,
      bodyLeftX: metrics.bodyLeftX,
      frameRight: metrics.frameRight,
    }
  })
}

const browserReady: Promise<Browser> = chromium.launch()
afterAll(async () => (await browserReady).close())

describe('Foggy 16-node soft-body canvas scroll motion', () => {
  it('runs with 0 CDP Layout events, <4ms avg frame time, rigid circular goggles, and strict CSP on desktop 1440x900', async () => {
    await withSiteServer(async (origin) => {
      const browser = await browserReady
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const page = await context.newPage()
        const consoleErrors: string[] = []
        const pageErrors: string[] = []
        page.on('console', (message) => {
          if (message.type() === 'error') consoleErrors.push(message.text())
        })
        page.on('pageerror', (error) => pageErrors.push(String(error)))
        await page.addInitScript(() => {
          const testWindow = window as TestWindow
          testWindow.__cspViolations = []
          document.addEventListener('securitypolicyviolation', (event) => {
            const current = testWindow.__cspViolations ?? []
            testWindow.__cspViolations = [...current, event.violatedDirective]
          })
        })

        await page.goto(origin + '/', { waitUntil: 'networkidle' })
        await page.waitForTimeout(150)

        const domAudit = await page.evaluate(() => {
          const canvas = document.getElementById('foggy-stage-canvas')
          const inlineStyleCount = document.querySelectorAll('[style]').length
          const inlineScriptCount = Array.from(document.querySelectorAll('script')).filter((script) => !script.src).length
          return {
            hasCanvas: canvas !== null,
            pointerEvents: canvas ? getComputedStyle(canvas).pointerEvents : '',
            ariaHidden: canvas?.getAttribute('aria-hidden') ?? '',
            inlineStyleCount,
            inlineScriptCount,
          }
        })
        expect(domAudit).toEqual({
          hasCanvas: true,
          pointerEvents: 'none',
          ariaHidden: 'true',
          inlineStyleCount: 0,
          inlineScriptCount: 0,
        })

        const contactScrollY = await getContactScrollY(page)
        const cdp = await context.newCDPSession(page)
        await cdp.send('Tracing.start', {
          categories: 'devtools.timeline,disabled-by-default-devtools.timeline',
          transferMode: 'ReturnAsStream',
        })

        const frameTimesMs: number[] = []
        const maxScrollY = contactScrollY + 260
        for (let stepIndex = 0; stepIndex <= 60; stepIndex += 1) {
          const progress = stepIndex <= 30 ? stepIndex / 30 : (60 - stepIndex) / 30
          const targetY = Math.round(maxScrollY * progress)
          const frameMs = await page.evaluate((scrollY) => {
            window.scrollTo({ top: scrollY, behavior: 'instant' })
            return new Promise<number>((resolveFrame) => {
              requestAnimationFrame(() => {
                const testWindow = window as TestWindow
                resolveFrame(testWindow.__foggyMetrics?.lastFrameMs ?? 0)
              })
            })
          }, targetY)
          frameTimesMs.push(frameMs)
        }

        const traceEvents = await new Promise<readonly { readonly name?: string }[]>((resolveTrace) => {
          cdp.once('Tracing.tracingComplete', async (event) => {
            const chunks: string[] = []
            let reachedEnd = false
            while (!reachedEnd) {
              const readResult = await cdp.send('IO.read', { handle: event.stream ?? '' })
              chunks.push(readResult.data)
              reachedEnd = Boolean(readResult.eof)
            }
            await cdp.send('IO.close', { handle: event.stream ?? '' })
            const parsed = JSON.parse(chunks.join('')) as { traceEvents?: readonly { readonly name?: string }[] }
            resolveTrace(parsed.traceEvents ?? [])
          })
          void cdp.send('Tracing.end')
        })

        const layoutEventCount = traceEvents.filter((event) => event.name === 'Layout').length
        const avgFrameMs = frameTimesMs.reduce((sum, value) => sum + value, 0) / frameTimesMs.length
        expect(layoutEventCount).toBe(0)
        expect(avgFrameMs).toBeLessThan(4)

        await page.evaluate(() => {
          const testWindow = window as TestWindow
          testWindow.__foggyControl?.setManual(true)
        })

        const beats = [
          { expectedPhase: 'rest', scrollY: 0 },
          { expectedPhase: 'anticipate', scrollY: Math.max(0, contactScrollY - 16) },
          { expectedPhase: 'squish', scrollY: contactScrollY + 38 },
          { expectedPhase: 'wrap', scrollY: contactScrollY + 92 },
          { expectedPhase: 'peek', scrollY: contactScrollY + 235 },
        ] as const

        for (const beat of beats) {
          await scrollAndSettle(page, beat.scrollY, beat.scrollY === 0 ? 5 : 30)
          const safety = await measureStageSafety(page)
          expect(safety.phase).toBe(beat.expectedPhase)
          expect(safety.goggleAspectRatio).toBe(1)
          expect(safety.minGlobalAlpha).toBe(1)
          expect(safety.overflowPx).toBe(0)
          expect(safety.headerClipPx).toBe(0)
          expect(safety.promptNodeOverlapCount).toBe(0)
          if (beat.expectedPhase === 'peek') {
            expect(safety.bodyLeftX).toBeGreaterThanOrEqual(safety.frameRight + 8)
          }
        }

        const cspViolations = await page.evaluate(() => (window as TestWindow).__cspViolations ?? [])
        expect(consoleErrors).toEqual([])
        expect(pageErrors).toEqual([])
        expect(cspViolations).toEqual([])
      } finally {
        await context.close()
      }
    })
  }, 30_000)

  it('triggers Option A panic anticipation, right-lens crack + ~8deg crooked bridge, stays cracked through peek, and self-repairs cleanly at y=0', async () => {
    await withSiteServer(async (origin) => {
      const browser = await browserReady
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const page = await context.newPage()
        await page.goto(origin + '/', { waitUntil: 'networkidle' })
        await page.waitForTimeout(150)
        await page.evaluate(() => {
          const testWindow = window as TestWindow
          testWindow.__foggyControl?.setManual(true)
        })

        const contactScrollY = await getContactScrollY(page)

        // 1. Panic anticipation beat: wide eyes up, panicAmount active, pooled sweat drops spawning
        await scrollAndSettle(page, Math.max(0, contactScrollY - 14), 18, 8)
        const panicSafety = await measureStageSafety(page)
        expect(panicSafety.phase).toBe('anticipate')
        expect(panicSafety.panicAmount).toBeGreaterThan(0.4)
        expect(panicSafety.activeSweatDrops).toBeGreaterThan(0)
        expect(panicSafety.cracked).toBe(false)
        expect(panicSafety.minGlobalAlpha).toBe(1)

        // 2. Peak squish triggers Option A crack + crooked bridge tilt (~8deg) with strict AR=1.000
        await scrollAndSettle(page, contactScrollY + 40, 20, 24)
        const squishSafety = await measureStageSafety(page)
        expect(squishSafety.phase).toBe('squish')
        expect(squishSafety.cracked).toBe(true)
        expect(squishSafety.bridgeTiltDeg).toBeGreaterThan(5)
        expect(squishSafety.goggleAspectRatio).toBe(1)

        // 3. Stays cracked through corner wrap and right-edge peek
        await scrollAndSettle(page, contactScrollY + 95, 20, 20)
        const wrapSafety = await measureStageSafety(page)
        expect(wrapSafety.phase).toBe('wrap')
        expect(wrapSafety.cracked).toBe(true)
        expect(wrapSafety.goggleAspectRatio).toBe(1)

        await scrollAndSettle(page, contactScrollY + 235, 24, 24)
        const peekSafety = await measureStageSafety(page)
        expect(peekSafety.phase).toBe('peek')
        expect(peekSafety.cracked).toBe(true)
        expect(peekSafety.bridgeTiltDeg).toBeGreaterThan(6)
        expect(peekSafety.minGlobalAlpha).toBe(1)

        // 4. Scroll back up to y = 0 snaps goggles cleanly back whole with zero leaked particles
        await scrollAndSettle(page, 0, 30, 40)
        const repairedSafety = await measureStageSafety(page)
        expect(repairedSafety.phase).toBe('rest')
        expect(repairedSafety.cracked).toBe(false)
        expect(repairedSafety.bridgeTiltDeg).toBe(0)
        expect(repairedSafety.activeSweatDrops).toBe(0)
        expect(repairedSafety.goggleAspectRatio).toBe(1)
        expect(repairedSafety.minGlobalAlpha).toBe(1)
      } finally {
        await context.close()
      }
    })
  }, 30_000)

  it('squishes and physically tucks at globalAlpha === 1.0 with 0px overflow and 0px occlusion on 1024x768 and 390x844', async () => {
    await withSiteServer(async (origin) => {
      const browser = await browserReady
      const narrowViewports = [
        { width: 1024, height: 768 },
        { width: 390, height: 844 },
      ] as const

      for (const viewport of narrowViewports) {
        const context = await browser.newContext({ viewport })
        try {
          const page = await context.newPage()
          await page.goto(origin + '/', { waitUntil: 'networkidle' })
          await page.waitForTimeout(150)
          await page.evaluate(() => {
            const testWindow = window as TestWindow
            testWindow.__foggyControl?.setManual(true)
          })

          const contactScrollY = await getContactScrollY(page)
          const sampleScrollYs = [0, contactScrollY + 34, contactScrollY + 62, contactScrollY + 145]

          for (const targetY of sampleScrollYs) {
            await scrollAndSettle(page, targetY, targetY === 0 ? 5 : 25)
            const safety = await measureStageSafety(page)
            expect(safety.goggleAspectRatio).toBe(1)
            expect(safety.tuckAlpha).toBe(1)
            expect(safety.minGlobalAlpha).toBe(1)
            expect(safety.overflowPx).toBe(0)
            expect(safety.headerClipPx).toBe(0)
            expect(safety.promptNodeOverlapCount).toBe(0)
            expect(safety.phase).not.toBe('wrap')
            expect(safety.phase).not.toBe('peek')
          }

          const finalSafety = await measureStageSafety(page)
          expect(finalSafety.phase).toBe('tuck')
          expect(finalSafety.cracked).toBe(true)
          expect(finalSafety.tuckAlpha).toBe(1)
          expect(finalSafety.minGlobalAlpha).toBe(1)
          expect(finalSafety.isVisible).toBe(false)
        } finally {
          await context.close()
        }
      }
    })
  }, 30_000)

  it('keeps Foggy strictly rim-anchored with zero-opacity tuck across phone and iPhone Duo viewports (390x844, 430x932, 871x553, 768x1024)', async () => {
    await withSiteServer(async (origin) => {
      const browser = await browserReady
      const mobileViewports = [
        { width: 390, height: 844 },
        { width: 430, height: 932 },
        { width: 871, height: 553 },
        { width: 768, height: 1024 },
      ] as const

      for (const viewport of mobileViewports) {
        const context = await browser.newContext({ viewport })
        try {
          const page = await context.newPage()
          await page.goto(origin + '/', { waitUntil: 'networkidle' })
          await page.waitForTimeout(150)

          const mobileStageAudit = await page.evaluate(() => {
            const mobileCanvas = document.getElementById('foggy-mobile-canvas')
            const desktopCanvas = document.getElementById('foggy-stage-canvas')
            return {
              hasMobileCanvas: mobileCanvas !== null,
              mobilePosition: mobileCanvas ? getComputedStyle(mobileCanvas).position : '',
              mobileDisplay: mobileCanvas ? getComputedStyle(mobileCanvas).display : '',
              mobilePointerEvents: mobileCanvas ? getComputedStyle(mobileCanvas).pointerEvents : '',
              mobileAriaHidden: mobileCanvas?.getAttribute('aria-hidden') ?? '',
              desktopDisplay: desktopCanvas ? getComputedStyle(desktopCanvas).display : '',
              inlineStyleCount: document.querySelectorAll('[style]').length,
            }
          })
          expect(mobileStageAudit).toEqual({
            hasMobileCanvas: true,
            mobilePosition: 'absolute',
            mobileDisplay: 'block',
            mobilePointerEvents: 'none',
            mobileAriaHidden: 'true',
            desktopDisplay: 'none',
            inlineStyleCount: 0,
          })

          await page.evaluate(() => {
            const testWindow = window as TestWindow
            testWindow.__foggyControl?.setManual(true)
          })

          const measureRimDelta = () =>
            page.evaluate(() => {
              const anchor = document.querySelector('.hero-mascot')?.getBoundingClientRect()
              const metrics = (window as TestWindow).__foggyMetrics
              if (!anchor || !metrics) return 999
              const expectedTopY = anchor.top + (84 / 512) * anchor.width
              return Number((metrics.bodyTopY - expectedTopY).toFixed(2))
            })

          const contactScrollY = await getContactScrollY(page)
          const restRimDelta = await measureRimDelta()

          // Fast touch-scroll simulation before header contact must stay pixel-locked on the rim
          const preContactTargetY = Math.round(contactScrollY * 0.6)
          for (let stepIndex = 1; stepIndex <= 3; stepIndex += 1) {
            const nextY = Math.round((preContactTargetY * stepIndex) / 3)
            await page.evaluate((scrollY) => {
              window.scrollTo({ top: scrollY, behavior: 'instant' })
              const testWindow = window as TestWindow
              testWindow.__foggyControl?.step(1 / 60)
            }, nextY)
            const currentRimDelta = await measureRimDelta()
            expect(Math.abs(currentRimDelta - restRimDelta)).toBeLessThan(2.5)
          }

          // Header contact squishes, cracks right lens, and physically tucks at globalAlpha === 1.0
          for (const targetY of [contactScrollY + 38, contactScrollY + 145]) {
            await scrollAndSettle(page, targetY, 20)
            const safety = await measureStageSafety(page)
            expect(safety.goggleAspectRatio).toBe(1)
            expect(safety.tuckAlpha).toBe(1)
            expect(safety.minGlobalAlpha).toBe(1)
            expect(safety.overflowPx).toBe(0)
            expect(safety.headerClipPx).toBe(0)
            expect(safety.promptNodeOverlapCount).toBe(0)
            expect(safety.phase).not.toBe('wrap')
            expect(safety.phase).not.toBe('peek')
          }

          const tuckedSafety = await measureStageSafety(page)
          expect(tuckedSafety.phase).toBe('tuck')
          expect(tuckedSafety.cracked).toBe(true)
          expect(tuckedSafety.tuckAlpha).toBe(1)
          expect(tuckedSafety.minGlobalAlpha).toBe(1)
          expect(tuckedSafety.isVisible).toBe(false)

          // Scroll back up cleanly restores rest pose and self-repairs goggles
          await scrollAndSettle(page, 0, 24, 40)
          const restoredSafety = await measureStageSafety(page)
          expect(restoredSafety.phase).toBe('rest')
          expect(restoredSafety.cracked).toBe(false)
          expect(restoredSafety.bridgeTiltDeg).toBe(0)
          expect(restoredSafety.activeSweatDrops).toBe(0)
          expect(restoredSafety.tuckAlpha).toBe(1)
          expect(restoredSafety.minGlobalAlpha).toBe(1)

          // Viewport-height resize (iOS address bar collapse/expand) keeps Foggy anchored
          await page.setViewportSize({ width: viewport.width, height: viewport.height - 96 })
          await page.waitForTimeout(50)
          await page.evaluate(() => {
            const testWindow = window as TestWindow
            testWindow.__foggyControl?.remeasure()
            testWindow.__foggyControl?.step(1 / 60)
          })
          const postResizeSafety = await measureStageSafety(page)
          expect(postResizeSafety.overflowPx).toBe(0)
          expect(postResizeSafety.phase).toBe('rest')
        } finally {
          await context.close()
        }
      }
    })
  }, 45_000)

  it('executes a calm head-first swimmer dive beneath #how-it-works with idle submerged rAF and clean reverse pop-out', async () => {
    await withSiteServer(async (origin) => {
      const browser = await browserReady
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const page = await context.newPage()
        await page.goto(origin + '/', { waitUntil: 'networkidle' })
        await page.waitForFunction(() => Boolean((window as TestWindow).__foggyMetrics))

        const pageAnchors = await page.evaluate(() => {
          const divider = document.getElementById('how-it-works')
          const pricing = document.getElementById('pricing')
          const maxScroll = document.documentElement.scrollHeight - window.innerHeight
          return {
            dividerTop: divider ? Math.round(divider.getBoundingClientRect().top + window.scrollY) : 1200,
            pricingTop: pricing ? Math.round(pricing.getBoundingClientRect().top + window.scrollY) : 1800,
            maxScroll,
          }
        })

        // Manual sweep through peek -> dive -> submerged to verify exact swimmer dive kinematics
        await page.evaluate(() => (window as TestWindow).__foggyControl?.setManual(true))
        const peekScrollY = Math.max(460, pageAnchors.dividerTop - 560)
        const submergedScrollY = Math.min(pageAnchors.maxScroll, pageAnchors.dividerTop + 140)
        const sweepTargets = Array.from({ length: 90 }, (_, index) =>
          Math.round((submergedScrollY * (index + 1)) / 90)
        )

        const stepScrollPoint = async (scrollY: number): Promise<FoggyMetrics> =>
          page.evaluate((targetY) => {
            window.scrollTo({ top: targetY, behavior: 'instant' })
            const control = (window as TestWindow).__foggyControl
            if (!control) throw new Error('Missing __foggyControl')
            return control.step(1 / 60)
          }, scrollY)

        const sweepSamples = await sweepTargets.reduce<Promise<readonly FoggyMetrics[]>>(
          async (accPromise, targetY) => {
            const previousSamples = await accPromise
            const nextSample = await stepScrollPoint(targetY)
            return [...previousSamples, nextSample]
          },
          Promise.resolve([])
        )

        const firstPeekIndex = sweepSamples.findIndex((sample) => sample.phase === 'peek')
        expect(firstPeekIndex).toBeGreaterThan(-1)
        const postPeekSamples = sweepSamples.slice(firstPeekIndex)
        const diveSamples = postPeekSamples.filter((sample) => sample.phase === 'dive')
        expect(diveSamples.length).toBeGreaterThan(2)

        const peakDivePitch = Math.max(...diveSamples.map((sample) => sample.pitchDeg))
        const maxPanicInPeekOrDive = Math.max(
          ...postPeekSamples
            .filter((sample) => sample.phase === 'peek' || sample.phase === 'dive')
            .map((sample) => sample.panicAmount)
        )
        const maxSweatInPeekOrDive = Math.max(
          ...postPeekSamples
            .filter((sample) => sample.phase === 'peek' || sample.phase === 'dive')
            .map((sample) => sample.activeSweatDrops)
        )
        const headerReSquishSamples = postPeekSamples.filter(
          (sample) =>
            sample.isVisible &&
            sample.phase !== 'submerged' &&
            (sample.phase === 'squish' || sample.bodyTopY <= sample.headerBottom + 2)
        )
        const minAlphaAcrossSweep = Math.min(...sweepSamples.map((sample) => sample.minGlobalAlpha))

        expect(peakDivePitch).toBeGreaterThanOrEqual(115)
        expect(peakDivePitch).toBeLessThanOrEqual(155)
        expect(maxPanicInPeekOrDive).toBe(0)
        expect(maxSweatInPeekOrDive).toBe(0)
        expect(headerReSquishSamples).toHaveLength(0)
        expect(minAlphaAcrossSweep).toBe(1)

        // Switch back to live rAF to verify idle submerged state (0 pixels, 0 rAF ticks) and reverse pop-out
        await page.evaluate(() => (window as TestWindow).__foggyControl?.setManual(false))
        await page.evaluate((targetY) => window.scrollTo({ top: targetY, behavior: 'instant' }), submergedScrollY)
        await page.waitForTimeout(300)

        const submergedBefore = await page.evaluate(() => {
          const metrics = (window as TestWindow).__foggyMetrics
          const canvas = document.getElementById('foggy-stage-canvas') as HTMLCanvasElement | null
          const ctx = canvas ? canvas.getContext('2d') : null
          const pixelData = ctx && canvas ? ctx.getImageData(0, 0, canvas.width, canvas.height).data : new Uint8ClampedArray()
          const nonTransparentPixels = pixelData.reduce(
            (count, channelValue, index) => (index % 4 === 3 && channelValue > 0 ? count + 1 : count),
            0
          )
          return {
            phase: metrics?.phase,
            isVisible: metrics?.isVisible,
            isRafIdle: metrics?.isRafIdle,
            rafTicks: metrics?.rafTicks ?? -1,
            nonTransparentPixels,
          }
        })
        await page.waitForTimeout(350)
        const submergedAfter = await page.evaluate(() => ({
          isRafIdle: (window as TestWindow).__foggyMetrics?.isRafIdle,
          rafTicks: (window as TestWindow).__foggyMetrics?.rafTicks ?? -1,
        }))

        expect(submergedBefore.phase).toBe('submerged')
        expect(submergedBefore.isVisible).toBe(false)
        expect(submergedBefore.isRafIdle).toBe(true)
        expect(submergedBefore.nonTransparentPixels).toBe(0)
        expect(submergedAfter.isRafIdle).toBe(true)
        expect(submergedAfter.rafTicks - submergedBefore.rafTicks).toBe(0)

        // Reverse scroll-up wakes rAF immediately and pops Foggy out with cracked right lens intact until y = 0
        await page.evaluate((targetY) => window.scrollTo({ top: targetY, behavior: 'instant' }), peekScrollY)
        await page.waitForTimeout(220)
        const popOutMetrics = await page.evaluate(() => (window as TestWindow).__foggyMetrics)
        expect(popOutMetrics?.phase).toBe('peek')
        expect(popOutMetrics?.isVisible).toBe(true)
        expect(popOutMetrics?.isRafIdle).toBe(false)
        expect(popOutMetrics?.cracked).toBe(true)

        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
        await page.waitForTimeout(320)
        const repairedMetrics = await page.evaluate(() => (window as TestWindow).__foggyMetrics)
        expect(repairedMetrics?.phase).toBe('rest')
        expect(repairedMetrics?.cracked).toBe(false)
        expect(repairedMetrics?.bridgeTiltDeg).toBe(0)
      } finally {
        await context.close()
      }
    })
  }, 30_000)

  it('swims Foggy out below the bottom CTA top border, waves in the CTA row, and tucks back on reverse scroll', async () => {
    await withSiteServer(async (origin) => {
      const browser = await browserReady
      const desktopViewports = [
        { width: 1440, height: 900 },
        { width: 1024, height: 768 },
      ] as const

      for (const viewport of desktopViewports) {
        const context = await browser.newContext({ viewport })
        try {
          const page = await context.newPage()
          const consoleErrors: string[] = []
          page.on('console', (message) => {
            if (message.type() === 'error') consoleErrors.push(message.text())
          })
          await page.addInitScript(() => {
            const testWindow = window as TestWindow
            testWindow.__cspViolations = []
            document.addEventListener('securitypolicyviolation', (event) => {
              const current = testWindow.__cspViolations ?? []
              testWindow.__cspViolations = [...current, event.violatedDirective]
            })
          })
          await page.goto(origin + '/', { waitUntil: 'networkidle' })
          await page.waitForFunction(() => Boolean((window as TestWindow).__foggyMetrics))
          await page.evaluate(() => (window as TestWindow).__foggyControl?.setManual(true))

          const maxScrollY = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)
          const sweepTargets = Array.from({ length: 120 }, (_, index) => Math.round((maxScrollY * (index + 1)) / 120))

          const sweepSamples = await sweepTargets.reduce<
            Promise<
              readonly {
                readonly metrics: FoggyMetrics
                readonly overlapPixels: number
                readonly pixelsAboveCtaBorder: number
                readonly overflowPx: number
              }[]
            >
          >(async (accPromise, targetY) => {
            const previousSamples = await accPromise
            const nextSample = await page.evaluate((scrollY) => {
              window.scrollTo({ top: scrollY, behavior: 'instant' })
              const control = (window as TestWindow).__foggyControl
              if (!control) throw new Error('Missing __foggyControl')
              for (let frameIndex = 0; frameIndex < 8; frameIndex += 1) control.step(1 / 60)
              const metrics = control.step(1 / 60)
              const canvas = document.getElementById('foggy-stage-canvas') as HTMLCanvasElement | null
              const canvasContext = canvas ? canvas.getContext('2d') : null
              const pixelData =
                canvas && canvasContext ? canvasContext.getImageData(0, 0, canvas.width, canvas.height).data : null
              const devicePixelRatio = canvas ? canvas.width / window.innerWidth : 1
              const ctaRects = ['.closing-title', '.closing-subline', '.closing-inner a'].map((selector) =>
                document.querySelector(selector)?.getBoundingClientRect(),
              )
              const isCtaPhase = metrics.phase === 'ctaSwimOut' || metrics.phase === 'ctaWave'
              const paintedPixelFlags = pixelData
                ? Array.from({ length: pixelData.length / 4 }, (_, pixelIndex) => pixelData[pixelIndex * 4 + 3] > 0)
                : []
              const overlapPixels = paintedPixelFlags.filter((isPainted, pixelIndex) => {
                if (!isPainted || !canvas) return false
                const x = (pixelIndex % canvas.width) / devicePixelRatio
                const y = Math.floor(pixelIndex / canvas.width) / devicePixelRatio
                return ctaRects.some(
                  (rect) => rect !== undefined && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
                )
              }).length
              const pixelsAboveCtaBorder = paintedPixelFlags.filter((isPainted, pixelIndex) => {
                if (!isPainted || !canvas || !isCtaPhase || metrics.ctaDividerViewportY === null) return false
                const y = Math.floor(pixelIndex / canvas.width) / devicePixelRatio
                return y < metrics.ctaDividerViewportY
              }).length
              return {
                metrics,
                overlapPixels,
                pixelsAboveCtaBorder,
                overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
              }
            }, targetY)
            return [...previousSamples, nextSample]
          }, Promise.resolve([]))

          const phasesInOrder = sweepSamples.map((sample) => sample.metrics.phase)
          const firstSwimOutIndex = phasesInOrder.indexOf('ctaSwimOut')
          const firstWaveIndex = phasesInOrder.indexOf('ctaWave')
          expect(firstSwimOutIndex).toBeGreaterThan(-1)
          expect(firstWaveIndex).toBeGreaterThan(firstSwimOutIndex)
          expect(phasesInOrder[phasesInOrder.length - 1]).toBe('ctaWave')

          const ctaSamples = sweepSamples.filter(
            (sample) => sample.metrics.phase === 'ctaSwimOut' || sample.metrics.phase === 'ctaWave',
          )
          const middleSamples = sweepSamples.slice(0, firstSwimOutIndex).filter((sample) => sample.metrics.phase !== 'rest')
          expect(middleSamples.every((sample) => sample.metrics.phase !== 'ctaWave')).toBe(true)
          expect(Math.max(...ctaSamples.map((sample) => sample.overlapPixels))).toBe(0)
          expect(Math.max(...ctaSamples.map((sample) => sample.pixelsAboveCtaBorder))).toBe(0)
          expect(Math.max(...sweepSamples.map((sample) => sample.overflowPx))).toBe(0)
          expect(Math.min(...sweepSamples.map((sample) => sample.metrics.minGlobalAlpha))).toBe(1)
          expect(Math.max(...ctaSamples.map((sample) => sample.metrics.panicAmount))).toBe(0)
          expect(Math.max(...ctaSamples.map((sample) => sample.metrics.activeSweatDrops))).toBe(0)
          expect(ctaSamples.every((sample) => sample.metrics.cracked)).toBe(true)
          expect(Math.max(...ctaSamples.map((sample) => sample.metrics.waveFactor))).toBe(1)

          const cspViolations = await page.evaluate(() => (window as TestWindow).__cspViolations ?? [])
          expect(cspViolations).toEqual([])
          expect(consoleErrors).toEqual([])
        } finally {
          await context.close()
        }
      }

      const liveContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        const page = await liveContext.newPage()
        await page.goto(origin + '/', { waitUntil: 'networkidle' })
        await page.waitForFunction(() => Boolean((window as TestWindow).__foggyMetrics))
        const anchors = await page.evaluate(() => {
          const divider = document.getElementById('how-it-works')
          return {
            dividerTop: divider ? Math.round(divider.getBoundingClientRect().top + window.scrollY) : 1200,
            maxScroll: document.documentElement.scrollHeight - window.innerHeight,
          }
        })

        const readIdleSnapshot = () =>
          page.evaluate(() => {
            const metrics = (window as TestWindow).__foggyMetrics
            const canvas = document.getElementById('foggy-stage-canvas') as HTMLCanvasElement | null
            const canvasContext = canvas ? canvas.getContext('2d') : null
            const pixelData =
              canvas && canvasContext ? canvasContext.getImageData(0, 0, canvas.width, canvas.height).data : new Uint8ClampedArray()
            const nonTransparentPixels = pixelData.reduce(
              (count, channelValue, index) => (index % 4 === 3 && channelValue > 0 ? count + 1 : count),
              0,
            )
            return {
              phase: metrics?.phase,
              isRafIdle: metrics?.isRafIdle,
              rafTicks: metrics?.rafTicks ?? -1,
              nonTransparentPixels,
            }
          })

        const approachSteps = 24
        for (let stepIndex = 1; stepIndex <= approachSteps; stepIndex += 1) {
          const targetY = Math.round(((anchors.dividerTop + 140) * stepIndex) / approachSteps)
          await page.evaluate((scrollY) => window.scrollTo({ top: scrollY, behavior: 'instant' }), targetY)
          await page.waitForTimeout(40)
        }
        await page.waitForTimeout(350)
        const submergedBefore = await readIdleSnapshot()
        await page.waitForTimeout(350)
        const submergedAfter = await readIdleSnapshot()
        expect(submergedBefore.phase).toBe('submerged')
        expect(submergedBefore.isRafIdle).toBe(true)
        expect(submergedBefore.nonTransparentPixels).toBe(0)
        expect(submergedAfter.rafTicks - submergedBefore.rafTicks).toBe(0)

        const cdp = await liveContext.newCDPSession(page)
        await cdp.send('Tracing.start', {
          categories: 'devtools.timeline,disabled-by-default-devtools.timeline',
          transferMode: 'ReturnAsStream',
        })
        const frameTimesMs: number[] = []
        const downSteps = 48
        for (let stepIndex = 1; stepIndex <= downSteps; stepIndex += 1) {
          const targetY = Math.round(
            anchors.dividerTop + 140 + ((anchors.maxScroll - anchors.dividerTop - 140) * stepIndex) / downSteps,
          )
          const frameMs = await page.evaluate((scrollY) => {
            window.scrollTo({ top: scrollY, behavior: 'instant' })
            return new Promise<number>((resolveFrame) => {
              requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                  resolveFrame((window as TestWindow).__foggyMetrics?.lastFrameMs ?? 0)
                })
              })
            })
          }, targetY)
          frameTimesMs.push(frameMs)
        }
        await page.waitForTimeout(1500)
        const waveMetrics = await page.evaluate(() => (window as TestWindow).__foggyMetrics)
        expect(waveMetrics?.phase).toBe('ctaWave')
        expect(waveMetrics?.isVisible).toBe(true)
        expect(waveMetrics?.isRafIdle).toBe(false)
        expect(waveMetrics?.cracked).toBe(true)

        const traceEvents = await new Promise<readonly { readonly name?: string }[]>((resolveTrace) => {
          cdp.once('Tracing.tracingComplete', async (event) => {
            const chunks: string[] = []
            let reachedEnd = false
            while (!reachedEnd) {
              const readResult = await cdp.send('IO.read', { handle: event.stream ?? '' })
              chunks.push(readResult.data)
              reachedEnd = Boolean(readResult.eof)
            }
            await cdp.send('IO.close', { handle: event.stream ?? '' })
            const parsed = JSON.parse(chunks.join('')) as { traceEvents?: readonly { readonly name?: string }[] }
            resolveTrace(parsed.traceEvents ?? [])
          })
          void cdp.send('Tracing.end')
        })
        const layoutEventCount = traceEvents.filter((event) => event.name === 'Layout').length
        const avgFrameMs = frameTimesMs.reduce((sum, value) => sum + value, 0) / frameTimesMs.length
        expect(layoutEventCount).toBe(0)
        expect(avgFrameMs).toBeLessThan(4)

        await page.evaluate((targetY) => window.scrollTo({ top: targetY, behavior: 'instant' }), anchors.dividerTop + 140)
        await page.waitForTimeout(700)
        const tuckedBack = await readIdleSnapshot()
        expect(tuckedBack.phase).toBe('submerged')
        expect(tuckedBack.isRafIdle).toBe(true)
        expect(tuckedBack.nonTransparentPixels).toBe(0)

        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
        await page.waitForTimeout(900)
        const repairedMetrics = await page.evaluate(() => (window as TestWindow).__foggyMetrics)
        expect(repairedMetrics?.phase).toBe('rest')
        expect(repairedMetrics?.cracked).toBe(false)
        expect(repairedMetrics?.bridgeTiltDeg).toBe(0)
      } finally {
        await liveContext.close()
      }

      const narrowContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
      try {
        const page = await narrowContext.newPage()
        await page.goto(origin + '/', { waitUntil: 'networkidle' })
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
        await page.waitForTimeout(300)
        const narrowBottom = await page.evaluate(() => ({
          phase: (window as TestWindow).__foggyMetrics?.phase,
          overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        }))
        expect(narrowBottom.phase).toBe('tuck')
        expect(narrowBottom.overflowPx).toBe(0)
      } finally {
        await narrowContext.close()
      }
    })
  }, 90_000)

  it('hides the canvas stage and shows the static mascot image under prefers-reduced-motion: reduce', async () => {
    await withSiteServer(async (origin) => {
      const browser = await browserReady
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        reducedMotion: 'reduce',
      })
      try {
        const page = await context.newPage()
        await page.goto(origin + '/', { waitUntil: 'networkidle' })
        await page.waitForTimeout(150)

        const reducedState = await page.evaluate(() => {
          const canvas = document.getElementById('foggy-stage-canvas')
          const staticMascot = document.querySelector('.hero-mascot')
          if (!canvas || !staticMascot) {
            return { canvasDisplay: '', mascotOpacity: 0, mascotDisplay: '', hasActiveClass: true }
          }
          const canvasStyle = getComputedStyle(canvas)
          const mascotStyle = getComputedStyle(staticMascot)
          return {
            canvasDisplay: canvasStyle.display,
            mascotOpacity: parseFloat(mascotStyle.opacity),
            mascotDisplay: mascotStyle.display,
            hasActiveClass: document.documentElement.classList.contains('foggy-softbody-active'),
          }
        })

        expect(reducedState.canvasDisplay).toBe('none')
        expect(reducedState.mascotDisplay).toBe('block')
        expect(reducedState.mascotOpacity).toBe(1)
        expect(reducedState.hasActiveClass).toBe(false)
      } finally {
        await context.close()
      }
    })
  }, 20_000)
})

