import { createServer } from 'node:http'
import type { IncomingHttpHeaders, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, describe } from 'vitest'
import type {} from './networkHarness.js'

const TRACE = /^[0-9a-f]{32}$/
const INTERACTION = /^i_[a-z0-9]{24}$/

interface Fixture { readonly servers: readonly Server[]; readonly origin: string; readonly browser: Browser }
const seen = new Map<string, IncomingHttpHeaders>()
const state = { fixture: undefined as Fixture | undefined, page: undefined as Page | undefined }

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

function respond(response: ServerResponse, status: number, body = '{}', type = 'application/json') {
  response.writeHead(status, { 'content-type': type, 'access-control-allow-origin': '*' })
  response.end(body)
}

beforeAll(async () => {
  const bundled = await build({
    entryPoints: [fileURLToPath(new URL('./networkHarness.ts', import.meta.url))],
    bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent',
    alias: { '@foggle/core': fileURLToPath(new URL('../../core/src/index.ts', import.meta.url)) },
  })
  const script = bundled.outputFiles[0]!.text
  const otherServer = createServer((request, response) => {
    seen.set(`other${request.url}`, request.headers)
    respond(response, 200)
  })
  const otherOrigin = (await listen(otherServer)).replace('127.0.0.1', 'localhost')
  const routes = new Map<string, (response: ServerResponse) => unknown>([
    ['/', (response) => respond(response, 200, '<!doctype html><title>t</title><body><script src="/kit.js"><\/script>', 'text/html')],
    ['/kit.js', (response) => respond(response, 200, script, 'text/javascript')],
    ['/api/fail', (response) => respond(response, 503)],
    ['/api/limited', (response) => respond(response, 429)],
    ['/api/drop', (response) => response.socket?.destroy()],
    ['/api/slow', (response) => setTimeout(() => respond(response, 200), 300)],
    ['/api/redirect', (response) => response.writeHead(302, { location: `${otherOrigin}/landing` }).end()],
  ])
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0]!
    seen.set(path, request.headers)
    ;(routes.get(path) ?? ((fallback) => respond(fallback, 200)))(response)
  })
  const origin = await listen(server)
  state.fixture = { servers: [server, otherServer], origin, browser: await chromium.launch() }
}, 60_000)

afterAll(async () => {
  await state.fixture?.browser.close()
  state.fixture?.servers.forEach((server) => {
    server.closeAllConnections()
    server.close()
  })
})

beforeEach(async () => {
  seen.clear()
  const page = await state.fixture!.browser.newPage()
  state.page = page
  await page.route(/^https:\/\//, (route) => {
    const url = route.request().url()
    seen.set(url, route.request().headers())
    return route.fulfill({ status: url.includes('flaky') ? 503 : 200, body: '{}', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } })
  })
  await page.goto(state.fixture!.origin)
})

afterEach(() => state.page?.close())

function inPage<Result, Argument = undefined>(scenario: (argument: Argument) => Result | Promise<Result>, argument?: Argument): Promise<Result> {
  return state.page!.evaluate(scenario as (argument: unknown) => Promise<Result>, argument)
}

const headersSeen = (path: string) => seen.get(path) ?? {}

