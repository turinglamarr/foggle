import { describe, expect, it, vi } from 'vitest'
import { cloudSink } from '../src/cloudSink.js'
import { createEmitter } from '../src/events.js'
import {
  createIdentityController,
  getOrCreateSessionId,
  parseIdentifyInput,
  resolveAnonymousId,
} from '../src/identity.js'
import { memorySink } from '../src/sinks.js'
import { STORAGE_KEYS, memoryStorage } from '../src/storage.js'
import type { FoggleEvent } from '../src/types.js'
import { isSafeEventName, isSafeUserSig, normalizeUserId, validateEventV2 } from '../src/validate.js'

const USER_SIG = `1700000000.${'ab'.repeat(32)}`

function readPostedEvents(call: readonly unknown[]): readonly FoggleEvent[] {
  const init = call[1] as RequestInit
  const parsed = JSON.parse(String(init.body)) as { events: FoggleEvent[] }
  return parsed.events
}

function identifiedPipeline(consent: { explicit: boolean | undefined; events?: boolean }) {
  const storage = memoryStorage()
  const sessionStore = memoryStorage()
  const sink = memorySink()
  const holder: { read?: () => { user: string; userSig?: string } | undefined } = {}
  const emitter = createEmitter({
    sinks: [sink],
    consent: () => consent.events !== false,
    anonymousConsent: () => consent.explicit === true,
    anonymousId: () => resolveAnonymousId({ consent: consent.explicit === true, storage }),
    identity: () => holder.read?.(),
  })
  const identity = createIdentityController({
    emitter,
    sinks: [sink],
    storage,
    sessionStorage: sessionStore,
    readExplicitConsent: () => consent.explicit === true,
    anonymousId: () => resolveAnonymousId({ consent: consent.explicit === true, storage }),
  })
  holder.read = () => identity.read()
  return { storage, sessionStore, sink, emitter, identity }
}

describe('identify validation', () => {
  it('accepts $identify and rejects $alias', () => {
    expect(isSafeEventName('$identify')).toBe(true)
    expect(isSafeEventName('$alias')).toBe(false)
  })

  it('normalizes user ids and rejects email-shaped, empty, oversized, and control values', () => {
    expect(normalizeUserId('  User_1  ')).toBe('User_1')
    expect(normalizeUserId('person@example.com')).toBeUndefined()
    expect(normalizeUserId('   ')).toBeUndefined()
    expect(normalizeUserId(`u_${'a'.repeat(300)}`)).toBeUndefined()
    expect(normalizeUserId('bad\nuser')).toBeUndefined()
  })

  it('accepts a well-formed userSig and rejects malformed tokens', () => {
    expect(isSafeUserSig(USER_SIG)).toBe(true)
    expect(parseIdentifyInput({ userId: 'user-1', userSig: USER_SIG })).toEqual({
      user: 'user-1',
      userSig: USER_SIG,
    })
    expect(parseIdentifyInput({ userId: 'user-1', userSig: 'not-a-sig' })).toBeUndefined()
    expect(parseIdentifyInput({ userId: 'user-1', userSig: USER_SIG.toUpperCase() })).toBeUndefined()
    expect(isSafeUserSig(`${'1'.repeat(13)}.${'ab'.repeat(32)}`)).toBe(false)
  })

  it('validates userSig on the v2 envelope and requires user', () => {
    expect(
      validateEventV2({
        id: 'e_abc',
        ts: 1,
        v: 2,
        event: '$identify',
        user: 'user-1',
        userSig: USER_SIG,
      }),
    ).toEqual([])
    expect(
      validateEventV2({
        id: 'e_abc',
        ts: 1,
        v: 2,
        event: '$identify',
        userSig: USER_SIG,
      }),
    ).toContain('userSig requires user')
  })
})

