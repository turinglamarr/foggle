import type { FoggleEventV2, FogglePrimitive } from './types.js'

export const RESERVED_WEB_EVENTS = [
  '$impression',
  '$interaction',
  '$navigation',
  '$load',
  '$error',
  '$vital',
  '$identify',
  '$dependency_call',
] as const

export type ReservedWebEvent = (typeof RESERVED_WEB_EVENTS)[number]

const EVENT_NAME = /^\$?[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/
const PROPERTY_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const EVENT_ID = /^e_[a-zA-Z0-9_-]+$/
const FORBIDDEN_PROPERTY_KEYS = new Set([
  'user',
  'email',
  'anon',
  'session',
  '$user',
  '$anon',
  '$session',
  '__proto__',
  'constructor',
  'prototype',
])
const UNSAFE_TEXT = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/
const MAX_EVENT_BYTES = 64
const MAX_PROPERTY_KEYS = 32
const MAX_STRING_BYTES = 256
export const MAX_IDENTITY_BYTES = 256
export const MAX_USER_SIG_CHARS = 80
export const USER_SIG_PATTERN = /^[0-9]{1,12}\.[0-9a-f]{64}$/
const MAX_PROPERTIES_JSON_BYTES = 4096
const MAX_BUILD_ID_BYTES = 128
const MAX_REDACTED_ENTRIES = 32
const MAX_REDACTED_BYTES = 64
const RESERVED_WEB_EVENT_SET = new Set<string>(RESERVED_WEB_EVENTS)
const ENVELOPE_KEYS = new Set([
  'id',
  'ts',
  'v',
  'event',
  'session',
  'anon',
  'user',
  'userSig',
  'buildId',
  'sampleRate',
  'redacted',
  'properties',
])

export function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length
}

export function isReservedWebEvent(name: string): name is ReservedWebEvent {
  return RESERVED_WEB_EVENT_SET.has(name)
}

export function isSafeEventName(name: string): boolean {
  if (typeof name !== 'string') return false
  if (utf8Bytes(name) > MAX_EVENT_BYTES) return false
  if (!EVENT_NAME.test(name)) return false
  if (!name.startsWith('$')) return true
  return isReservedWebEvent(name)
}

export function isSafePropertyKey(key: string): boolean {
  if (FORBIDDEN_PROPERTY_KEYS.has(key)) return false
  if (key.startsWith('$')) return false
  return PROPERTY_KEY.test(key)
}

const SURFACE_HIERARCHY = /^:?[a-z0-9]+(?:_[a-z0-9]+)*(?:\/:?[a-z0-9]+(?:_[a-z0-9]+)*){0,7}$/

function joinSurfaceSegments(segments: readonly unknown[]): string | undefined {
  return Array.from(segments).every((segment) => typeof segment === 'string' && !segment.includes('/'))
    ? segments.join('/')
    : undefined
}

/** Serializes 1–8 clean lowercase segments into one wire string of at most 128 UTF-8 bytes. */
export function serializeSurfaceHierarchy(value: unknown): string | undefined {
  const hierarchy = Array.isArray(value) ? joinSurfaceSegments(value) : value
  if (typeof hierarchy !== 'string' || !SURFACE_HIERARCHY.test(hierarchy)) return undefined
  return utf8Bytes(hierarchy) <= 128 ? hierarchy : undefined
}

export function isFogglePrimitive(value: unknown): value is FogglePrimitive {
  if (value === null) return true
  if (typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'string') return false
  if (utf8Bytes(value) > MAX_STRING_BYTES) return false
  return !UNSAFE_TEXT.test(value)
}

function keptProperty(
  key: string,
  value: unknown,
): readonly [string, FogglePrimitive] | undefined | 'reject' {
  if (!isSafePropertyKey(key)) return undefined
  if (key === 'surface_hierarchy') return keptSurfaceHierarchy(key, value)
  return isFogglePrimitive(value) ? [key, value] : 'reject'
}

function keptSurfaceHierarchy(key: string, value: unknown): readonly [string, FogglePrimitive] | 'reject' {
  const hierarchy = serializeSurfaceHierarchy(value)
  return hierarchy === undefined ? 'reject' : [key, hierarchy]
}

