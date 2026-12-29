import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEPENDENCY_CALL_KEYS,
  beaconSink,
  cloudSink,
  createEmitter,
  createTrackedFetch,
  emitDependencyCallsTo,
  httpSink,
  isRegisteredIngestEndpoint,
  isSafeEventName,
  maskDependencyHost,
  memorySink,
  normalizeDependencyPathTemplate,
  readEventConsent,
  readFoggleTraceHeaders,
  trackDependencyCall,
} from '../src/index.js'
import type { DependencyCallProperties, EmitDependencyCall, TrackDependencyCallInput, TrackedFetchOptions } from '../src/index.js'

interface SharedFixture {
  readonly paths: ReadonlyArray<{ readonly input: string; readonly expected: string }>
  readonly baseProperties: DependencyCallProperties
  readonly validation: ReadonlyArray<{
    readonly key: keyof DependencyCallProperties
    readonly input: Readonly<Record<string, unknown>>
    readonly expected: Readonly<Record<string, unknown>> | null
  }>
}

const FIXTURE_SHA256 = '4b90313f47b854431f376df58095d8f8d7c3a97bac4cb3bef9807f05730d5b66'
const fixtureText = readFileSync(new URL('../../../fixtures/dependency-path-normalization.json', import.meta.url))
const fixture = JSON.parse(fixtureText.toString('utf8')) as SharedFixture
const TRACE = '7c1f0a9e2b4d6f80a1c3e5f7091b2d34'
const INTERACTION = 'i_4f0c9a7e21b3d8654f0c9a7e'
const CANONICAL_PATH = /^\/(?:(?:[A-Za-z0-9._~-]+|:[a-z_]{1,32})(?:\/(?:[A-Za-z0-9._~-]+|:[a-z_]{1,32}))*)?$/
const MANUAL_CALL: TrackDependencyCallInput = {
  dependencyHost: 'api.stripe.com',
  dependencyPathTemplate: '/v1/charges',
  httpMethod: 'POST',
  httpStatusCode: 200,
  durationMilliseconds: 42.4,
  dependencyOutcome: 'succeeded',
}
const REQUIRED_KEYS = ['dependencyServiceName', 'dependencyHost', 'dependencyPathTemplate', 'httpMethod', 'durationMilliseconds', 'dependencyOutcome', 'executionOrigin', 'responseVisibility', 'correlationSource']

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function manualCall(overrides: Record<string, unknown> = {}, base: object = MANUAL_CALL): DependencyCallProperties | undefined {
  const emit = vi.fn<EmitDependencyCall>()
  trackDependencyCall(emit, { ...base, ...overrides } as TrackDependencyCallInput)
  return emit.mock.calls[0]?.[0]
}

function tracked(options: Partial<TrackedFetchOptions> = {}, respond: typeof fetch = async () => new Response(null, { status: 200 })) {
  const emit = vi.fn<EmitDependencyCall>()
  const underlyingFetch = vi.fn(respond)
  const trackedFetch = createTrackedFetch({ emitDependencyCall: emit, underlyingFetch, ...options })
  return { trackedFetch, underlyingFetch, emit, calls: () => emit.mock.calls.map(([properties]) => properties) }
}