describe('capture', () => {
  it('records fetch and XMLHttpRequest outcomes without query strings', async () => {
    const recorded = await inPage(async () => {
      const kit = window.networkTestKit
      const tracker = kit.track()
      await fetch('/api/fail?token=hidden#part', { method: 'POST', body: 'private body', headers: { authorization: 'Bearer hidden' } })
      await kit.sendXml('/api/limited?token=hidden', undefined, 'PUT')
      await fetch('/api/drop').catch(() => undefined)
      await kit.sendXml('/api/drop')
      await kit.sendXml('/api/slow', (request) => { request.timeout = 30 })
      await kit.sendXml('/api/slow', (request) => setTimeout(() => request.abort(), 30))
      await fetch('/api/slow', { signal: AbortSignal.timeout(30) }).catch(() => undefined)
      await fetch('/api/slow', { signal: AbortSignal.abort('custom reason') }).catch(() => undefined)
      await fetch(new URL('/api/from-url', location.href))
      await fetch('data:text/plain,hidden')
      await fetch(URL.createObjectURL(new Blob(['hidden'])))
      return tracker.calls()
    })
    expect(recorded.map(({ properties }) => [properties.dependencyPathTemplate, properties.dependencyOutcome])).toEqual([
      ['/api/fail', 'http_error'], ['/api/limited', 'rate_limited'], ['/api/drop', 'network_error'], ['/api/drop', 'network_error'],
      ['/api/slow', 'timed_out'], ['/api/slow', 'aborted'], ['/api/slow', 'timed_out'], ['/api/slow', 'aborted'], ['/api/from-url', 'succeeded'],
    ])
    expect(recorded[0]).toMatchObject({ envelope: { session: 's_original' }, properties: { dependencyHost: 'internal', httpMethod: 'POST', httpStatusCode: 503, route: '/checkout/:identifier', executionOrigin: 'browser', correlationSource: 'none', responseVisibility: 'visible' } })
    expect(recorded[1]!.properties.httpMethod).toBe('PUT')
    expect(JSON.stringify(recorded)).not.toMatch(/hidden|private/)
  })

  it('marks opaque responses', async () => {
    const recorded = await inPage(async () => {
      const tracker = window.networkTestKit.track()
      await fetch('https://cdn.example.org/pixel', { mode: 'no-cors' })
      await fetch('/api/redirect', { redirect: 'manual' })
      return tracker.properties()
    })
    expect(recorded.map((call) => [call.dependencyOutcome, call.responseVisibility, call.httpStatusCode])).toEqual([['succeeded', 'opaque', undefined], ['succeeded', 'opaque', undefined]])
  })

  it('keeps app fetch behavior identical', async () => {
    const result = await inPage(async () => {
      const kit = window.networkTestKit
      const stub = kit.stubFetch()
      Object.defineProperty(stub.response, 'clone', { value: () => { throw new Error('cloned') } })
      kit.track({ pathNormalizer: (_host, path) => { if (path === '/throws') throw new Error('boom'); return path } })
      const same = (await fetch('/fine')) === stub.response
      const untouched = {}
      await fetch('/throws', untouched)
      return { same, forwardedUntouched: stub.forwarded()[1]![1] === untouched, arity: stub.forwarded()[0]!.length }
    })
    expect(result).toEqual({ same: true, forwardedUntouched: true, arity: 1 })
  })

  it('rethrows the identical error', async () => {
    const same = await inPage(async () => {
      const failure = new Error('offline')
      window.networkTestKit.stubFetch({ failure })
      window.networkTestKit.track()
      return fetch('/x').catch((error: unknown) => error === failure)
    })
    expect(same).toBe(true)
  })

  it('restores globals after the last uninstall only', async () => {
    const result = await inPage(async () => {
      const kit = window.networkTestKit
      const stub = kit.stubFetch()
      const open = XMLHttpRequest.prototype.open
      const first = kit.track()
      const second = kit.track()
      first.uninstall()
      first.uninstall()
      await fetch('/x')
      const stillWrapped = window.fetch !== stub.original
      second.uninstall()
      return { stillWrapped, restored: window.fetch === stub.original && XMLHttpRequest.prototype.open === open, counts: [first.calls().length, second.calls().length] }
    })
    expect(result).toEqual({ stillWrapped: true, restored: true, counts: [0, 1] })
  })

  it('leaves a foreign wrapper in place and goes inactive', async () => {
    const result = await inPage(async () => {
      const kit = window.networkTestKit
      kit.stubFetch()
      const tracker = kit.track()
      const inner = window.fetch
      const foreign = ((...fetchArguments: Parameters<typeof fetch>) => inner(...fetchArguments)) as typeof fetch
      window.fetch = foreign
      tracker.uninstall()
      await fetch('/x')
      return { kept: window.fetch === foreign, count: tracker.calls().length }
    })
    expect(result).toEqual({ kept: true, count: 0 })
  })
})

