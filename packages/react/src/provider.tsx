"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ComponentType, ReactNode } from 'react'
import {
  STORAGE_KEYS,
  clearAnonymousId,
  createEmitter,
  createIdentityController,
  getOrCreateSessionId,
  parseIdentifyInput,
  readEventConsent,
  isSafePropertyKey,
  localStorageSafe,
  memoryStorage,
  resolveAnonymousId,
  sessionStorageSafe,
  sinkConsentState,
  utf8Bytes,
} from '@foggle/core'
import type {
  FogglePrimitive,
  FoggleSink,
  FoggleStorage,
  IdentifyInput,
  IdentityController,
} from '@foggle/core'
import {
  applyImpression,
  applyInteraction,
  applySignal,
  mergeLegacyRankingStats,
  sanitizeStatsMap,
  ranksEngagement,
  signalNameForInteraction,
  createSource,
  historySource,
  resolveCadence,
  resolveProfile,
  redactWebEvent,
} from '@foggle/web'
import type {
  FoggleConfig,
  FoggleStatsSync,
  LocationSource,
  Profile,
  StatsMap,
  VitalSnapshot,
  WidgetScorer,
} from '@foggle/web'
import { FoggleContext } from './context.js'
import { networkAutoTrackKey, resolveAutoTrack, startNetworkAutoTrack } from './autoTrack.js'
import type { AutoTrackOptions } from './autoTrack.js'
import type { FoggleRuntime, LoadResultInfo } from './context.js'
import { observeVitals } from './vitals.js'

export interface FoggleProviderProps {
  config: FoggleConfig
  /** Stable pseudonymous key. Never a raw email or id. Used for on-device personalization. */
  userId: string
  /** Signed-in pseudonymous id. Omit or undefined while signed out. */
  signedInUserId?: string
  /** Server-minted identity token for signedInUserId, bound to the current anon. Refreshed at least every 15 minutes. */
  signedInUserSig?: string
  /**
   * When true, copy `userId` into event `user`. Defaults to false so the
   * personalization key stays off the wire unless the host opts in.
   */
  sendUserIdAsIdentity?: boolean
  /** Server-resolved profile. When absent, the profile is resolved on device. */
  profile?: Profile
  /** Router adapter or manual source. Defaults to the History API. */
  source?: LocationSource
  storage?: FoggleStorage
  /** Session-scoped storage for tab session id. Defaults to sessionStorageSafe(). */
  sessionStorage?: FoggleStorage
  sinks?: FoggleSink[]
  /** Event sampling, 0..1. Defaults to 1. */
  sample?: number
  /** Build identifier attached to every event so beacons join the byte report. */
  buildId?: string
  /**
   * Consent gate for event collection. When omitted, events are collected.
   * When false, no event is buffered or sent. A function is read live, so a
   * consent platform can flip it at any time. Local stats still resolve the
   * profile on device. Anonymous ids are opt-in and attach only when consent
   * is explicit (`true`, or a function that returns `true`).
   */
  consent?: boolean | (() => boolean)
  /** Cross-device stats store. Loaded once after mount; saves follow stats changes. */
  statsSync?: FoggleStatsSync
  /** Capture Core Web Vitals and emit them as `vital` events. Defaults to true. */
  vitals?: boolean
  /** Route used during SSR before any location source is available. */
  initialLocation?: string
  /** Resolves a federated widget by id. Wire this to loadRemote. */
  loadWidget?: (id: string) => Promise<ComponentType<Record<string, unknown>>>
  /**
   * Automatic interaction tracking for slot content. Defaults to clicks only.
   * Pass an object to also record keyboard activation or attach a structural
   * clickstream descriptor. Pass false to disable it; manual
   * `recordInteraction` calls keep working.
   */
  autoTrack?: boolean | AutoTrackOptions
  /** How often buffered events are flushed, in ms. Defaults to 5000. */
  flushIntervalMs?: number
  now?: () => number
  /** Runtime score override. Guards still run after this returns. */
  scoreWidget?: WidgetScorer
  children?: ReactNode
}

function compactWebProperties(
  entries: Readonly<Record<string, FogglePrimitive | undefined>>,
): Record<string, FogglePrimitive> {
  return Object.entries(entries).reduce<Record<string, FogglePrimitive>>((acc, [key, value]) => {
    if (value === undefined) return acc
    return { ...acc, [key]: value }
  }, {})
}

