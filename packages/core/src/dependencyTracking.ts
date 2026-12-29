import type { Emitter } from './events.js'
import { isRegisteredIngestEndpoint, parseDependencyUrl } from './ingestEndpoints.js'

export const DEPENDENCY_CALL_EVENT = '$dependency_call'

const DEPENDENCY_CALL_OUTCOMES = ['succeeded', 'http_error', 'rate_limited', 'network_error', 'timed_out', 'aborted'] as const
const DEPENDENCY_HTTP_METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'OTHER'] as const

export type DependencyCallOutcome = (typeof DEPENDENCY_CALL_OUTCOMES)[number]
export type DependencyHttpMethod = (typeof DEPENDENCY_HTTP_METHODS)[number]
export type DependencyExecutionOrigin = 'browser' | 'server'
export type DependencyCorrelationSource = 'client_causal_window' | 'propagated_trace' | 'none'
export type DependencyResponseVisibility = 'visible' | 'opaque'

export interface DependencyCallProperties {
  readonly dependencyServiceName: string
  readonly dependencyHost: string
  readonly dependencyPathTemplate: string
  readonly httpMethod: DependencyHttpMethod
  readonly httpStatusCode?: number
  readonly durationMilliseconds: number
  readonly dependencyOutcome: DependencyCallOutcome
  readonly executionOrigin: DependencyExecutionOrigin
  readonly responseVisibility: DependencyResponseVisibility
  readonly route?: string
  readonly interactionIdentifier?: string
  readonly traceIdentifier?: string
  readonly correlationSource: DependencyCorrelationSource
}

export const DEPENDENCY_CALL_KEYS: readonly Exclude<keyof DependencyCallProperties, 'route'>[] = [
  'dependencyServiceName', 'dependencyHost', 'dependencyPathTemplate', 'httpMethod', 'httpStatusCode',
  'durationMilliseconds', 'dependencyOutcome', 'executionOrigin', 'responseVisibility',
  'interactionIdentifier', 'traceIdentifier', 'correlationSource',
]

export interface DependencyPathNormalizationOptions {
  /** Registered templates for this host. An unmatched path becomes '/:unmatched'. */
  readonly registeredPathTemplates?: readonly string[]
  /** Third-party default. Records '/' unless templates are registered. */
  readonly recordHostOnly?: boolean
}

export interface DependencyTargetOptions {
  readonly serviceNameOverrides?: Readonly<Record<string, string>>
  readonly ignoredDependencyHosts?: readonly string[]
  readonly includedDependencyHosts?: readonly string[]
  readonly firstPartyDependencyHosts?: readonly string[]
  readonly dependencyPathTemplates?: Readonly<Record<string, readonly string[]>>
  readonly pathNormalizer?: (dependencyHost: string, pathname: string) => string
}

export type DependencyTarget = Pick<DependencyCallProperties, 'dependencyServiceName' | 'dependencyHost' | 'dependencyPathTemplate'>

export interface IncomingFoggleTrace {
  readonly traceIdentifier?: string
  readonly interactionIdentifier?: string
}

export interface TrackDependencyCallInput extends IncomingFoggleTrace {
  readonly dependencyServiceName?: string
  readonly dependencyHost: string
  /** Raw path or template. Always passed through normalizeDependencyPathTemplate. */
  readonly dependencyPathTemplate: string
  readonly httpMethod: string
  readonly httpStatusCode?: number
  readonly durationMilliseconds: number
  readonly dependencyOutcome: DependencyCallOutcome
  readonly responseVisibility?: DependencyResponseVisibility
  readonly route?: string
}

export interface DependencyCallEnvelope {
  readonly sampleRate?: number
}

export type EmitDependencyCall = (input: DependencyCallProperties, envelope?: DependencyCallEnvelope) => void

export interface TrackedFetchOptions extends DependencyTargetOptions {
  readonly emitDependencyCall: EmitDependencyCall
  readonly underlyingFetch?: typeof fetch
  /** Default 600. Clamped to 1..6000. */
  readonly maximumDependencyCallsPerMinute?: number
  /** 0 < rate <= 1. Default 1. Writes envelope sampleRate when below 1. */
  readonly succeededCallSampleRate?: number
  readonly readIncomingTrace?: () => IncomingFoggleTrace | undefined
}

