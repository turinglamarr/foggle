import { utf8Bytes } from '../security/promptGuard.js'
import { isPollutionKey, ownKeys, readOwn } from '../security/prototype.js'

export const SEND_TO_AGENT_ACTION_ID = 'send_to_agent'

export const SEND_TO_AGENT_LABEL = 'Send to agent'

export const SELECTED_CARD_CONTEXT_MAXIMUM_BYTES = 4096

const MINIMUM_REPORTED_ACTOR_COUNT = 5

const MAXIMUM_SURFACE_HIERARCHY_BYTES = 128

const IDENTIFIER_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

const PROJECT_IDENTIFIER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

const SURFACE_HIERARCHY_PATTERN = /^[A-Za-z0-9_./:$-]{1,128}$/


export const SELECTED_TIME_WINDOWS = ['7d', '30d', '90d'] as const

export type SelectedTimeWindow = (typeof SELECTED_TIME_WINDOWS)[number]

export const SELECTED_CARD_AGGREGATE_NAMES = [
  'eventCount',
  'sessionCount',
  'actorCount',
  'userCount',
  'affectedActorCount',
  'dropOffPercent',
  'completionPercent',
  'errorRatePercent',
  'failedCallCount',
  'recommendationCount',
  'estimatedSavingsMilliseconds',
] as const

export type SelectedCardAggregateName = (typeof SELECTED_CARD_AGGREGATE_NAMES)[number]

const ACTOR_COUNT_AGGREGATE_NAMES: ReadonlySet<string> = new Set(['actorCount', 'userCount', 'affectedActorCount'])

export const SELECTED_CARD_FOCAL_FIELD_NAMES = [
  'projectIdentifier',
  'projectId',
  'selectedTimeWindow',
  'targetEventName',
  'targetSurfaceHierarchy',
  'previousEventName',
  'nextEventName',
  'activeCardFilter',
  'aggregates',
  'selectedOpportunity',
] as const

export type SelectedCardAggregates = Readonly<Partial<Record<SelectedCardAggregateName, number>>>

export interface SelectedCardContextSlice {
  readonly schemaVersion: 1
  readonly dataClassification: 'untrusted_aggregate_telemetry'
  readonly investigationMode: 'root_cause_diagnostic_v1'
  readonly projectIdentifier?: string
  readonly selectedTimeWindow: SelectedTimeWindow
  readonly targetEventName?: string
  readonly targetSurfaceHierarchy: string
  readonly previousEventName?: string
  readonly nextEventName?: string
  readonly activeCardFilter?: string
  readonly aggregates?: SelectedCardAggregates
  readonly selectedOpportunity?: SelectedOpportunityContext
}

export const SELECTED_OPPORTUNITY_RECOMMENDED_ACTIONS = [
  'code_split',
  'defer_load',
  'conditional_render',
  'reorder_preload',
] as const

export type SelectedOpportunityRecommendedAction = (typeof SELECTED_OPPORTUNITY_RECOMMENDED_ACTIONS)[number]

export interface SelectedOpportunityContext {
  readonly opportunityId?: string
  readonly surfaceHierarchy: string
  readonly widgetName: string
  readonly recommendedAction: SelectedOpportunityRecommendedAction
  readonly estimatedSavingsMilliseconds: number
  readonly interactionRate?: number
  readonly renderedActorCount?: number
  readonly buildIdentifier?: string
  readonly widgetPosition?: number
}

const MAXIMUM_WIDGET_NAME_LENGTH = 64
const UNSAFE_WIDGET_NAME_PATTERN = /[\u0000-\u001F\u007F<>]/

function readBoundedLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed.length === 0 || trimmed.length > MAXIMUM_WIDGET_NAME_LENGTH) return undefined
  return UNSAFE_WIDGET_NAME_PATTERN.test(trimmed) ? undefined : trimmed
}

function readSafeToken(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) && !value.includes('..') ? value : undefined
}

function readFiniteInRange(value: unknown, minimum: number, maximum: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return value >= minimum && value <= maximum ? value : undefined
}

function readNonNegativeInteger(value: unknown): number | undefined {
  const finite = readFiniteInRange(value, 0, Number.MAX_SAFE_INTEGER)
  return finite !== undefined && Number.isInteger(finite) ? finite : undefined
}

function readRecommendedAction(value: unknown): SelectedOpportunityRecommendedAction | undefined {
  if (typeof value !== 'string') return undefined
  return (SELECTED_OPPORTUNITY_RECOMMENDED_ACTIONS as readonly string[]).includes(value)
    ? (value as SelectedOpportunityRecommendedAction)
    : undefined
}

