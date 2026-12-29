import {
  DYNAMIC_MAXIMUM_FALLBACK_BYTES,
  type DynamicA2uiValidationFailureCode,
} from '../security/dynamicSurfaceValidator.js'

export const FIXED_FALLBACK_SENTENCE = 'This answer is shown as text.'

const UTF8_ENCODER = new TextEncoder()
const UTF8_DECODER = new TextDecoder()
const UNSAFE_FALLBACK_CHARACTERS = /[^\P{Cc}\n]|[\p{Cf}\p{Bidi_Control}\u2028\u2029]/gu

export interface DynamicSurfaceRejectionWarning {
  readonly event: 'dynamic_a2ui_surface_rejected'
  readonly failureCodes: readonly DynamicA2uiValidationFailureCode[]
}

export function warnDynamicSurfaceRejected(failureCodes: readonly DynamicA2uiValidationFailureCode[]): void {
  const warning: DynamicSurfaceRejectionWarning = { event: 'dynamic_a2ui_surface_rejected', failureCodes: [...failureCodes] }
  console.warn(warning)
}

function readOwnFallback(untrustedSurface: unknown): string {
  if (typeof untrustedSurface !== 'object' || untrustedSurface === null) return ''
  if (!Object.hasOwn(untrustedSurface, 'fallbackMarkdown')) return ''
  const fallback: unknown = Reflect.get(untrustedSurface, 'fallbackMarkdown')
  return typeof fallback === 'string' ? fallback : ''
}

function isContinuationByte(byte: number | undefined): boolean {
  return byte !== undefined && (byte & 0xc0) === 0x80
}

function codePointBoundary(bytes: Uint8Array, offset: number): number {
  return isContinuationByte(bytes[offset]) ? codePointBoundary(bytes, offset - 1) : offset
}

function truncateToByteLimit(text: string): string {
  const bytes = UTF8_ENCODER.encode(text.slice(0, DYNAMIC_MAXIMUM_FALLBACK_BYTES + 1))
  if (bytes.length <= DYNAMIC_MAXIMUM_FALLBACK_BYTES) return text
  return UTF8_DECODER.decode(bytes.subarray(0, codePointBoundary(bytes, DYNAMIC_MAXIMUM_FALLBACK_BYTES)))
}

function readSafeFallback(untrustedSurface: unknown): string {
  try {
    return truncateToByteLimit(readOwnFallback(untrustedSurface)).replace(UNSAFE_FALLBACK_CHARACTERS, '')
  } catch {
    return ''
  }
}

export function sanitizeDynamicSurfaceFallback(untrustedSurface: unknown): string {
  const fallback = readSafeFallback(untrustedSurface)
  return fallback.trim() === '' ? FIXED_FALLBACK_SENTENCE : fallback
}
