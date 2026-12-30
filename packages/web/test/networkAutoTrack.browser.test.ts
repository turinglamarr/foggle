import { createServer } from 'node:http'
import type { IncomingHttpHeaders, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import type { Browser, Page } from 'playwright'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type {} from './networkHarness.js'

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
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (!/^https?:/.test(url) || url.startsWith(state.fixture!.origin) || url.startsWith('http://localhost:')) return route.continue()
    seen.set(url, route.request().headers())
    return route.fulfill({
      status: url.includes('flaky') ? 503 : 200,
      body: '{}',
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
    })
  })
  await page.goto(state.fixture!.origin)
})

afterEach(() => state.page?.close())

function inPage<Result, Argument = undefined>(scenario: (argument: Argument) => Result | Promise<Result>, argument?: Argument): Promise<Result> {
  return state.page!.evaluate(scenario as (argument: unknown) => Promise<Result>, argument)
}

const headersSeen = (path: string) => seen.get(path) ?? {}

describe('capture (canonical header-free $dependency_call)', () => {
  it('records fetch and XMLHttpRequest outcomes without query strings, bodies, or headers', async () => {
    const recorded = await inPage(async () => {
      const kit = window.networkTestKit
      const tracker = kit.track({ flowNameByRoute: { '/checkout/:identifier': 'checkout' } })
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
    expect(recorded.map(({ properties }) => [properties.dependency_operation, properties.dependency_error_code])).toEqual([
      ['POST /api/fail', 'server_error'],
      ['PUT /api/limited', 'rate_limited'],
      ['GET /api/drop', 'network_error'],
      ['GET /api/drop', 'network_error'],
      ['GET /api/slow', 'timeout'],
      ['GET /api/slow', 'aborted'],
      ['GET /api/slow', 'timeout'],
      ['GET /api/slow', 'aborted'],
      ['GET /api/from-url', undefined],
    ])
    expect(recorded[0]).toMatchObject({
      envelope: { session: 's_original' },
      properties: {
        dependency_boundary: 'browser',
        dependency_status_code: 503,
        dependency_error_code: 'server_error',
        flow_name: 'checkout',
        route: '/checkout/:identifier',
      },
    })
    expect(JSON.stringify(recorded)).not.toMatch(/hidden|private/)
  })

  it('omits status code for opaque responses', async () => {
    const recorded = await inPage(async () => {
      const tracker = window.networkTestKit.track()
      await fetch('https://cdn.example.org/pixel', { mode: 'no-cors' })
      await fetch('/api/redirect', { redirect: 'manual' })
      return tracker.properties()
    })
    expect(recorded.map((call) => [call.dependency_status_code, call.dependency_error_code])).toEqual([
      [undefined, undefined],
      [undefined, undefined],
    ])
  })

  it('keeps app fetch behavior identical and rethrows identical errors', async () => {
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
})

describe('header-free guarantee', () => {
  it('never adds x-foggle or traceparent headers even when deprecated propagateTraceTargets is configured', async () => {
    await inPage(async () => {
      const kit = window.networkTestKit
      kit.track({
        propagateTraceTargets: [{ origin: location.origin, pathPrefix: '/' }],
        traceHeaderFormat: 'w3c_traceparent',
        traceparentSampledFlag: '01',
      })
      await fetch('/api/plain', { headers: { authorization: 'Bearer kept' } })
      await kit.sendXml('/api/xml')
      await fetch('/api/redirect')
    })
    for (const path of ['/api/plain', '/api/xml', 'other/landing']) {
      expect(Object.keys(headersSeen(path)).filter((name) => /foggle|traceparent/i.test(name))).toEqual([])
    }
    expect(headersSeen('/api/plain').authorization).toBe('Bearer kept')
  })
})

describe('host policy, consent, redaction, ingest guard, and volume caps', () => {
  it('normalizes known third-party services and keeps third-party paths host-only unless templated', async () => {
    const recorded = await inPage(async () => {
      const tracker = window.networkTestKit.track({
        firstPartyDependencyHosts: ['api.firstparty.com'],
        dependencyPathTemplates: { 'api.stripe.com': ['/v1/charges/:id'] },
        ignoredDependencyHosts: ['analytics.example.com'],
      })
      await fetch('https://api.stripe.com/v1/charges/ch_123456')
      await fetch('https://api.stripe.com/v1/unknown/path')
      await fetch('https://api.plaid.com/link/token/create')
      await fetch('https://api.firstparty.com/orders/42100')
      await fetch('https://analytics.example.com/pixel')
      return tracker.properties()
    })
    expect(recorded.map((call) => [call.dependency_name, call.dependency_operation])).toEqual([
      ['Stripe', 'GET /v1/charges/:id'],
      ['Stripe', 'GET /:unmatched'],
      ['Plaid', 'GET /'],
      ['api.firstparty.com', 'GET /orders/:identifier'],
    ])
  })

  it.each([
    { consent: false },
    { generation: 1 },
    { session: 's_next' },
  ])('drops an in-flight call after %o', async (change) => {
    const calls = await inPage(async (update) => {
      const tracker = window.networkTestKit.track()
      const pending = fetch('/api/slow')
      tracker.change(update)
      await pending
      return tracker.calls()
    }, change)
    expect(calls).toEqual([])
  })

  it('never tracks sink ingest traffic', async () => {
    const recorded = await inPage(async () => {
      const tracker = window.networkTestKit.track()
      const kit = window.networkTestKit; await kit.flush(kit.cloudSink({ endpoint: 'https://flaky-ingest.example.com/v2/events', writeKey: 'wk_test' }))
      await fetch('https://flaky-ingest.example.com/v2/events')
      return tracker.calls()
    })
    expect(recorded).toEqual([])
  })

  it('enforces page and per-minute volume caps and writes sampleRate', async () => {
    const result = await inPage(async () => {
      window.networkTestKit.stubFetch()
      const capped = window.networkTestKit.track({ maximumDependencyCallsPerPage: 3 })
      for (let index = 0; index < 5; index += 1) await fetch('/api/cap')
      capped.uninstall()
      const sampled = window.networkTestKit.track({ recordSucceededCalls: false, succeededCallSampleRate: 0.25 })
      for (let index = 0; index < 12; index += 1) await fetch('/api/sample')
      sampled.uninstall()
      return {
        cappedCount: capped.calls().length,
        sampleRates: sampled.calls().map((call) => call.envelope?.sampleRate),
      }
    })
    expect(result.cappedCount).toBe(3)
    expect(result.sampleRates.every((rate) => rate === 0.25)).toBe(true)
  })
})