const MAX_PROPERTY_STRING_BYTES = 256
const MAX_PROPERTY_KEYS = 32
const MAX_PROPERTIES_JSON_BYTES = 4096
const UNSAFE_TEXT = /[\u0000-\u001F\u007F-\u009F\u2028\u2029\u202A-\u202E\u2066-\u2069]/g

const CORE_INTERACTION_KEYS: ReadonlySet<string> = new Set([
  'widget',
  'slot',
  'position',
  'interaction_type',
  'interacted',
  'route',
  'profile',
  'bucket',
  'value',
  'load_mode',
])

const ALLOWED_INTERACTION_META_KEYS: ReadonlySet<string> = new Set([
  'source',
  'element',
  'role',
  'action',
  'widgetName',
  'component',
  'description',
  'userAgent',
  'platform',
  'language',
  'viewport',
  'url',
  'key',
])

const ALLOWED_INTERACTION_KEY_VALUES: ReadonlySet<string> = new Set([
  'Enter',
  ' ',
  'Space',
  'Escape',
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

function clipUtf8(value: string, maxBytes: number): string {
  if (utf8Bytes(value) <= maxBytes) return value
  const clipped = new TextDecoder().decode(new TextEncoder().encode(value).slice(0, maxBytes))
  if (clipped.endsWith('\uFFFD')) return clipped.slice(0, -1)
  return clipped
}

function stripUnsafeText(value: string): string {
  return value.replace(UNSAFE_TEXT, '')
}

function cleanedMetaString(value: string): string | undefined {
  const clipped = clipUtf8(stripUnsafeText(value), MAX_PROPERTY_STRING_BYTES)
  if (clipped.length === 0) return undefined
  return clipped
}

function sanitizedInteractionUrl(value: string): string | undefined {
  try {
    const parsed = new URL(value)
    const allowedProtocol = parsed.protocol === 'http:' || parsed.protocol === 'https:'
    if (!allowedProtocol) return undefined
    const sanitizedPathname = parsed.pathname.replace(/;[^/]*/g, '')
    return `${parsed.protocol}//${parsed.host}${sanitizedPathname}`
  } catch {
    return undefined
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nestedMetaEntries(value: unknown): readonly (readonly [string, unknown])[] {
  if (!isPlainRecord(value)) return []
  return Object.entries(value)
}

function collectMetaEntries(
  meta: Record<string, unknown>,
): readonly (readonly [string, unknown])[] {
  return Object.entries(meta).flatMap(([key, value]) => {
    if (key === 'detail' || key === 'env') return nestedMetaEntries(value)
    return [[key, value] as const]
  })
}

function viewportFromUnknown(value: unknown): string | undefined {
  if (typeof value === 'string') return value
  if (!isPlainRecord(value)) return undefined
  if (typeof value.width !== 'number' || typeof value.height !== 'number') return undefined
  return `${value.width}x${value.height}`
}

function allowedInteractionKey(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (!ALLOWED_INTERACTION_KEY_VALUES.has(value)) return undefined
  return value
}

function cleanedInteractionUrl(value: string): string | undefined {
  const sanitized = sanitizedInteractionUrl(value)
  if (sanitized === undefined) return undefined
  return cleanedMetaString(sanitized)
}

function primitiveMetaValue(key: string, value: unknown): FogglePrimitive | undefined {
  if (key === 'key') return allowedInteractionKey(value)
  if (typeof value === 'boolean') return value
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value !== 'string') return undefined
  if (key === 'url') return cleanedInteractionUrl(value)
  return cleanedMetaString(value)
}

function keepViewportProperty(
  acc: Record<string, FogglePrimitive>,
  value: unknown,
): Record<string, FogglePrimitive> {
  const viewport = viewportFromUnknown(value)
  if (viewport === undefined) return acc
  const cleaned = cleanedMetaString(viewport)
  if (cleaned === undefined) return acc
  return { ...acc, viewport: cleaned }
}

function keepMetaProperty(
  acc: Record<string, FogglePrimitive>,
  key: string,
  value: unknown,
): Record<string, FogglePrimitive> {
  if (!ALLOWED_INTERACTION_META_KEYS.has(key)) return acc
  if (CORE_INTERACTION_KEYS.has(key)) return acc
  if (!isSafePropertyKey(key)) return acc
  if (key === 'viewport') return keepViewportProperty(acc, value)
  const primitive = primitiveMetaValue(key, value)
  if (primitive === undefined) return acc
  return { ...acc, [key]: primitive }
}

function flatInteractionMeta(
  meta: Record<string, unknown> | undefined,
): Record<string, FogglePrimitive> {
  if (meta === undefined) return {}
  return collectMetaEntries(meta).reduce(
    (acc, [key, value]) => keepMetaProperty(acc, key, value),
    {} as Record<string, FogglePrimitive>,
  )
}

function withinInteractionWireLimits(properties: Record<string, FogglePrimitive>): boolean {
  if (Object.keys(properties).length > MAX_PROPERTY_KEYS) return false
  return utf8Bytes(JSON.stringify(properties)) <= MAX_PROPERTIES_JSON_BYTES
}

function metaPropertyBytes(value: FogglePrimitive): number {
  return utf8Bytes(JSON.stringify(value))
}

function largestMetaKey(properties: Record<string, FogglePrimitive>): string | undefined {
  const metaKeys = Object.keys(properties).filter((key) => !CORE_INTERACTION_KEYS.has(key))
  if (metaKeys.length === 0) return undefined
  return metaKeys.reduce((largest, key) => {
    if (metaPropertyBytes(properties[key]) > metaPropertyBytes(properties[largest])) return key
    return largest
  })
}

function withoutProperty(
  properties: Record<string, FogglePrimitive>,
  key: string,
): Record<string, FogglePrimitive> {
  return Object.entries(properties).reduce<Record<string, FogglePrimitive>>(
    (acc, [entryKey, value]) => {
      if (entryKey === key) return acc
      return { ...acc, [entryKey]: value }
    },
    {},
  )
}

function boundInteractionProperties(
  properties: Record<string, FogglePrimitive>,
): Record<string, FogglePrimitive> {
  if (withinInteractionWireLimits(properties)) return properties
  const dropKey = largestMetaKey(properties)
  if (dropKey === undefined) return properties
  return boundInteractionProperties(withoutProperty(properties, dropKey))
}

function emitWebEvent(
  emitter: { emit: (input: { event: string; user?: string; session?: string; properties?: Record<string, FogglePrimitive>; sampleRate?: number; redacted?: readonly string[] }) => boolean },
  redactFields: readonly string[],
  input: { event: string; user?: string; session?: string; properties?: Record<string, FogglePrimitive>; sampleRate?: number },
): void {
  const draft = redactWebEvent({
    id: 'e_pending',
    ts: 0,
    v: 2,
    event: input.event,
    ...(input.user === undefined ? {} : { user: input.user }),
    ...(input.session === undefined ? {} : { session: input.session }),
    ...(input.properties ? { properties: input.properties } : {}),
  }, redactFields)
  emitter.emit({
    event: input.event,
    ...(draft.user === undefined ? {} : { user: draft.user }),
    ...(draft.session === undefined ? {} : { session: draft.session }),
    ...(draft.properties ? { properties: draft.properties } : {}),
    ...(draft.redacted ? { redacted: draft.redacted } : {}),
    ...(input.sampleRate === undefined ? {} : { sampleRate: input.sampleRate }),
  })
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : 'unknown error'
}

function seedRemoteStats(
  sync: FoggleStatsSync,
  userId: string,
  savedStats: StatsMap | undefined,
): void {
  if (!savedStats) return
  try {
    void Promise.resolve(sync.saveStats(userId, savedStats)).catch(() => undefined)
  } catch {
    // A failed seed leaves sync ready for the next local change.
  }
}

function statsHaveSignals(stats: unknown): boolean {
  const clean = sanitizeStatsMap(stats)
  return Object.values(clean).some((entry) => entry.signals !== undefined)
}

export function hydrateStats(
  savedStats: unknown,
  savedRankingStats: unknown,
): StatsMap | undefined {
  if (savedStats == null && savedRankingStats == null) return undefined
  const cleanStats = sanitizeStatsMap(savedStats)
  const cleanRanking = sanitizeStatsMap(savedRankingStats)
  if (statsHaveSignals(cleanStats)) return cleanStats
  return mergeLegacyRankingStats(cleanStats, cleanRanking)
}

function intervalReady(
  now: number,
  lastReorder: number | undefined,
  cooldownMs: number,
): boolean {
  if (lastReorder === undefined) return true
  return now - lastReorder >= cooldownMs
}

function optedInEventUser(
  sendUserIdAsIdentity: boolean | undefined,
  userId: string,
): string | undefined {
  if (sendUserIdAsIdentity !== true) return undefined
  return userId
}

export function FoggleProvider(props: FoggleProviderProps): ReactNode {
  const {
    config,
    userId,
    signedInUserId,
    signedInUserSig,
    sendUserIdAsIdentity,
    profile,
    source: sourceProp,
    storage,
    sessionStorage: sessionStorageProp,
    sinks,
    sample,
    buildId,
    consent,
    statsSync,
    vitals,
    initialLocation,
    loadWidget,
    autoTrack: autoTrackProp,
    flushIntervalMs,
    now,
    scoreWidget,
    children,
  } = props

  // Normalise the public option once at the boundary; the runtime carries the
  // resolved shape so the slot does no option parsing.
  const autoTrack = useMemo(() => resolveAutoTrack(autoTrackProp), [autoTrackProp])
  const cadence = useMemo(() => resolveCadence(config), [config])

  const nowFn = useMemo(() => now ?? Date.now, [now])
  const store = useMemo<FoggleStorage>(
    () => storage ?? (typeof window === 'undefined' ? memoryStorage() : localStorageSafe()),
    [storage],
  )
  const sessionStore = useMemo<FoggleStorage>(
    () =>
      sessionStorageProp ??
      (typeof window === 'undefined' ? memoryStorage() : sessionStorageSafe()),
    [sessionStorageProp],
  )
  const source = useMemo<LocationSource>(
    () =>
      sourceProp ??
      (typeof window === 'undefined' ? createSource(initialLocation ?? '/') : historySource()),
    [sourceProp, initialLocation],
  )

  // Stats start empty so server and first client render agree. Persisted stats
  // load after mount and may reorder; reserve space in the layout for that.
  const [stats, setStats] = useState<StatsMap>({})
  const [previousProfile, setPreviousProfile] = useState<
    Pick<Profile, 'order' | 'reorderedAt' | 'createdAt'> | undefined
  >(undefined)
  const [heldProfile, setHeldProfile] = useState<Profile | undefined>(undefined)
  const [hydrated, setHydrated] = useState(false)
  const sessionFrozen = useRef(false)
  const syncReady = useRef(false)
  // Read through a ref so an inline statsSync object does not re-run the load.
  const statsSyncRef = useRef(statsSync)
  statsSyncRef.current = statsSync

  useEffect(() => {
    let alive = true
    const savedStats = store.get<StatsMap>(STORAGE_KEYS.stats)
    const savedRankingStats = store.get<StatsMap>(STORAGE_KEYS.rankingStats)
    const loaded = hydrateStats(savedStats, savedRankingStats)
    if (loaded) setStats(loaded)
    const savedProfile = store.get<Profile>(STORAGE_KEYS.profile)
    if (savedProfile?.order) {
      setPreviousProfile({
        order: savedProfile.order,
        reorderedAt: savedProfile.reorderedAt,
        createdAt: savedProfile.createdAt,
      })
    }

    const sync = statsSyncRef.current
    syncReady.current = !sync
    setHydrated(true)
    if (!sync) return () => undefined

    Promise.resolve()
      .then(() => sync.loadStats(userId))
      .then((remote) => {
        if (!alive) return
        if (!remote) {
          syncReady.current = true
          seedRemoteStats(sync, userId, loaded)
          return
        }
        // The synced snapshot is authoritative across devices.
        setStats(remote)
        store.set(STORAGE_KEYS.stats, remote)
        syncReady.current = true
      })
      .catch(() => {
        if (alive) syncReady.current = true
      })

    return () => {
      alive = false
    }
  }, [store, userId])

  // Persist local stats and mirror them to statsSync once hydration and the
  // initial remote load have settled.
  useEffect(() => {
    if (!hydrated) return
    store.set(STORAGE_KEYS.stats, stats)
    const sync = statsSyncRef.current
    if (!sync || !syncReady.current) return
    try {
      void Promise.resolve(sync.saveStats(userId, stats)).catch(() => undefined)
    } catch {
      // Persistence failures must not break rendering.
    }
  }, [hydrated, stats, store, userId])

  const candidate = useMemo(
    () =>
      resolveProfile(config, {
        userId,
        stats,
        previousOrder: previousProfile?.order,
        previousProfile,
        now: nowFn(),
        scoreWidget,
      }),
    [config, userId, stats, previousProfile, nowFn, scoreWidget],
  )

  useEffect(() => {
    if (profile) return
    if (!hydrated) return
    if (cadence.mode === 'live') {
      setHeldProfile(candidate)
      return
    }
    if (cadence.mode === 'session' && sessionFrozen.current) return
    if (cadence.mode === 'session') {
      sessionFrozen.current = true
      setHeldProfile(candidate)
      return
    }
    const lastReorder =
      heldProfile?.reorderedAt ?? previousProfile?.reorderedAt ?? previousProfile?.createdAt
    if (!intervalReady(nowFn(), lastReorder, cadence.cooldownMs)) return
    setHeldProfile(candidate)
  }, [profile, hydrated, cadence, candidate, heldProfile, previousProfile, nowFn])

  const resolved =
    profile ?? (cadence.mode === 'live' || !hydrated ? candidate : (heldProfile ?? candidate))

  useEffect(() => {
    if (!profile) store.set(STORAGE_KEYS.profile, resolved)
  }, [profile, resolved, store])

  const [sessionEpoch, setSessionEpoch] = useState(0)
  const sessionRef = useRef<string | undefined>(undefined)
  if (sessionRef.current === undefined) sessionRef.current = getOrCreateSessionId(sessionStore)
  const session = useMemo(
    () => sessionRef.current ?? getOrCreateSessionId(sessionStore),
    [sessionStore, sessionEpoch],
  )
  const suppressSignedIn = useRef(false)
  const suppressOptInUser = useRef(false)
  const lastSignedInUserId = useRef(signedInUserId)
  const lastSignedInUserSig = useRef(signedInUserSig)
  const lastUserId = useRef(userId)
  if (lastSignedInUserId.current !== signedInUserId) {
    suppressSignedIn.current = false
    lastSignedInUserId.current = signedInUserId
  }
  if (lastSignedInUserSig.current !== signedInUserSig) {
    lastSignedInUserSig.current = signedInUserSig
  }
  if (lastUserId.current !== userId) {
    suppressOptInUser.current = false
    lastUserId.current = userId
  }
  const eventUserRef = useRef<string | undefined>(undefined)
  eventUserRef.current = suppressOptInUser.current
    ? undefined
    : optedInEventUser(sendUserIdAsIdentity, userId)
  const resetting = useRef(false)
  const identityGeneration = useRef(0)

  // Consent is read live from refs so the emitter survives prop changes.
  const consentRef = useRef<boolean | (() => boolean) | undefined>(consent)
  consentRef.current = consent

  const readEventConsentNow = useCallback((): boolean => {
    const gate = consentRef.current
    if (typeof gate === 'function') return Boolean(gate())
    return gate !== false
  }, [])

  const readExplicitConsentNow = useCallback((): boolean => {
    const gate = consentRef.current
    if (typeof gate === 'function') return gate() === true
    return gate === true
  }, [])

  const previousEventConsent = useRef<boolean | undefined>(undefined)
  const previousExplicitConsent = useRef<boolean | undefined>(undefined)
  const resetIdentityRef = useRef<() => void>(() => undefined)

  const observeConsentRevocation = useCallback((): void => {
    if (resetting.current) return
    const eventAllowed = readEventConsentNow()
    const explicit = readExplicitConsentNow()
    const seen = previousEventConsent.current !== undefined
    const collectionRevoked = seen && previousEventConsent.current !== false && !eventAllowed
    const identityRevoked = seen && previousExplicitConsent.current === true && explicit !== true
    previousEventConsent.current = eventAllowed
    previousExplicitConsent.current = explicit
    if (!collectionRevoked && !identityRevoked) return
    resetIdentityRef.current()
  }, [readEventConsentNow, readExplicitConsentNow])

  const resolveEventConsent = useCallback((): boolean => {
    observeConsentRevocation()
    return readEventConsentNow()
  }, [observeConsentRevocation, readEventConsentNow])

  const resolveExplicitConsent = useCallback((): boolean => {
    observeConsentRevocation()
    return readExplicitConsentNow()
  }, [observeConsentRevocation, readExplicitConsentNow])

  const clearAnonymousIdUnlessGranted = useCallback((): void => {
    if (resolveExplicitConsent()) return
    clearAnonymousId(store)
  }, [resolveExplicitConsent, store])

  const readSinkConsent = useCallback((): boolean | undefined => {
    return sinkConsentState(resolveEventConsent(), resolveExplicitConsent())
  }, [resolveEventConsent, resolveExplicitConsent])

  const notifySinks = useCallback((): void => {
    const consent = readSinkConsent()
    const activeSinks = sinks ?? []
    activeSinks.forEach((sink) => {
      sink.bindConsent?.(readSinkConsent)
      sink.onConsentChange?.(consent)
    })
  }, [readSinkConsent, sinks])

  const identityHolder = useRef<IdentityController | undefined>(undefined)
  const signedInRef = useRef({ userId: signedInUserId, userSig: signedInUserSig })
  signedInRef.current = { userId: signedInUserId, userSig: signedInUserSig }

  const emitter = useMemo(
    () =>
      createEmitter({
        sinks: sinks ?? [],
        sample,
        now: nowFn,
        redact: config.privacy?.redact ?? ['url.query'],
        buildId,
        consent: () => {
          const allowed = resolveEventConsent()
          if (!allowed) clearAnonymousIdUnlessGranted()
          return allowed
        },
        anonymousConsent: () => resolveExplicitConsent(),
        anonymousId: () => resolveAnonymousId({ consent: resolveExplicitConsent(), storage: store }),
        identity: () => {
          const fromController = identityHolder.current?.read()
          if (suppressSignedIn.current) return fromController
          if (fromController !== undefined) return fromController
          const signedInUserId = signedInRef.current.userId
          if (signedInUserId === undefined) return undefined
          return parseIdentifyInput({
            userId: signedInUserId,
            ...(signedInRef.current.userSig === undefined
              ? {}
              : { userSig: signedInRef.current.userSig }),
          })
        },
      }),
    [
      sinks,
      sample,
      nowFn,
      config,
      buildId,
      store,
      resolveEventConsent,
      resolveExplicitConsent,
      clearAnonymousIdUnlessGranted,
    ],
  )

  const identity = useMemo(
    () =>
      createIdentityController({
        emitter,
        sinks: sinks ?? [],
        storage: store,
        sessionStorage: sessionStore,
        readExplicitConsent: resolveExplicitConsent,
        anonymousId: () => resolveAnonymousId({ consent: resolveExplicitConsent(), storage: store }),
      }),
    [emitter, sinks, store, sessionStore, resolveExplicitConsent],
  )
  identityHolder.current = identity

  const rotateSession = useCallback((): void => {
    sessionStore.remove(STORAGE_KEYS.session)
    sessionRef.current = getOrCreateSessionId(sessionStore)
    setSessionEpoch((epoch) => epoch + 1)
  }, [sessionStore])

  const resetIdentity = useCallback((): void => {
    if (resetting.current) return
    resetting.current = true
    identityGeneration.current += 1
    suppressSignedIn.current = true
    suppressOptInUser.current = true
    eventUserRef.current = undefined
    identity.reset()
    rotateSession()
    resetting.current = false
  }, [identity, rotateSession])
  resetIdentityRef.current = resetIdentity

  const identifyUser = useCallback(
    (input: IdentifyInput): boolean => {
      const accepted = identity.identify(input)
      if (!accepted) return false
      suppressSignedIn.current = false
      return true
    },
    [identity],
  )

  // Revoking consent (boolean or function form) clears any persisted anonymousId.
  // Omitted consent keeps anonymousId off. Event collection still defaults on.
  // Live consent functions are also observed on every emit/flush, so a flip
  // without a React re-render still runs the full reset.
  useEffect(() => {
    notifySinks()
    clearAnonymousIdUnlessGranted()
    observeConsentRevocation()
  }, [consent, emitter, notifySinks, clearAnonymousIdUnlessGranted, observeConsentRevocation])

  const previousSignedInUserId = useRef<string | undefined>(undefined)
  useEffect(() => {
    const previous = previousSignedInUserId.current
    previousSignedInUserId.current = signedInUserId
    const userIdChanged = previous !== signedInUserId
    if (previous !== undefined && userIdChanged) resetIdentity()
    if (signedInUserId === undefined) return
    if (suppressSignedIn.current && !userIdChanged) return
    identifyUser({
      userId: signedInUserId,
      ...(signedInUserSig === undefined ? {} : { userSig: signedInUserSig }),
    })
  }, [signedInUserId, signedInUserSig, identifyUser, resetIdentity])

  useEffect(() => {
    const stop = emitter.start({ flushIntervalMs: flushIntervalMs ?? 5000 })
    const flush = () => void emitter.flush()
    if (typeof window !== 'undefined') window.addEventListener('pagehide', flush)
    return () => {
      stop()
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', flush)
      void emitter.flush()
    }
  }, [emitter, flushIntervalMs])

  // Mobile browsers can background a tab without firing pagehide.
  useEffect(() => {
    if (typeof document === 'undefined') return
    const onHidden = () => {
      if (document.visibilityState === 'hidden') void emitter.flush()
    }
    document.addEventListener('visibilitychange', onHidden)
    return () => document.removeEventListener('visibilitychange', onHidden)
  }, [emitter])

  const [route, setRoute] = useState(() => source.getLocation().pathname)
  useEffect(() => {
    setRoute(source.getLocation().pathname)
    return source.subscribe(() => setRoute(source.getLocation().pathname))
  }, [source])

  // A navigation event is a page-view signal, not a profile event. Re-resolving
  // the profile after an impression or interaction (which can reorder widgets
  // and mint a new profile id) must not emit a spurious navigation.
  const navigationProfile = useRef({ profile: resolved.profileId, bucket: resolved.bucket })
  navigationProfile.current = { profile: resolved.profileId, bucket: resolved.bucket }

  useEffect(() => {
    emitWebEvent(emitter, config.privacy?.redact ?? ['url.query'], {
      event: '$navigation',
      user: eventUserRef.current,
      session: sessionRef.current,
      properties: compactWebProperties({
        route,
        profile: navigationProfile.current.profile,
        bucket: navigationProfile.current.bucket,
      }),
    })
  }, [emitter, route, session])

  const networkWiring = useRef({ emitter, network: autoTrack.network, redactedFields: config.privacy?.redact ?? ['url.query'] })
  networkWiring.current = { emitter, network: autoTrack.network, redactedFields: config.privacy?.redact ?? ['url.query'] }
  const networkKey = useMemo(() => networkAutoTrackKey(autoTrack.network), [autoTrack])
  useEffect(() => {
    const network = networkWiring.current.network
    if (networkKey === undefined || network === undefined) return
    const pathNormalizer = network.pathNormalizer &&
      ((dependencyHost: string, pathname: string) => networkWiring.current.network?.pathNormalizer?.(dependencyHost, pathname) ?? pathname)
    return startNetworkAutoTrack({ ...network, ...(pathNormalizer ? { pathNormalizer } : {}) }, {
      emit: (event, properties, envelope) =>
        emitWebEvent(networkWiring.current.emitter, networkWiring.current.redactedFields, {
          ...envelope,
          event,
          user: eventUserRef.current,
          properties,
        }),
      readEventConsent: () => readEventConsent(networkWiring.current.emitter),
      readSessionIdentifier: () => sessionRef.current,
      readRedactedFields: () => networkWiring.current.redactedFields,
      readIdentityGeneration: () => identityGeneration.current,
      readRoute: () => source.getLocation().pathname,
    }, source)
  }, [networkKey, source])

  const seen = useRef(new Set<string>())

  const recordImpression = useCallback(
    (id: string, position: number) => {
      if (seen.current.has(id)) return
      seen.current.add(id)
      const widget = config.widgets.find((w) => w.id === id)
      setStats((current) => applyImpression(current, id, position, nowFn()))
      emitWebEvent(emitter, config.privacy?.redact ?? ['url.query'], {
        event: '$impression',
        user: eventUserRef.current,
        session: sessionRef.current,
        properties: compactWebProperties({
          widget: id,
          slot: widget?.slot,
          position,
          load_mode: resolved.load[id],
          remote: widget?.remote,
          bytes: widget?.bytes,
          route,
          profile: resolved.profileId,
          bucket: resolved.bucket,
        }),
      })
    },
    [config, emitter, nowFn, resolved, route, session],
  )

  // One emit path for interactions. Engagement types also move stats. Ranking
  // reads named signals from the same stats snapshot.
  const emitInteraction = useCallback(
    (
      id: string,
      type: string,
      position: number | undefined,
      meta: Record<string, unknown> | undefined,
      engage: boolean,
    ) => {
      const widget = config.widgets.find((w) => w.id === id)
      const ranks = ranksEngagement(engage, type, meta?.key)
      const signal = signalNameForInteraction(type, meta?.key)
      if (engage) {
        setStats((current) =>
          applyInteraction(current, id, { position, now: nowFn(), ranks, signal, key: meta?.key }),
        )
      }
      emitWebEvent(emitter, config.privacy?.redact ?? ['url.query'], {
        event: '$interaction',
        user: eventUserRef.current,
        session: sessionRef.current,
        properties: boundInteractionProperties(
          compactWebProperties({
            ...flatInteractionMeta(meta),
            widget: id,
            slot: widget?.slot,
            position,
            interaction_type: type,
            interacted: true,
            route,
            profile: resolved.profileId,
            bucket: resolved.bucket,
          }),
        ),
      })
    },
    [config, emitter, nowFn, resolved, route, session],
  )

  const recordInteraction = useCallback(
    (id: string, type = 'click', position?: number, meta?: Record<string, unknown>) =>
      emitInteraction(id, type, position, meta, true),
    [emitInteraction],
  )

  const recordActivity = useCallback(
    (id: string, type: string, position?: number, meta?: Record<string, unknown>) =>
      emitInteraction(id, type, position, meta, false),
    [emitInteraction],
  )

  const recordSignal = useCallback(
    (id: string, signal: string, value?: number, meta?: Record<string, unknown>) => {
      const widget = config.widgets.find((w) => w.id === id)
      setStats((current) => applySignal(current, id, signal, { value, now: nowFn() }))
      emitWebEvent(emitter, config.privacy?.redact ?? ['url.query'], {
        event: '$interaction',
        user: eventUserRef.current,
        session: sessionRef.current,
        properties: compactWebProperties({
          widget: id,
          slot: widget?.slot,
          interaction_type: signal,
          interacted: true,
          value,
          route,
          profile: resolved.profileId,
          bucket: resolved.bucket,
        }),
      })
    },
    [config, emitter, nowFn, resolved, route, session],
  )

  const recordLoad = useCallback(
    (id: string, info: LoadResultInfo) => {
      const widget = config.widgets.find((w) => w.id === id)
      emitWebEvent(emitter, config.privacy?.redact ?? ['url.query'], {
        event: '$load',
        user: eventUserRef.current,
        session: sessionRef.current,
        properties: compactWebProperties({
          widget: id,
          slot: widget?.slot,
          load_mode: resolved.load[id] ?? widget?.loadMode,
          remote: widget?.remote,
          remote_status: info.status,
          load_ms: info.loadMs,
          error: info.error,
          bytes: widget?.bytes,
          route,
          profile: resolved.profileId,
          bucket: resolved.bucket,
        }),
      })
    },
    [config, emitter, resolved, route, session],
  )

  const recordError = useCallback(
    (id: string, error: unknown) => {
      const widget = config.widgets.find((w) => w.id === id)
      emitWebEvent(emitter, config.privacy?.redact ?? ['url.query'], {
        event: '$error',
        user: eventUserRef.current,
        session: sessionRef.current,
        properties: compactWebProperties({
          widget: id,
          slot: widget?.slot,
          load_mode: resolved.load[id] ?? widget?.loadMode,
          remote: widget?.remote,
          remote_status: 'error',
          error: errorMessage(error),
          route,
          profile: resolved.profileId,
          bucket: resolved.bucket,
        }),
      })
    },
    [config, emitter, resolved, route, session],
  )

  const recordVital = useCallback(
    (snapshot: VitalSnapshot) => {
      emitWebEvent(emitter, config.privacy?.redact ?? ['url.query'], {
        event: '$vital',
        user: eventUserRef.current,
        session: sessionRef.current,
        properties: compactWebProperties({
          metric: snapshot.name,
          value: snapshot.value,
          rating: snapshot.rating,
          widget: snapshot.widget,
          route,
          profile: resolved.profileId,
          bucket: resolved.bucket,
        }),
      })
    },
    [emitter, resolved, route, session],
  )

  // Keep the observer attached across route changes so measuring stays continuous.
  const recordVitalRef = useRef(recordVital)
  recordVitalRef.current = recordVital
  useEffect(() => {
    if (vitals === false) return
    return observeVitals((snapshot) => {
      recordVitalRef.current(snapshot)
      // Vitals are reported while the page hides or unloads; flush in the same turn.
      void Promise.resolve().then(() => emitter.flush())
    })
  }, [vitals, emitter])

  const runtime = useMemo<FoggleRuntime>(
    () => ({
      config,
      profile: resolved,
      route,
      session,
      recordImpression,
      recordInteraction,
      recordActivity,
      recordSignal,
      recordLoad,
      recordError,
      recordVital,
      loadWidget,
      autoTrack,
      identify: identifyUser,
      reset: resetIdentity,
    }),
    [
      config,
      resolved,
      route,
      session,
      recordImpression,
      recordInteraction,
      recordActivity,
      recordSignal,
      recordLoad,
      recordError,
      recordVital,
      loadWidget,
      autoTrack,
      identifyUser,
      resetIdentity,
    ],
  )

  return <FoggleContext.Provider value={runtime}>{children}</FoggleContext.Provider>
}