describe('shared fixture', () => {
  it('matches the cross-repo hash', () => {
    expect(createHash('sha256').update(fixtureText).digest('hex')).toBe(FIXTURE_SHA256)
  })

  it.each(fixture.paths)('normalizes $input idempotently', ({ input, expected }) => {
    expect(normalizeDependencyPathTemplate(input)).toBe(expected)
    expect(normalizeDependencyPathTemplate(expected)).toBe(expected)
    expect(manualCall({ dependencyPathTemplate: input })?.dependencyPathTemplate).toBe(expected)
    expect(manualCall({ route: input })?.route).toBe(expected)
  })

  it('covers all 13 keys', () => {
    expect(new Set(fixture.validation.map((row) => row.key))).toEqual(new Set([...DEPENDENCY_CALL_KEYS, 'route']))
  })

  it.each(fixture.validation.map((row, index) => ({ ...row, index })))('emits only canonical output for row $index ($key)', ({ key, input, expected }) => {
    const emitted = manualCall(input, fixture.baseProperties)
    if (expected === null) {
      const isClientLenient = key === 'dependencyHost' ? input[key] === 'Example.com' : key === 'durationMilliseconds' && Number.isFinite(input[key])
      expect(emitted !== undefined).toBe(isClientLenient)
    }
    if (emitted === undefined) return
    REQUIRED_KEYS.forEach((required) => expect(emitted).toHaveProperty(required))
    Object.keys(emitted).forEach((name) => expect([...DEPENDENCY_CALL_KEYS, 'route']).toContain(name))
    Object.values(emitted).forEach((value) => expect(value).not.toBeNull())
    expect(maskDependencyHost(emitted.dependencyHost)).toBe(emitted.dependencyHost)
    expect(emitted.dependencyPathTemplate).toMatch(CANONICAL_PATH)
    expect(Number.isInteger(emitted.durationMilliseconds)).toBe(true)
    expect(emitted.durationMilliseconds).toBeGreaterThanOrEqual(0)
    expect(emitted.durationMilliseconds).toBeLessThanOrEqual(600_000)
    expect(emitted.executionOrigin).toBe('server')
    if (expected === null || key === 'executionOrigin' || key === 'correlationSource') return
    if (input.httpMethod === 'get') return expect(emitted.httpMethod).toBe('GET')
    if ('dropKey' in expected) return expect(emitted).not.toHaveProperty(String(expected.dropKey))
    const fallsBackToCatalog = key === 'dependencyServiceName' && expected[key] === 'production.plaid.com'
    expect(emitted[key]).toBe(fallsBackToCatalog ? 'Plaid' : expected[key])
  })
})

describe('normalizeDependencyPathTemplate', () => {
  it.each([
    ['', '/'],
    ['orders/list', '/orders/list'],
    ['/a/name=value', '/a/:identifier'],
    ['/a/bob@example.com', '/a/:identifier'],
    ['/a/two words', '/a/:identifier'],
    ['/a/%23frag', '/a/:identifier'],
    ['/a/b%3Bc', '/a/:identifier'],
    ['/a/:Upper', '/a/:identifier'],
    ['/a/abcdefghijklmnopqrstuvwxyzabcdefg', '/a/:identifier'],
    ['/a/ord-12ab', '/a/:identifier'],
    ['/invite/welcome', '/invite/:identifier'],
    ['/%74oken/abc', '/token/:identifier'],
    ['/a/%6Frders', '/a/orders'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeDependencyPathTemplate(input)).toBe(expected)
  })

  it('applies template allowlists before the host-only default', () => {
    const options = { registeredPathTemplates: ['/v1/charges/:charge', '/v1/balance'], recordHostOnly: true }
    expect(normalizeDependencyPathTemplate('/v1/charges/ch_99121', options)).toBe('/v1/charges/:charge')
    expect(normalizeDependencyPathTemplate('/v1/other', options)).toBe('/:unmatched')
    expect(normalizeDependencyPathTemplate('/v1/charges', { recordHostOnly: true })).toBe('/')
    expect(normalizeDependencyPathTemplate('/:unmatched')).toBe('/:unmatched')
  })
})

