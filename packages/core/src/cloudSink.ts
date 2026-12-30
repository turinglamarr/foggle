import { registerIngestEndpoint } from './ingestEndpoints.js'
import type { FoggleEventV2, FoggleSink } from './types.js'

type FoggleEvent = FoggleEventV2

export type CloudSinkContentType = 'text/plain' | 'application/json'
export type CloudSinkOverflowPolicy = 'drop-oldest' | 'drop-newest'

export interface CloudSinkOptions {
  readonly endpoint: string
  readonly writeKey: string
  /**
   * Allow `http://localhost` and `http://127.0.0.1` for local development.
   * Remote endpoints must use `https:`. Default: false.
   */
  readonly allowInsecureLocalhost?: boolean
  /** Max events per HTTP or sendBeacon request. Default: 20. */
  readonly maxBatchSize?: number
  /** Max queued events before deterministic drop. Default: 200. */
  readonly maxQueueSize?: number
  /** Which events to drop when the queue exceeds maxQueueSize. Default: 'drop-oldest'. */
  readonly overflowPolicy?: CloudSinkOverflowPolicy
  /** Optional interval flush in ms. When omitted, send() flushes immediately in bounded chunks. */
  readonly flushIntervalMs?: number
  /** Max retry attempts on network errors, 5xx, or 429 (never retries 3xx or other 4xx). Default: 3. */
  readonly maxRetries?: number
  /** Base exponential backoff delay in ms. Default: 250. */
  readonly retryBaseDelayMs?: number
  /**
   * Request Content-Type. Defaults to 'text/plain' so cross-origin POSTs avoid
   * CORS preflight OPTIONS requests against Lambda Function URLs.
   */
  readonly contentType?: CloudSinkContentType
  /** Automatically flush via sendBeacon on pagehide and hidden visibilitychange. Default: true. */
  readonly autoFlushOnUnload?: boolean
  readonly fetchImpl?: typeof fetch
  readonly beaconImpl?: (url: string, data?: BodyInit | null) => boolean
  readonly sleepImpl?: (ms: number) => Promise<void>
  readonly enabled?: () => boolean
  /**
   * Event-collection consent. When false, queued events are dropped and
   * nothing is posted. A function is read live before every flush or beacon.
   */
  readonly consent?: boolean | (() => boolean)
  /**
   * Explicit consent for `anon`. When omitted, falls back to `consent` and
   * treats omitted consent as not granted for anonymous ids.
   */
  readonly anonymousConsent?: boolean | (() => boolean)
  readonly onDrop?: (droppedCount: number) => void
  readonly onError?: (error: unknown, batch: readonly FoggleEvent[]) => void
  readonly onFlush?: (sentCount: number) => void
}

export interface CloudSinkFlushOptions {
  readonly useBeacon?: boolean
}

export interface CloudSink extends FoggleSink {
  send(batch: FoggleEvent[]): Promise<void>
  flush(options?: CloudSinkFlushOptions): Promise<void>
  drop(): void
  dispose(): void
  pending(): number
  onConsentChange(consent: boolean | undefined): void
  bindConsent(readConsent: () => boolean | undefined): void
}

const DEFAULT_MAX_BATCH_SIZE = 20
const DEFAULT_MAX_QUEUE_SIZE = 200
const DEFAULT_MAX_RETRIES = 3
const DEFAULT_RETRY_BASE_DELAY_MS = 250
const MAX_RETRY_DELAY_MS = 10_000

function clampPositiveInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(1, Math.floor(value))
}

function clampNonNegativeInt(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback
  return Math.max(0, Math.floor(value))
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

interface RetryWaiter {
  readonly timer: ReturnType<typeof setTimeout>
  readonly resolve: () => void
}

function cancellableSleep(
  ms: number,
  runtime: {
    readonly readRetryWaiters: () => readonly RetryWaiter[]
    readonly replaceRetryWaiters: (next: readonly RetryWaiter[]) => void
  },
): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      runtime.replaceRetryWaiters(runtime.readRetryWaiters().filter((waiter) => waiter.timer !== timer))
      resolve()
    }, ms)
    runtime.replaceRetryWaiters([...runtime.readRetryWaiters(), { timer, resolve }])
  })
}

function fetchFromGlobal(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return globalThis.fetch(input, init)
}

