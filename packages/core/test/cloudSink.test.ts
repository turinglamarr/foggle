import { describe, expect, it, vi } from 'vitest'
import { cloudSink } from '../src/cloudSink.js'
import type { FoggleEvent } from '../src/types.js'

function makeEvent(index: number): FoggleEvent {
  return {
    id: `e_${index}`,
    ts: 1_700_000_000_000 + index,
    v: 2,
    event: '$impression',
    properties: { widget: `widget.${index}` },
  }
}

function okResponse(status = 202): Response {
  return new Response(JSON.stringify({ accepted: 1, rejected: 0 }), { status })
}

function readCall(call: readonly unknown[]): {
  readonly url: string
  readonly contentType: string
  readonly keepalive: boolean
  readonly writeKey: string
  readonly events: readonly FoggleEvent[]
} {
  const url = String(call[0])
  const init = call[1] as RequestInit
  const headers = new Headers(init.headers)
  const parsed = JSON.parse(String(init.body)) as { writeKey: string; events: FoggleEvent[] }
  return {
    url,
    contentType: headers.get('content-type') ?? '',
    keepalive: init.keepalive === true,
    writeKey: parsed.writeKey,
    events: parsed.events,
  }
}

describe('cloudSink', () => {
  it('chunks batches to at most 20 events per request and authenticates with the write key', async () => {
    const fetchImpl = vi.fn(async () => okResponse())
    const onFlush = vi.fn()
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl,
      autoFlushOnUnload: false,
      onFlush,
    })

    await sink.send(Array.from({ length: 45 }, (_, index) => makeEvent(index)))

    const calls = fetchImpl.mock.calls.map(readCall)
    expect(calls).toHaveLength(3)
    expect(calls.map((call) => call.events.length)).toEqual([20, 20, 5])
    expect(calls.every((call) => call.url === 'https://in.foggle.dev/v1/events')).toBe(true)
    expect(calls.every((call) => call.writeKey === 'test-write-key')).toBe(true)
    expect(calls.every((call) => call.contentType === 'text/plain')).toBe(true)
    expect(calls.every((call) => call.keepalive)).toBe(true)
    expect(fetchImpl.mock.calls.every((call) => (call[1] as RequestInit).redirect === 'error')).toBe(
      true,
    )
    expect(calls.every((call) => !call.url.includes('test-write-key'))).toBe(true)
    expect(onFlush).toHaveBeenCalledTimes(3)
    sink.dispose()
  })

  it('supports opt-in application/json content-type', async () => {
    const fetchImpl = vi.fn(async () => okResponse())
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      contentType: 'application/json',
      fetchImpl,
      autoFlushOnUnload: false,
    })

    await sink.send([makeEvent(1)])
    expect(readCall(fetchImpl.mock.calls[0]).contentType).toBe('application/json')
    sink.dispose()
  })

  it('enforces maxQueueSize with drop-oldest and drop-newest policies', async () => {
    const fetchOldest = vi.fn(async () => okResponse())
    const onDropOldest = vi.fn()
    const sinkOldest = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxQueueSize: 5,
      maxBatchSize: 10,
      overflowPolicy: 'drop-oldest',
      fetchImpl: fetchOldest,
      autoFlushOnUnload: false,
      onDrop: onDropOldest,
    })

    await sinkOldest.send(Array.from({ length: 8 }, (_, index) => makeEvent(index)))
    expect(onDropOldest).toHaveBeenCalledWith(3)
    expect(readCall(fetchOldest.mock.calls[0]).events.map((event) => event.id)).toEqual([
      'e_3',
      'e_4',
      'e_5',
      'e_6',
      'e_7',
    ])
    sinkOldest.dispose()

    const fetchNewest = vi.fn(async () => okResponse())
    const onDropNewest = vi.fn()
    const sinkNewest = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxQueueSize: 5,
      maxBatchSize: 10,
      overflowPolicy: 'drop-newest',
      fetchImpl: fetchNewest,
      autoFlushOnUnload: false,
      onDrop: onDropNewest,
    })

    await sinkNewest.send(Array.from({ length: 8 }, (_, index) => makeEvent(index)))
    expect(onDropNewest).toHaveBeenCalledWith(3)
    expect(readCall(fetchNewest.mock.calls[0]).events.map((event) => event.id)).toEqual([
      'e_0',
      'e_1',
      'e_2',
      'e_3',
      'e_4',
    ])
    sinkNewest.dispose()
  })

  it('uses sendBeacon on unload flush and falls back to fetch when sendBeacon returns false', async () => {
    const beaconImpl = vi.fn((url: string, data?: BodyInit | null) => {
      if (data instanceof Blob) return data.type === 'text/plain' && url.length > 0
      return false
    })
    const fetchImpl = vi.fn(async () => okResponse())
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      beaconImpl,
      fetchImpl,
      autoFlushOnUnload: false,
    })

    await sink.send([makeEvent(1), makeEvent(2)])
    expect(sink.pending()).toBe(2)
    await sink.flush({ useBeacon: true })
    expect(beaconImpl).toHaveBeenCalledTimes(1)
    expect(beaconImpl.mock.calls[0][0]).toBe('https://in.foggle.dev/v1/events')
    expect(fetchImpl).not.toHaveBeenCalled()
    sink.dispose()

    const failingBeacon = vi.fn(() => false)
    const fallbackFetch = vi.fn(async () => okResponse())
    const sinkFallback = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      beaconImpl: failingBeacon,
      fetchImpl: fallbackFetch,
      autoFlushOnUnload: false,
    })

    await sinkFallback.send([makeEvent(3)])
    await sinkFallback.flush({ useBeacon: true })
    expect(failingBeacon).toHaveBeenCalledTimes(1)
    expect(fallbackFetch).toHaveBeenCalledTimes(1)
    expect(readCall(fallbackFetch.mock.calls[0]).writeKey).toBe('test-write-key')
    sinkFallback.dispose()
  })

  it('retries 5xx and network errors with bounded backoff, and never retries 4xx', async () => {
    const sleepImpl = vi.fn(async () => undefined)
    const fetch5xx = vi
      .fn()
      .mockResolvedValueOnce(new Response('server error', { status: 503 }))
      .mockResolvedValueOnce(new Response('server error', { status: 503 }))
      .mockResolvedValueOnce(okResponse())

    const sink5xx = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxRetries: 3,
      retryBaseDelayMs: 100,
      fetchImpl: fetch5xx,
      sleepImpl,
      autoFlushOnUnload: false,
    })

    await sink5xx.send([makeEvent(1)])
    expect(fetch5xx).toHaveBeenCalledTimes(3)
    expect(sleepImpl.mock.calls.map((call) => call[0])).toEqual([100, 200])
    sink5xx.dispose()

    const onError = vi.fn()
    const fetch4xx = vi.fn(async () => new Response('unauthorized', { status: 401 }))
    const sink4xx = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxRetries: 3,
      retryBaseDelayMs: 100,
      fetchImpl: fetch4xx,
      sleepImpl,
      onError,
      autoFlushOnUnload: false,
    })

    await sink4xx.send([makeEvent(2)])
    expect(fetch4xx).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)
    sink4xx.dispose()

    const onNetError = vi.fn()
    const fetchNet = vi.fn(async () => {
      throw new Error('network down')
    })
    const sinkNet = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxRetries: 2,
      retryBaseDelayMs: 50,
      fetchImpl: fetchNet,
      sleepImpl,
      onError: onNetError,
      autoFlushOnUnload: false,
    })

    await sinkNet.send([makeEvent(3)])
    expect(fetchNet).toHaveBeenCalledTimes(3)
    expect(onNetError).toHaveBeenCalledTimes(1)
    sinkNet.dispose()
  })

  it('ignores sends after dispose', async () => {
    const fetchImpl = vi.fn(async () => okResponse())
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 10_000,
      fetchImpl,
      autoFlushOnUnload: false,
    })

    sink.dispose()
    await sink.send([makeEvent(1)])
    expect(sink.pending()).toBe(0)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('clears the queue on dispose and does not flush afterwards', async () => {
    const fetchImpl = vi.fn(async () => okResponse())
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      fetchImpl,
      autoFlushOnUnload: false,
    })

    await sink.send([makeEvent(1), makeEvent(2)])
    expect(sink.pending()).toBe(2)
    sink.dispose()
    expect(sink.pending()).toBe(0)
    await sink.flush()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('stops retrying once disposed during backoff', async () => {
    const sinkHolder: { current?: { dispose(): void } } = {}
    const sleepImpl = vi.fn(async () => {
      sinkHolder.current?.dispose()
    })
    const fetchImpl = vi.fn(async () => new Response('unavailable', { status: 503 }))
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxRetries: 5,
      retryBaseDelayMs: 10,
      fetchImpl,
      sleepImpl,
      autoFlushOnUnload: false,
    })
    sinkHolder.current = sink

    await sink.send([makeEvent(1)])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(sleepImpl).toHaveBeenCalledTimes(1)
    expect(sink.pending()).toBe(0)
  })

  it('does not retry 3xx responses but retries 429', async () => {
    const sleepImpl = vi.fn(async () => undefined)

    const onRedirectError = vi.fn()
    const fetch3xx = vi.fn(async () => new Response(null, { status: 302 }))
    const sink3xx = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxRetries: 3,
      fetchImpl: fetch3xx,
      sleepImpl,
      onError: onRedirectError,
      autoFlushOnUnload: false,
    })
    await sink3xx.send([makeEvent(1)])
    expect(fetch3xx).toHaveBeenCalledTimes(1)
    expect(onRedirectError).toHaveBeenCalledTimes(1)
    sink3xx.dispose()

    const fetch429 = vi
      .fn()
      .mockResolvedValueOnce(new Response('slow down', { status: 429 }))
      .mockResolvedValueOnce(okResponse())
    const onRateLimit = vi.fn()
    const sink429 = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      maxRetries: 3,
      fetchImpl: fetch429,
      sleepImpl,
      onError: onRateLimit,
      autoFlushOnUnload: false,
    })
    await sink429.send([makeEvent(2)])
    expect(fetch429).toHaveBeenCalledTimes(2)
    expect(onRateLimit).not.toHaveBeenCalled()
    sink429.dispose()
  })

  it('rejects plain http endpoints, allows https, and sends nothing before events', async () => {
    const fetchImpl = vi.fn(async () => okResponse())
    expect(() =>
      cloudSink({
        endpoint: 'http://in.foggle.dev/v1/events',
        writeKey: 'test-write-key',
        fetchImpl,
        autoFlushOnUnload: false,
      }),
    ).toThrow(/https/)

    expect(() =>
      cloudSink({
        endpoint: 'http://localhost:8787/v1/events',
        writeKey: 'test-write-key',
        fetchImpl,
        autoFlushOnUnload: false,
      }),
    ).toThrow(/https/)

    const local = cloudSink({
      endpoint: 'http://127.0.0.1:8787/v1/events',
      writeKey: 'test-write-key',
      allowInsecureLocalhost: true,
      fetchImpl,
      autoFlushOnUnload: false,
    })
    expect(fetchImpl).not.toHaveBeenCalled()
    local.dispose()

    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl,
      autoFlushOnUnload: false,
    })
    expect(fetchImpl).not.toHaveBeenCalled()
    await sink.send([makeEvent(1)])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    sink.dispose()
  })

  it('passes redirect error so a 307 cannot re-POST the write key to another host', async () => {
    const fetchImpl = vi.fn(async () => okResponse())
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl,
      autoFlushOnUnload: false,
    })

    await sink.send([makeEvent(1)])
    expect((fetchImpl.mock.calls[0][1] as RequestInit).redirect).toBe('error')
    sink.dispose()
  })

  it('strips queued anon when consent withdraws to undefined and drops the queue when consent is false', async () => {
    const fetchStrip = vi.fn(async () => okResponse())
    const stripSink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      fetchImpl: fetchStrip,
      autoFlushOnUnload: false,
    })

    await stripSink.send([{ ...makeEvent(1), anon: 'a_queued' }])
    expect(stripSink.pending()).toBe(1)
    stripSink.onConsentChange(undefined)
    expect(stripSink.pending()).toBe(1)
    await stripSink.flush()
    expect(fetchStrip).toHaveBeenCalledTimes(1)
    expect(readCall(fetchStrip.mock.calls[0]).events[0].anon).toBeUndefined()
    stripSink.dispose()

    const fetchDrop = vi.fn(async () => okResponse())
    const dropSink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      fetchImpl: fetchDrop,
      autoFlushOnUnload: false,
    })

    await dropSink.send([{ ...makeEvent(2), anon: 'a_queued' }])
    expect(dropSink.pending()).toBe(1)
    dropSink.onConsentChange(false)
    expect(dropSink.pending()).toBe(0)
    await dropSink.flush()
    expect(fetchDrop).not.toHaveBeenCalled()
    dropSink.dispose()

    const fetchLive = vi.fn(async () => okResponse())
    const liveConsent = { allowed: true }
    const liveSink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      fetchImpl: fetchLive,
      autoFlushOnUnload: false,
      consent: () => liveConsent.allowed,
    })

    await liveSink.send([{ ...makeEvent(3), anon: 'a_queued' }])
    expect(liveSink.pending()).toBe(1)
    liveConsent.allowed = false
    await liveSink.flush()
    expect(liveSink.pending()).toBe(0)
    expect(fetchLive).not.toHaveBeenCalled()
    liveSink.dispose()
  })

  it('rechecks consent after retry backoff and strips anon or aborts the retry', async () => {
    const stripConsent = { value: true as boolean | undefined }
    const fetchStrip = vi
      .fn()
      .mockResolvedValueOnce(new Response('server error', { status: 503 }))
      .mockResolvedValueOnce(okResponse())
    const stripSink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl: fetchStrip,
      autoFlushOnUnload: false,
      maxRetries: 2,
      retryBaseDelayMs: 10,
      consent: () => stripConsent.value !== false,
      anonymousConsent: () => stripConsent.value === true,
      sleepImpl: async () => {
        stripConsent.value = undefined
      },
    })

    await stripSink.send([{ ...makeEvent(1), anon: 'a_retry' }])
    expect(fetchStrip).toHaveBeenCalledTimes(2)
    expect(readCall(fetchStrip.mock.calls[0]).events[0].anon).toBe('a_retry')
    expect(readCall(fetchStrip.mock.calls[1]).events[0].anon).toBeUndefined()
    stripSink.dispose()

    const dropConsent = { value: true as boolean | undefined }
    const fetchDrop = vi.fn(async () => new Response('server error', { status: 503 }))
    const dropSink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl: fetchDrop,
      autoFlushOnUnload: false,
      maxRetries: 2,
      retryBaseDelayMs: 10,
      consent: () => dropConsent.value !== false,
      anonymousConsent: () => dropConsent.value === true,
      sleepImpl: async () => {
        dropConsent.value = false
      },
    })

    await dropSink.send([{ ...makeEvent(2), anon: 'a_retry' }])
    expect(fetchDrop).toHaveBeenCalledTimes(1)
    dropSink.dispose()
  })

  it('keeps the write key in the JSON body only, never the URL or headers', async () => {
    const fetchImpl = vi.fn(async () => okResponse())
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl,
      autoFlushOnUnload: false,
    })

    await sink.send([makeEvent(1)])
    const call = fetchImpl.mock.calls[0]
    const parsed = readCall(call)
    const headers = new Headers((call[1] as RequestInit).headers)
    const headerDump = [...headers.entries()].map(([name, value]) => `${name}:${value}`).join('|')

    expect(parsed.url).toBe('https://in.foggle.dev/v1/events')
    expect(parsed.url.includes('test-write-key')).toBe(false)
    expect(parsed.url.includes('?')).toBe(false)
    expect(parsed.writeKey).toBe('test-write-key')
    expect(headerDump.includes('test-write-key')).toBe(false)
    expect(headers.has('authorization')).toBe(false)
    sink.dispose()
  })

  it('sends batches when default fetch requires this === globalThis', async () => {
    const originalFetch = globalThis.fetch
    const onFlush = vi.fn()
    const onError = vi.fn()
    const browserFetch = function fetch(
      this: unknown,
      _input: RequestInfo | URL,
      _init?: RequestInit,
    ): Promise<Response> {
      if (this !== globalThis) {
        throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation")
      }
      return Promise.resolve(okResponse())
    }
    globalThis.fetch = browserFetch as typeof fetch
    try {
      const sink = cloudSink({
        endpoint: 'https://in.foggle.dev/v1/events',
        writeKey: 'test-write-key',
        autoFlushOnUnload: false,
        maxRetries: 0,
        sleepImpl: async () => undefined,
        onFlush,
        onError,
      })
      await sink.send([makeEvent(1)])
      expect(onError).not.toHaveBeenCalled()
      expect(onFlush).toHaveBeenCalledWith(1)
      sink.dispose()
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
