export type FogglePrimitive = string | number | boolean | null

/** A slash-delimited surface path, or one string per surface segment. */
export type SurfaceHierarchyInput = string | readonly string[]

/**
 * Five-field Core Event Taxonomy Spine.
 * surface_hierarchy is the serialized wire string: 1–8 clean lowercase segments, at most 128 UTF-8 bytes.
 */
export type CoreEventTaxonomy = {
  readonly event_name: string
  readonly object: string
  readonly action: string
  readonly surface_hierarchy: string
  readonly object_detail?: string
}

/** Optional UI-only extensions, separate from the five-field core spine. */
export type UiEventTaxonomyExtensions = {
  readonly ui_object_detail?: string
  readonly ui_access_point?: string
}

export type EventTaxonomy = CoreEventTaxonomy & UiEventTaxonomyExtensions

/** Caller properties before serialization. Only surface_hierarchy accepts an array. */
export type FoggleTrackPropertiesInput<Properties> = Properties & {
  readonly [Property in keyof Properties]: Property extends 'surface_hierarchy'
    ? SurfaceHierarchyInput | undefined
    : FogglePrimitive | undefined
}

export interface FoggleEventV2 {
  id: string
  ts: number
  v: 2
  event: string
  session?: string
  anon?: string
  user?: string
  /** Server-minted identity token. Never stored, logged, or sent without `user`. */
  userSig?: string
  buildId?: string
  sampleRate?: number
  redacted?: readonly string[]
  properties?: Record<string, FogglePrimitive>
}

/** Wire event. Domain adapters put meaning in `event` and `properties`. */
export type FoggleEvent = FoggleEventV2

export interface FoggleSink {
  send(events: FoggleEventV2[]): void | Promise<void>
  flush?(): Promise<void>
  enabled?(): boolean
  /**
   * Drop queued events, in-flight retries, and scheduled flushes without sending.
   * Used by `reset()` so a logout cannot ship the previous person's ids.
   */
  drop?(): void
  /**
   * Apply a consent transition immediately. `true` keeps queued events as-is,
   * `undefined` strips `anon`, `user`, and `userSig`, and `false` drops the queued batch.
   */
  onConsentChange?(consent: boolean | undefined): void
  /**
   * Optional live consent reader. Sinks that queue events should consult this
   * before flush or unload so a consent function can flip between renders.
   */
  bindConsent?(readConsent: () => boolean | undefined): void
}

export interface FoggleStorage {
  get<T>(key: string): T | undefined
  set(key: string, value: unknown): void
  remove(key: string): void
}

export interface EventDefinition<P extends Record<string, FogglePrimitive> = Record<string, FogglePrimitive>> {
  readonly event: string
  validateProperties?(properties: P): readonly string[]
  toRollupHints?(properties: P): readonly string[]
}

export interface FoggleCollector {
  start(emit: (event: string, properties?: Record<string, FogglePrimitive>) => void): void
  stop(): void
}

export interface FoggleDomainAdapter {
  readonly name: string
  readonly version: string
  readonly events: readonly EventDefinition[]
  readonly collectors?: readonly FoggleCollector[]
  redact?(event: FoggleEventV2): FoggleEventV2
}

/** Normalized organization-defined owner slug. Never identifies a person. */
export type EventOwner = string

export type DependencyBoundary = 'browser' | 'server'

export type DependencyErrorCode =
  | 'invalid_request'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'rate_limited'
  | 'other_client_error'
  | 'server_error'
  | 'network_error'
  | 'timeout'
  | 'aborted'
  | 'unknown_error'

export interface CapturedDependencyCallProperties {
  readonly dependency_name: string
  readonly dependency_operation: string
  readonly dependency_boundary: DependencyBoundary
  readonly dependency_status_code?: number
  readonly dependency_error_code?: DependencyErrorCode
  readonly dependency_duration_milliseconds: number
  readonly flow_name?: string
  readonly route?: string
  readonly owner?: EventOwner
}

export interface DependencyMeasurementContext {
  readonly dependencyName: string
  readonly operationName: string
  readonly flowName?: string
  readonly owner?: EventOwner
  readonly route?: string
  readonly checkReturnedError?: boolean
}

export type MeasureDependencyCall = <Result>(
  context: DependencyMeasurementContext,
  call: () => Result | Promise<Result>,
) => Promise<Awaited<Result>>

export interface FoggleClient {
  use(adapter: FoggleDomainAdapter): FoggleClient
  track<Properties extends object = Record<string, FogglePrimitive>>(
    event: string,
    properties?: FoggleTrackPropertiesInput<Properties>,
  ): void
  flush(): Promise<void>
  dispose(): void
}

export interface FoggleClientOptions {
  endpoint: string
  writeKey: string
  sinks?: readonly FoggleSink[]
  consent?: boolean | (() => boolean)
  anonymousConsent?: boolean | (() => boolean)
  owner?: EventOwner
}