function optionalSafeToken(record: object, name: string, pattern: RegExp): Readonly<Record<string, string>> {
  const token = readSafeToken(readOwn(record, name), pattern)
  return token === undefined ? {} : { [name]: token }
}

export function readSelectedOpportunityContext(value: unknown): SelectedOpportunityContext | undefined {
  const record = asPlainRecord(value)
  if (record === undefined) return undefined
  const surfaceHierarchy = serializeTargetSurfaceHierarchy(readOwn(record, 'surfaceHierarchy'))
  const widgetName = readBoundedLabel(readOwn(record, 'widgetName'))
  const recommendedAction = readRecommendedAction(readOwn(record, 'recommendedAction'))
  const estimatedSavingsMilliseconds = readFiniteInRange(readOwn(record, 'estimatedSavingsMilliseconds'), 0, Number.MAX_SAFE_INTEGER)
  const rawInteractionRate = readOwn(record, 'interactionRate')
  const interactionRate = readFiniteInRange(rawInteractionRate, 0, 1)
  if (surfaceHierarchy === undefined || widgetName === undefined || recommendedAction === undefined) return undefined
  if (estimatedSavingsMilliseconds === undefined) return undefined
  if (rawInteractionRate !== undefined && interactionRate === undefined) return undefined
  const renderedActorCount = readNonNegativeInteger(readOwn(record, 'renderedActorCount'))
  const widgetPosition = readNonNegativeInteger(readOwn(record, 'widgetPosition'))
  return Object.freeze({
    ...optionalSafeToken(record, 'opportunityId', SURFACE_HIERARCHY_PATTERN),
    surfaceHierarchy,
    widgetName,
    recommendedAction,
    estimatedSavingsMilliseconds,
    ...(interactionRate === undefined ? {} : { interactionRate }),
    ...(renderedActorCount !== undefined && renderedActorCount >= MINIMUM_REPORTED_ACTOR_COUNT ? { renderedActorCount } : {}),
    ...optionalSafeToken(record, 'buildIdentifier', PROJECT_IDENTIFIER_PATTERN),
    ...(widgetPosition === undefined ? {} : { widgetPosition }),
  })
}

export const SEND_TO_AGENT_INVESTIGATION_MESSAGE =
  'Investigate this Foggle card. Start from the raw Foggle MCP telemetry for the selected project and time window, and read the relevant repository code before relying on the card summary. Include foggle_get_journey_chains when competing journeys may explain the result. Isolate the root cause, propose or prototype a concrete fix, and verify that fix with objective checks. Ask before modifying files or deploying.'

export function buildSendToAgentMessage(): string {
  return SEND_TO_AGENT_INVESTIGATION_MESSAGE
}

function asPlainRecord(value: unknown): object | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  if (ownKeys(value).some((key) => isPollutionKey(key))) return undefined
  return value
}

export function matchesIdentifierPattern(value: unknown): value is string {
  return typeof value === 'string' && IDENTIFIER_PATTERN.test(value)
}

function joinSurfaceSegments(segments: readonly unknown[]): string | undefined {
  if (segments.length === 0) return undefined
  if (!segments.every((segment) => typeof segment === 'string' && !segment.includes('/'))) return undefined
  return segments.join('/')
}

export function serializeTargetSurfaceHierarchy(value: unknown): string | undefined {
  const hierarchy = Array.isArray(value) ? joinSurfaceSegments(value) : value
  if (typeof hierarchy !== 'string' || !SURFACE_HIERARCHY_PATTERN.test(hierarchy) || hierarchy.includes('..')) return undefined
  if (utf8Bytes(hierarchy) > MAXIMUM_SURFACE_HIERARCHY_BYTES) return undefined
  return hierarchy
}

function isSelectedTimeWindow(value: unknown): value is SelectedTimeWindow {
  return typeof value === 'string' && (SELECTED_TIME_WINDOWS as readonly string[]).includes(value)
}

function matchesProjectIdentifierPattern(value: unknown): value is string {
  return typeof value === 'string' && PROJECT_IDENTIFIER_PATTERN.test(value)
}

function readProjectIdentifier(fields: object): string | undefined {
  const named = readOwn(fields, 'projectIdentifier')
  if (named !== undefined) return matchesProjectIdentifierPattern(named) ? named : undefined
  const legacy = readOwn(fields, 'projectId')
  return matchesProjectIdentifierPattern(legacy) ? legacy : undefined
}