export function sanitizeProperties(
  input: Record<string, unknown> | undefined,
): Record<string, FogglePrimitive> | undefined {
  if (input === undefined) return undefined
  const keys = Object.keys(input).filter((key) => Object.hasOwn(input, key))
  if (keys.length > MAX_PROPERTY_KEYS) return undefined
  const entries = keys.map((key) => keptProperty(key, input[key]))
  if (entries.some((entry) => entry === 'reject')) return undefined
  const cleaned = entries.reduce<Record<string, FogglePrimitive>>((acc, entry) => {
    if (entry === undefined || entry === 'reject') return acc
    return { ...acc, [entry[0]]: entry[1] }
  }, Object.create(null) as Record<string, FogglePrimitive>)
  const serialized = JSON.stringify(cleaned)
  if (utf8Bytes(serialized) > MAX_PROPERTIES_JSON_BYTES) return undefined
  return cleaned
}

export function unknownEnvelopeKey(event: object): string | undefined {
  return Object.keys(event).find((key) => Object.hasOwn(event, key) && !ENVELOPE_KEYS.has(key))
}

function isSafeOptionalString(value: unknown, maxBytes: number): boolean {
  if (value === undefined) return true
  if (typeof value !== 'string') return false
  if (utf8Bytes(value) > maxBytes) return false
  return !UNSAFE_TEXT.test(value)
}

export function isSafeUserSig(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value.length > MAX_USER_SIG_CHARS) return false
  return USER_SIG_PATTERN.test(value)
}

export function normalizeUserId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().normalize('NFKC')
  if (normalized.length === 0) return undefined
  if (normalized.includes('@')) return undefined
  if (utf8Bytes(normalized) > MAX_IDENTITY_BYTES) return undefined
  if (UNSAFE_TEXT.test(normalized)) return undefined
  return normalized
}

function isSafeOptionalUserSig(value: unknown): boolean {
  if (value === undefined) return true
  return isSafeUserSig(value)
}

function isSafeRedacted(value: unknown): boolean {
  if (value === undefined) return true
  if (!Array.isArray(value)) return false
  if (value.length > MAX_REDACTED_ENTRIES) return false
  return value.every(
    (entry) => typeof entry === 'string' && utf8Bytes(entry) <= MAX_REDACTED_BYTES && !UNSAFE_TEXT.test(entry),
  )
}

function collectError(errors: readonly string[], failed: boolean, message: string): readonly string[] {
  if (!failed) return errors
  return [...errors, message]
}

export function validateEventV2(event: FoggleEventV2): readonly string[] {
  const extraKey = unknownEnvelopeKey(event)
  const withUnknown = collectError([], extraKey !== undefined, `unknown_top_level_key:${extraKey ?? ''}`)
  const withVersion = collectError(withUnknown, event.v !== 2, 'v must be 2')
  const withId = collectError(withVersion, !EVENT_ID.test(event.id), 'id must match e_[a-zA-Z0-9_-]+')
  const withTs = collectError(withId, !Number.isFinite(event.ts), 'ts must be a finite number')
  const withEvent = collectError(withTs, !isSafeEventName(event.event), 'event name is invalid')
  const withSession = collectError(withEvent, !isSafeOptionalString(event.session, MAX_STRING_BYTES), 'session is invalid')
  const withAnon = collectError(withSession, !isSafeOptionalString(event.anon, MAX_STRING_BYTES), 'anon is invalid')
  const withUser = collectError(withAnon, !isSafeOptionalString(event.user, MAX_IDENTITY_BYTES), 'user is invalid')
  const withUserSig = collectError(withUser, !isSafeOptionalUserSig(event.userSig), 'userSig is invalid')
  const withUserSigBound = collectError(
    withUserSig,
    event.userSig !== undefined && event.user === undefined,
    'userSig requires user',
  )
  const withBuild = collectError(withUserSigBound, !isSafeOptionalString(event.buildId, MAX_BUILD_ID_BYTES), 'buildId is invalid')
  const withSample = collectError(
    withBuild,
    event.sampleRate !== undefined && !(Number.isFinite(event.sampleRate) && event.sampleRate > 0),
    'sampleRate must be finite and greater than 0',
  )
  const withRedacted = collectError(withSample, !isSafeRedacted(event.redacted), 'redacted is invalid')
  return collectError(
    withRedacted,
    event.properties !== undefined && sanitizeProperties(event.properties) === undefined,
    'properties are invalid',
  )
}

export function adapterMayRegister(
  adapterName: string,
  eventName: string,
  reservedAdapterNames: ReadonlySet<string>,
): boolean {
  if (!eventName.startsWith('$')) return isSafeEventName(eventName)
  if (!reservedAdapterNames.has(adapterName)) return false
  return isReservedWebEvent(eventName)
}