describe('host policy', () => {
  it('records third parties host-only unless listed or templated', async () => {
    const recorded = await inPage(async () => {
      const tracker = window.networkTestKit.track({
        firstPartyDependencyHosts: ['api.firstparty.com'],
        dependencyPathTemplates: { 'api.stripe.com': ['/v1/charges/:charge'] },
        ignoredDependencyHosts: ['ignored.example.com'],
        serviceNameOverrides: { 'billing.example.com': 'Billing API' },
      })
      await fetch('https://production.plaid.com/link/token/create')
      await fetch('https://api.firstparty.com/orders/998877')
      await fetch('https://api.stripe.com/v1/charges/abc')
      await fetch('https://api.stripe.com/v1/unknown')
      await fetch('https://ignored.example.com/a')
      await fetch('https://billing.example.com/a')
      return tracker.properties().map((call) => [call.dependencyServiceName, call.dependencyPathTemplate])
    })
    expect(recorded).toEqual([['Plaid', '/'], ['api.firstparty.com', '/orders/:identifier'], ['Stripe', '/v1/charges/:charge'], ['Stripe', '/:unmatched'], ['Billing API', '/']])
  })
})

describe('causal window', () => {
  it('inherits CSPRNG identifiers for clicks, submits, and keyboard activation', async () => {
    const result = await inPage(async () => {
      const kit = window.networkTestKit
      const counter = kit.spyOnRandomValues(0)
      const tracker = kit.track()
      kit.click()
      await fetch('/api/one')
      await kit.sendXml('/api/two')
      document.dispatchEvent(new Event('submit'))
      await fetch('/api/three')
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      await fetch('/api/four')
      return { calls: tracker.properties(), randomCalls: counter() }
    })
    const [one, two, three, four] = result.calls
    expect(one).toMatchObject({ correlationSource: 'client_causal_window' })
    expect(one!.traceIdentifier).toMatch(TRACE)
    expect(one!.interactionIdentifier).toMatch(INTERACTION)
    expect(two!.traceIdentifier).toBe(one!.traceIdentifier)
    expect(new Set([one, three, four].map((call) => call!.traceIdentifier)).size).toBe(3)
    expect(result.randomCalls).toBeGreaterThanOrEqual(6)
  })

  it('regenerates all-zero identifiers', async () => {
    const properties = await inPage(async () => {
      window.networkTestKit.spyOnRandomValues(1)
      const tracker = window.networkTestKit.track()
      window.networkTestKit.click()
      await fetch('/api/one')
      return tracker.properties()[0]
    })
    expect(properties!.interactionIdentifier).toMatch(INTERACTION)
    expect(properties!.interactionIdentifier).not.toBe(`i_${'0'.repeat(24)}`)
  })

  it('drops the link after the window, a route change, or a reset', async () => {
    const sources = await inPage(async () => {
      const kit = window.networkTestKit
      const tracker = kit.track({ correlationWindowMilliseconds: 99_999 })
      kit.click()
      kit.advanceClock(10_001)
      await fetch('/api/a')
      kit.click()
      tracker.change({ route: '/elsewhere' })
      await fetch('/api/b')
      tracker.change({ route: '/checkout/12345' })
      await fetch('/api/c')
      kit.click()
      tracker.change({ generation: 1 })
      await fetch('/api/d')
      return tracker.properties().map((call) => call.correlationSource)
    })
    expect(sources).toEqual(['none', 'none', 'none', 'none'])
  })
})

