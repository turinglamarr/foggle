import type {
  EventDefinition,
  FoggleClient,
  FoggleDomainAdapter,
  FoggleEventV2,
  FogglePrimitive,
} from '@foggle/core'
import { redactRouteQuery } from './redact.js'
import type { LoadMode, VitalRating } from './types.js'

export const PRODUCT_WEB_EVENTS = [
  '$impression',
  '$interaction',
  '$navigation',
  '$load',
  '$error',
  '$vital',
  '$dependency_call',
] as const

const PRODUCT_WEB_DEFINITIONS: readonly EventDefinition[] = PRODUCT_WEB_EVENTS.map((event) => ({ event }))

export const productWebAdapter: FoggleDomainAdapter = {
  name: 'product-web',
  version: '0.1.0',
  events: PRODUCT_WEB_DEFINITIONS,
  redact: redactRouteQuery,
}

function compactProperties(
  entries: ReadonlyArray<readonly [string, FogglePrimitive | undefined]>,
): Record<string, FogglePrimitive> {
  return entries.reduce<Record<string, FogglePrimitive>>((acc, [key, value]) => {
    if (value === undefined) return acc
    return { ...acc, [key]: value }
  }, {})
}

export function trackImpression(
  client: FoggleClient,
  input: {
    readonly widget: string
    readonly slot?: string
    readonly position?: number
    readonly loadMode?: LoadMode
    readonly remote?: string
    readonly bytes?: number
    readonly route?: string
    readonly profile?: string
    readonly bucket?: 'treatment' | 'holdout'
  },
): void {
  client.track(
    '$impression',
    compactProperties([
      ['widget', input.widget],
      ['slot', input.slot],
      ['position', input.position],
      ['load_mode', input.loadMode],
      ['remote', input.remote],
      ['bytes', input.bytes],
      ['route', input.route],
      ['profile', input.profile],
      ['bucket', input.bucket],
    ]),
  )
}

export function trackInteraction(
  client: FoggleClient,
  input: {
    readonly widget: string
    readonly slot?: string
    readonly position?: number
    readonly interactionType?: string
    readonly route?: string
    readonly profile?: string
    readonly bucket?: 'treatment' | 'holdout'
    readonly value?: number
  },
): void {
  client.track(
    '$interaction',
    compactProperties([
      ['widget', input.widget],
      ['slot', input.slot],
      ['position', input.position],
      ['interaction_type', input.interactionType],
      ['interacted', true],
      ['route', input.route],
      ['profile', input.profile],
      ['bucket', input.bucket],
      ['value', input.value],
    ]),
  )
}

export function trackNavigation(
  client: FoggleClient,
  input: {
    readonly route: string
    readonly profile?: string
    readonly bucket?: 'treatment' | 'holdout'
  },
): void {
  client.track(
    '$navigation',
    compactProperties([
      ['route', input.route],
      ['profile', input.profile],
      ['bucket', input.bucket],
    ]),
  )
}

export function trackLoad(
  client: FoggleClient,
  input: {
    readonly widget: string
    readonly slot?: string
    readonly loadMode?: LoadMode
    readonly remote?: string
    readonly remoteStatus?: 'ok' | 'timeout' | 'error'
    readonly loadMs?: number
    readonly error?: string
    readonly bytes?: number
    readonly route?: string
    readonly profile?: string
    readonly bucket?: 'treatment' | 'holdout'
  },
): void {
  client.track(
    '$load',
    compactProperties([
      ['widget', input.widget],
      ['slot', input.slot],
      ['load_mode', input.loadMode],
      ['remote', input.remote],
      ['remote_status', input.remoteStatus],
      ['load_ms', input.loadMs],
      ['error', input.error],
      ['bytes', input.bytes],
      ['route', input.route],
      ['profile', input.profile],
      ['bucket', input.bucket],
    ]),
  )
}

export function trackError(
  client: FoggleClient,
  input: {
    readonly widget: string
    readonly slot?: string
    readonly loadMode?: LoadMode
    readonly remote?: string
    readonly error: string
    readonly route?: string
    readonly profile?: string
    readonly bucket?: 'treatment' | 'holdout'
  },
): void {
  client.track(
    '$error',
    compactProperties([
      ['widget', input.widget],
      ['slot', input.slot],
      ['load_mode', input.loadMode],
      ['remote', input.remote],
      ['remote_status', 'error'],
      ['error', input.error],
      ['route', input.route],
      ['profile', input.profile],
      ['bucket', input.bucket],
    ]),
  )
}

export function trackVital(
  client: FoggleClient,
  input: {
    readonly metric: string
    readonly value: number
    readonly rating: VitalRating
    readonly widget?: string
    readonly route?: string
    readonly profile?: string
    readonly bucket?: 'treatment' | 'holdout'
  },
): void {
  client.track(
    '$vital',
    compactProperties([
      ['metric', input.metric],
      ['value', input.value],
      ['rating', input.rating],
      ['widget', input.widget],
      ['route', input.route],
      ['profile', input.profile],
      ['bucket', input.bucket],
    ]),
  )
}

export function webPropertiesFromView(
  view: Readonly<Record<string, FogglePrimitive | undefined>>,
): Record<string, FogglePrimitive> {
  return compactProperties(Object.entries(view).map(([key, value]) => [key, value] as const))
}

export function isProductWebEvent(event: FoggleEventV2): boolean {
  return PRODUCT_WEB_EVENTS.includes(event.event as (typeof PRODUCT_WEB_EVENTS)[number])
}