describe('hosts and labels', () => {
  it.each(['127.0.0.1:3000', '[::1]', 'app.localhost', 'svc.corp', 'nas.lan', 'router.home', '0x7f000001', 'example.0x10'])('masks %s', (host) => {
    expect(maskDependencyHost(host)).toBe('internal')
  })

  it('rejects oversized hosts', () => {
    expect(maskDependencyHost('a'.repeat(60).concat('.').repeat(5) + 'com')).toBeUndefined()
  })

  it.each([
    ['api.stripe.com', 'Stripe'],
    ['plaid.com', 'Plaid'],
    ['clever.clerk.accounts.dev', 'Clerk'],
    ['tenant.auth0.com', 'Auth0'],
    ['abcdefghij.supabase.co', 'Supabase'],
    ['identitytoolkit.googleapis.com', 'Firebase'],
    ['storage.googleapis.com', 'storage.googleapis.com'],
    ['api.twilio.com', 'Twilio'],
    ['api.sendgrid.com', 'SendGrid'],
    ['notstripe.com', 'notstripe.com'],
    ['stripe.com.evil.example', 'stripe.com.evil.example'],
  ])('names %s as %s', (dependencyHost, name) => {
    expect(manualCall({ dependencyHost })?.dependencyServiceName).toBe(name)
  })

  it('keeps valid labels and falls back otherwise', () => {
    expect(manualCall({ dependencyServiceName: 'Onboarding & ID Verification' })?.dependencyServiceName).toBe('Onboarding & ID Verification')
    expect(manualCall({ dependencyHost: 'api.example.com', dependencyServiceName: 'QwErTyUiOpAsDf' })?.dependencyServiceName).toBe('api.example.com')
    expect(manualCall({ dependencyHost: '10.0.0.1', dependencyServiceName: 'Ledger' })).toMatchObject({ dependencyHost: 'internal', dependencyServiceName: 'Ledger' })
  })

  it('shortens long hosts at a label boundary', () => {
    const dependencyHost = 'aaaaaaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbbbb.cccccccccccccccccccc.com'
    expect(manualCall({ dependencyHost })?.dependencyServiceName).toBe('bbbbbbbbbbbbbbbbbbbbbbbb.cccccccccccccccccccc.com')
  })
})

describe('trackDependencyCall', () => {
  it('builds a canonical server event', () => {
    expect(manualCall({ traceIdentifier: TRACE, interactionIdentifier: INTERACTION })).toEqual({
      dependencyServiceName: 'Stripe',
      dependencyHost: 'api.stripe.com',
      dependencyPathTemplate: '/v1/charges',
      httpMethod: 'POST',
      httpStatusCode: 200,
      durationMilliseconds: 42,
      dependencyOutcome: 'succeeded',
      executionOrigin: 'server',
      responseVisibility: 'visible',
      traceIdentifier: TRACE,
      interactionIdentifier: INTERACTION,
      correlationSource: 'propagated_trace',
    })
  })

  it('falls back to catalog and host and drops correlation without a valid trace', () => {
    expect(manualCall({ traceIdentifier: '0'.repeat(32) })).toMatchObject({ correlationSource: 'none' })
    expect(manualCall({ httpStatusCode: undefined })).toMatchObject({ responseVisibility: 'opaque' })
    expect(manualCall({ httpStatusCode: undefined, dependencyOutcome: 'http_error' })).toBeUndefined()
  })

  it('never throws into the caller', () => {
    expect(() => trackDependencyCall(() => { throw new Error('boom') }, MANUAL_CALL)).not.toThrow()
  })
})

