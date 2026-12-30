import {
  DEPENDENCY_CALL_EVENT,
  attemptSafely,
  clampWholeNumber,
  classifyDependencyResponse,
  createDependencyCallGate,
  createDependencyTargetResolver,
  normalizeEventOwner,
  observeFetch,
  parseDependencyUrl,
  resolveSucceededSampleRate,
  summarizeFetchRequest,
  transportFailure,
  utf8Bytes,
} from '@foggle/core'
import type {
  DependencyCallEnvelope,
  DependencyCallOutcome,
  DependencyCallResult,
  DependencyErrorCode,
  DependencyTarget,
  DependencyTargetOptions,
  EventOwner,
  FogglePrimitive,
} from '@foggle/core'
import { normalizePagePathForTelemetry, redactWebEvent } from './redact.js'

export interface TracePropagationTarget {
  /** @deprecated Header propagation is disabled in v1 (header-free browser dependency capture). */
  readonly origin: string
  /** @deprecated Header propagation is disabled in v1 (header-free browser dependency capture). */
  readonly pathPrefix: string
}

export interface NetworkAutoTrackOptions extends DependencyTargetOptions {
  /** Causal interaction window for inheriting recent interaction owner. Default 2000. Clamped 0..10000. */
  readonly correlationWindowMilliseconds?: number
  /** Optional map of sanitized route templates to flow names for dependency_call flow_name tagging. */
  readonly flowNameByRoute?: Readonly<Record<string, string>>
  /** @deprecated Ignored in v1. Browser dependency capture adds zero request headers. */
  readonly propagateTraceTargets?: readonly TracePropagationTarget[]
  /** @deprecated Ignored in v1. Browser dependency capture adds zero request headers. */
  readonly traceHeaderFormat?: 'foggle' | 'w3c_traceparent'
  /** @deprecated Ignored in v1. Browser dependency capture adds zero request headers. */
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
  readonly owner?: EventOwner
}

export interface NetworkAutoTrackRuntime {
  readonly emit: (
    event: '$dependency_call' | '$interaction',
    properties: Record<string, FogglePrimitive>,
    envelope?: NetworkEventEnvelope,
  ) => void
  readonly readEventConsent: () => boolean
  readonly readSessionIdentifier: () => string | undefined
  readonly readRedactedFields: () => readonly string[]
  readonly readIdentityGeneration: () => number
  readonly readRoute: () => string
  readonly readOwner?: () => EventOwner | undefined
}

interface IdentitySnapshot {
  readonly sessionIdentifier: string | undefined
  readonly identityGeneration: number
}

interface LastInteraction {
  readonly route: string
  readonly startedAt: number
  readonly identityGeneration: number
  readonly owner: EventOwner | undefined
}

interface PendingCall extends IdentitySnapshot {
  readonly target: DependencyTarget
  readonly isSameOrigin: boolean
  readonly normalizedRoute: string
  readonly flowName: string | undefined
  readonly owner: EventOwner | undefined
  readonly record: (httpMethod: string, result: DependencyCallResult, durationMilliseconds: number) => void
}

interface NetworkTracker {
  readonly beginCall: (rawUrl: string) => PendingCall | undefined
  readonly noteInteraction: (owner?: EventOwner) => void
  readonly clearInteraction: () => void
  readonly isActive: () => boolean
  readonly deactivate: () => void
}

const MAXIMUM_DURATION_MILLISECONDS = 600_000
const MAXIMUM_OPERATION_BYTES = 64
const TEXT_ENTRY = 'input, textarea, select, [contenteditable]'
const ALLOWED_HTTP_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])

const STATUS_ERROR_CODES: Readonly<Record<number, DependencyErrorCode>> = {
  400: 'invalid_request',
  401: 'unauthorized',
  403: 'forbidden',
  404: 'not_found',
  429: 'rate_limited',
}

const OUTCOME_ERROR_CODES: Readonly<Record<Exclude<DependencyCallOutcome, 'succeeded'>, DependencyErrorCode>> = {
  http_error: 'server_error',
  rate_limited: 'rate_limited',
  network_error: 'network_error',
  timed_out: 'timeout',
  aborted: 'aborted',
}

function createCell<Value>(initial: Value) {
  let current = initial
  return {
    read: (): Value => current,
    replace: (next: Value): void => {
      current = next
    },
  }
}

function normalizeHttpMethod(rawMethod: string): string {
  const upper = rawMethod.trim().toUpperCase()
  return ALLOWED_HTTP_METHODS.has(upper) ? upper : 'OTHER'
}