function trimQueue(
  queue: readonly FoggleEvent[],
  maxQueueSize: number,
  policy: CloudSinkOverflowPolicy,
): { readonly kept: readonly FoggleEvent[]; readonly dropped: number } {
  const overflow = queue.length - maxQueueSize
  if (overflow <= 0) return { kept: queue, dropped: 0 }
  switch (policy) {
    case 'drop-oldest':
      return { kept: queue.slice(overflow), dropped: overflow }
    case 'drop-newest':
      return { kept: queue.slice(0, maxQueueSize), dropped: overflow }
    default: {
      const exhaustive: never = policy
      return exhaustive
    }
  }
}

function chunkEvents(
  events: readonly FoggleEvent[],
  maxBatchSize: number,
): readonly (readonly FoggleEvent[])[] {
  const chunkCount = Math.ceil(events.length / maxBatchSize)
  return Array.from({ length: chunkCount }, (_, index) =>
    events.slice(index * maxBatchSize, (index + 1) * maxBatchSize),
  )
}

function serializePayload(writeKey: string, events: readonly FoggleEvent[]): string {
  return JSON.stringify({ writeKey, events })
}

function isLocalHttpHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

function parseEndpoint(endpoint: string): URL {
  try {
    return new URL(endpoint)
  } catch {
    throw new Error('foggle cloudSink endpoint must be an absolute https:// URL')
  }
}

function assertSafeEndpoint(
  endpoint: string,
  writeKey: string,
  allowInsecureLocalhost: boolean,
): string {
  const parsed = parseEndpoint(endpoint)
  if (parsed.searchParams.has('k') || parsed.searchParams.has('writeKey')) {
    throw new Error('foggle cloudSink writeKey must stay in the JSON body, never the URL')
  }
  if (writeKey.length > 0 && endpoint.includes(writeKey)) {
    throw new Error('foggle cloudSink writeKey must stay in the JSON body, never the URL')
  }
  if (parsed.protocol === 'https:') return endpoint
  if (parsed.protocol === 'http:' && allowInsecureLocalhost && isLocalHttpHost(parsed.hostname)) {
    return endpoint
  }
  throw new Error('foggle cloudSink requires an https:// endpoint')
}

function resolveBeaconFn(
  custom?: (url: string, data?: BodyInit | null) => boolean,
): ((url: string, data?: BodyInit | null) => boolean) | undefined {
  if (custom) return custom
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') {
    return undefined
  }
  return (url, data) => navigator.sendBeacon(url, data)
}

function isRetryableStatus(status: number): boolean {
  return status >= 500 || status === 429
}

function withoutAnon(event: FoggleEvent): FoggleEvent {
  if (event.anon === undefined) return event
  const { anon: _dropped, ...rest } = event
  return rest
}

function withoutUser(event: FoggleEvent): FoggleEvent {
  if (event.user === undefined && event.userSig === undefined) return event
  const { user: _droppedUser, userSig: _droppedSig, ...rest } = event
  return rest
}

function withoutSignedIdentity(event: FoggleEvent): FoggleEvent {
  return withoutUser(withoutAnon(event))
}

function readEventConsent(gate: boolean | (() => boolean) | undefined): boolean {
  if (typeof gate === 'function') return gate()
  return gate !== false
}

function readAnonymousConsent(gate: boolean | (() => boolean) | undefined): boolean {
  if (typeof gate === 'function') return gate() === true
  return gate === true
}

function consentFromGates(eventConsent: boolean, anonymousConsent: boolean): boolean | undefined {
  if (!eventConsent) return false
  if (!anonymousConsent) return undefined
  return true
}

function sanitizeEvents(
  events: readonly FoggleEvent[],
  consent: boolean | undefined,
): readonly FoggleEvent[] {
  if (consent === false) return []
  if (consent === true) return events
  return events.map(withoutSignedIdentity)
}

interface DeliveryDeps {
  readonly url: string
  readonly writeKey: string
  readonly contentType: CloudSinkContentType
  readonly maxRetries: number
  readonly retryBaseDelayMs: number
  readonly fetchImpl: typeof fetch
  readonly sleepImpl: (ms: number) => Promise<void>
  readonly isDisposed: () => boolean
  readonly readDropGeneration: () => number
  readonly readConsent: () => boolean | undefined
}

