import { serializeSurfaceHierarchy } from '@foggle/core'
import type { EventTaxonomy, FogglePrimitive, SurfaceHierarchyInput } from '@foggle/core'

export type {
  CoreEventTaxonomy,
  EventTaxonomy,
  SurfaceHierarchyInput,
  UiEventTaxonomyExtensions,
} from '@foggle/core'
import { clipUtf8Bytes, normalizePagePathForTelemetry, scrubSensitiveText, stripInvisibleCharacters } from './redact.js'

const TAXONOMY_OBJECT_BYTES = 64
const TAXONOMY_DETAIL_BYTES = 128
const TAXONOMY_ACTION_BYTES = 32
const TAXONOMY_EVENT_NAME_BYTES = 64
const TAXONOMY_ACCESS_POINT_BYTES = 64
const MAXIMUM_PROPERTY_KEYS = 32
const ROUTE_PLACEHOLDER = /^:[a-z]+(?:_[a-z]+)*$/

const PAST_TENSE_BY_EVENT: Readonly<Record<string, string>> = {
  $impression: 'viewed',
  $navigation: 'navigated',
  $load: 'loaded',
  $vital: 'recorded',
  $error: 'failed',
}

const PAST_TENSE_BY_INTERACTION: Readonly<Record<string, string>> = {
  click: 'clicked',
  keydown: 'activated',
  submit: 'submitted',
  change: 'changed',
  input: 'changed',
  dwell: 'dwelled',
  scroll: 'scrolled',
}

const DROPPABLE_PROPERTY_KEYS: readonly string[] = [
  'component',
  'timezone',
  'widgetName',
  'locale',
  'operating_system_family',
  'key',
  'input_type',
  'viewport_bucket',
]

export interface EventTaxonomyInput {
  readonly event: string
  readonly interactionType?: string
  readonly widget?: string
  readonly role?: string
  readonly element?: string
  readonly actionToken?: string
  readonly accessibleLabel?: string
  readonly accessPoint?: string
  readonly route?: string
  /** Caller-supplied surface. When omitted, the surface is derived from the route. */
  readonly surfaceHierarchy?: SurfaceHierarchyInput
  readonly metric?: string
}

function cleanedTaxonomyText(value: string, maximumBytes: number): string | undefined {
  const scrubbed = scrubSensitiveText(stripInvisibleCharacters(value).trim())
  if (scrubbed.value.length === 0) return undefined
  return clipUtf8Bytes(scrubbed.value, maximumBytes)
}

function taxonomyToken(value: string, maximumBytes: number): string {
  const cleaned = cleanedTaxonomyText(value, maximumBytes) ?? 'event'
  const token = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return clipUtf8Bytes(token.length > 0 ? token : 'event', maximumBytes)
}

function pastTenseAction(input: EventTaxonomyInput): string {
  if (input.event === '$interaction') {
    const interactionType = input.interactionType ?? 'click'
    return PAST_TENSE_BY_INTERACTION[interactionType] ?? 'interacted'
  }
  return PAST_TENSE_BY_EVENT[input.event] ?? 'recorded'
}

function taxonomyObject(input: EventTaxonomyInput): string {
  const candidate = input.widget ?? input.metric ?? input.role ?? input.element ?? 'page'
  return cleanedTaxonomyText(candidate, TAXONOMY_OBJECT_BYTES) ?? 'page'
}

function taxonomyObjectDetail(input: EventTaxonomyInput): string | undefined {
  const candidate = input.actionToken ?? input.element ?? input.metric
  if (candidate === undefined) return undefined
  return cleanedTaxonomyText(candidate, TAXONOMY_DETAIL_BYTES)
}

function normalizeRouteSegment(segment: string): string {
  if (ROUTE_PLACEHOLDER.test(segment)) return segment
  const normalized = clipUtf8Bytes(segment, 64)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return normalized.length > 0 ? normalized : ':identifier'
}

/** Derives a private, canonical surface hierarchy from an automatically captured route. */
export function surfaceHierarchyFromRoute(route: string | undefined): string {
  const normalized = normalizePagePathForTelemetry(route ?? '/')
  const segments = normalized.split('/').filter((segment) => segment.length > 0).slice(0, 8).map(normalizeRouteSegment)
  const prefixes = segments.map((_, index) => segments.slice(0, index + 1).join('/'))
  return prefixes.filter((prefix) => prefix.length <= 128).at(-1) ?? 'root'
}

