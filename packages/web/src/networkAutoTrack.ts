import {
  DEPENDENCY_CALL_EVENT,
  attemptSafely,
  buildBrowserDependencyCall,
  clampWholeNumber,
  classifyDependencyResponse,
  createDependencyCallGate,
  createDependencyTargetResolver,
  normalizeDependencyPathTemplate,
  observeFetch,
  parseDependencyUrl,
  resolveSucceededSampleRate,
  summarizeFetchRequest,
  transportFailure,
} from '@foggle/core'
import type {
  DependencyCallEnvelope,
  DependencyCallOutcome,
  DependencyCallResult,
  DependencyTarget,
  DependencyTargetOptions,
  FogglePrimitive,
  IncomingFoggleTrace,
} from '@foggle/core'
import { redactWebEvent } from './redact.js'

export interface TracePropagationTarget {
  /** Exact origin, for example 'https://api.example.com'. No wildcards, paths, or userinfo. */
  readonly origin: string
  /** Path prefix that must start with '/'. Matched on segment boundaries. */
  readonly pathPrefix: string
}

export interface NetworkAutoTrackOptions extends DependencyTargetOptions {
  /** Layer 1 window. Default 2000. Clamped to 0..10000. */
  readonly correlationWindowMilliseconds?: number
  /** Layer 2. Empty by default, including for same origin. */
  readonly propagateTraceTargets?: readonly TracePropagationTarget[]
  /** Default 'foggle'. */
  readonly traceHeaderFormat?: 'foggle' | 'w3c_traceparent'
  /** W3C sampled flag. Default '00'. */
  readonly traceparentSampledFlag?: '00' | '01'
  /** Default 200. Clamped to 1..500. */
  readonly maximumDependencyCallsPerPage?: number
  /** Default 60. Clamped to 1..120. */
  readonly maximumDependencyCallsPerMinute?: number
  /** False keeps only a 0.1 sample of succeeded calls by default. */
  readonly recordSucceededCalls?: boolean
  /** 0 < rate <= 1. Default 1. */
  readonly succeededCallSampleRate?: number
}

export interface NetworkEventEnvelope extends DependencyCallEnvelope {
  readonly session?: string
}

export interface NetworkAutoTrackRuntime {
  /** Emits one event. React passes a wrapper around emitWebEvent so config.privacy.redact applies. */
  readonly emit: (event: '$dependency_call' | '$interaction', properties: Record<string, FogglePrimitive>, envelope?: NetworkEventEnvelope) => void
  readonly readEventConsent: () => boolean
  readonly readSessionIdentifier: () => string | undefined
  /** Current developer redaction list, for example ['session']. */
  readonly readRedactedFields: () => readonly string[]
  /** Increments on reset, logout, and consent revocation. */
  readonly readIdentityGeneration: () => number
  readonly readRoute: () => string
}

interface IdentitySnapshot {
  readonly sessionIdentifier: string | undefined
  readonly identityGeneration: number
}

interface LastInteraction {
  readonly route: string
  readonly startedAt: number
  readonly identityGeneration: number
  readonly identifiers: IncomingFoggleTrace
}

interface PendingCall extends IdentitySnapshot {
  readonly target: DependencyTarget
  readonly normalizedRoute: string
  readonly identifiers: IncomingFoggleTrace
  readonly isCorrelated: boolean
  readonly headers: ReadonlyArray<readonly [string, string]>
  readonly record: (httpMethod: string, result: DependencyCallResult, durationMilliseconds: number) => void
}

interface NetworkTracker {
  readonly beginCall: (rawUrl: string) => PendingCall | undefined
  readonly addHeaders: (call: PendingCall, url: URL, allowHeaders: boolean) => PendingCall
  readonly noteInteraction: () => void
  readonly clearInteraction: () => void
  readonly isActive: () => boolean
  readonly deactivate: () => void
}