describe('createTrackedFetch', () => {
  it('returns the same response untouched', async () => {
    const response = new Response('body', { status: 503 })
    const clone = vi.spyOn(response, 'clone')
    const harness = tracked({}, async () => response)
    expect(await harness.trackedFetch('https://api.stripe.com/v1/charges?key=1', { method: 'post' })).toBe(response)
    expect(clone).not.toHaveBeenCalled()
    expect(response.bodyUsed).toBe(false)
    expect(harness.calls()[0]).toMatchObject({
      dependencyHost: 'api.stripe.com', dependencyPathTemplate: '/', httpMethod: 'POST',
      httpStatusCode: 503, dependencyOutcome: 'http_error', executionOrigin: 'server', correlationSource: 'none',
    })
  })

  it('rethrows the same error and classifies it', async () => {
    const outcomeFor = async (error: Error, signal?: AbortSignal) => {
      const harness = tracked({}, async () => { throw error })
      await expect(harness.trackedFetch('https://api.example.com/', { signal })).rejects.toBe(error)
      return harness.calls()[0]?.dependencyOutcome
    }
    const abortedWith = (reason: unknown) => {
      const controller = new AbortController()
      controller.abort(reason)
      return controller.signal
    }
    expect(await outcomeFor(new TypeError('fetch failed'))).toBe('network_error')
    expect(await outcomeFor(new DOMException('t', 'TimeoutError'), abortedWith(new DOMException('t', 'TimeoutError')))).toBe('timed_out')
    expect(await outcomeFor(new DOMException('a', 'AbortError'))).toBe('aborted')
    expect(await outcomeFor(new Error('custom'), abortedWith('custom'))).toBe('aborted')
  })

  it('reads method and url from a Request and carries the incoming trace', async () => {
    const harness = tracked({ readIncomingTrace: () => ({ traceIdentifier: TRACE }) }, async () => new Response(null, { status: 429 }))
    await harness.trackedFetch(new Request('https://api.example.com/x', { method: 'DELETE' }))
    expect(harness.calls()[0]).toMatchObject({ httpMethod: 'DELETE', dependencyOutcome: 'rate_limited', traceIdentifier: TRACE, correlationSource: 'propagated_trace' })
  })

  it('applies host filters, overrides, and templates', async () => {
    const options = {
      ignoredDependencyHosts: ['skip.example.com'],
      includedDependencyHosts: ['skip.example.com', 'one.example.com', 'two.example.com'],
      firstPartyDependencyHosts: ['one.example.com'],
      serviceNameOverrides: { 'one.example.com': 'Orders API' },
      dependencyPathTemplates: { 'two.example.com': ['/items/:item'] },
    }
    const harness = tracked(options)
    await harness.trackedFetch('https://skip.example.com/a')
    await harness.trackedFetch('https://other.example.com/a')
    await harness.trackedFetch('https://one.example.com/orders/12345')
    await harness.trackedFetch('https://two.example.com/items/abc')
    expect(harness.calls().map((call) => [call.dependencyServiceName, call.dependencyPathTemplate])).toEqual([
      ['Orders API', '/orders/:identifier'],
      ['two.example.com', '/items/:item'],
    ])
  })

  it('lets a custom normalizer add placeholders but never exempt a segment', async () => {
    const run = async (output: string) => {
      const harness = tracked({ firstPartyDependencyHosts: ['api.example.com'], pathNormalizer: () => output })
      await harness.trackedFetch('https://api.example.com/orders/12345')
      return harness.calls()[0]?.dependencyPathTemplate
    }
    expect(await run('/:collection/:order')).toBe('/:collection/:order')
    expect(await run('/orders/leaked')).toBe('/orders/:identifier')
  })

  it('ignores non-HTTP schemes and falls through on preparation errors', async () => {
    const harness = tracked({ firstPartyDependencyHosts: ['api.example.com'], pathNormalizer: () => { throw new Error('boom') } })
    await harness.trackedFetch('data:text/plain,secret')
    await harness.trackedFetch('https://api.example.com/a')
    expect(harness.underlyingFetch.mock.calls).toEqual([['data:text/plain,secret'], ['https://api.example.com/a']])
    expect(harness.calls()).toEqual([])
  })

  it('caps calls per minute and clamps the cap', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const countAfter = async (cap: number | undefined, attempts: number) => {
      const harness = tracked({ maximumDependencyCallsPerMinute: cap })
      await Promise.all(Array.from({ length: attempts }, () => harness.trackedFetch('https://api.example.com/')))
      return harness
    }
    const harness = await countAfter(2, 5)
    expect(harness.calls()).toHaveLength(2)
    expect(harness.underlyingFetch).toHaveBeenCalledTimes(5)
    vi.setSystemTime(Date.now() + 60_000)
    await harness.trackedFetch('https://api.example.com/')
    expect(harness.calls()).toHaveLength(3)
    expect((await countAfter(0, 3)).calls()).toHaveLength(1)
    expect((await countAfter(undefined, 610)).calls()).toHaveLength(600)
    expect((await countAfter(100_000, 6010)).calls()).toHaveLength(6000)
  })

  it('samples succeeded calls and writes sampleRate to the envelope', async () => {
    const sink = memorySink()
    const emitter = createEmitter({ sinks: [sink] })
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.9).mockReturnValueOnce(0.1)
    const trackedFetch = createTrackedFetch({
      emitDependencyCall: emitDependencyCallsTo(emitter),
      underlyingFetch: async (input) => new Response(null, { status: String(input).endsWith('fail') ? 500 : 200 }),
      succeededCallSampleRate: 0.5,
    })
    await trackedFetch('https://api.example.com/dropped')
    await trackedFetch('https://api.example.com/kept')
    await trackedFetch('https://api.example.com/fail')
    await emitter.flush()
    expect(sink.events.map((event) => [event.event, event.sampleRate])).toEqual([['$dependency_call', 0.5], ['$dependency_call', 1]])
  })
})

