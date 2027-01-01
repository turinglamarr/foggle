import type { FoggleEventV2 } from '@foggle/core'

/**
 * Full-payload helpers for Studio's event log.
 *
 * Stored events are the v2 wire shape: envelope fields at the top level and
 * every domain or metadata value inside `properties`. The React provider
 * flattens interaction `meta` (including `detail` and `env`) into
 * `properties`, so listing every envelope entry plus every `properties`
 * entry shows the whole emitted event with nothing dropped.
 */

export interface PayloadEntry {
  readonly name: string
  readonly value: unknown
}

export interface PayloadBranch {
  readonly kind: 'branch'
  readonly entries: readonly PayloadEntry[]
  readonly emptyLabel: string
}

export type PayloadValue = { readonly kind: 'leaf'; readonly text: string } | PayloadBranch

const ENVELOPE_FIELD_ORDER: readonly string[] = [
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
]

const SUMMARY_PROPERTY_KEYS: ReadonlySet<string> = new Set([
  'widget',
  'route',
  'slot',
  'position',
  'load_mode',
  'bucket',
  'interaction_type',
  'remote',
  'remote_status',
  'load_ms',
  'error',
  'metric',
  'rating',
])

export const METADATA_PREVIEW_LIMIT = 3

// Core event taxonomy: event_name, object, action, surface_hierarchy, and optional object_detail.
// ui_object_detail and ui_access_point are separate optional UI-only extensions.
const INTERACTION_IDENTITY_KEYS: readonly string[] = [
  'event_name',
  'object',
  'action',
  'object_detail',
  'ui_object_detail',
  'ui_access_point',
  'surface_hierarchy',
  'accessible_label',
  'role',
  'element',
  'input_type',
  'page_title',
  'page_url',
  'page_path',
  'previous_path',
  'referrer_origin',
  'browser_family',
  'browser_major_version',
  'platform',
  'mobile',
  'device_class',
  'viewport_bucket',
  'locale',
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function envelopeRank(name: string): number {
  const rank = ENVELOPE_FIELD_ORDER.indexOf(name)
  return rank === -1 ? ENVELOPE_FIELD_ORDER.length : rank
}

function compareEnvelopeFields(left: PayloadEntry, right: PayloadEntry): number {
  return envelopeRank(left.name) - envelopeRank(right.name)
}

function entriesOf(record: Record<string, unknown>): readonly PayloadEntry[] {
  return Object.entries(record).map(([name, value]) => ({ name, value }))
}

function arrayEntries(values: readonly unknown[]): readonly PayloadEntry[] {
  return values.map((value, index) => ({ name: String(index), value }))
}

function propertiesSummary(properties: Record<string, unknown>): string {
  const keyCount = Object.keys(properties).length
  if (keyCount === 1) return '1 key, listed under Metadata'
  return `${keyCount} keys, listed under Metadata`
}

function envelopeEntry(entry: PayloadEntry): PayloadEntry {
  if (entry.name !== 'properties' || !isRecord(entry.value)) return entry
  return { name: entry.name, value: propertiesSummary(entry.value) }
}

export function envelopeFields(event: FoggleEventV2): readonly PayloadEntry[] {
  return entriesOf(event as unknown as Record<string, unknown>).map(envelopeEntry).toSorted(compareEnvelopeFields)
}

function identityRank(name: string): number {
  const rank = INTERACTION_IDENTITY_KEYS.indexOf(name)
  return rank === -1 ? INTERACTION_IDENTITY_KEYS.length : rank
}

function compareMetadataFields(left: PayloadEntry, right: PayloadEntry): number {
  return identityRank(left.name) - identityRank(right.name)
}

export function metadataFields(event: FoggleEventV2): readonly PayloadEntry[] {
  const properties: unknown = event.properties
  if (!isRecord(properties)) return []
  return entriesOf(properties).toSorted(compareMetadataFields)
}

export function countPayloadFields(event: FoggleEventV2): number {
  return envelopeFields(event).length + metadataFields(event).length
}

export function metadataPreview(event: FoggleEventV2): {
  readonly shown: readonly PayloadEntry[]
  readonly hiddenCount: number
} {
  const metadata = metadataFields(event).filter((entry) => !SUMMARY_PROPERTY_KEYS.has(entry.name))
  return {
    shown: metadata.slice(0, METADATA_PREVIEW_LIMIT),
    hiddenCount: Math.max(0, metadata.length - METADATA_PREVIEW_LIMIT),
  }
}

function leafText(value: unknown): string {
  if (value === undefined) return 'undefined'
  if (typeof value === 'string') return value === '' ? '""' : value
  return String(value)
}

export function describePayloadValue(value: unknown): PayloadValue {
  if (Array.isArray(value)) return { kind: 'branch', entries: arrayEntries(value), emptyLabel: 'empty list' }
  if (isRecord(value)) return { kind: 'branch', entries: entriesOf(value), emptyLabel: 'empty object' }
  return { kind: 'leaf', text: leafText(value) }
}

export function formatPreviewValue(value: unknown): string {
  const described = describePayloadValue(value)
  if (described.kind === 'leaf') return described.text
  return JSON.stringify(value)
}

export function rawEventJson(event: FoggleEventV2): string {
  return JSON.stringify(event, null, 2)
}

export function timestampHint(name: string, value: unknown): string | undefined {
  if (name !== 'ts' || typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return new Date(value).toISOString()
}

export function eventWidgetId(event: FoggleEventV2): string | undefined {
  const widget: unknown = event.properties?.widget
  return typeof widget === 'string' ? widget : undefined
}

export function eventSlotId(event: FoggleEventV2): string | undefined {
  const slot: unknown = event.properties?.slot
  return typeof slot === 'string' ? slot : undefined
}

export function matchesWidgetOrSlot(event: FoggleEventV2, widgetOrSlot: string): boolean {
  return eventWidgetId(event) === widgetOrSlot || eventSlotId(event) === widgetOrSlot
}
