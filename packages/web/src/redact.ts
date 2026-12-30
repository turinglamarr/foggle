import { normalizeDependencyPathTemplate, utf8Bytes } from '@foggle/core'
import type { FoggleEventV2, FogglePrimitive } from '@foggle/core'

const ENVELOPE_FIELDS = new Set(['user', 'userSig', 'anon', 'session'])
const INVISIBLE_CHARACTERS =
  /[\p{Cf}\p{Default_Ignorable_Code_Point}\p{Cs}\u0000-\u001F\u007F-\u009F\u2028\u2029\u2800]/gu
const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,255}\.[a-zA-Z]{2,24}/g
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*)?\b/g
const JWT_HEADER_SEGMENT = /^eyJ[A-Za-z0-9_-]{8,}$/
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi
const AWS_KEY_PATTERN = /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g
const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/g
const UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const IPV4_PATTERN =
  /\b(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}\b/g
const IPV6_PATTERN = /(?:[0-9a-f]{1,4}:){2,7}[0-9a-f]{1,4}/gi
const LONG_TOKEN_PATTERN = /\b(?=[A-Za-z0-9_-]{24,}\b)(?=[A-Za-z0-9_-]*[A-Za-z])(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{24,}\b/g
const LONG_HEX_PATTERN = /\b[0-9a-fA-F]{24,}\b/g
const CARD_CANDIDATE_PATTERN = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g
const PHONE_CANDIDATE_PATTERN = /\+?(?:\d[\s().-]*){9,15}\b/g
const URL_IN_ERROR_PATTERN = /https?:\/\/[^\s'"<>)]+/gi
const SENSITIVE_PATH_PREFIXES = new Set(['reset', 'invite', 'token', 'verify', 'magic', 'auth', 'confirm'])
const RANDOM_TOKEN_SEGMENT = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9_-]{6,}$/

const ALLOWED_ERROR_NAMES = new Set([
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'URIError',
  'EvalError',
  'DOMException',
  'AbortError',
  'TimeoutError',
  'SecurityError',
  'NetworkError',
  'ChunkLoadError',
])

export function stripInvisibleCharacters(value: string): string {
  return value.replace(INVISIBLE_CHARACTERS, '')
}

export function clipUtf8Bytes(value: string, maximumBytes: number): string {
  if (utf8Bytes(value) <= maximumBytes) return value
  const clipped = new TextDecoder().decode(new TextEncoder().encode(value).slice(0, maximumBytes))
  return clipped.endsWith('\uFFFD') ? clipped.slice(0, -1) : clipped
}

export function isLuhnValidCardSequence(rawDigits: string): boolean {
  const digits = rawDigits.replace(/\D/g, '')
  if (digits.length < 13 || digits.length > 19) return false
  const sum = digits
    .split('')
    .reverse()
    .reduce((total, character, index) => {
      const digit = Number(character)
      const doubled = index % 2 === 1 ? digit * 2 : digit
      return total + (doubled > 9 ? doubled - 9 : doubled)
    }, 0)
  return sum % 10 === 0
}

function replaceCardAndPhonePatterns(value: string): string {
  const withoutCards = value.replace(CARD_CANDIDATE_PATTERN, (match) =>
    isLuhnValidCardSequence(match) ? '[redacted]' : match,
  )
  return withoutCards.replace(PHONE_CANDIDATE_PATTERN, (match) => {
    const digits = match.replace(/\D/g, '')
    return digits.length >= 9 ? '[redacted]' : match
  })
}

export function scrubSensitiveText(rawValue: string): {
  readonly value: string
  readonly redacted: boolean
} {
  const cleaned = stripInvisibleCharacters(rawValue.slice(0, 2048)).normalize('NFKC').slice(0, 2048)
  const patterns: readonly RegExp[] = [
    EMAIL_PATTERN,
    JWT_PATTERN,
    BEARER_PATTERN,
    AWS_KEY_PATTERN,
    SSN_PATTERN,
    UUID_PATTERN,
    IPV4_PATTERN,
    IPV6_PATTERN,
    LONG_TOKEN_PATTERN,
    LONG_HEX_PATTERN,
  ]
  const afterRegex = patterns.reduce((current, pattern) => current.replace(pattern, '[redacted]'), cleaned)
  const finalValue = replaceCardAndPhonePatterns(afterRegex)
  return {
    value: finalValue,
    redacted: finalValue !== cleaned,
  }
}

function decodeOnceSafely(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

function isSensitivePathSegment(segment: string, previousSegment: string): boolean {
  if (segment.includes('@')) return true
  if (JWT_HEADER_SEGMENT.test(segment)) return true
  if (scrubSensitiveText(segment).redacted) return true
  if (SENSITIVE_PATH_PREFIXES.has(previousSegment.toLowerCase()) && RANDOM_TOKEN_SEGMENT.test(segment)) {
    return true
  }
  return false
}

/**
 * F01 shared page-path normalizer: strips invisible chars, decodes percent-encoding
 * once, applies NFKC, strips matrix parameters, and scrubs PII/token segments.
 */
export function normalizePagePathForTelemetry(
  pathname: string,
  registeredRouteTemplates?: readonly string[],
): string {
  const withoutQuery = pathname.split(/[?#]/, 1)[0] ?? '/'
  const withoutMatrix = stripInvisibleCharacters(withoutQuery).replace(/;[^/]*/g, '')
  const rawSegments = withoutMatrix.split('/').filter((segment) => segment.length > 0)
  const scrubbedSegments = rawSegments.map((rawSegment, index) => {
    const decoded = stripInvisibleCharacters(decodeOnceSafely(rawSegment)).normalize('NFKC')
    const previousRaw = index > 0 ? rawSegments[index - 1] ?? '' : ''
    const previous = stripInvisibleCharacters(decodeOnceSafely(previousRaw)).normalize('NFKC')
    if (isSensitivePathSegment(decoded, previous)) return ':identifier'
    return decoded
  })
  const rebuilt = scrubbedSegments.length === 0 ? '/' : `/${scrubbedSegments.join('/')}`
  return normalizeDependencyPathTemplate(
    rebuilt,
    registeredRouteTemplates ? { registeredPathTemplates: registeredRouteTemplates } : undefined,
  )
}

function buildAllowlistedQuery(
  searchParams: URLSearchParams,
  allowedQueryParameters: readonly string[] | undefined,
): string {
  if (!allowedQueryParameters || allowedQueryParameters.length === 0) return ''
  const allowlist = new Set(allowedQueryParameters)
  const kept = [...searchParams.entries()]
    .filter(([key]) => allowlist.has(key))
    .map(([key, rawValue]) => {
      const scrubbed = scrubSensitiveText(rawValue)
      const safeValue = clipUtf8Bytes(scrubbed.redacted ? '[redacted]' : scrubbed.value, 64)
      return [key, safeValue] as const
    })
  if (kept.length === 0) return ''
  return `?${new URLSearchParams(kept.map(([parameterName, parameterValue]) => [parameterName, parameterValue])).toString()}`
}

export function sanitizePageUrl(
  rawUrl: string,
  allowedQueryParameters?: readonly string[],
  registeredRouteTemplates?: readonly string[],
): string | undefined {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    const normalizedPath = normalizePagePathForTelemetry(parsed.pathname, registeredRouteTemplates)
    const allowedQuery = buildAllowlistedQuery(parsed.searchParams, allowedQueryParameters)
    return clipUtf8Bytes(`${parsed.protocol}//${parsed.host}${normalizedPath}${allowedQuery}`, 256)
  } catch {
    return undefined
  }
}

export function sanitizeReferrerOrigin(rawReferrer: string): string | undefined {
  if (!rawReferrer) return undefined
  try {
    const parsed = new URL(rawReferrer)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined
    return `${parsed.protocol}//${parsed.host}`
  } catch {
    return undefined
  }
}

function reduceErrorUrlToOrigin(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    return `${parsed.protocol}//${parsed.host}`
  } catch {
    return '[url]'
  }
}

export interface SanitizedRuntimeError {
  readonly error_name: string
  readonly error_message: string
  readonly error_source_file?: string
  readonly error_line_number?: number
  readonly error_column_number?: number
}

export function sanitizeRuntimeError(input: {
  readonly name?: unknown
  readonly message?: unknown
  readonly filename?: unknown
  readonly lineNumber?: unknown
  readonly columnNumber?: unknown
}): SanitizedRuntimeError {
  const rawName = typeof input.name === 'string' ? stripInvisibleCharacters(input.name).trim() : 'Error'
  const errorName = ALLOWED_ERROR_NAMES.has(rawName) ? rawName : 'Error'
  const rawMessage = typeof input.message === 'string' ? input.message : 'Runtime error'
  const normalizedMessage = stripInvisibleCharacters(rawMessage).normalize('NFKC').slice(0, 2048)
  const urlsReduced = normalizedMessage.replace(URL_IN_ERROR_PATTERN, reduceErrorUrlToOrigin)
  const scrubbed = scrubSensitiveText(urlsReduced)
  const errorMessage = clipUtf8Bytes(scrubbed.value.trim() || 'Runtime error', 120)
  const sourceFile = typeof input.filename === 'string' ? sanitizePageUrl(input.filename) : undefined
  const lineNumber =
    typeof input.lineNumber === 'number' && Number.isInteger(input.lineNumber) && input.lineNumber >= 0
      ? input.lineNumber
      : undefined
  const columnNumber =
    typeof input.columnNumber === 'number' && Number.isInteger(input.columnNumber) && input.columnNumber >= 0
      ? input.columnNumber
      : undefined
  return {
    error_name: errorName,
    error_message: errorMessage,
    ...(sourceFile ? { error_source_file: sourceFile } : {}),
    ...(lineNumber !== undefined ? { error_line_number: lineNumber } : {}),
    ...(columnNumber !== undefined ? { error_column_number: columnNumber } : {}),
  }
}

function isQueryField(field: string): boolean {
  return field === 'url.query' || field === 'route.query'
}

function stripRouteQuery(route: string): string {
  return route.split(/[?#]/, 1)[0] ?? route
}

function routeHasSecretSuffix(route: string): boolean {
  return route.includes('?') || route.includes('#')
}

export function redactRouteQuery(event: FoggleEventV2): FoggleEventV2 {
  const route = event.properties?.route
  if (typeof route !== 'string') return event
  if (!routeHasSecretSuffix(route)) return event
  const properties: Record<string, FogglePrimitive> = {
    ...(event.properties ?? {}),
    route: stripRouteQuery(route),
  }
  return {
    ...event,
    properties,
    redacted: [...(event.redacted ?? []), 'route.query'],
  }
}

function dropEnvelopeUser(event: FoggleEventV2): FoggleEventV2 {
  if (!Object.hasOwn(event, 'user') && !Object.hasOwn(event, 'userSig')) return event
  const { user: _u, userSig: _s, ...rest } = event
  return { ...rest, redacted: [...(event.redacted ?? []), 'user'] }
}

function dropEnvelopeField(event: FoggleEventV2, field: 'user' | 'userSig' | 'anon' | 'session'): FoggleEventV2 {
  if (field === 'user') return dropEnvelopeUser(event)
  if (!Object.hasOwn(event, field)) return event
  const { [field]: _dropped, ...rest } = event
  return { ...rest, redacted: [...(event.redacted ?? []), field] }
}

function redactPropertyField(event: FoggleEventV2, field: string): FoggleEventV2 {
  if (event.properties === undefined) return event
  if (!Object.hasOwn(event.properties, field)) return event
  const { [field]: _dropped, ...rest } = event.properties
  return {
    ...event,
    properties: rest,
    redacted: [...(event.redacted ?? []), field],
  }
}

export function redactWebEvent(event: FoggleEventV2, fields: readonly string[] = []): FoggleEventV2 {
  return fields.reduce((current, field) => {
    if (isQueryField(field)) return redactRouteQuery(current)
    if (ENVELOPE_FIELDS.has(field)) {
      return dropEnvelopeField(current, field as 'user' | 'userSig' | 'anon' | 'session')
    }
    return redactPropertyField(current, field)
  }, event)
}
