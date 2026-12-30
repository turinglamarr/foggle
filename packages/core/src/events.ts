import { shortId } from './hash.js'
import type { EventOwner, FoggleEventV2, FogglePrimitive, FoggleSink } from './types.js'
import { isSafeEventName, isSafeUserSig, normalizeUserId, sanitizeProperties } from './validate.js'

const OWNER_SLUG = /^[a-zA-Z0-9][a-zA-Z0-9/_.:-]{0,63}$/
const OWNER_INVISIBLE = /[\p{Cf}\p{Cs}\u0000-\u001F\u007F-\u009F\u2028\u2029\u2800]/gu
const MAX_PROPERTIES_COUNT = 32

export type EmitInput = Omit<FoggleEventV2, 'id' | 'ts' | 'v'> &
  Partial<Pick<FoggleEventV2, 'id' | 'ts' | 'v'>> & {
        readonly owner?: EventOwner
  }

export function normalizeEventOwner(value: unknown): EventOwner | undefined {
  if (typeof value !== 'string') return undefined
  const cleaned = value.replace(OWNER_INVISIBLE, '').trim()
  return OWNER_SLUG.test(cleaned) ? cleaned : undefined
}

export const resolveOwner = (inherited: EventOwner | undefined, slot: EventOwner | undefined): EventOwner | undefined =>
  normalizeEventOwner(slot) ?? normalizeEventOwner(inherited)

interface RedactionState {
  readonly event: Readonly<Record<string, unknown>>
  readonly removed: readonly string[]
}

function redactField(state: RedactionState, field: string): RedactionState {
  if (field in state.event) {
    const { [field]: _dropped, ...rest } = state.event
    return { event: rest, removed: [...state.removed, field] }
  }
  const props = state.event.properties as Record<string, FogglePrimitive> | undefined
  if (field !== 'owner' || !props || !Object.hasOwn(props, 'owner')) return state
  const { owner: _dropped, ...restProps } = props
  return { event: { ...state.event, properties: restProps }, removed: [...state.removed, 'owner'] }
}

function nonEmptyAnon(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (value.trim().length === 0) return undefined
  return value
}

export function sinkConsentState(
  eventConsent: boolean,
  anonymousConsent: boolean,
): boolean | undefined {
  if (!eventConsent) return false
  if (!anonymousConsent) return undefined
  return true
}

function signedIdentity(
  user: string,
  rawUserSig: unknown,
): { readonly user: string; readonly userSig?: string } {
  if (!isSafeUserSig(rawUserSig)) return { user }
  return { user, userSig: rawUserSig }
}

function emitIdentity(
  explicit: boolean,
  memoryIdentity: { readonly user: string; readonly userSig?: string } | undefined,
  callerUser: unknown,
  callerUserSig: unknown,
): { readonly user?: string; readonly userSig?: string } {
  if (!explicit) return {}
  if (memoryIdentity?.user !== undefined) return signedIdentity(memoryIdentity.user, memoryIdentity.userSig)
  const user = normalizeUserId(callerUser)
  if (user === undefined) return {}
  return signedIdentity(user, callerUserSig)
}

function withoutAnon(event: FoggleEventV2): FoggleEventV2 {
  if (event.anon === undefined) return event
  const { anon: _dropped, ...rest } = event
  return rest
}

function withoutUser(event: FoggleEventV2): FoggleEventV2 {
  if (event.user === undefined && event.userSig === undefined) return event
  const { user: _droppedUser, userSig: _droppedSig, ...rest } = event
  return rest
}

export function withoutSignedIdentity(event: FoggleEventV2): FoggleEventV2 {
  return withoutUser(withoutAnon(event))
}

export function redactEvent(event: FoggleEventV2, fields: readonly string[] = []): FoggleEventV2 {
  const initial: RedactionState = {
    event: { ...event } as unknown as Record<string, unknown>,
    removed: [],
  }
  const { event: cleaned, removed } = fields.reduce(redactField, initial)
  if (removed.length === 0) return cleaned as unknown as FoggleEventV2
  return {
    ...(cleaned as unknown as FoggleEventV2),
    redacted: [...(event.redacted ?? []), ...removed],
  }
}

export interface EmitterOptions {
  sinks: FoggleSink[]
  sample?: number
  redact?: string[]
  now?: () => number
  random?: () => number
  maxBatch?: number
  buildId?: string
  consent?: boolean | (() => boolean)
  anonymousId?: string | (() => string | undefined)
  anonymousConsent?: boolean | (() => boolean)
    identity?: () => { readonly user: string; readonly userSig?: string } | undefined
    owner?: EventOwner | (() => EventOwner | undefined)
}

export interface Emitter {
  emit(input: EmitInput): boolean
  flush(): Promise<void>
  drop(): void
  start(opts?: { flushIntervalMs?: number }): () => void
  pending(): number
}

const eventConsentReaders = new WeakMap<object, () => boolean>()

export function readEventConsent(emitter: Emitter): boolean {
  return eventConsentReaders.get(emitter)?.() === true
}

function combinedSampleRate(sample: number, input: EmitInput): number {
  const callSampleRate = input.sampleRate
  if (input.event !== '$dependency_call' || callSampleRate === undefined) return sample
  return callSampleRate > 0 && callSampleRate < 1 ? sample * callSampleRate : sample
}