function buildDependencyOperation(httpMethod: string, pathTemplate: string): string {
  const method = normalizeHttpMethod(httpMethod)
  const combined = `${method} ${pathTemplate}`
  return utf8Bytes(combined) <= MAXIMUM_OPERATION_BYTES ? combined : method
}

function classifyHttpStatusCode(status: number): DependencyErrorCode | undefined {
  if (status < 400) return undefined
  if (Object.hasOwn(STATUS_ERROR_CODES, status)) return STATUS_ERROR_CODES[status]
  return status < 500 ? 'other_client_error' : 'server_error'
}

function classifyBrowserErrorCode(result: DependencyCallResult): DependencyErrorCode | undefined {
  if (result.httpStatusCode !== undefined) return classifyHttpStatusCode(result.httpStatusCode)
  if (result.dependencyOutcome === 'succeeded') return undefined
  return OUTCOME_ERROR_CODES[result.dependencyOutcome]
}

function resolveDependencyName(target: DependencyTarget, isSameOrigin: boolean): string {
  if (isSameOrigin && target.dependencyServiceName === target.dependencyHost) return 'application'
  if (isSameOrigin && target.dependencyServiceName === 'an external service') return 'application'
  return target.dependencyServiceName
}

function resolveFlowName(
  flowNameByRoute: Readonly<Record<string, string>> | undefined,
  normalizedRoute: string,
): string | undefined {
  if (flowNameByRoute === undefined || !Object.hasOwn(flowNameByRoute, normalizedRoute)) return undefined
  const raw = flowNameByRoute[normalizedRoute]
  if (typeof raw !== 'string') return undefined
  const trimmed = raw.trim().slice(0, 64)
  return trimmed.length > 0 ? trimmed : undefined
}

function createTracker(runtime: NetworkAutoTrackRuntime, options: NetworkAutoTrackOptions): NetworkTracker {
  const resolveTarget = createDependencyTargetResolver(options, window.location.host || undefined)
  const windowMilliseconds = clampWholeNumber(options.correlationWindowMilliseconds, 2000, 0, 10_000)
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

  const recentInteractionOwner = (route: string, identityGeneration: number): EventOwner | undefined => {
    const interaction = lastInteraction.read()
    if (interaction === undefined) return undefined
    const isSameContext = interaction.route === route && interaction.identityGeneration === identityGeneration
    if (!isSameContext) clearInteraction()
    const isInsideWindow = windowMilliseconds > 0 && performance.now() - interaction.startedAt <= windowMilliseconds
    return isSameContext && isInsideWindow ? interaction.owner : undefined
  }

  const noteInteraction = (owner?: EventOwner): void => {
    if (!hasConsent()) return
    lastInteraction.replace({
      route: runtime.readRoute(),
      startedAt: performance.now(),
      identityGeneration: runtime.readIdentityGeneration(),
      owner: normalizeEventOwner(owner) ?? normalizeEventOwner(runtime.readOwner?.()),
    })
  }

  const isSameIdentity = (snapshot: IdentitySnapshot): boolean =>
    hasConsent() &&
    runtime.readIdentityGeneration() === snapshot.identityGeneration &&
    runtime.readSessionIdentifier() === snapshot.sessionIdentifier

  const finishCall = (
    call: PendingCall,
    httpMethod: string,
    result: DependencyCallResult,
    durationMilliseconds: number,
  ): void => {
    if (!isSameIdentity(call)) return
    const envelope = admitCall(result.dependencyOutcome)
    if (!envelope) return
    const redacted = runtime.readRedactedFields()
    const duration = Number.isFinite(durationMilliseconds)
      ? Math.min(Math.max(0, Math.round(durationMilliseconds)), MAXIMUM_DURATION_MILLISECONDS)
      : 0
    const statusCode =
      result.responseVisibility === 'visible' &&
      result.httpStatusCode !== undefined &&
      result.httpStatusCode >= 100 &&
      result.httpStatusCode <= 599
        ? result.httpStatusCode
        : undefined
    const errorCode = classifyBrowserErrorCode(result)
    const properties: Record<string, FogglePrimitive> = {
      dependency_name: resolveDependencyName(call.target, call.isSameOrigin),
      dependency_operation: buildDependencyOperation(httpMethod, call.target.dependencyPathTemplate),
      dependency_boundary: 'browser',
      dependency_duration_milliseconds: duration,
      route: call.normalizedRoute,
      ...(statusCode !== undefined ? { dependency_status_code: statusCode } : {}),
      ...(errorCode !== undefined ? { dependency_error_code: errorCode } : {}),
      ...(call.flowName !== undefined ? { flow_name: call.flowName } : {}),
    }
    const draft = redactWebEvent(
      {
        id: 'e_pending',
        ts: 0,
        v: 2,
        event: DEPENDENCY_CALL_EVENT,
        ...(call.sessionIdentifier === undefined ? {} : { session: call.sessionIdentifier }),
        properties,
      },
      redacted,
    )
    const keepOwner = call.owner !== undefined && !redacted.includes('owner')
    runtime.emit(DEPENDENCY_CALL_EVENT, draft.properties ?? {}, {
      ...envelope,
      ...(draft.session === undefined ? {} : { session: draft.session }),
      ...(keepOwner ? { owner: call.owner } : {}),
    })
  }

  const beginCall = (rawUrl: string): PendingCall | undefined => {
    if (!hasConsent()) return undefined
    const url = parseDependencyUrl(rawUrl, document.baseURI)
    const target = url && resolveTarget(url)
    if (!url || !target) return undefined
    const identityGeneration = runtime.readIdentityGeneration()
    const rawRoute = runtime.readRoute()
    const normalizedRoute = normalizePagePathForTelemetry(rawRoute)
    const owner =
      recentInteractionOwner(rawRoute, identityGeneration) ?? normalizeEventOwner(runtime.readOwner?.())
    const call: PendingCall = {
      target,
      isSameOrigin: url.origin === window.location.origin,
      sessionIdentifier: runtime.readSessionIdentifier(),
      identityGeneration,
      normalizedRoute,
      flowName: resolveFlowName(options.flowNameByRoute, normalizedRoute),
      owner,
      record: (httpMethod, result, durationMilliseconds) =>
        finishCall(call, httpMethod, result, durationMilliseconds),
    }
    return call
  }

  return {
    beginCall,
    noteInteraction,
    clearInteraction,
    isActive: active.read,
    deactivate: () => {
      active.replace(false)
      clearInteraction()
    },
  }
}