describe('identify and memory-only identity', () => {
  it('emits $identify with anon, user, and userSig when consent is explicit', async () => {
    const consent = { explicit: true as boolean | undefined }
    const pipeline = identifiedPipeline(consent)
    expect(pipeline.identity.identify({ userId: 'user-1', userSig: USER_SIG, traits: { plan: 'pro' } })).toBe(
      true,
    )
    await pipeline.emitter.flush()
    expect(pipeline.sink.events).toHaveLength(1)
    expect(pipeline.sink.events[0]?.event).toBe('$identify')
    expect(pipeline.sink.events[0]?.user).toBe('user-1')
    expect(pipeline.sink.events[0]?.userSig).toBe(USER_SIG)
    expect(pipeline.sink.events[0]?.anon?.startsWith('a_')).toBe(true)
    expect(pipeline.sink.events[0]?.properties).toBeUndefined()
  })

  it('attaches memory identity to later events and never writes user or userSig to storage', async () => {
    const consent = { explicit: true as boolean | undefined }
    const pipeline = identifiedPipeline(consent)
    pipeline.identity.identify({ userId: 'user-1', userSig: USER_SIG })
    pipeline.emitter.emit({ event: '$impression', properties: { widget: 'a' } })
    await pipeline.emitter.flush()
    const later = pipeline.sink.events.find((event) => event.event === '$impression')
    expect(later?.user).toBe('user-1')
    expect(later?.userSig).toBe(USER_SIG)
    expect(pipeline.storage.get(STORAGE_KEYS.anon)).toEqual(expect.stringMatching(/^a_/))
    expect(JSON.stringify(pipeline.storage.get(STORAGE_KEYS.anon))).not.toContain('user-1')
    expect(JSON.stringify(pipeline.storage.get(STORAGE_KEYS.anon))).not.toContain(USER_SIG)
    expect(pipeline.sessionStore.get(STORAGE_KEYS.session)).toBeUndefined()
    expect(pipeline.identity.read()).toEqual({ user: 'user-1', userSig: USER_SIG })
  })

  it('strips user and userSig on emit and flush when consent is not explicit', async () => {
    const omitted = identifiedPipeline({ explicit: undefined })
    omitted.identity.identify({ userId: 'user-1', userSig: USER_SIG })
    omitted.emitter.emit({ event: '$impression', user: 'user-1', userSig: USER_SIG })
    await omitted.emitter.flush()
    expect(omitted.sink.events.every((event) => event.user === undefined)).toBe(true)
    expect(omitted.sink.events.every((event) => event.userSig === undefined)).toBe(true)
    expect(omitted.sink.events.every((event) => event.anon === undefined)).toBe(true)

    const consent = { explicit: true as boolean | undefined }
    const live = identifiedPipeline(consent)
    live.identity.identify({ userId: 'user-1', userSig: USER_SIG })
    live.emitter.emit({ event: '$impression' })
    consent.explicit = undefined
    await live.emitter.flush()
    expect(live.sink.events.every((event) => event.user === undefined)).toBe(true)
    expect(live.sink.events.every((event) => event.userSig === undefined)).toBe(true)
  })

  it('drops traits and rejects invalid identify input', () => {
    const pipeline = identifiedPipeline({ explicit: true })
    expect(pipeline.identity.identify({ userId: 'person@example.com' })).toBe(false)
    expect(pipeline.identity.read()).toBeUndefined()
    expect(pipeline.emitter.pending()).toBe(0)
  })
})

describe('reset', () => {
  it('drops the emitter buffer, rotates anon, and clears foggle:session:v1', async () => {
    const consent = { explicit: true as boolean | undefined }
    const pipeline = identifiedPipeline(consent)
    const firstAnon = resolveAnonymousId({ consent: true, storage: pipeline.storage, randomUuid: () => 'anon-1' })
    const firstSession = getOrCreateSessionId(pipeline.sessionStore, STORAGE_KEYS.session, () => 'sess-1')
    pipeline.identity.identify({ userId: 'user-1', userSig: USER_SIG })
    pipeline.emitter.emit({ event: '$impression' })
    expect(pipeline.emitter.pending()).toBeGreaterThan(0)
    expect(firstAnon).toBe('a_anon-1')
    expect(firstSession).toBe('s_sess-1')

    pipeline.identity.reset()

    expect(pipeline.emitter.pending()).toBe(0)
    expect(pipeline.identity.read()).toBeUndefined()
    expect(pipeline.storage.get(STORAGE_KEYS.anon)).toBeUndefined()
    expect(pipeline.sessionStore.get(STORAGE_KEYS.session)).toBeUndefined()
    await pipeline.emitter.flush()
    expect(pipeline.sink.events).toHaveLength(0)

    const nextAnon = resolveAnonymousId({ consent: true, storage: pipeline.storage, randomUuid: () => 'anon-2' })
    const nextSession = getOrCreateSessionId(pipeline.sessionStore, STORAGE_KEYS.session, () => 'sess-2')
    expect(nextAnon).toBe('a_anon-2')
    expect(nextSession).toBe('s_sess-2')
  })

  it('drops the cloudSink queue and cancels a pending retry so the previous user is never resent', async () => {
    const fetchImpl = vi.fn(async () => new Response('unavailable', { status: 503 }))
    const sleepGate: { release?: () => void } = {}
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl,
      autoFlushOnUnload: false,
      maxRetries: 3,
      retryBaseDelayMs: 10_000,
      consent: true,
      anonymousConsent: true,
      sleepImpl: () =>
        new Promise((resolve) => {
          sleepGate.release = resolve
        }),
    })
    const storage = memoryStorage()
    const sessionStore = memoryStorage()
    const holder: { read?: () => { user: string; userSig?: string } | undefined } = {}
    const emitter = createEmitter({
      sinks: [sink],
      consent: true,
      anonymousConsent: true,
      anonymousId: () => resolveAnonymousId({ consent: true, storage }),
      identity: () => holder.read?.(),
    })
    const identity = createIdentityController({
      emitter,
      sinks: [sink],
      storage,
      sessionStorage: sessionStore,
      readExplicitConsent: () => true,
    })
    holder.read = () => identity.read()

    identity.identify({ userId: 'user-1', userSig: USER_SIG })
    const sending = emitter.flush()
    await vi.waitFor(() => {
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })
    expect(readPostedEvents(fetchImpl.mock.calls[0])[0]?.user).toBe('user-1')

    identity.reset()
    sleepGate.release?.()
    await sending
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(sink.pending()).toBe(0)
    sink.dispose()
  })
})