class DeliveryError extends Error {
  readonly retryable: boolean

  constructor(message: string, retryable: boolean, cause: unknown) {
    super(message, { cause })
    this.retryable = retryable
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : 'unknown delivery error'
}

function retryBatch(
  chunk: readonly FoggleEvent[],
  consent: boolean | undefined,
): readonly FoggleEvent[] {
  if (consent === false) return []
  if (consent === true) return chunk
  return chunk.map(withoutSignedIdentity)
}

function droppedOrDisposed(deps: DeliveryDeps, generation: number): boolean {
  if (deps.isDisposed()) return true
  return deps.readDropGeneration() !== generation
}

async function sendWithRetry(
  chunk: readonly FoggleEvent[],
  deps: DeliveryDeps,
  attempt: number,
  generation: number,
): Promise<void> {
  if (droppedOrDisposed(deps, generation)) {
    throw new DeliveryError('foggle cloudSink dropped', false, undefined)
  }
  const outbound = attempt === 0 ? chunk : retryBatch(chunk, deps.readConsent())
  if (outbound.length === 0) return
  const body = serializePayload(deps.writeKey, outbound)
  const giveUp = (error: unknown, retryable: boolean): DeliveryError =>
    new DeliveryError(describeError(error), retryable, error)

  const retry = async (error: unknown): Promise<void> => {
    if (droppedOrDisposed(deps, generation)) throw giveUp(error, false)
    if (attempt >= deps.maxRetries) throw giveUp(error, true)
    const delay = Math.min(MAX_RETRY_DELAY_MS, deps.retryBaseDelayMs * 2 ** attempt)
    await deps.sleepImpl(delay)
    if (droppedOrDisposed(deps, generation)) throw giveUp(error, false)
    return sendWithRetry(outbound, deps, attempt + 1, generation)
  }

  try {
    const { fetchImpl } = deps
    const response = await fetchImpl(deps.url, {
      method: 'POST',
      headers: { 'content-type': deps.contentType },
      body,
      keepalive: true,
      redirect: 'error',
    })
    if (response.ok || droppedOrDisposed(deps, generation)) return
    const statusError = new Error(`foggle cloudSink HTTP ${response.status}`)
    if (!isRetryableStatus(response.status)) throw giveUp(statusError, false)
    return retry(statusError)
  } catch (error) {
    if (error instanceof DeliveryError) throw error
    return retry(error)
  }
}

function tryBeaconChunk(
  chunk: readonly FoggleEvent[],
  url: string,
  writeKey: string,
  contentType: CloudSinkContentType,
  beaconFn?: (url: string, data?: BodyInit | null) => boolean,
): boolean {
  if (!beaconFn) return false
  const body = serializePayload(writeKey, chunk)
  const payload = typeof Blob !== 'undefined' ? new Blob([body], { type: contentType }) : body
  try {
    return beaconFn(url, payload)
  } catch {
    return false
  }
}

async function deliverInOrder(
  chunks: readonly (readonly FoggleEvent[])[],
  deliver: (chunk: readonly FoggleEvent[]) => Promise<void>,
  isDisposed: () => boolean,
): Promise<void> {
  await chunks.reduce<Promise<void>>(async (pending, chunk) => {
    await pending
    if (isDisposed()) return
    await deliver(chunk)
  }, Promise.resolve())
}

/** Isolated mutable buffer for the sink's queue, timers, and unload listeners. */
function createSinkRuntime() {
  const cell = {
    queue: [] as readonly FoggleEvent[],
    disposed: false,
    dropGeneration: 0,
    activeFlush: undefined as Promise<void> | undefined,
    lastConsent: true as boolean | undefined,
    boundConsent: undefined as (() => boolean | undefined) | undefined,
    intervalTimer: undefined as ReturnType<typeof setInterval> | undefined,
    retryWaiters: [] as readonly RetryWaiter[],
  }
  return {
    readQueue: () => cell.queue,
    replaceQueue: (next: readonly FoggleEvent[]) => {
      cell.queue = next
    },
    isDisposed: () => cell.disposed,
    readDropGeneration: () => cell.dropGeneration,
    bumpDropGeneration: () => {
      cell.dropGeneration += 1
      cell.queue = []
      cell.activeFlush = undefined
    },
    markDisposed: () => {
      cell.disposed = true
      cell.queue = []
      cell.dropGeneration += 1
    },
    readIntervalTimer: () => cell.intervalTimer,
    replaceIntervalTimer: (next: ReturnType<typeof setInterval> | undefined) => {
      cell.intervalTimer = next
    },
    readRetryWaiters: () => cell.retryWaiters,
    replaceRetryWaiters: (next: readonly RetryWaiter[]) => {
      cell.retryWaiters = next
    },
    readActiveFlush: () => cell.activeFlush,
    replaceActiveFlush: (next: Promise<void> | undefined) => {
      cell.activeFlush = next
    },
    readLastConsent: () => cell.lastConsent,
    replaceLastConsent: (next: boolean | undefined) => {
      cell.lastConsent = next
    },
    readBoundConsent: () => cell.boundConsent,
    replaceBoundConsent: (next: (() => boolean | undefined) | undefined) => {
      cell.boundConsent = next
    },
  }
}

/**
 * Bounded, CORS-safe cloud telemetry sink for Foggle ingest endpoints.
 * Passes the public write key only in the JSON body ({ writeKey, events }),
 * never in the URL or request headers, so it stays out of URLs, proxies, and
 * access logs. Endpoints must use https:, except opted-in local http://localhost
 * during development. No request is sent until events are queued.
 * sendBeacon carries the same body as a text/plain Blob.
 */
export function cloudSink(options: CloudSinkOptions): CloudSink {
  const url = assertSafeEndpoint(
    options.endpoint,
    options.writeKey,
    options.allowInsecureLocalhost === true,
  )
  registerIngestEndpoint(url)
  const maxBatchSize = clampPositiveInt(options.maxBatchSize, DEFAULT_MAX_BATCH_SIZE)
  const maxQueueSize = clampPositiveInt(options.maxQueueSize, DEFAULT_MAX_QUEUE_SIZE)
  const overflowPolicy = options.overflowPolicy ?? 'drop-oldest'
  const maxRetries = clampNonNegativeInt(options.maxRetries, DEFAULT_MAX_RETRIES)
  const retryBaseDelayMs = clampNonNegativeInt(options.retryBaseDelayMs, DEFAULT_RETRY_BASE_DELAY_MS)
  const contentType: CloudSinkContentType = options.contentType ?? 'text/plain'
  const fetchImpl = options.fetchImpl ?? fetchFromGlobal
  const beaconFn = resolveBeaconFn(options.beaconImpl)
  const bufferedByInterval = (options.flushIntervalMs ?? 0) > 0
  const runtime = createSinkRuntime()
  const sleepImpl = options.sleepImpl ?? ((ms: number) => cancellableSleep(ms, runtime))

  const optionConsent = (): boolean | undefined => {
    if (options.consent === undefined && options.anonymousConsent === undefined) {
      return runtime.readLastConsent()
    }
    return consentFromGates(
      readEventConsent(options.consent),
      readAnonymousConsent(options.anonymousConsent ?? options.consent),
    )
  }

  const liveConsent = (): boolean | undefined => {
    const bound = runtime.readBoundConsent()
    if (bound) return bound()
    return optionConsent()
  }

  const deliveryDeps: DeliveryDeps = {
    url,
    writeKey: options.writeKey,
    contentType,
    maxRetries,
    retryBaseDelayMs,
    fetchImpl,
    sleepImpl,
    isDisposed: runtime.isDisposed,
    readDropGeneration: runtime.readDropGeneration,
    readConsent: liveConsent,
  }

  const applyConsent = (consent: boolean | undefined): void => {
    if (runtime.isDisposed()) return
    runtime.replaceLastConsent(consent)
    runtime.replaceQueue(sanitizeEvents(runtime.readQueue(), consent))
  }

  const syncConsent = (): boolean | undefined => {
    const consent = liveConsent()
    applyConsent(consent)
    return consent
  }

  const onConsentChange = (consent: boolean | undefined): void => {
    applyConsent(consent)
  }

  const bindConsent = (readConsent: () => boolean | undefined): void => {
    runtime.replaceBoundConsent(readConsent)
    syncConsent()
  }

  const deliverChunk = async (
    chunk: readonly FoggleEvent[],
    useBeacon: boolean,
  ): Promise<void> => {
    if (runtime.isDisposed()) return
    const generation = runtime.readDropGeneration()
    const consent = syncConsent()
    const outbound = sanitizeEvents(chunk, consent)
    if (outbound.length === 0) return
    if (runtime.readDropGeneration() !== generation) return
    if (useBeacon && tryBeaconChunk(outbound, url, options.writeKey, contentType, beaconFn)) {
      options.onFlush?.(outbound.length)
      return
    }
    try {
      await sendWithRetry(outbound, deliveryDeps, 0, generation)
      if (runtime.readDropGeneration() !== generation) return
      options.onFlush?.(outbound.length)
    } catch (error) {
      if (runtime.readDropGeneration() !== generation) return
      options.onError?.(error, outbound)
    }
  }

  const drainQueue = async (useBeacon: boolean): Promise<void> => {
    syncConsent()
    if (runtime.readQueue().length === 0) return
    const snapshot = runtime.readQueue()
    const generation = runtime.readDropGeneration()
    runtime.replaceQueue([])
    await deliverInOrder(
      chunkEvents(snapshot, maxBatchSize),
      (chunk) => deliverChunk(chunk, useBeacon),
      () => runtime.isDisposed() || runtime.readDropGeneration() !== generation,
    )
    if (runtime.isDisposed()) return
    if (runtime.readDropGeneration() !== generation) return
    if (runtime.readQueue().length === 0) return
    await drainQueue(useBeacon)
  }

  const flush = (flushOptions: CloudSinkFlushOptions = {}): Promise<void> => {
    if (runtime.isDisposed()) return Promise.resolve()
    syncConsent()
    if (runtime.readQueue().length === 0) return runtime.readActiveFlush() ?? Promise.resolve()
    const useBeacon = flushOptions.useBeacon === true
    if (useBeacon) return drainQueue(true)
    const current = runtime.readActiveFlush()
    if (current) return current
    const run = drainQueue(false).finally(() => {
      runtime.replaceActiveFlush(undefined)
    })
    runtime.replaceActiveFlush(run)
    return run
  }

  const send = async (batch: FoggleEvent[]): Promise<void> => {
    if (runtime.isDisposed() || batch.length === 0) return
    const consent = syncConsent()
    if (consent === false) return
    const inbound = sanitizeEvents(batch, consent)
    const combined = [...runtime.readQueue(), ...inbound]
    const trimmed = trimQueue(combined, maxQueueSize, overflowPolicy)
    runtime.replaceQueue(trimmed.kept)
    if (trimmed.dropped > 0) options.onDrop?.(trimmed.dropped)
    if (!bufferedByInterval || runtime.readQueue().length >= maxBatchSize) {
      await flush()
    }
  }

  const timer =
    bufferedByInterval && typeof setInterval !== 'undefined'
      ? setInterval(() => {
          void flush()
        }, options.flushIntervalMs)
      : undefined
  runtime.replaceIntervalTimer(timer)

  const drop = (): void => {
    if (runtime.isDisposed()) return
    runtime.readRetryWaiters().forEach((waiter) => {
      clearTimeout(waiter.timer)
      waiter.resolve()
    })
    runtime.replaceRetryWaiters([])
    runtime.bumpDropGeneration()
  }

  const autoFlush = options.autoFlushOnUnload !== false
  const onPageHide = (): void => {
    void flush({ useBeacon: true })
  }
  const onVisibilityChange = (): void => {
    if (typeof document === 'undefined') return
    if (document.visibilityState !== 'hidden') return
    void flush({ useBeacon: true })
  }

  if (autoFlush && typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide)
  }
  if (autoFlush && typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  const dispose = (): void => {
    if (runtime.isDisposed()) return
    runtime.readRetryWaiters().forEach((waiter) => {
      clearTimeout(waiter.timer)
      waiter.resolve()
    })
    runtime.replaceRetryWaiters([])
    runtime.markDisposed()
    if (timer !== undefined) clearInterval(timer)
    if (autoFlush && typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide)
    }
    if (autoFlush && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }

  return {
    send,
    flush,
    drop,
    dispose,
    pending: () => runtime.readQueue().length,
    onConsentChange,
    bindConsent,
    ...(options.enabled ? { enabled: options.enabled } : {}),
  }
}
