import type { Emitter } from './events.js'
import { STORAGE_KEYS, localStorageSafe, sessionStorageSafe } from './storage.js'
import type { FogglePrimitive, FoggleSink, FoggleStorage } from './types.js'
import { MAX_IDENTITY_BYTES, isSafeUserSig, utf8Bytes } from './validate.js'

export interface AnonymousIdOptions {
  readonly consent: boolean
  readonly storage?: FoggleStorage
  readonly key?: string
  readonly randomUuid?: () => string
}

function fallbackUuid(): string {
  const partA = Math.random().toString(36).slice(2, 10)
  const partB = Math.random().toString(36).slice(2, 10)
  return `${partA}${partB}`
}

function generateUuid(randomUuid?: () => string): string {
  if (randomUuid) return randomUuid()
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID()
  }
  return fallbackUuid()
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/**
 * Returns a tab-scoped session id backed by sessionStorage, persisting across
 * reloads in the same tab and falling back to an in-memory id when storage is
 * unavailable.
 */
export function getOrCreateSessionId(
  storage: FoggleStorage = sessionStorageSafe(),
  key: string = STORAGE_KEYS.session,
  randomUuid?: () => string,
): string {
  const existing = storage.get<unknown>(key)
  if (isNonEmptyString(existing)) return existing
  const created = `s_${generateUuid(randomUuid)}`
  storage.set(key, created)
  return created
}

/**
 * Resolves the consent-gated anonymousId. Anonymous ids are opt-in: omitted
 * and cleared from storage whenever consent is not explicit (`true`);
 * generated and persisted only when consent is true. Event collection itself
 * still defaults on when consent is omitted.
 */
export function resolveAnonymousId(options: AnonymousIdOptions): string | undefined {
  const storage = options.storage ?? localStorageSafe()
  const key = options.key ?? STORAGE_KEYS.anon
  if (options.consent !== true) {
    storage.remove(key)
    return undefined
  }
  const existing = storage.get<unknown>(key)
  if (isNonEmptyString(existing)) return existing
  const created = `a_${generateUuid(options.randomUuid)}`
  storage.set(key, created)
  return created
}

export function clearAnonymousId(
  storage: FoggleStorage = localStorageSafe(),
  key: string = STORAGE_KEYS.anon,
): void {
  storage.remove(key)
}

const UNSAFE_IDENTITY_TEXT = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/

export interface SignedInIdentity {
  readonly user: string
  readonly userSig?: string
}

export interface IdentifyInput {
  readonly userId: string
  readonly userSig?: string
  readonly traits?: Readonly<Record<string, FogglePrimitive>>
}

export interface IdentityController {
  identify(input: IdentifyInput): boolean
  reset(): void
  read(): SignedInIdentity | undefined
}

export interface IdentityControllerOptions {
  readonly emitter: Emitter
  readonly sinks?: readonly FoggleSink[]
  readonly storage?: FoggleStorage
  readonly sessionStorage?: FoggleStorage
  readonly readExplicitConsent: () => boolean
  readonly anonymousId?: () => string | undefined
}

export function normalizeUserId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().normalize('NFKC')
  if (normalized.length === 0) return undefined
  if (normalized.includes('@')) return undefined
  if (utf8Bytes(normalized) > MAX_IDENTITY_BYTES) return undefined
  if (UNSAFE_IDENTITY_TEXT.test(normalized)) return undefined
  return normalized
}

export function parseIdentifyInput(input: IdentifyInput): SignedInIdentity | undefined {
  const user = normalizeUserId(input.userId)
  if (user === undefined) return undefined
  if (input.userSig === undefined) return { user }
  if (!isSafeUserSig(input.userSig)) return undefined
  return { user, userSig: input.userSig }
}

function dropQueuedEvents(emitter: Emitter, sinks: readonly FoggleSink[]): void {
  emitter.drop()
  sinks.forEach((sink) => {
    sink.drop?.()
  })
}

function clearSessionId(storage: FoggleStorage): void {
  storage.remove(STORAGE_KEYS.session)
}

/**
 * Memory-only signed-in identity. `user` and `userSig` never touch storage,
 * cookies, or logs. `identify` emits `$identify`; `reset` drops queues and
 * rotates `anon` and the tab session.
 */
export function createIdentityController(options: IdentityControllerOptions): IdentityController {
  const storage = options.storage ?? localStorageSafe()
  const sessionStore = options.sessionStorage ?? sessionStorageSafe()
  const sinks = options.sinks ?? []
  const memory: { current: SignedInIdentity | undefined } = { current: undefined }

  const identify = (input: IdentifyInput): boolean => {
    const parsed = parseIdentifyInput(input)
    if (parsed === undefined) return false
    memory.current = parsed
    const anon = options.readExplicitConsent()
      ? (options.anonymousId?.() ?? resolveAnonymousId({ consent: true, storage }))
      : undefined
    return options.emitter.emit({
      event: '$identify',
      ...(anon === undefined ? {} : { anon }),
      user: parsed.user,
      ...(parsed.userSig === undefined ? {} : { userSig: parsed.userSig }),
    })
  }

  const reset = (): void => {
    dropQueuedEvents(options.emitter, sinks)
    memory.current = undefined
    clearAnonymousId(storage)
    clearSessionId(sessionStore)
  }

  return {
    identify,
    reset,
    read: () => memory.current,
  }
}