describe('trace propagation', () => {
  it('sends no headers by default', async () => {
    await inPage(async () => {
      window.networkTestKit.track()
      window.networkTestKit.click()
      await fetch('/api/plain')
    })
    expect(Object.keys(headersSeen('/api/plain')).filter((name) => /foggle|traceparent/.test(name))).toEqual([])
  })

  it('attaches only trace headers to exact origin and path prefix', async () => {
    const result = await inPage(async () => {
      const kit = window.networkTestKit
      const tracker = kit.track({ propagateTraceTargets: [{ origin: location.origin, pathPrefix: '/api' }, { origin: 'https://api.partner.com', pathPrefix: '/v1' }] })
      kit.click()
      const callerHeaders = new Headers({ authorization: 'Bearer kept' })
      await fetch('/api', { headers: callerHeaders })
      await fetch(new Request('/api/request', { method: 'POST', body: 'x', headers: { authorization: 'Bearer kept' } }))
      await kit.sendXml('/api/xml')
      await fetch('/apix')
      await fetch('https://api.partner.com/v1/items')
      await fetch('https://api.partner.com.evil.com/v1/items')
      await fetch('https://api.partner.com:8443/v1/items')
      await fetch('https://api.partner.com/v1/nocors', { mode: 'no-cors' })
      return { callerNames: [...callerHeaders.keys()], first: tracker.properties()[0] }
    })
    expect(result.callerNames).toEqual(['authorization'])
    ;['/api', '/api/request', '/api/xml', 'https://api.partner.com/v1/items'].forEach((path) => {
      expect(headersSeen(path)['x-foggle-trace-identifier']).toBe(result.first!.traceIdentifier)
      expect(headersSeen(path)['x-foggle-interaction-identifier']).toBe(result.first!.interactionIdentifier)
      expect(JSON.stringify(headersSeen(path))).not.toMatch(/s_original|session/)
      expect(headersSeen(path).traceparent).toBeUndefined()
    })
    expect(headersSeen('/api').authorization).toBe('Bearer kept')
    expect(headersSeen('/api/request').authorization).toBe('Bearer kept')
    ;['/apix', 'https://api.partner.com.evil.com/v1/items', 'https://api.partner.com:8443/v1/items', 'https://api.partner.com/v1/nocors'].forEach((path) => {
      expect(seen.has(path)).toBe(true)
      expect(headersSeen(path)['x-foggle-trace-identifier']).toBeUndefined()
    })
  })

  it('rejects unsafe targets', async () => {
    const forwarded = await inPage(async () => {
      const kit = window.networkTestKit
      const stub = kit.stubFetch()
      kit.track({ propagateTraceTargets: [
        'https://*.example.com', 'https://user@example.com', 'https://example.com/api', 'https://example.com?x=1', 'null', 'http://example.com', 'https://example.com#x',
      ].map((origin) => ({ origin, pathPrefix: '/' })).concat([{ origin: 'https://example.com', pathPrefix: 'api' }]) })
      await fetch('https://example.com/api')
      await fetch('http://example.com/api')
      return stub.forwarded().map((call) => call.length)
    })
    expect(forwarded).toEqual([1, 1])
  })

  it('adds traceparent on request and never overwrites one', async () => {
    const existing = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01'
    await inPage(async (preset) => {
      const kit = window.networkTestKit
      kit.track({ propagateTraceTargets: [{ origin: location.origin, pathPrefix: '/' }], traceHeaderFormat: 'w3c_traceparent', traceparentSampledFlag: '01' })
      await fetch('/api/new')
      await fetch('/api/kept', { headers: { traceparent: preset } })
      await kit.sendXml('/api/kept-xml', (request) => request.setRequestHeader('Traceparent', preset))
    }, existing)
    expect(headersSeen('/api/new').traceparent).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/)
    expect(headersSeen('/api/kept').traceparent).toBe(existing)
    expect(headersSeen('/api/kept-xml').traceparent).toBe(existing)
  })

  it('documents residual exposure: a cross-origin redirect carries the trace header', async () => {
    await inPage(async () => {
      window.networkTestKit.track({ propagateTraceTargets: [{ origin: location.origin, pathPrefix: '/api' }] })
      await fetch('/api/redirect')
    })
    expect(headersSeen('other/landing')['x-foggle-trace-identifier']).toMatch(TRACE)
    expect(JSON.stringify(headersSeen('other/landing'))).not.toContain('s_original')
  })
})