/** Builds the five-field core spine and adds any available UI-only extensions. */
export function describeEventTaxonomy(input: EventTaxonomyInput): EventTaxonomy {
  const object = taxonomyObject(input)
  const action = clipUtf8Bytes(pastTenseAction(input), TAXONOMY_ACTION_BYTES)
  const eventName = taxonomyToken(`${object}_${action}`, TAXONOMY_EVENT_NAME_BYTES)
  const objectDetail = taxonomyObjectDetail(input)
  const uiObjectDetail =
    input.accessibleLabel === undefined
      ? undefined
      : cleanedTaxonomyText(input.accessibleLabel, TAXONOMY_DETAIL_BYTES)
  const uiAccessPoint =
    input.accessPoint === undefined
      ? undefined
      : cleanedTaxonomyText(input.accessPoint, TAXONOMY_ACCESS_POINT_BYTES)
  return {
    event_name: eventName,
    object,
    action,
    surface_hierarchy:
      input.surfaceHierarchy === undefined
        ? surfaceHierarchyFromRoute(input.route)
        : (serializeSurfaceHierarchy(input.surfaceHierarchy) ?? ''),
    ...(objectDetail ? { object_detail: objectDetail } : {}),
    ...(uiObjectDetail ? { ui_object_detail: uiObjectDetail } : {}),
    ...(uiAccessPoint ? { ui_access_point: uiAccessPoint } : {}),
  }
}

function taxonomyInputFromProperties(
  event: string,
  properties: Record<string, FogglePrimitive>,
): EventTaxonomyInput {
  return {
    event,
    ...(typeof properties.interaction_type === 'string' ? { interactionType: properties.interaction_type } : {}),
    ...(typeof properties.widget === 'string' ? { widget: properties.widget } : {}),
    ...(typeof properties.role === 'string' ? { role: properties.role } : {}),
    ...(typeof properties.element === 'string' ? { element: properties.element } : {}),
    ...(typeof properties.action === 'string' && !isPastTenseAction(properties.action)
      ? { actionToken: properties.action }
      : {}),
    ...(typeof properties.accessible_label === 'string' ? { accessibleLabel: properties.accessible_label } : {}),
    ...(typeof properties.ui_access_point === 'string' ? { accessPoint: properties.ui_access_point } : {}),
    ...(typeof properties.route === 'string'
      ? { route: properties.route }
      : typeof properties.page_path === 'string'
        ? { route: properties.page_path }
        : {}),
    ...(typeof properties.metric === 'string' ? { metric: properties.metric } : {}),
  }
}

function isPastTenseAction(value: string): boolean {
  if (Object.values(PAST_TENSE_BY_EVENT).includes(value)) return true
  return Object.values(PAST_TENSE_BY_INTERACTION).includes(value)
}

function withoutProperty(
  properties: Record<string, FogglePrimitive>,
  key: string,
): Record<string, FogglePrimitive> {
  return Object.entries(properties).reduce<Record<string, FogglePrimitive>>((acc, [entryKey, value]) => {
    if (entryKey === key) return acc
    return { ...acc, [entryKey]: value }
  }, {})
}

function nextDroppableKey(properties: Record<string, FogglePrimitive>): string | undefined {
  return DROPPABLE_PROPERTY_KEYS.find((key) => Object.hasOwn(properties, key))
}

export function fitEventProperties(
  properties: Record<string, FogglePrimitive>,
): Record<string, FogglePrimitive> {
  if (Object.keys(properties).length <= MAXIMUM_PROPERTY_KEYS) return properties
  const dropKey = nextDroppableKey(properties)
  if (dropKey === undefined) return properties
  return fitEventProperties(withoutProperty(properties, dropKey))
}

export function enrichStudioEventProperties(
  event: string,
  properties: Record<string, FogglePrimitive> | undefined,
  ambient: Record<string, FogglePrimitive>,
): Record<string, FogglePrimitive> {
  const current = properties ?? {}
  const merged = { ...ambient, ...current }
  const suppliedHierarchy = serializeSurfaceHierarchy(merged.surface_hierarchy)
  // Keep an invalid explicit surface recognizable as invalid so the core emitter rejects the event.
  const preserveHierarchy: Record<string, FogglePrimitive> = Object.hasOwn(merged, 'surface_hierarchy')
    ? { surface_hierarchy: suppliedHierarchy ?? '' }
    : {}
  const taxonomy =
    typeof merged.event_name === 'string' && suppliedHierarchy !== undefined
      ? {}
      : describeEventTaxonomy({
          ...taxonomyInputFromProperties(event, merged),
          ...(suppliedHierarchy !== undefined ? { surfaceHierarchy: suppliedHierarchy } : {}),
        })
  const enriched = fitEventProperties({ ...merged, ...taxonomy, ...preserveHierarchy })
  if (merged.element !== 'masked' && merged.action !== 'masked') return enriched
  return fitEventProperties({ ...enriched, object: 'masked', action: 'masked', object_detail: 'masked' })
}