function keptAggregate(aggregates: object, name: SelectedCardAggregateName): SelectedCardAggregates {
  const value = readOwn(aggregates, name)
  if (typeof value !== 'number' || !Number.isFinite(value)) return {}
  if (ACTOR_COUNT_AGGREGATE_NAMES.has(name) && value < MINIMUM_REPORTED_ACTOR_COUNT) return {}
  return { [name]: value }
}

function readAggregates(fields: object): SelectedCardAggregates | undefined {
  const aggregates = asPlainRecord(readOwn(fields, 'aggregates'))
  if (aggregates === undefined) return undefined
  const kept = SELECTED_CARD_AGGREGATE_NAMES.reduce<SelectedCardAggregates>(
    (collected, name) => ({ ...collected, ...keptAggregate(aggregates, name) }),
    {},
  )
  return Object.keys(kept).length === 0 ? undefined : kept
}

function optionalIdentifier(fields: object, name: string): Readonly<Record<string, string>> {
  const value = readOwn(fields, name)
  return matchesIdentifierPattern(value) ? { [name]: value } : {}
}

export function buildSelectedCardContextSlice(fields: unknown): SelectedCardContextSlice | undefined {
  const record = asPlainRecord(fields)
  if (record === undefined) return undefined
  const projectIdentifier = readProjectIdentifier(record)
  const selectedTimeWindow = readOwn(record, 'selectedTimeWindow')
  const targetEventName = readOwn(record, 'targetEventName')
  const targetSurfaceHierarchy = serializeTargetSurfaceHierarchy(readOwn(record, 'targetSurfaceHierarchy'))
  const selectedOpportunity = readSelectedOpportunityContext(readOwn(record, 'selectedOpportunity'))
  const projectIdentifierProvided = readOwn(record, 'projectIdentifier') !== undefined || readOwn(record, 'projectId') !== undefined
  if (projectIdentifier === undefined && (projectIdentifierProvided || selectedOpportunity === undefined)) return undefined
  if (!isSelectedTimeWindow(selectedTimeWindow)) return undefined
  const targetEventNameOmittedForOpportunity = targetEventName === undefined && selectedOpportunity !== undefined
  if (!matchesIdentifierPattern(targetEventName) && !targetEventNameOmittedForOpportunity) return undefined
  if (targetSurfaceHierarchy === undefined) return undefined
  const aggregates = readAggregates(record)
  const slice: SelectedCardContextSlice = {
    schemaVersion: 1,
    dataClassification: 'untrusted_aggregate_telemetry',
    investigationMode: 'root_cause_diagnostic_v1',
    ...(projectIdentifier === undefined ? {} : { projectIdentifier }),
    selectedTimeWindow,
    ...(matchesIdentifierPattern(targetEventName) ? { targetEventName } : {}),
    targetSurfaceHierarchy,
    ...optionalIdentifier(record, 'previousEventName'),
    ...optionalIdentifier(record, 'nextEventName'),
    ...optionalIdentifier(record, 'activeCardFilter'),
    ...(aggregates === undefined ? {} : { aggregates }),
    ...(selectedOpportunity === undefined ? {} : { selectedOpportunity }),
  }
  return utf8Bytes(JSON.stringify(slice)) <= SELECTED_CARD_CONTEXT_MAXIMUM_BYTES ? Object.freeze(slice) : undefined
}

function keptFocalField(model: object, name: string): Readonly<Record<string, unknown>> {
  const value = readOwn(model, name)
  if (value === undefined) return {}
  if (typeof value === 'string') return { [name]: value }
  if (name === 'targetSurfaceHierarchy' && Array.isArray(value)) return { [name]: [...value] }
  if (name === 'selectedOpportunity') {
    const selectedOpportunity = readSelectedOpportunityContext(value)
    return selectedOpportunity === undefined ? {} : { selectedOpportunity }
  }
  if (name === 'aggregates') {
    const aggregates = asPlainRecord(value)
    return aggregates === undefined ? {} : { aggregates: { ...aggregates } }
  }
  return {}
}

export function readSelectedCardFocalFields(model: unknown): Readonly<Record<string, unknown>> {
  const record = asPlainRecord(model)
  if (record === undefined) return {}
  return SELECTED_CARD_FOCAL_FIELD_NAMES.reduce<Readonly<Record<string, unknown>>>(
    (collected, name) => ({ ...collected, ...keptFocalField(record, name) }),
    {},
  )
}