describe('consent, identity, and redaction', () => {
  it.each([{ consent: false }, { generation: 1 }, { session: 's_next' }])('drops an in-flight call after %o', async (change) => {
    const count = await inPage(async (update) => {
      const kit = window.networkTestKit
      const stub = kit.stubFetch({ deferred: true })
      const tracker = kit.track()
      const pending = fetch('/x')
      const pendingXml = kit.sendXml('/api/slow')
      tracker.change(update)
      stub.release()
      await Promise.all([pending, pendingXml])
      return tracker.calls().length
    }, change)
    expect(count).toBe(0)
  })

  it('records and attaches nothing without consent', async () => {
    const count = await inPage(async () => {
      const tracker = window.networkTestKit.track({ propagateTraceTargets: [{ origin: location.origin, pathPrefix: '/' }] })
      tracker.change({ consent: false })
      await fetch('/api/denied')
      tracker.change({ consent: true })
      return tracker.calls().length
    })
    expect(count).toBe(0)
    expect(seen.has('/api/denied')).toBe(true)
    expect(headersSeen('/api/denied')['x-foggle-trace-identifier']).toBeUndefined()
  })

  it('omits redacted fields from events and headers', async () => {
    const calls = await inPage(async () => {
      const kit = window.networkTestKit
      const tracker = kit.track({ propagateTraceTargets: [{ origin: location.origin, pathPrefix: '/' }], traceHeaderFormat: 'w3c_traceparent' })
      tracker.change({ redacted: ['session', 'traceIdentifier', 'route'] })
      kit.click()
      await fetch('/api/partial')
      tracker.change({ redacted: ['interactionIdentifier'] })
      kit.click()
      await fetch('/api/partial-two')
      return tracker.calls()
    })
    expect(calls[0]!.envelope).toEqual({})
    expect(calls[0]!.properties).not.toHaveProperty('traceIdentifier')
    expect(calls[0]!.properties).not.toHaveProperty('route')
    expect(headersSeen('/api/partial')['x-foggle-trace-identifier']).toBeUndefined()
    expect(headersSeen('/api/partial').traceparent).toBeUndefined()
    expect(headersSeen('/api/partial')['x-foggle-interaction-identifier']).toMatch(INTERACTION)
    expect(calls[1]!.properties).not.toHaveProperty('interactionIdentifier')
    expect(headersSeen('/api/partial-two')['x-foggle-interaction-identifier']).toBeUndefined()
  })
})

describe('ingest loop guard', () => {
  it('never tracks or annotates sink traffic', async () => {
    const count = await inPage(async () => {
      const kit = window.networkTestKit
      Object.defineProperty(navigator, 'sendBeacon', { value: undefined })
      const sinks = [
        kit.httpSink('/relative-ingest'),
        kit.beaconSink('/beacon-ingest'),
        kit.cloudSink({ endpoint: 'https://flaky-ingest.example.com/v1/events', writeKey: 'test-write-key', maxRetries: 2, retryBaseDelayMs: 1, onError: () => undefined }),
      ]
      const tracker = kit.track({ propagateTraceTargets: [{ origin: location.origin, pathPrefix: '/' }, { origin: 'https://flaky-ingest.example.com', pathPrefix: '/' }] })
      kit.click()
      await Promise.all(sinks.map((sink) => kit.flush(sink)))
      return tracker.calls().length
    })
    expect(count).toBe(0)
    ;['/relative-ingest', '/beacon-ingest', 'https://flaky-ingest.example.com/v1/events'].forEach((path) => {
      expect(seen.has(path)).toBe(true)
      expect(headersSeen(path)['x-foggle-trace-identifier']).toBeUndefined()
    })
  })
})

describe('volume caps', () => {
  it.each([
    [{ maximumDependencyCallsPerPage: 3 }, 5, 3],
    [{ maximumDependencyCallsPerMinute: 2 }, 5, 2],
    [{ maximumDependencyCallsPerMinute: 0 }, 3, 1],
    [{}, 70, 60],
    [{ maximumDependencyCallsPerMinute: 1000 }, 130, 120],
    [{ maximumDependencyCallsPerPage: 9000, maximumDependencyCallsPerMinute: 120 }, 650, 500],
  ])('enforces %o over %i calls', async (options, attempts, expected) => {
    const count = await inPage(async ({ chosen, total }) => {
      const kit = window.networkTestKit
      kit.stubFetch()
      const tracker = kit.track(chosen)
      await kit.repeatAcrossMinutes(total, '/x')
      return tracker.calls().length
    }, { chosen: options, total: attempts })
    expect(count).toBe(expected)
  })

  it('writes sampleRate when success sampling is on', async () => {
    const rates = await inPage(async () => {
      window.networkTestKit.fixMathRandom(0.01)
      const tracker = window.networkTestKit.track({ recordSucceededCalls: false })
      await fetch('/api/ok')
      await fetch('/api/fail')
      return tracker.calls().map((call) => call.envelope.sampleRate ?? null)
    })
    expect(rates).toEqual([0.1, null])
  })
})
