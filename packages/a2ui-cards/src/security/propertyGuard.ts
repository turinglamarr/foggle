import { isPollutionKey } from './prototype.js'
import { utf8Bytes } from './promptGuard.js'

const PROPERTY_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const DESCRIPTION = /^[A-Za-z0-9 .,/()_%+-]{1,160}$/
const UNSAFE_TEXT = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/
const MAX_KEY_BYTES = 64
const MAX_DESCRIPTION_BYTES = 160
const MAX_SURFACE_BYTES = 128
const MAX_ACTION_BYTES = 64
const FORBIDDEN_KEYS = new Set([
  'user',
  'email',
  'anon',
  'session',
  'id',
  'project_id',
  'bucket',
  'received_at',
  '$user',
  '$anon',
  '$session',
  '__proto__',
  'constructor',
  'prototype',
])

const HOST_ACTION_SET = new Set([
  'approve_property',
  'approve_all_properties',
  'ignore_property',
  'undo_property_decision',
  'send_prompt',
  'copy_ai_prompt',
  'retry_pending_properties',
  'refresh_highlights',
  'retry_highlights',
  'run_first_check',
  'retry_conformance',
  'retry_path',
  'retry_entitlement',
  'continue_free_view',
])

export type CatalogDescriptionResult =
  | { readonly ok: true; readonly utf8Bytes: number }
  | { readonly ok: false; readonly reason: 'description_over_160_utf8_bytes' | 'description_character_not_allowed' }

export function isSafePropertyKey(key: unknown): key is string {
  if (typeof key !== 'string') return false
  if (utf8Bytes(key) > MAX_KEY_BYTES) return false
  if (UNSAFE_TEXT.test(key)) return false
  if (isPollutionKey(key)) return false
  if (FORBIDDEN_KEYS.has(key)) return false
  if (key.startsWith('$')) return false
  return PROPERTY_KEY.test(key)
}

export function isSafeSurfaceId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value.length === 0) return false
  if (utf8Bytes(value) > MAX_SURFACE_BYTES) return false
  return !UNSAFE_TEXT.test(value)
}

export function isSafeActionName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  if (value.length === 0) return false
  if (utf8Bytes(value) > MAX_ACTION_BYTES) return false
  return !UNSAFE_TEXT.test(value)
}

export function isSafeActionId(value: unknown): value is string {
  if (!isSafeActionName(value)) return false
  return HOST_ACTION_SET.has(value)
}

export function sanitizeDescription(raw: unknown): string | undefined {
  if (raw === undefined) return ''
  if (typeof raw !== 'string') return undefined
  if (raw.length === 0) return ''
  if (utf8Bytes(raw) > MAX_DESCRIPTION_BYTES) return undefined
  if (UNSAFE_TEXT.test(raw)) return undefined
  if (!DESCRIPTION.test(raw)) return undefined
  return raw
}

export function validateCatalogDescription(raw: unknown): CatalogDescriptionResult {
  if (typeof raw !== 'string') return { ok: false, reason: 'description_character_not_allowed' }
  const bytes = utf8Bytes(raw)
  if (bytes > MAX_DESCRIPTION_BYTES) return { ok: false, reason: 'description_over_160_utf8_bytes' }
  if (!DESCRIPTION.test(raw)) return { ok: false, reason: 'description_character_not_allowed' }
  return { ok: true, utf8Bytes: bytes }
}

export function humanizePropertyKey(key: string): string {
  const words = key.split('_').filter((word) => word.length > 0)
  if (words.length === 0) return key
  const [first, ...rest] = words
  return [capitalize(first ?? key), ...rest].join(' ')
}

function capitalize(word: string): string {
  if (word.length === 0) return word
  return `${word.slice(0, 1).toUpperCase()}${word.slice(1)}`
}

export function plainTypeLabel(inferredType: string): string {
  if (inferredType === 'number') return 'Number'
  if (inferredType === 'boolean') return 'Yes/No'
  return 'Text'
}