describe('ingest endpoint registry and consent', () => {
  const registered = (url: string) => isRegisteredIngestEndpoint(new URL(url))
  const noOpFetch = async () => new Response(null)

  it('reserves the event and exposes consent', () => {
    expect(isSafeEventName('$dependency_call')).toBe(true)
    expect(readEventConsent(createEmitter({ sinks: [], consent: false }))).toBe(false)
    expect(readEventConsent(createEmitter({ sinks: [], consent: () => true }))).toBe(true)
  })

  it('excludes every sink endpoint', async () => {
    httpSink('https://ingest-one.example.com/events', noOpFetch)
    cloudSink({ endpoint: 'https://ingest-two.example.com/v1/events', writeKey: 'test-write-key' }).dispose()
    vi.stubGlobal('fetch', noOpFetch)
    beaconSink('/relative-beacon-endpoint')
    expect(registered('https://ingest-one.example.com/events?x=1')).toBe(true)
    expect(registered('https://ingest-two.example.com/v1/events')).toBe(true)
    expect(registered('https://anywhere.example.com/relative-beacon-endpoint')).toBe(true)
    expect(registered('https://ingest-one.example.com/other')).toBe(false)
    const harness = tracked()
    await harness.trackedFetch('https://ingest-one.example.com/events')
    expect(harness.calls()).toEqual([])
  })
})

describe('readFoggleTraceHeaders', () => {
  const readTrace = (headers: Record<string, string>) => readFoggleTraceHeaders(new Headers(headers))

  it('parses foggle and traceparent headers', () => {
    expect(readTrace({ 'x-foggle-trace-identifier': TRACE, 'x-foggle-interaction-identifier': INTERACTION })).toEqual({ traceIdentifier: TRACE, interactionIdentifier: INTERACTION })
    expect(readTrace({ traceparent: `00-${TRACE}-00f067aa0ba902b7-01` })).toEqual({ traceIdentifier: TRACE })
  })

  it.each<Record<string, string>>([
    {},
    { 'x-foggle-session-identifier': 's_abc' },
    { 'x-foggle-trace-identifier': '0'.repeat(32) },
    { 'x-foggle-trace-identifier': `${TRACE}, ${TRACE}` },
    { 'x-foggle-trace-identifier': TRACE, 'x-foggle-interaction-identifier': 'bad' },
    { traceparent: `00-${TRACE}-${'0'.repeat(16)}-01` },
    { traceparent: 'x'.repeat(200) },
  ])('rejects %j', (headers) => {
    expect(readTrace(headers)).toBeUndefined()
  })
})