function attachResolvedOwner(
  properties: Record<string, FogglePrimitive> | undefined,
  existingRedacted: readonly string[] | undefined,
  owner: EventOwner | undefined,
): { readonly properties?: Record<string, FogglePrimitive>; readonly redacted?: string[] } {
  const entries = Object.entries(properties ?? {}).filter(([key]) => key !== 'owner')
  if (owner === undefined) {
    return { ...(entries.length ? { properties: Object.fromEntries(entries) } : {}), ...(existingRedacted ? { redacted: [...existingRedacted] } : {}) }
  }
  const overflow = entries.length >= MAX_PROPERTIES_COUNT
  const kept = overflow ? entries.slice(0, MAX_PROPERTIES_COUNT - 1) : entries
  const dropped = overflow ? entries[MAX_PROPERTIES_COUNT - 1]?.[0] : undefined
  const redacted = dropped ? [...(existingRedacted ?? []), dropped] : existingRedacted ? [...existingRedacted] : undefined
  return { properties: { ...Object.fromEntries(kept), owner }, ...(redacted ? { redacted } : {}) }
}

function acceptedInput(input: EmitInput): EmitInput | undefined {
  if (!isSafeEventName(input.event)) return undefined
  if (input.properties === undefined) return input
  const properties = sanitizeProperties(input.properties as Record<string, unknown>)
  if (properties === undefined) return undefined
  return { ...input, properties }
}

export function createEmitter(opts: EmitterOptions): Emitter {
  const now = opts.now ?? Date.now
  const random = opts.random ?? Math.random
  const sample = opts.sample ?? 1
  const maxBatch = opts.maxBatch ?? 20
  const runtime = { buffer: [] as readonly FoggleEventV2[], generation: 0 }

  const hasConsent = (): boolean => {
    const consent = opts.consent
    return typeof consent === 'function' ? consent() : consent !== false
  }

  const hasExplicitConsent = (): boolean => {
    const consent = opts.anonymousConsent ?? opts.consent
    if (typeof consent === 'function') return consent() === true
    return consent === true
  }

  const resolveAnon = (): string | undefined => {
    const anon = opts.anonymousId
    if (typeof anon === 'function') return anon()
    return anon
  }

  const defaultOwner = (): EventOwner | undefined => (typeof opts.owner === 'function' ? opts.owner() : opts.owner)

  const currentSinkConsent = (): boolean | undefined =>
    sinkConsentState(hasConsent(), hasExplicitConsent())

  const notifySinks = (): void => {
    const consent = currentSinkConsent()
    opts.sinks.forEach((sink) => {
      sink.bindConsent?.(currentSinkConsent)
      sink.onConsentChange?.(consent)
    })
  }

  notifySinks()

  const emit = (input: EmitInput): boolean => {
    notifySinks()
    if (!hasConsent()) return false
    if (sample <= 0) return false
    if (sample < 1 && random() >= sample) return false
    const accepted = acceptedInput(input)
    if (accepted === undefined) return false
    const {
      anon: callerAnon,
      user: callerUser,
      userSig: callerUserSig,
      owner: inputOwner,
      properties: acceptedProperties,
      redacted: acceptedRedacted,
      ...inputWithoutIds
    } = accepted
    const effectiveOwner = resolveOwner(defaultOwner(), inputOwner)
    const ownerScoped = attachResolvedOwner(acceptedProperties, acceptedRedacted, effectiveOwner)
    const explicit = hasExplicitConsent()
    const memoryIdentity = explicit ? opts.identity?.() : undefined
    const anon = explicit
      ? (nonEmptyAnon(callerAnon) ?? nonEmptyAnon(resolveAnon()))
      : undefined
    const sourced = emitIdentity(explicit, memoryIdentity, callerUser, callerUserSig)
    const user = sourced.user
    const userSig = sourced.userSig
    const drafted = redactEvent(
      {
        ...inputWithoutIds,
        ...(ownerScoped.properties !== undefined ? { properties: ownerScoped.properties } : {}),
        ...(ownerScoped.redacted !== undefined ? { redacted: ownerScoped.redacted } : {}),
        v: 2,
        id: accepted.id ?? `e_${shortId(now(), random())}`,
        ts: accepted.ts ?? now(),
        sampleRate: combinedSampleRate(sample, accepted),
        ...(opts.buildId ? { buildId: opts.buildId } : {}),
        ...(anon ? { anon } : {}),
        ...(user ? { user } : {}),
        ...(userSig ? { userSig } : {}),
      },
      opts.redact,
    )
    const event = drafted.user === undefined ? withoutUser(drafted) : drafted
    runtime.buffer = [...runtime.buffer, event]
    if (runtime.buffer.length >= maxBatch) void flush()
    return true
  }

  const drop = (): void => {
    runtime.generation += 1
    runtime.buffer = []
    opts.sinks.forEach((sink) => {
      sink.drop?.()
    })
  }

  const flush = async (): Promise<void> => {
    notifySinks()
    const generation = runtime.generation
    if (!hasConsent()) {
      runtime.buffer = []
      return
    }
    if (runtime.buffer.length === 0) return
    const batch = runtime.buffer
    runtime.buffer = []
    if (runtime.generation !== generation) return
    const outbound = hasExplicitConsent() ? batch : batch.map(withoutSignedIdentity)
    await Promise.all(
      opts.sinks
        .filter((sink) => sink.enabled?.() ?? true)
        .map((sink) => Promise.resolve(sink.send([...outbound])).catch(() => undefined)),
    )
  }

  const start = (startOpts: { flushIntervalMs?: number } = {}): (() => void) => {
    if (!startOpts.flushIntervalMs || typeof setInterval === 'undefined') return () => undefined
    const timer = setInterval(() => void flush(), startOpts.flushIntervalMs)
    return () => clearInterval(timer)
  }

  const emitter = { emit, flush, drop, start, pending: () => runtime.buffer.length }
  eventConsentReaders.set(emitter, () => Boolean(hasConsent()))
  return emitter
}

export function trackProperties(
  properties: Record<string, FogglePrimitive> | undefined,
): Record<string, FogglePrimitive> | undefined {
  return sanitizeProperties(properties as Record<string, unknown> | undefined)
}