describe('cloudSink consent stripping of user and userSig', () => {
  it('strips queued user and userSig when consent withdraws to undefined', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"accepted":1}', { status: 202 }))
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      fetchImpl,
      autoFlushOnUnload: false,
    })
    await sink.send([
      {
        id: 'e_1',
        ts: 1,
        v: 2,
        event: '$impression',
        anon: 'a_queued',
        user: 'user-1',
        userSig: USER_SIG,
      },
    ])
    sink.onConsentChange(undefined)
    await sink.flush()
    const posted = readPostedEvents(fetchImpl.mock.calls[0])[0]
    expect(posted?.anon).toBeUndefined()
    expect(posted?.user).toBeUndefined()
    expect(posted?.userSig).toBeUndefined()
    sink.dispose()
  })

  it('rechecks consent after retry backoff and strips user and userSig', async () => {
    const consent = { value: true as boolean | undefined }
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('server error', { status: 503 }))
      .mockResolvedValueOnce(new Response('{"accepted":1}', { status: 202 }))
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      fetchImpl,
      autoFlushOnUnload: false,
      maxRetries: 2,
      retryBaseDelayMs: 10,
      consent: () => consent.value !== false,
      anonymousConsent: () => consent.value === true,
      sleepImpl: async () => {
        consent.value = undefined
      },
    })
    await sink.send([
      {
        id: 'e_1',
        ts: 1,
        v: 2,
        event: '$impression',
        anon: 'a_retry',
        user: 'user-1',
        userSig: USER_SIG,
      },
    ])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(readPostedEvents(fetchImpl.mock.calls[0])[0]?.user).toBe('user-1')
    expect(readPostedEvents(fetchImpl.mock.calls[1])[0]?.user).toBeUndefined()
    expect(readPostedEvents(fetchImpl.mock.calls[1])[0]?.userSig).toBeUndefined()
    expect(readPostedEvents(fetchImpl.mock.calls[1])[0]?.anon).toBeUndefined()
    sink.dispose()
  })

  it('strips user and userSig on the beacon unload path when consent is not explicit', async () => {
    const beaconImpl = vi.fn((_url: string, data?: BodyInit | null) => data !== undefined)
    const sink = cloudSink({
      endpoint: 'https://in.foggle.dev/v1/events',
      writeKey: 'test-write-key',
      flushIntervalMs: 60_000,
      beaconImpl,
      fetchImpl: vi.fn(async () => new Response('{"accepted":1}', { status: 202 })),
      autoFlushOnUnload: false,
      consent: true,
      anonymousConsent: false,
    })
    await sink.send([
      {
        id: 'e_1',
        ts: 1,
        v: 2,
        event: '$impression',
        anon: 'a_beacon',
        user: 'user-1',
        userSig: USER_SIG,
      },
    ])
    await sink.flush({ useBeacon: true })
    expect(beaconImpl).toHaveBeenCalledTimes(1)
    const payload = beaconImpl.mock.calls[0]?.[1]
    const body = payload instanceof Blob ? await payload.text() : String(payload)
    const parsed = JSON.parse(body) as { events: FoggleEvent[] }
    expect(parsed.events[0]?.user).toBeUndefined()
    expect(parsed.events[0]?.userSig).toBeUndefined()
    expect(parsed.events[0]?.anon).toBeUndefined()
    sink.dispose()
  })
})

describe('emit identity sourcing', () => {
  it('drops user and userSig when a direct emit user fails normalizeUserId', async () => {
    const sink = memorySink()
    const emitter = createEmitter({
      sinks: [sink],
      consent: () => true,
      anonymousConsent: () => true,
      anonymousId: () => 'a_direct',
    })
    emitter.emit({ event: 'x.one', user: 'bad\nuser' })
    emitter.emit({ event: 'x.one', user: 'mail@example.com', userSig: USER_SIG })
    await emitter.flush()
    expect(sink.events).toHaveLength(2)
    expect(sink.events.every((event) => event.user === undefined)).toBe(true)
    expect(sink.events.every((event) => event.userSig === undefined)).toBe(true)
  })

  it('never attaches a caller userSig to a memory identity user', async () => {
    const sink = memorySink()
    const emitter = createEmitter({
      sinks: [sink],
      consent: () => true,
      anonymousConsent: () => true,
      anonymousId: () => 'a_memory',
      identity: () => ({ user: 'a' }),
    })
    emitter.emit({ event: 'x.one', user: 'b', userSig: USER_SIG })
    await emitter.flush()
    expect(sink.events).toHaveLength(1)
    expect(sink.events[0]?.user).toBe('a')
    expect(sink.events[0]?.userSig).toBeUndefined()
  })
})