const installation = createCell<
  { readonly trackers: readonly NetworkTracker[]; readonly restore: () => void } | undefined
>(undefined)

function activeTrackers(): readonly NetworkTracker[] {
  return installation.read()?.trackers ?? []
}

function beginAll(rawUrl: string): readonly PendingCall[] {
  return activeTrackers().flatMap((tracker) => {
    const call = attemptSafely(() => tracker.beginCall(rawUrl))
    return call ? [call] : []
  })
}

function recordAll(
  calls: readonly PendingCall[],
  httpMethod: string,
  result: DependencyCallResult,
  durationMilliseconds: number,
): void {
  calls.forEach((call) => attemptSafely(() => call.record(httpMethod, result, durationMilliseconds)))
}

function wrapFetch(originalFetch: typeof fetch): typeof fetch {
  return function (this: unknown, ...fetchArguments: Parameters<typeof fetch>) {
    const prepared = attemptSafely(() => {
      const summary = summarizeFetchRequest(...fetchArguments)
      return { summary, calls: beginAll(summary.url) }
    })
    if (!prepared || prepared.calls.length === 0) return originalFetch.apply(this, fetchArguments)
    return observeFetch(
      () => originalFetch.apply(this, fetchArguments),
      prepared.summary.signal,
      (result, durationMilliseconds) =>
        recordAll(prepared.calls, prepared.summary.httpMethod, result, durationMilliseconds),
    )
  } as typeof fetch
}

interface OpenedRequest {
  readonly httpMethod: string
  readonly calls: readonly PendingCall[]
}

const XML_FAILURES: ReadonlyArray<readonly [string, DependencyCallOutcome]> = [
  ['timeout', 'timed_out'],
  ['abort', 'aborted'],
  ['error', 'network_error'],
]

type XmlMethod = (this: XMLHttpRequest, ...methodArguments: unknown[]) => void

function replaceMethod(prototype: XMLHttpRequest, name: 'open' | 'send', replacement: XmlMethod): void {
  Reflect.set(prototype, name, replacement)
}

