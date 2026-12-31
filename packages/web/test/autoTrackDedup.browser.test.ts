import { createServer } from 'node:http'
import type { Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type {} from './autoTrackDedupHarness.js'

interface Fixture { readonly server: Server; readonly origin: string; readonly browser: Browser }
const state = { fixture: undefined as Fixture | undefined, page: undefined as Page | undefined }

const PAGE_HTML = `<!doctype html>
<html>
  <head><title>Foggle Dedup Test</title></head>
  <body>
    <div data-foggle-slot="checkout" data-foggle-widget="checkout.cta" data-foggle-position="0" data-foggle-owner="commerce/checkout-pod">
      <button id="normal-btn" type="button" data-action="checkout.pay" data-foggle-label="Pay now">Pay now</button>
      <button id="stop-prop-btn" type="button" data-action="checkout.stop">Stop prop</button>
      <button id="manual-btn" type="button" data-action="checkout.manual">Manual handled</button>
    </div>
    <div data-foggle-ignore="true">
      <button id="ignored-btn" type="button" data-action="secret.click">Ignored</button>
    </div>
    <div data-foggle-mask="true">
      <button id="masked-btn" type="button" data-action="masked.click">Masked</button>
    </div>
    <script src="/kit.js"></script>
  </body>
</html>`

function respond(response: ServerResponse, status: number, body: string, type: string): void {
  response.writeHead(status, { 'content-type': type })
  response.end(body)
}

beforeAll(async () => {
  const bundled = await build({
    entryPoints: [fileURLToPath(new URL('./autoTrackDedupHarness.ts', import.meta.url))],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    logLevel: 'silent',
    alias: { '@foggle/core': fileURLToPath(new URL('../../core/src/index.ts', import.meta.url)) },
  })
  const script = bundled.outputFiles[0]!.text
  const server = createServer((request, response) => {
    if (request.url === '/kit.js') return respond(response, 200, script, 'text/javascript')
    return respond(response, 200, PAGE_HTML, 'text/html')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  state.fixture = { server, origin, browser: await chromium.launch() }
}, 60_000)

afterAll(async () => {
  await state.fixture?.browser.close()
  state.fixture?.server.closeAllConnections()
  state.fixture?.server.close()
})

beforeEach(async () => {
  const page = await state.fixture!.browser.newPage()
  state.page = page
  await page.goto(state.fixture!.origin)
})

afterEach(async () => {
  await state.page?.close()
})

describe('real-browser Playwright page.click() two-layer deterministic dedup', () => {
  it('emits exactly once on normal page.click(), even with two overlapping trackers', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker('commerce/platform')
      window.dedupKit.mountTracker('commerce/secondary')
    })

    await page.click('#normal-btn')
    await page.waitForTimeout(30)

    const events = await page.evaluate(() => window.dedupKit.events())
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      eventType: 'click',
      widgetId: 'checkout.cta',
      slotName: 'checkout',
      position: 0,
      owner: 'commerce/checkout-pod',
      properties: {
        source: 'auto',
        element: 'button',
        action: 'clicked',
        object_detail: 'checkout.pay',
        accessible_label: 'Pay now',
      },
    })
  })

  it('emits exactly once via setTimeout(0) fallback when a handler calls event.stopPropagation()', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker()
      document.getElementById('stop-prop-btn')?.addEventListener('click', (event) => {
        event.stopPropagation()
      })
    })

    await page.click('#stop-prop-btn')
    await page.waitForTimeout(30)

    const events = await page.evaluate(() => window.dedupKit.events())
    expect(events).toHaveLength(1)
    expect(events[0]?.properties.action).toBe('clicked')
    expect(events[0]?.properties.object_detail).toBe('checkout.stop')
  })

  it('releases finished stopPropagation events from the dispatch stack after fallback and pagehide', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker()
      document.getElementById('stop-prop-btn')?.addEventListener('click', (event) => {
        event.stopPropagation()
      })
    })

    await page.click('#stop-prop-btn')
    await page.click('#stop-prop-btn')
    await page.click('#stop-prop-btn')
    await page.waitForTimeout(40)

    const afterFallback = await page.evaluate(() =>
      window.dedupKit.readActiveDispatchEvents().map((event) => event.eventPhase),
    )
    expect(afterFallback).toEqual([])

    await page.evaluate(() => {
      window.dispatchEvent(new Event('pagehide'))
    })
    const afterPagehide = await page.evaluate(() =>
      window.dedupKit.readActiveDispatchEvents().map((event) => event.eventPhase),
    )
    expect(afterPagehide).toEqual([])
  })

  it('synchronously flushes pending stopPropagation click on pagehide with zero double-emit', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker()
      document.getElementById('stop-prop-btn')?.addEventListener('click', (event) => {
        event.stopPropagation()
        window.dispatchEvent(new Event('pagehide'))
      })
    })

    await page.click('#stop-prop-btn')
    await page.waitForTimeout(30)

    const events = await page.evaluate(() => window.dedupKit.events())
    expect(events).toHaveLength(1)
    expect(events[0]?.properties.action).toBe('clicked')
    expect(events[0]?.properties.object_detail).toBe('checkout.stop')
  })

  it('suppresses clicks inside data-foggle-ignore, masks data-foggle-mask, and deduplicates manual claims', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker()
      document.getElementById('manual-btn')?.addEventListener('click', (event) => {
        window.dedupKit.markManualInteractionForEvent(event)
      })
    })

    await page.click('#ignored-btn')
    await page.click('#manual-btn')
    await page.click('#masked-btn')
    await page.waitForTimeout(30)

    const events = await page.evaluate(() => window.dedupKit.events())
    expect(events).toHaveLength(1)
    expect(events[0]?.properties).toMatchObject({
      source: 'auto',
      element: 'masked',
      role: 'masked',
      action: 'masked',
    })
    expect(events[0]?.redacted).toEqual(['dom_redacted'])
  })

  it('tears down listeners and drops pending claims synchronously on revokeConsent() (F08)', async () => {
    const page = state.page!
    await page.evaluate(() => {
      const tracker = window.dedupKit.mountTracker()
      document.getElementById('stop-prop-btn')?.addEventListener('click', (event) => {
        event.stopPropagation()
        tracker.revokeConsent()
      })
    })

    await page.click('#stop-prop-btn')
    await page.click('#normal-btn')
    await page.waitForTimeout(30)

    const events = await page.evaluate(() => window.dedupKit.events())
    expect(events).toEqual([])
  })

  it('deduplicates when a later listener on the same click path calls track()', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker()
      const button = document.getElementById('normal-btn')
      button?.addEventListener('click', () => {
        ;(window as Window & { earlierListenerRan?: boolean }).earlierListenerRan = true
      })
      button?.addEventListener('click', () => {
        window.dedupKit.recordManual('manual_later')
      })
    })
    await page.click('#normal-btn')
    await page.waitForTimeout(40)
    const earlierListenerRan = await page.evaluate(
      () => (window as Window & { earlierListenerRan?: boolean }).earlierListenerRan === true,
    )
    const events = await page.evaluate(() => window.dedupKit.events())
    expect(earlierListenerRan).toBe(true)
    expect(events).toHaveLength(1)
    expect(events[0]?.properties.source).toBe('manual')
    expect(events[0]?.eventType).toBe('manual_later')
  })

  it('claims a synchronous manual track() inside a click handler so exactly one event is recorded', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker()
      document.getElementById('normal-btn')?.addEventListener('click', (event) => {
        window.dedupKit.recordManual('manual_sync')
      })
    })
    await page.click('#normal-btn')
    await page.waitForTimeout(40)
    const events = await page.evaluate(() => window.dedupKit.events())
    expect(events).toHaveLength(1)
    expect(events[0]?.properties.source).toBe('manual')
  })

  it('keeps a post-await manual track() as a distinct outcome beside the click attempt', async () => {
    const page = state.page!
    await page.evaluate(() => {
      window.dedupKit.mountTracker()
      document.getElementById('normal-btn')?.addEventListener('click', async () => {
        await Promise.resolve()
        await new Promise((resolve) => setTimeout(resolve, 0))
        window.dedupKit.recordManual('manual_outcome')
      })
    })
    await page.click('#normal-btn')
    await page.waitForTimeout(40)
    const events = await page.evaluate(() => window.dedupKit.events())
    expect(events).toHaveLength(2)
    expect(events.some((event) => event.properties.source === 'auto')).toBe(true)
    expect(events.some((event) => event.eventType === 'manual_outcome')).toBe(true)
  })

  it('installs zero listeners and records zero events when mounted without consent', async () => {
    const page = state.page!
    const installed = await page.evaluate(() => {
      const originalDocumentAdd = document.addEventListener.bind(document)
      const originalWindowAdd = window.addEventListener.bind(window)
      const counts = { document: 0, window: 0 }
      document.addEventListener = ((...args: Parameters<typeof document.addEventListener>) => {
        counts.document += 1
        return originalDocumentAdd(...args)
      }) as typeof document.addEventListener
      window.addEventListener = ((...args: Parameters<typeof window.addEventListener>) => {
        counts.window += 1
        return originalWindowAdd(...args)
      }) as typeof window.addEventListener
      window.dedupKit.setConsent(false)
      window.dedupKit.mountTracker('commerce/platform', false)
      return counts
    })
    await page.click('#normal-btn')
    await page.waitForTimeout(40)
    const events = await page.evaluate(() => window.dedupKit.events())
    expect(installed.document).toBe(0)
    expect(installed.window).toBe(0)
    expect(events).toEqual([])
  })

  it('follows a true -> false -> true consent toggle without capturing while consent is denied', async () => {
    const page = state.page!
    await page.evaluate(() => {
      const tracker = window.dedupKit.mountTracker()
      ;(window as Window & { consentTracker?: typeof tracker }).consentTracker = tracker
    })
    await page.click('#normal-btn')
    await page.waitForTimeout(40)
    const afterGrant = await page.evaluate(() => window.dedupKit.events().length)

    await page.evaluate(() => {
      window.dedupKit.setConsent(false)
      const tracker = (window as Window & { consentTracker?: { update: (configuration: { autoTrack: boolean; consent: () => boolean }) => void } }).consentTracker
      tracker?.update({ autoTrack: true, consent: () => false })
    })
    await page.click('#normal-btn')
    await page.waitForTimeout(40)
    const afterDeny = await page.evaluate(() => window.dedupKit.events().length)

    await page.evaluate(() => {
      window.dedupKit.setConsent(true)
      const tracker = (window as Window & { consentTracker?: { update: (configuration: { autoTrack: boolean; consent: () => boolean }) => void } }).consentTracker
      tracker?.update({ autoTrack: true, consent: () => true })
    })
    await page.click('#normal-btn')
    await page.waitForTimeout(40)
    const afterRegrant = await page.evaluate(() => window.dedupKit.events().length)

    expect(afterGrant).toBe(1)
    expect(afterDeny).toBe(1)
    expect(afterRegrant).toBe(2)
  })
})