export interface DependencyCallResult {
  readonly dependencyOutcome: DependencyCallOutcome
  readonly responseVisibility: DependencyResponseVisibility
  readonly httpStatusCode?: number
}

const REDACTED_SEGMENT = ':identifier'
const MAXIMUM_SEGMENTS = 10
const MAXIMUM_PATH_LENGTH = 200
const MAXIMUM_SEGMENT_LENGTH = 32
const MAXIMUM_LABEL_LENGTH = 64
const INTERNAL_HOST = 'internal'
const FALLBACK_LABEL = 'an external service'
const PLACEHOLDER = /^:[a-z_]{1,32}$/
const TRACE_IDENTIFIER = /^(?!0{32}$)[0-9a-f]{32}$/
const INTERACTION_IDENTIFIER = /^i_[a-z0-9]{24}$/
const TRACEPARENT = /^00-((?!0{32})[0-9a-f]{32})-(?!0{16})[0-9a-f]{16}-[0-9a-f]{2}$/
const HOST_PATTERN = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::([0-9]{1,5}))?$/
const PERSONAL_VALUE = /@|\b(?:\d{1,3}\.){3}\d{1,3}\b|\d{7,}|(?:\d[._-]?){9,}/
const LABEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._/&()-]{0,63}$/

const SENSITIVE_KEYWORDS: ReadonlySet<string> = new Set(
  'token tokens reset password-reset password invite invites share verify verification-code activate activation confirm key keys secret search users user u people customers accounts email'.split(' '),
)
const INTERNAL_HOST_ENDING = /(?:\.(?:\d+|0x[0-9a-f]*|internal|local|localhost|corp|lan|home|localdomain|arpa))$/

const SERVICE_CATALOG: ReadonlyArray<readonly [string, string]> = [
  ['stripe.com', 'Stripe'],
  ['plaid.com', 'Plaid'],
  ['clerk.com', 'Clerk'],
  ['clerk.accounts.dev', 'Clerk'],
  ['auth0.com', 'Auth0'],
  ['supabase.co', 'Supabase'],
  ['supabase.com', 'Supabase'],
  ['firebaseio.com', 'Firebase'],
  ['firebasestorage.googleapis.com', 'Firebase'],
  ['identitytoolkit.googleapis.com', 'Firebase'],
  ['twilio.com', 'Twilio'],
  ['sendgrid.com', 'SendGrid'],
]

export function attemptSafely<Result>(work: () => Result): Result | undefined {
  try {
    return work()
  } catch {
    return undefined
  }
}

function presentOnly<Fields extends object>(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Fields
}

function nonEmptyParts(text: string, separator: string | RegExp): readonly string[] {
  return text.split(separator).filter((part) => part.length > 0)
}

function isTokenShaped(word: string): boolean {
  const digitCount = word.replace(/\D/g, '').length
  if (digitCount >= 4 || word.length > MAXIMUM_SEGMENT_LENGTH) return true
  if (word.length >= 8 && digitCount > 0 && /[A-Za-z]/.test(word)) return true
  return word.length >= 10 && /[a-z]/.test(word) && /[A-Z]/.test(word) && !/[_-]/.test(word)
}

function normalizeSegment(segment: string): string {
  if (PLACEHOLDER.test(segment)) return segment
  const decoded = attemptSafely(() => decodeURIComponent(segment))
  if (decoded === undefined || !/^[A-Za-z0-9._~-]+$/.test(decoded) || isTokenShaped(decoded)) return REDACTED_SEGMENT
  return decoded
}