function installXmlWrappers(): () => void {
  if (typeof XMLHttpRequest === 'undefined') return () => undefined
  const prototype = XMLHttpRequest.prototype
  const original = {
    open: prototype.open as unknown as XmlMethod,
    send: prototype.send as unknown as XmlMethod,
  }
  const opened = new WeakMap<XMLHttpRequest, OpenedRequest>()

  function observeSend(xmlRequest: XMLHttpRequest): (() => void) | undefined {
    const request = opened.get(xmlRequest)
    if (!request || request.calls.length === 0 || xmlRequest.readyState !== 1) return undefined
    opened.delete(xmlRequest)
    const startedAt = performance.now()
    const failure = createCell<DependencyCallOutcome | undefined>(undefined)
    const listeners = new AbortController()
    XML_FAILURES.forEach(([type, outcome]) =>
      xmlRequest.addEventListener(type, () => failure.replace(outcome), {
        once: true,
        capture: true,
        signal: listeners.signal,
      }),
    )
    xmlRequest.addEventListener(
      'loadend',
      () => {
        listeners.abort()
        const outcome = failure.read()
        recordAll(
          request.calls,
          request.httpMethod,
          outcome ? transportFailure(outcome) : classifyDependencyResponse(xmlRequest.status),
          performance.now() - startedAt,
        )
      },
      { once: true, capture: true, signal: listeners.signal },
    )
    return () => listeners.abort()
  }

  const wrappers: Record<keyof typeof original, XmlMethod> = {
    open(...methodArguments) {
      original.open.apply(this, methodArguments)
      opened.delete(this)
      attemptSafely(() => {
        const [method, url] = methodArguments
        opened.set(this, {
          httpMethod: typeof method === 'string' ? method : 'OTHER',
          calls: beginAll(String(url)),
        })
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

  const names = ['open', 'send'] as const
  names.forEach((name) => replaceMethod(prototype, name, wrappers[name]))
  return () =>
    names
      .filter((name) => (prototype[name] as unknown) === wrappers[name])
      .forEach((name) => replaceMethod(prototype, name, original[name]))
}

function isKeyboardActivation(event: KeyboardEvent): boolean {
  if (event.repeat) return false
  if (event.key === 'Enter') return true
  return event.key === ' ' && !(event.target instanceof Element && event.target.closest(TEXT_ENTRY))
}

function readInteractionOwner(target: EventTarget | null): EventOwner | undefined {
  if (!(target instanceof Element)) return undefined
  const ownerNode = target.closest('[data-foggle-owner]')
  return normalizeEventOwner(ownerNode?.getAttribute('data-foggle-owner'))
}

function installWrappers(): () => void {
  const originalFetch = window.fetch
  const wrappedFetch = typeof originalFetch === 'function' ? wrapFetch(originalFetch) : originalFetch
  window.fetch = wrappedFetch
  const restoreXml = installXmlWrappers()
  const listeners = new AbortController()
  const listenerOptions = { capture: true, passive: true, signal: listeners.signal }
  const noteFromEvent = (event: Event) => {
    const owner = readInteractionOwner(event.target)
    activeTrackers().forEach((tracker) => attemptSafely(() => tracker.noteInteraction(owner)))
  }
  document.addEventListener('click', noteFromEvent, listenerOptions)
  document.addEventListener('submit', noteFromEvent, listenerOptions)
  document.addEventListener(
    'keydown',
    (event) => {
      if (isKeyboardActivation(event)) noteFromEvent(event)
    },
    listenerOptions,
  )
  window.addEventListener('popstate', clearNetworkInteraction, listenerOptions)
  return () => {
    listeners.abort()
    restoreXml()
    if (window.fetch === wrappedFetch) window.fetch = originalFetch
  }
}

export function clearNetworkInteraction(): void {
  activeTrackers().forEach((tracker) => tracker.clearInteraction())
}

export function noteNetworkInteraction(owner?: EventOwner): void {
  activeTrackers().forEach((tracker) => attemptSafely(() => tracker.noteInteraction(owner)))
}

export function installNetworkAutoTrack(
  runtime: NetworkAutoTrackRuntime,
  options: NetworkAutoTrackOptions = {},
): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => undefined
  return (
    attemptSafely(() => {
      const tracker = createTracker(runtime, options)
      const existing = installation.read()
      installation.replace({
        trackers: [...(existing?.trackers ?? []), tracker],
        restore: existing?.restore ?? installWrappers(),
      })
      return () => {
        const current = installation.read()
        if (!current || !tracker.isActive()) return
        tracker.deactivate()
        const remaining = current.trackers.filter((candidate) => candidate !== tracker)
        installation.replace(remaining.length > 0 ? { ...current, trackers: remaining } : undefined)
        if (remaining.length === 0) attemptSafely(current.restore)
      }
    }) ?? (() => undefined)
  )
}