const TRACE_HEADER = 'x-foggle-trace-identifier'
const INTERACTION_HEADER = 'x-foggle-interaction-identifier'
const TRACEPARENT_HEADER = 'traceparent'
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]'])
const EXACT_ORIGIN = /^https?:\/\/[^/?#@*\\\s]+\/?$/i
const ENCODED_SEPARATOR = /%(?:2f|5c|2e)/i
const TEXT_ENTRY = 'input, textarea, select, [contenteditable]'

function createCell<Value>(initial: Value) {
  let current = initial
  return {
    read: (): Value => current,
    replace: (next: Value): void => {
      current = next
    },
  }
}

function randomHexIdentifier(byteCount: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteCount))
  if (bytes.every((byte) => byte === 0)) return randomHexIdentifier(byteCount)
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function parsePropagationTarget(target: TracePropagationTarget): readonly TracePropagationTarget[] {
  const { origin, pathPrefix } = target
  if (typeof origin !== 'string' || !EXACT_ORIGIN.test(origin)) return []
  if (typeof pathPrefix !== 'string' || !pathPrefix.startsWith('/') || /[?#*]/.test(pathPrefix)) return []
  const parsed = parseDependencyUrl(origin)
  if (parsed === undefined) return []
  if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(parsed.hostname)) return []
  return [{ origin: parsed.origin, pathPrefix: pathPrefix.replace(/\/+$/, '') }]
}

function matchesPropagationTarget(target: TracePropagationTarget, url: URL): boolean {
  if (url.origin !== target.origin) return false
  return url.pathname === target.pathPrefix || url.pathname.startsWith(`${target.pathPrefix}/`)
}

function withoutRedactedIdentifiers(identifiers: IncomingFoggleTrace, redacted: readonly string[]): IncomingFoggleTrace {
  return Object.fromEntries(Object.entries(identifiers).filter(([key, value]) => value !== undefined && !redacted.includes(key)))
}

function propagationHeaders(identifiers: IncomingFoggleTrace, options: NetworkAutoTrackOptions): PendingCall['headers'] {
  const { traceIdentifier, interactionIdentifier } = identifiers
  const sampledFlag = options.traceparentSampledFlag === '01' ? '01' : '00'
  const usesTraceparent = options.traceHeaderFormat === 'w3c_traceparent'
  return [
    ...(traceIdentifier ? [[TRACE_HEADER, traceIdentifier] as const] : []),
    ...(interactionIdentifier ? [[INTERACTION_HEADER, interactionIdentifier] as const] : []),
    ...(traceIdentifier && usesTraceparent
      ? [[TRACEPARENT_HEADER, `00-${traceIdentifier}-${randomHexIdentifier(8)}-${sampledFlag}`] as const]
      : []),
  ]
}

function createTracker(runtime: NetworkAutoTrackRuntime, options: NetworkAutoTrackOptions): NetworkTracker {
  const resolveTarget = createDependencyTargetResolver(options, window.location.host || undefined)
  const windowMilliseconds = clampWholeNumber(options.correlationWindowMilliseconds, 2000, 0, 10_000)
  const targets = (options.propagateTraceTargets ?? []).flatMap((target) => attemptSafely(() => parsePropagationTarget(target)) ?? [])
  const admitCall = createDependencyCallGate(
    clampWholeNumber(options.maximumDependencyCallsPerMinute, 60, 1, 120),
    resolveSucceededSampleRate(options.succeededCallSampleRate, options.recordSucceededCalls === false ? 0.1 : 1),
    clampWholeNumber(options.maximumDependencyCallsPerPage, 200, 1, 500),
  )
  const lastInteraction = createCell<LastInteraction | undefined>(undefined)
  const active = createCell(true)
  const clearInteraction = () => lastInteraction.replace(undefined)

  const hasConsent = (): boolean => {
    const granted = active.read() && runtime.readEventConsent() === true
    if (!granted) clearInteraction()
    return granted
  }

  const currentInteraction = (route: string, identityGeneration: number): IncomingFoggleTrace | undefined => {
    const interaction = lastInteraction.read()
    if (interaction === undefined) return undefined
    const isSameContext = interaction.route === route && interaction.identityGeneration === identityGeneration
    if (!isSameContext) clearInteraction()
    const isInsideWindow = windowMilliseconds > 0 && performance.now() - interaction.startedAt <= windowMilliseconds
    return isSameContext && isInsideWindow ? interaction.identifiers : undefined
  }

  const noteInteraction = (): void => {
    if (!hasConsent()) return
    lastInteraction.replace({
      route: runtime.readRoute(),
      startedAt: performance.now(),
      identityGeneration: runtime.readIdentityGeneration(),
      identifiers: { interactionIdentifier: `i_${randomHexIdentifier(12)}`, traceIdentifier: randomHexIdentifier(16) },
    })
  }

  const isSameIdentity = (snapshot: IdentitySnapshot): boolean =>
    hasConsent() &&
    runtime.readIdentityGeneration() === snapshot.identityGeneration &&
    runtime.readSessionIdentifier() === snapshot.sessionIdentifier

  const finishCall = (call: PendingCall, httpMethod: string, result: DependencyCallResult, durationMilliseconds: number): void => {
    if (!isSameIdentity(call)) return
    const redacted = runtime.readRedactedFields()
    const properties = buildBrowserDependencyCall(
      { ...call.target, ...result, ...withoutRedactedIdentifiers(call.identifiers, redacted), httpMethod, durationMilliseconds, route: call.normalizedRoute },
      call.isCorrelated,
    )
    const envelope = properties && admitCall(properties.dependencyOutcome)
    if (!properties || !envelope) return
    const draft = redactWebEvent({
      id: 'e_pending',
      ts: 0,
      v: 2,
      event: DEPENDENCY_CALL_EVENT,
      ...(call.sessionIdentifier === undefined ? {} : { session: call.sessionIdentifier }),
      properties: { ...properties },
    }, redacted)
    runtime.emit(DEPENDENCY_CALL_EVENT, draft.properties ?? {}, {
      ...envelope,
      ...(draft.session === undefined ? {} : { session: draft.session }),
    })
  }

  const describeCall = (call: Omit<PendingCall, 'record'>): PendingCall => {
    const described: PendingCall = { ...call, record: (httpMethod, result, durationMilliseconds) => finishCall(described, httpMethod, result, durationMilliseconds) }
    return described
  }

  const beginCall = (rawUrl: string): PendingCall | undefined => {
    if (!hasConsent()) return undefined
    const url = parseDependencyUrl(rawUrl, document.baseURI)
    const target = url && resolveTarget(url)
    if (!target) return undefined
    const identityGeneration = runtime.readIdentityGeneration()
    const route = runtime.readRoute()
    const inherited = currentInteraction(route, identityGeneration)
    return describeCall({
      target,
      sessionIdentifier: runtime.readSessionIdentifier(),
      identityGeneration,
      normalizedRoute: normalizeDependencyPathTemplate(route),
      identifiers: withoutRedactedIdentifiers(inherited ?? {}, runtime.readRedactedFields()),
      isCorrelated: inherited !== undefined,
      headers: [],
    })
  }

  const addHeaders = (call: PendingCall, url: URL, allowHeaders: boolean): PendingCall => {
    if (!allowHeaders || !isSameIdentity(call) || ENCODED_SEPARATOR.test(url.pathname)) return call
    if (!targets.some((target) => matchesPropagationTarget(target, url))) return call
    const proposed = call.isCorrelated ? call.identifiers : { traceIdentifier: randomHexIdentifier(16) }
    const identifiers = withoutRedactedIdentifiers(proposed, runtime.readRedactedFields())
    return describeCall({ ...call, identifiers, headers: propagationHeaders(identifiers, options) })
  }

  return {
    beginCall,
    addHeaders,
    noteInteraction,
    clearInteraction,
    isActive: active.read,
    deactivate: () => {
      active.replace(false)
      clearInteraction()
    },
  }
}

interface TrackedRequest {
  readonly calls: readonly PendingCall[]
  readonly headers: PendingCall['headers']
}

const installation = createCell<{ readonly trackers: readonly NetworkTracker[]; readonly restore: () => void } | undefined>(undefined)

function activeTrackers(): readonly NetworkTracker[] {
  return installation.read()?.trackers ?? []
}

function recordAll(request: TrackedRequest | undefined, httpMethod: string, result: DependencyCallResult, durationMilliseconds: number): void {
  request?.calls.forEach((call) => attemptSafely(() => call.record(httpMethod, result, durationMilliseconds)))
}

function withPropagation<Entry extends { readonly tracker: NetworkTracker; readonly call: PendingCall }>(
  entries: readonly Entry[],
  rawUrl: string,
  allowHeaders: boolean,
): TrackedRequest {
  const [first, ...rest] = entries
  if (first === undefined) return { calls: [], headers: [] }
  const leading = first.tracker.addHeaders(first.call, new URL(rawUrl, document.baseURI), allowHeaders)
  return { calls: [leading, ...rest.map((entry) => entry.call)], headers: leading.headers }
}

function beginAll(rawUrl: string) {
  return activeTrackers().flatMap((tracker) => {
    const call = attemptSafely(() => tracker.beginCall(rawUrl))
    return call ? [{ tracker, call }] : []
  })
}

function prepareFetch(input: RequestInfo | URL, init?: RequestInit) {
  const summary = summarizeFetchRequest(input, init)
  const entries = beginAll(summary.url)
  const mode = init?.mode ?? summary.request?.mode
  const tracked = withPropagation(entries, summary.url, mode !== 'no-cors')
  if (tracked.headers.length === 0) return { summary, tracked, forwarded: init }
  const headers = new Headers(init?.headers ?? summary.request?.headers)
  tracked.headers.filter(([name]) => !headers.has(name)).forEach(([name, value]) => headers.set(name, value))
  return { summary, tracked, forwarded: { ...init, headers } }
}

function wrapFetch(originalFetch: typeof fetch): typeof fetch {
  return function (this: unknown, ...fetchArguments: Parameters<typeof fetch>) {
    const prepared = attemptSafely(() => prepareFetch(...fetchArguments))
    if (!prepared || prepared.tracked.calls.length === 0) return originalFetch.apply(this, fetchArguments)
    const [input, init] = fetchArguments
    const send = prepared.forwarded === init
      ? () => originalFetch.apply(this, fetchArguments)
      : () => originalFetch.call(this, input, prepared.forwarded)
    return observeFetch(send, prepared.summary.signal, (result, durationMilliseconds) =>
      recordAll(prepared.tracked, prepared.summary.httpMethod, result, durationMilliseconds))
  } as typeof fetch
}

interface OpenedRequest {
  readonly rawUrl: string
  readonly httpMethod: string
  readonly entries: ReturnType<typeof beginAll>
  readonly headerNames: ReadonlySet<string>
}

const XML_FAILURES: ReadonlyArray<readonly [string, DependencyCallOutcome]> = [
  ['timeout', 'timed_out'],
  ['abort', 'aborted'],
  ['error', 'network_error'],
]

type XmlMethod = (this: XMLHttpRequest, ...methodArguments: unknown[]) => void

function replaceMethod(prototype: XMLHttpRequest, name: 'open' | 'send' | 'setRequestHeader', replacement: XmlMethod): void {
  Reflect.set(prototype, name, replacement)
}

function installXmlWrappers(): () => void {
  if (typeof XMLHttpRequest === 'undefined') return () => undefined
  const prototype = XMLHttpRequest.prototype
  const original = {
    open: prototype.open as unknown as XmlMethod,
    send: prototype.send as unknown as XmlMethod,
    setRequestHeader: prototype.setRequestHeader as unknown as XmlMethod,
  }
  const opened = new WeakMap<XMLHttpRequest, OpenedRequest>()

  const wrappers: Record<keyof typeof original, XmlMethod> = {
    open(...methodArguments) {
      original.open.apply(this, methodArguments)
      opened.delete(this)
      attemptSafely(() => {
        const [method, url] = methodArguments
        const rawUrl = String(url)
        opened.set(this, {
          rawUrl,
          httpMethod: typeof method === 'string' ? method : 'OTHER',
          entries: beginAll(rawUrl),
          headerNames: new Set(),
        })
      })
    },
    setRequestHeader(...methodArguments) {
      original.setRequestHeader.apply(this, methodArguments)
      attemptSafely(() => {
        const request = opened.get(this)
        const name = String(methodArguments[0]).toLowerCase()
        if (!request || ![TRACE_HEADER, INTERACTION_HEADER, TRACEPARENT_HEADER].includes(name)) return
        opened.set(this, { ...request, headerNames: new Set([...request.headerNames, name]) })
      })
    },
    send(...methodArguments) {
      const stopObserving = attemptSafely(() => observeSend(this))
      try {
        return original.send.apply(this, methodArguments)
      } catch (error) {
        attemptSafely(() => stopObserving?.())
        throw error
      }
    },
  }

  function observeSend(xmlRequest: XMLHttpRequest): (() => void) | undefined {
    const request = opened.get(xmlRequest)
    if (!request || request.entries.length === 0 || xmlRequest.readyState !== 1) return undefined
    const tracked = withPropagation(request.entries, request.rawUrl, true)
    tracked.headers
      .filter(([name]) => !request.headerNames.has(name))
      .forEach(([name, value]) => original.setRequestHeader.call(xmlRequest, name, value))
    opened.delete(xmlRequest)
    const startedAt = performance.now()
    const failure = createCell<DependencyCallOutcome | undefined>(undefined)
    const listeners = new AbortController()
    XML_FAILURES.forEach(([type, outcome]) =>
      xmlRequest.addEventListener(type, () => failure.replace(outcome), { once: true, capture: true, signal: listeners.signal }))
    xmlRequest.addEventListener('loadend', () => {
      listeners.abort()
      const outcome = failure.read()
      recordAll(tracked, request.httpMethod, outcome ? transportFailure(outcome) : classifyDependencyResponse(xmlRequest.status), performance.now() - startedAt)
    }, { once: true, capture: true, signal: listeners.signal })
    return () => listeners.abort()
  }

  const names = ['open', 'send', 'setRequestHeader'] as const
  names.forEach((name) => replaceMethod(prototype, name, wrappers[name]))
  return () => names
    .filter((name) => (prototype[name] as unknown) === wrappers[name])
    .forEach((name) => replaceMethod(prototype, name, original[name]))
}

function isKeyboardActivation(event: KeyboardEvent): boolean {
  if (event.repeat) return false
  if (event.key === 'Enter') return true
  return event.key === ' ' && !(event.target instanceof Element && event.target.closest(TEXT_ENTRY))
}

function installWrappers(): () => void {
  const originalFetch = window.fetch
  const wrappedFetch = typeof originalFetch === 'function' ? wrapFetch(originalFetch) : originalFetch
  window.fetch = wrappedFetch
  const restoreXml = installXmlWrappers()
  const listeners = new AbortController()
  const listenerOptions = { capture: true, passive: true, signal: listeners.signal }
  const noteInteraction = () => activeTrackers().forEach((tracker) => attemptSafely(tracker.noteInteraction))
  document.addEventListener('click', noteInteraction, listenerOptions)
  document.addEventListener('submit', noteInteraction, listenerOptions)
  document.addEventListener('keydown', (event) => {
    if (isKeyboardActivation(event)) noteInteraction()
  }, listenerOptions)
  window.addEventListener('popstate', clearNetworkInteraction, listenerOptions)
  return () => {
    listeners.abort()
    restoreXml()
    if (window.fetch === wrappedFetch) window.fetch = originalFetch
  }
}

/** Ends the causal window, for example after a navigation. */
export function clearNetworkInteraction(): void {
  activeTrackers().forEach((tracker) => tracker.clearInteraction())
}

export function installNetworkAutoTrack(runtime: NetworkAutoTrackRuntime, options: NetworkAutoTrackOptions = {}): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined
  return attemptSafely(() => {
    const tracker = createTracker(runtime, options)
    const existing = installation.read()
    installation.replace({ trackers: [...(existing?.trackers ?? []), tracker], restore: existing?.restore ?? installWrappers() })
    return () => {
      const current = installation.read()
      if (!current || !tracker.isActive()) return
      tracker.deactivate()
      const remaining = current.trackers.filter((candidate) => candidate !== tracker)
      installation.replace(remaining.length > 0 ? { ...current, trackers: remaining } : undefined)
      if (remaining.length === 0) attemptSafely(current.restore)
    }
  }) ?? (() => undefined)
}
