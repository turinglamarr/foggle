import { cloudSink } from './cloudSink.js'
import { DEPENDENCY_CALL_EVENT, normalizeDependencyPathTemplate } from './dependencyTracking.js'
import { createEmitter, normalizeEventOwner, readEventConsent } from './events.js'
import type { DependencyErrorCode, DependencyMeasurementContext, EventOwner, FogglePrimitive, FoggleSink, MeasureDependencyCall } from './types.js'

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const STATUS_ERRORS: Readonly<Record<number, DependencyErrorCode>> = {
  400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 429: 'rate_limited',
}

export interface ServerFoggleClientOptions {
  readonly endpoint: string
  readonly writeKey: string
  readonly owner?: EventOwner
  readonly consent?: boolean | (() => boolean)
  readonly sinks?: readonly FoggleSink[]
  readonly fetch?: typeof fetch
  readonly now?: () => number
}

export interface ServerFoggleClient {
  readonly measureDependencyCall: MeasureDependencyCall
  readonly flush: () => Promise<void>
  readonly revokeConsent: () => void
  readonly dispose: () => void
}

export function classifyDependencyErrorCode(statusCode: number | undefined, thrownError?: unknown): DependencyErrorCode | undefined {
  if (statusCode !== undefined) return statusCode < 400 ? undefined : (STATUS_ERRORS[statusCode] ?? (statusCode < 500 ? 'other_client_error' : 'server_error'))
  if (!(thrownError instanceof Error)) return thrownError === undefined ? undefined : 'unknown_error'
  const code = (thrownError as Error & { code?: unknown }).code
  if (thrownError.name === 'AbortError') return 'aborted'
  if (thrownError.name === 'TimeoutError' || code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return 'timeout'
  if (thrownError.name === 'TypeError' || code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'ECONNRESET') return 'network_error'
  return 'unknown_error'
}

function clipUtf8Bytes(value: string, maximumBytes: number): string {
  const encoded = new TextEncoder().encode(value)
  if (encoded.length <= maximumBytes) return value
  const clipped = new TextDecoder().decode(encoded.slice(0, maximumBytes))
  return clipped.endsWith('\uFFFD') ? clipped.slice(0, -1) : clipped
}

function stripUrlDecorations(value: string): string {
  const withoutQueryOrHash = value.split(/[?#]/, 1)[0] ?? ''
  const withoutScheme = withoutQueryOrHash.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '')
  const userinfoEnd = withoutScheme.lastIndexOf('@')
  const withoutUserinfo = userinfoEnd >= 0 ? withoutScheme.slice(userinfoEnd + 1) : withoutScheme
  const pathStart = withoutUserinfo.indexOf('/')
  const looksLikeHost = /^[A-Za-z0-9.-]+(?::\d+)?$/.test(withoutUserinfo) || withoutUserinfo.startsWith('[')
  if (pathStart < 0) return looksLikeHost && withoutScheme !== withoutQueryOrHash ? '/' : withoutUserinfo
  const host = withoutUserinfo.slice(0, pathStart)
  const hostLooksLikeOrigin = host.includes('.') || host.startsWith('[') || host === 'localhost' || /^[A-Za-z0-9.-]+:\d+$/.test(host)
  if (withoutScheme !== withoutQueryOrHash || userinfoEnd >= 0 || hostLooksLikeOrigin) return withoutUserinfo.slice(pathStart)
  return withoutUserinfo
}

const cleanToken = (value: string, fallback: string): string => clipUtf8Bytes(value.replace(/[^a-zA-Z0-9._:/ -]/g, '').trim(), 64) || fallback

function cleanDependencyToken(value: string, fallback: string): string {
  const pathOnly = stripUrlDecorations(value)
  const normalized = pathOnly.includes('/') ? normalizeDependencyPathTemplate(pathOnly) : pathOnly
  return cleanToken(normalized, fallback)
}

function responseStatus(value: unknown): number | undefined {
  if (typeof Response === 'undefined' || !(value instanceof Response) || value.type === 'opaque' || value.type === 'opaqueredirect') return undefined
  return Number.isInteger(value.status) && value.status >= 100 && value.status <= 599 ? value.status : undefined
}

export function validateServerIngestEndpoint(endpoint: string): string {
  const parsed = new URL(endpoint)
  const allowed = parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname))
  if (!allowed || parsed.username || parsed.password || parsed.search || parsed.hash) throw new Error('Invalid server ingest endpoint')
  return parsed.toString()
}