function canonicalSegments(pathname: string): readonly string[] {
  const parts = nonEmptyParts(pathname.split(/[?#;]/, 1)[0] ?? '', '/')
  const capped = parts.length > MAXIMUM_SEGMENTS ? [...parts.slice(0, MAXIMUM_SEGMENTS - 1), REDACTED_SEGMENT] : parts
  const segments = capped.map(normalizeSegment)
  return segments.map((segment, position) =>
    position > 0 && SENSITIVE_KEYWORDS.has(segments[position - 1]!.toLowerCase()) ? REDACTED_SEGMENT : segment,
  )
}

function joinSegments(segments: readonly string[]): string {
  const joined = `/${segments.join('/')}`
  if (joined.length <= MAXIMUM_PATH_LENGTH) return joined
  return joined.slice(0, joined.lastIndexOf('/', MAXIMUM_PATH_LENGTH)) || '/'
}

function templateMatches(template: readonly string[], segments: readonly string[]): boolean {
  return template.length === segments.length &&
    template.every((part, position) => PLACEHOLDER.test(part) || part === segments[position])
}

function resolveSegments(segments: readonly string[], options: DependencyPathNormalizationOptions): string {
  if (options.registeredPathTemplates === undefined) return options.recordHostOnly === true ? '/' : joinSegments(segments)
  const matched = options.registeredPathTemplates.map(canonicalSegments).find((template) => templateMatches(template, segments))
  return matched === undefined ? '/:unmatched' : joinSegments(matched)
}

export function normalizeDependencyPathTemplate(pathname: string, options: DependencyPathNormalizationOptions = {}): string {
  return resolveSegments(canonicalSegments(typeof pathname === 'string' ? pathname : ''), options)
}

function hostnameOf(host: string): string {
  return host.startsWith('[') ? `${host.split(']')[0]}]` : host.split(':')[0]!
}

function isIpv6Host(host: string): boolean {
  const bare = /^[0-9a-f:.]+$/.test(host) && host.split(':').length > 2
  if (!bare && !/^\[[0-9a-f:.]+\](?::\d{1,5})?$/.test(host)) return false
  return parseDependencyUrl(bare ? `http://[${host}]` : `http://${host}`) !== undefined
}

export function maskDependencyHost(rawHost: unknown): string | undefined {
  if (typeof rawHost !== 'string' || rawHost.length > 253) return undefined
  const host = rawHost.toLowerCase()
  if (isIpv6Host(host)) return INTERNAL_HOST
  const match = HOST_PATTERN.exec(host)
  if (match === null || (match[1] !== undefined && !(Number(match[1]) >= 1 && Number(match[1]) <= 65535))) return undefined
  const hostname = hostnameOf(host)
  return !hostname.includes('.') || INTERNAL_HOST_ENDING.test(hostname) ? INTERNAL_HOST : host
}

function isValidLabel(label: string): boolean {
  if (!LABEL_PATTERN.test(label) || PERSONAL_VALUE.test(label)) return false
  const words = nonEmptyParts(label, /[ &]+/)
  return words.length <= 6 && !words.flatMap((word) => word.split(/[/()]+/))
    .some((word) => isTokenShaped(/^[A-Z][a-z]+$/.test(word) ? word.toLowerCase() : word))
}

function isHostnameLabel(label: string): boolean {
  if (label.length > MAXIMUM_LABEL_LENGTH || PERSONAL_VALUE.test(label)) return false
  if (maskDependencyHost(label) !== label || label === INTERNAL_HOST) return false
  const hostname = hostnameOf(label)
  return /\.[a-z]{2,63}$/.test(hostname) && !/(?:\d{1,3}-){3}\d{1,3}/.test(hostname) &&
    hostname.split('.').every((part) => part.length <= MAXIMUM_SEGMENT_LENGTH)
}

function validServiceName(label: unknown): string | undefined {
  if (typeof label !== 'string') return undefined
  return isValidLabel(label) || isHostnameLabel(label) ? label : undefined
}

function serviceNameFromHost(maskedHost: string): string {
  const parts = hostnameOf(maskedHost).split('.')
  const shortened = parts.map((_, position) => parts.slice(position).join('.')).find((candidate) => candidate.length <= MAXIMUM_LABEL_LENGTH)
  return validServiceName(maskedHost) ?? validServiceName(shortened) ?? FALLBACK_LABEL
}

function resolveServiceName(maskedHost: string, override: unknown): string {
  const hostname = hostnameOf(maskedHost)
  const catalogEntry = SERVICE_CATALOG.find(([suffix]) => hostname === suffix || hostname.endsWith(`.${suffix}`))
  return validServiceName(override) ?? catalogEntry?.[1] ?? serviceNameFromHost(maskedHost)
}

function hostLookup<Value>(entries: ReadonlyArray<readonly [string, Value]>): (url: URL) => Value | undefined {
  const byHost = new Map(entries.map(([host, value]) => [String(host).toLowerCase(), value]))
  return (url) => byHost.get(url.host) ?? byHost.get(url.hostname)
}

function hostMatcher(hosts: readonly string[]): (url: URL) => boolean {
  const lookup = hostLookup(hosts.map((host) => [host, true] as const))
  return (url) => lookup(url) === true
}

function customizedSegments(segments: readonly string[], customized: unknown): readonly string[] {
  if (typeof customized !== 'string') return segments
  const proposed = canonicalSegments(customized)
  if (proposed.length !== segments.length) return segments
  return segments.map((segment, position) => (PLACEHOLDER.test(proposed[position]!) ? proposed[position]! : segment))
}

/** Resolves the recorded target, or undefined when the request must not be tracked. */
export function createDependencyTargetResolver(
  options: DependencyTargetOptions,
  pageHost?: string,
): (url: URL) => DependencyTarget | undefined {
  const isIgnored = hostMatcher(options.ignoredDependencyHosts ?? [])
  const isIncluded = options.includedDependencyHosts === undefined ? () => true : hostMatcher(options.includedDependencyHosts)
  const isFirstParty = hostMatcher([...(options.firstPartyDependencyHosts ?? []), ...(pageHost ? [pageHost] : [])])
  const readOverride = hostLookup(Object.entries(options.serviceNameOverrides ?? {}))
  const readTemplates = hostLookup(Object.entries(options.dependencyPathTemplates ?? {}))

  return (url) => {
    if (isRegisteredIngestEndpoint(url) || isIgnored(url) || !isIncluded(url)) return undefined
    const dependencyHost = maskDependencyHost(url.host) ?? INTERNAL_HOST
    const recordHostOnly = !isFirstParty(url)
    const registeredPathTemplates = readTemplates(url)
    const segments = canonicalSegments(url.pathname)
    const customized = options.pathNormalizer && (!recordHostOnly || registeredPathTemplates)
      ? customizedSegments(segments, options.pathNormalizer(dependencyHost, url.pathname))
      : segments
    return {
      dependencyServiceName: resolveServiceName(dependencyHost, readOverride(url)),
      dependencyHost,
      dependencyPathTemplate: resolveSegments(customized, { registeredPathTemplates, recordHostOnly }),
    }
  }
}

function isStatusCode(status: unknown): status is number {
  return typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599
}

function outcomeForStatus(status: number): DependencyCallOutcome {
  if (status === 429) return 'rate_limited'
  return status >= 400 ? 'http_error' : 'succeeded'
}

export function classifyDependencyResponse(status: number, responseType?: string): DependencyCallResult {
  if (responseType === 'opaque' || responseType === 'opaqueredirect' || !isStatusCode(status)) {
    return { dependencyOutcome: 'succeeded', responseVisibility: 'opaque' }
  }
  return { dependencyOutcome: outcomeForStatus(status), responseVisibility: 'visible', httpStatusCode: status }
}

export function transportFailure(dependencyOutcome: DependencyCallOutcome): DependencyCallResult {
  return { dependencyOutcome, responseVisibility: 'visible' }
}

function errorName(error: unknown): unknown {
  return (error as { readonly name?: unknown } | null | undefined)?.name
}

export function classifyDependencyError(error: unknown, signal?: AbortSignal | null): DependencyCallResult {
  if (errorName(error) === 'TimeoutError') return transportFailure('timed_out')
  if (signal?.aborted && errorName(signal.reason) === 'TimeoutError') return transportFailure('timed_out')
  return transportFailure(errorName(error) === 'AbortError' || signal?.aborted ? 'aborted' : 'network_error')
}

function normalizedResult(input: TrackDependencyCallInput): DependencyCallResult | undefined {
  const dependencyOutcome = DEPENDENCY_CALL_OUTCOMES.find((outcome) => outcome === input.dependencyOutcome)
  if (dependencyOutcome === undefined) return undefined
  if (input.responseVisibility !== undefined && input.responseVisibility !== 'visible' && input.responseVisibility !== 'opaque') return undefined
  const needsStatus = dependencyOutcome === 'http_error' || dependencyOutcome === 'rate_limited'
  if (input.responseVisibility === 'opaque') return needsStatus ? undefined : { dependencyOutcome, responseVisibility: 'opaque' }
  if (!needsStatus && dependencyOutcome !== 'succeeded') return transportFailure(dependencyOutcome)
  const status = input.httpStatusCode
  if (status === undefined && !needsStatus) return { dependencyOutcome, responseVisibility: 'opaque' }
  return isStatusCode(status) && outcomeForStatus(status) === dependencyOutcome ? classifyDependencyResponse(status) : undefined
}

export function clampWholeNumber(value: unknown, fallback: number, minimum: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(maximum, Math.max(minimum, Math.round(value)))
}

function matching(pattern: RegExp, value: unknown): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined
}

function validTrace(trace: IncomingFoggleTrace | undefined): IncomingFoggleTrace {
  return presentOnly({
    interactionIdentifier: matching(INTERACTION_IDENTIFIER, trace?.interactionIdentifier),
    traceIdentifier: matching(TRACE_IDENTIFIER, trace?.traceIdentifier),
  })
}

function isAbsolutePath(path: unknown): path is string {
  return typeof path === 'string' && path.startsWith('/')
}

function buildProperties(
  input: TrackDependencyCallInput,
  dependencyHost: string,
  executionOrigin: DependencyExecutionOrigin,
  correlationSource: DependencyCorrelationSource,
): DependencyCallProperties | undefined {
  const result = normalizedResult(input)
  if (result === undefined || !Number.isFinite(input.durationMilliseconds) || !isAbsolutePath(input.dependencyPathTemplate)) return undefined
  const method = typeof input.httpMethod === 'string' ? input.httpMethod.toUpperCase() : ''
  const trace = validTrace(input)
  return presentOnly({
    dependencyServiceName: resolveServiceName(dependencyHost, input.dependencyServiceName),
    dependencyHost,
    dependencyPathTemplate: normalizeDependencyPathTemplate(input.dependencyPathTemplate),
    httpMethod: DEPENDENCY_HTTP_METHODS.find((known) => known === method) ?? 'OTHER',
    ...result,
    durationMilliseconds: clampWholeNumber(input.durationMilliseconds, 0, 0, 600_000),
    executionOrigin,
    route: isAbsolutePath(input.route) ? normalizeDependencyPathTemplate(input.route) : undefined,
    ...trace,
    correlationSource: Object.keys(trace).length > 0 ? correlationSource : 'none',
  })
}

export function buildBrowserDependencyCall(input: TrackDependencyCallInput, isCorrelated: boolean): DependencyCallProperties | undefined {
  return buildProperties(input, input.dependencyHost, 'browser', isCorrelated ? 'client_causal_window' : 'none')
}

export function trackDependencyCall(emitDependencyCall: EmitDependencyCall, input: TrackDependencyCallInput): void {
  attemptSafely(() => {
    const dependencyHost = maskDependencyHost(input.dependencyHost)
    const properties = dependencyHost === undefined ? undefined : buildProperties(input, dependencyHost, 'server', 'propagated_trace')
    if (properties !== undefined) emitDependencyCall(properties)
  })
}

/** Bridges tracked calls onto an emitter, keeping the sampling rate on the envelope. */
export function emitDependencyCallsTo(emitter: Pick<Emitter, 'emit'>): EmitDependencyCall {
  return (properties, envelope = {}) => {
    emitter.emit({ ...envelope, event: DEPENDENCY_CALL_EVENT, properties: { ...properties } })
  }
}

export function resolveSucceededSampleRate(rate: unknown, fallback = 1): number {
  return typeof rate === 'number' && rate > 0 && rate <= 1 ? Math.max(0.001, rate) : fallback
}

interface CallUsage {
  readonly totalCount: number
  readonly minuteStart: number
  readonly minuteCount: number
}

function admitWithinBudget(usage: CallUsage, now: number, callsPerMinute: number, totalCalls: number): CallUsage | undefined {
  const isSameMinute = now >= usage.minuteStart && now - usage.minuteStart < 60_000
  const minuteCount = isSameMinute ? usage.minuteCount : 0
  if (usage.totalCount >= totalCalls || minuteCount >= callsPerMinute) return undefined
  return { totalCount: usage.totalCount + 1, minuteStart: isSameMinute ? usage.minuteStart : now, minuteCount: minuteCount + 1 }
}

/** Returns the envelope for a call to keep, or undefined to drop it. */
export function createDependencyCallGate(callsPerMinute: number, succeededSampleRate: number, totalCalls = Infinity) {
  let usage: CallUsage = { totalCount: 0, minuteStart: -Infinity, minuteCount: 0 }
  return (dependencyOutcome: DependencyCallOutcome): DependencyCallEnvelope | undefined => {
    const sampleRate = dependencyOutcome === 'succeeded' ? succeededSampleRate : 1
    if (sampleRate < 1 && Math.random() >= sampleRate) return undefined
    const admitted = admitWithinBudget(usage, Date.now(), callsPerMinute, totalCalls)
    if (admitted === undefined) return undefined
    usage = admitted
    return sampleRate < 1 ? { sampleRate } : {}
  }
}

export interface FetchRequestSummary {
  readonly url: string
  readonly httpMethod: string
  readonly request: Request | undefined
  readonly signal: AbortSignal | null | undefined
}

export function summarizeFetchRequest(input: RequestInfo | URL, init?: RequestInit): FetchRequestSummary {
  const request = typeof input === 'object' && 'method' in input ? (input as Request) : undefined
  const method: unknown = init?.method ?? (request ? request.method : 'GET')
  return {
    url: request ? request.url : String(input),
    httpMethod: typeof method === 'string' ? method : 'OTHER',
    request,
    signal: init?.signal ?? request?.signal,
  }
}

/** Observes a fetch without altering its result. `record` errors never reach the caller. */
export function observeFetch(
  send: () => Promise<Response>,
  signal: AbortSignal | null | undefined,
  record: (result: DependencyCallResult, durationMilliseconds: number) => void,
): Promise<Response> {
  const startedAt = performance.now()
  const finish = (classify: () => DependencyCallResult) => attemptSafely(() => record(classify(), performance.now() - startedAt))
  return send().then(
    (response) => {
      finish(() => classifyDependencyResponse(response.status, response.type))
      return response
    },
    (error: unknown) => {
      finish(() => classifyDependencyError(error, signal))
      throw error
    },
  )
}

export function createTrackedFetch(options: TrackedFetchOptions): typeof fetch {
  const underlyingFetch: typeof fetch = options.underlyingFetch ?? ((input, init) => globalThis.fetch(input, init))
  const resolveTarget = createDependencyTargetResolver(options)
  const admitCall = createDependencyCallGate(
    clampWholeNumber(options.maximumDependencyCallsPerMinute, 600, 1, 6000),
    resolveSucceededSampleRate(options.succeededCallSampleRate),
  )

  const prepare = (input: RequestInfo | URL, init?: RequestInit) => {
    const summary = summarizeFetchRequest(input, init)
    const url = parseDependencyUrl(summary.url, typeof document === 'undefined' ? undefined : document.baseURI)
    const target = url && resolveTarget(url)
    if (!target) return undefined
    const trace = validTrace(attemptSafely(() => options.readIncomingTrace?.()))
    return { summary, target, trace }
  }

  return ((...fetchArguments: Parameters<typeof fetch>) => {
    const prepared = attemptSafely(() => prepare(...fetchArguments))
    if (prepared === undefined) return underlyingFetch(...fetchArguments)
    return observeFetch(() => underlyingFetch(...fetchArguments), prepared.summary.signal, (result, durationMilliseconds) => {
      const envelope = admitCall(result.dependencyOutcome)
      if (envelope === undefined) return
      const properties = buildProperties(
        { ...prepared.target, ...prepared.trace, ...result, httpMethod: prepared.summary.httpMethod, durationMilliseconds },
        prepared.target.dependencyHost,
        'server',
        'propagated_trace',
      )
      if (properties !== undefined) options.emitDependencyCall(properties, envelope)
    })
  }) as typeof fetch
}

function readHeader(headers: { get(name: string): string | null }, name: string): string | undefined {
  const value = headers.get(name)
  if (value === null) return undefined
  return typeof value === 'string' && value.length <= 128 ? value : ''
}

/** Parses Layer 2 headers. Returns undefined when absent, duplicated, oversized, or malformed. */
export function readFoggleTraceHeaders(headers: { get(name: string): string | null }): IncomingFoggleTrace | undefined {
  return attemptSafely(() => {
    const [trace, interaction, traceparent] = ['x-foggle-trace-identifier', 'x-foggle-interaction-identifier', 'traceparent']
      .map((name) => readHeader(headers, name))
    const embeddedTrace = traceparent === undefined ? undefined : TRACEPARENT.exec(traceparent)?.[1]
    if (traceparent !== undefined && embeddedTrace === undefined) return undefined
    if (trace !== undefined && !TRACE_IDENTIFIER.test(trace)) return undefined
    if (interaction !== undefined && !INTERACTION_IDENTIFIER.test(interaction)) return undefined
    const parsed = validTrace({ traceIdentifier: trace ?? embeddedTrace, interactionIdentifier: interaction })
    return Object.keys(parsed).length > 0 ? parsed : undefined
  })
}