export function createServerFoggleClient(options: ServerFoggleClientOptions): ServerFoggleClient {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') throw new Error('Foggle server client cannot run in a browser environment')
  const safeEndpoint = validateServerIngestEndpoint(options.endpoint)
  const now = options.now ?? Date.now
  const state = { generation: 0, revoked: false }
  const readConsent = (): boolean => !state.revoked && (typeof options.consent === 'function' ? options.consent() : options.consent !== false)
  const cloud = cloudSink({ endpoint: safeEndpoint, writeKey: options.writeKey, consent: readConsent, allowInsecureLocalhost: safeEndpoint.startsWith('http:'), fetchImpl: options.fetch, autoFlushOnUnload: false })
  const emitter = createEmitter({ sinks: [...(options.sinks ?? []), cloud], consent: readConsent, owner: options.owner, now })

  const emitMeasurement = (context: DependencyMeasurementContext, startedAt: number, generation: number, statusCode: number | undefined, errorCode: DependencyErrorCode | undefined): void => {
    try {
      if (state.generation !== generation || !readEventConsent(emitter)) return
      const elapsed = Math.round(Math.max(0, now() - startedAt))
      const owner = normalizeEventOwner(context.owner) ?? normalizeEventOwner(options.owner)
      const route = typeof context.route === 'string' && context.route.trim() ? normalizeDependencyPathTemplate(stripUrlDecorations(context.route)) : undefined
      const flowName = context.flowName ? cleanToken(context.flowName, '') : ''
      emitter.emit({
        event: DEPENDENCY_CALL_EVENT,
        properties: {
          dependency_name: cleanDependencyToken(context.dependencyName, 'unknown'),
          dependency_operation: cleanDependencyToken(context.operationName, 'call'),
          dependency_boundary: 'server',
          dependency_duration_milliseconds: Number.isFinite(elapsed) ? Math.min(elapsed, 600_000) : 0,
          ...(statusCode !== undefined ? { dependency_status_code: statusCode } : {}),
          ...(errorCode !== undefined ? { dependency_error_code: errorCode } : {}),
          ...(flowName ? { flow_name: flowName } : {}),
          ...(route ? { route } : {}),
        },
        ...(owner ? { owner } : {}),
      })
    } catch { return }
  }

  const measureDependencyCall: MeasureDependencyCall = async <Result>(context: DependencyMeasurementContext, call: () => Result | Promise<Result>): Promise<Awaited<Result>> => {
    const startedAt = now()
    const generation = state.generation
    try {
      const result = await call()
      const status = responseStatus(result)
      const returnedError = context.checkReturnedError === true && typeof result === 'object' && result !== null && Object.hasOwn(result, 'error') && (result as { readonly error?: unknown }).error != null
      emitMeasurement(context, startedAt, generation, status, classifyDependencyErrorCode(status) ?? (returnedError ? 'unknown_error' : undefined))
      return result as Awaited<Result>
    } catch (error: unknown) {
      emitMeasurement(context, startedAt, generation, undefined, classifyDependencyErrorCode(undefined, error))
      throw error
    }
  }

  return {
    measureDependencyCall,
    flush: () => emitter.flush(),
    revokeConsent: () => { state.revoked = true; state.generation += 1; emitter.drop() },
    dispose: () => { void emitter.flush().catch(() => undefined); cloud.dispose() },
  }
}

export type { DependencyMeasurementContext, EventOwner, MeasureDependencyCall }
