import { readOwn } from '../security/prototype.js'
import {
  readSelectedOpportunityContext,
  SELECTED_OPPORTUNITY_RECOMMENDED_ACTIONS,
  serializeTargetSurfaceHierarchy,
  type SelectedOpportunityContext,
  type SelectedOpportunityRecommendedAction,
} from '../sendToAgent/selectedCardContext.js'

export const MINIMUM_PRIVACY_FLOOR_ACTORS = 5

export const MAXIMUM_DISPLAYED_RECOMMENDATIONS = 3

export const PERFORMANCE_OPPORTUNITIES_TIME_WINDOWS = ['7d', '30d', '90d'] as const

export type PerformanceOpportunitiesTimeWindow = (typeof PERFORMANCE_OPPORTUNITIES_TIME_WINDOWS)[number]

export const PERFORMANCE_OPPORTUNITIES_PAYLOAD_STATES = ['active', 'empty', 'privacy_floor', 'error'] as const

export type PerformanceOpportunitiesPayloadState = (typeof PERFORMANCE_OPPORTUNITIES_PAYLOAD_STATES)[number]

const STRATEGY_LABEL_BY_RECOMMENDED_ACTION: Readonly<Record<SelectedOpportunityRecommendedAction, string>> = {
  code_split: 'Code-split',
  defer_load: 'Defer load',
  conditional_render: 'Conditional render',
  reorder_preload: 'Reorder preload',
}

export interface PerformanceOpportunityRecommendation {
  readonly title: string
  readonly strategyLabel: string
  readonly surfaceLabel: string
  readonly estimatedSavingsMilliseconds: number
  readonly loadDurationMilliseconds?: number
  readonly renderDurationMilliseconds?: number
  readonly interactionPercent?: number
  readonly impactSharePercent: number
  readonly selectedOpportunity: SelectedOpportunityContext
}

export interface PerformanceOpportunitiesErrorDetail {
  readonly eyebrow: string
  readonly title: string
  readonly description: string
  readonly metricLabel?: string
  readonly syncCaption?: string
}

export interface PerformanceOpportunitiesCardModel {
  readonly title: string
  readonly selectedTimeWindow: PerformanceOpportunitiesTimeWindow
  readonly projectIdentifier?: string
  readonly payloadState?: PerformanceOpportunitiesPayloadState
  readonly activeActorCount?: number
  readonly privacyFloorActive: boolean
  readonly messagingAvailable: boolean
  readonly syncCaption?: string
  readonly errorDetail?: PerformanceOpportunitiesErrorDetail
  readonly recommendations: readonly PerformanceOpportunityRecommendation[]
}

export type PerformanceOpportunitiesRenderState =
  | 'loading'
  | 'privacy-floor'
  | 'error'
  | 'empty'
  | 'no-messaging'
  | 'active'

const DROPPED_OPPORTUNITY: ParsedOpportunityEntry = { suppressedByPrivacyFloor: false }

interface ParsedOpportunityEntry {
  readonly recommendation?: PerformanceOpportunityRecommendation
  readonly suppressedByPrivacyFloor: boolean
}

const DEFAULT_CARD_TITLE = 'Slowest unused code'
const DEFAULT_TIME_WINDOW: PerformanceOpportunitiesTimeWindow = '7d'
const MAXIMUM_TEXT_LENGTH = 160
const MAXIMUM_LABEL_LENGTH = 64

const CONTROL_CHARS_PATTERN = /[\u0000-\u001F\u007F]/g
const MULTISPACE_PATTERN = /\s+/g
const FORBIDDEN_UI_JARGON_PATTERN = /\b(?:load_ms|render_ms|dwell_ms|tools\/call|ui:\/\/|teardown|copy prompt|not helpful|helpful)\b/i

function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Readonly<Record<string, unknown>>
}

function cleanPlainText(value: unknown, maximumLength: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.replace(CONTROL_CHARS_PATTERN, ' ').replace(MULTISPACE_PATTERN, ' ').trim()
  if (normalized.length === 0 || normalized.length > maximumLength) return undefined
  if (FORBIDDEN_UI_JARGON_PATTERN.test(normalized)) return undefined
  return normalized
}

function readFiniteNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined
  return value
}

function readNonNegativeInteger(value: unknown): number | undefined {
  const finite = readFiniteNonNegativeNumber(value)
  return finite !== undefined && Number.isInteger(finite) ? finite : undefined
}

function readInteractionRate(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  if (value < 0 || value > 1) return undefined
  return value
}

function readRecommendedAction(value: unknown): SelectedOpportunityRecommendedAction | undefined {
  if (typeof value !== 'string') return undefined
  return (SELECTED_OPPORTUNITY_RECOMMENDED_ACTIONS as readonly string[]).includes(value)
    ? (value as SelectedOpportunityRecommendedAction)
    : undefined
}

function readPayloadState(value: unknown): PerformanceOpportunitiesPayloadState | undefined {
  if (typeof value !== 'string') return undefined
  return (PERFORMANCE_OPPORTUNITIES_PAYLOAD_STATES as readonly string[]).includes(value)
    ? (value as PerformanceOpportunitiesPayloadState)
    : undefined
}

function readTimingPercentile(timing: unknown, percentileName: string): number | undefined {
  const record = asRecord(timing)
  return record === undefined ? undefined : readFiniteNonNegativeNumber(readOwn(record, percentileName))
}

function readTimeWindowFromDays(windowValue: unknown): PerformanceOpportunitiesTimeWindow | undefined {
  const windowRecord = asRecord(windowValue)
  if (windowRecord === undefined) return undefined
  const days = readFiniteNonNegativeNumber(readOwn(windowRecord, 'days'))
  return PERFORMANCE_OPPORTUNITIES_TIME_WINDOWS.find((timeWindow) => timeWindow === String(days) + 'd')
}

function readProjectIdentifier(record: Readonly<Record<string, unknown>>): string | undefined {
  const named = readOwn(record, 'projectIdentifier')
  if (typeof named === 'string' && named.length > 0) return named
  const legacy = readOwn(record, 'projectId')
  return typeof legacy === 'string' && legacy.length > 0 ? legacy : undefined
}

interface UnwrappedPayload {
  readonly payload: Readonly<Record<string, unknown>>
  readonly projectIdentifier?: string
}

function unwrapStructuredContent(rawModel: Readonly<Record<string, unknown>>): UnwrappedPayload {
  const structuredContent = asRecord(readOwn(rawModel, 'structuredContent'))
  const outer = structuredContent ?? rawModel
  const data = asRecord(readOwn(outer, 'data'))
  const payload = data !== undefined && Array.isArray(readOwn(data, 'opportunities')) ? data : rawModel
  const projectIdentifier = readProjectIdentifier(payload) ?? readProjectIdentifier(outer)
  return { payload, ...(projectIdentifier === undefined ? {} : { projectIdentifier }) }
}

function humanizeIdentifierLabel(label: string): string {
  return label.replace(/[_-]+/g, ' ')
}

function deriveSurfaceLabel(surfaceHierarchy: string): string {
  const segments = surfaceHierarchy.split('/').filter((segment) => segment.length > 0)
  return humanizeIdentifierLabel(segments[segments.length - 1] ?? surfaceHierarchy)
}

function readPrivacyFloor(payload: Readonly<Record<string, unknown>>): number {
  const declaredFloor = readNonNegativeInteger(readOwn(payload, 'privacyFloor'))
  return declaredFloor === undefined ? MINIMUM_PRIVACY_FLOOR_ACTORS : Math.max(MINIMUM_PRIVACY_FLOOR_ACTORS, declaredFloor)
}

function parseSingleOpportunity(entry: unknown, privacyFloor: number): ParsedOpportunityEntry {
  const record = asRecord(entry)
  if (record === undefined) return DROPPED_OPPORTUNITY
  const renderedActorCount = readNonNegativeInteger(readOwn(record, 'renderedActorCount'))
  if (renderedActorCount === undefined) return DROPPED_OPPORTUNITY
  if (renderedActorCount < privacyFloor) return { suppressedByPrivacyFloor: true }
  const widgetName = cleanPlainText(readOwn(record, 'widgetName'), MAXIMUM_LABEL_LENGTH)
  const surfaceHierarchy = serializeTargetSurfaceHierarchy(readOwn(record, 'surfaceHierarchy'))
  const recommendedAction = readRecommendedAction(readOwn(record, 'recommendedAction'))
  const rawInteractionRate = readOwn(record, 'interactionRate')
  const interactionRate = readInteractionRate(rawInteractionRate)
  const rawLoadTiming = readOwn(record, 'loadTiming')
  const estimatedSavingsMilliseconds = readFiniteNonNegativeNumber(readOwn(record, 'estimatedSavingsMilliseconds'))
  const loadDurationMilliseconds = readTimingPercentile(readOwn(record, 'loadTiming'), 'p75Milliseconds')
  if (widgetName === undefined || surfaceHierarchy === undefined || recommendedAction === undefined) {
    return DROPPED_OPPORTUNITY
  }
  if (estimatedSavingsMilliseconds === undefined) return DROPPED_OPPORTUNITY
  if (rawInteractionRate !== undefined && interactionRate === undefined) return DROPPED_OPPORTUNITY
  if (rawLoadTiming !== undefined && loadDurationMilliseconds === undefined) return DROPPED_OPPORTUNITY
  const renderDurationMilliseconds = readTimingPercentile(readOwn(record, 'renderTiming'), 'p75Milliseconds')
  const selectedOpportunity = readSelectedOpportunityContext({
    ...record,
    surfaceHierarchy,
    widgetName,
    recommendedAction,
    estimatedSavingsMilliseconds: Math.round(estimatedSavingsMilliseconds),
    ...(interactionRate === undefined ? {} : { interactionRate }),
    renderedActorCount,
  })
  if (selectedOpportunity === undefined) return DROPPED_OPPORTUNITY
  return {
    suppressedByPrivacyFloor: false,
    recommendation: {
      title: humanizeIdentifierLabel(widgetName),
      strategyLabel: STRATEGY_LABEL_BY_RECOMMENDED_ACTION[recommendedAction],
      surfaceLabel: deriveSurfaceLabel(surfaceHierarchy),
      estimatedSavingsMilliseconds: Math.round(estimatedSavingsMilliseconds),
      ...(loadDurationMilliseconds === undefined ? {} : { loadDurationMilliseconds: Math.round(loadDurationMilliseconds) }),
      ...(renderDurationMilliseconds === undefined ? {} : { renderDurationMilliseconds: Math.round(renderDurationMilliseconds) }),
      ...(interactionRate === undefined ? {} : { interactionPercent: Math.round(interactionRate * 100) }),
      impactSharePercent: 0,
      selectedOpportunity,
    },
  }
}

function insertBySavingsDescending(
  sorted: readonly PerformanceOpportunityRecommendation[],
  item: PerformanceOpportunityRecommendation,
): readonly PerformanceOpportunityRecommendation[] {
  const insertionIndex = sorted.findIndex(
    (existing) => item.estimatedSavingsMilliseconds > existing.estimatedSavingsMilliseconds,
  )
  if (insertionIndex === -1) return [...sorted, item]
  return [...sorted.slice(0, insertionIndex), item, ...sorted.slice(insertionIndex)]
}

function assignImpactShares(
  recommendations: readonly PerformanceOpportunityRecommendation[],
): readonly PerformanceOpportunityRecommendation[] {
  if (recommendations.length === 0) return []
  const highestSavings = Math.max(1, recommendations[0]?.estimatedSavingsMilliseconds ?? 1)
  return recommendations.map((item) => {
    const computedShare = Math.round((item.estimatedSavingsMilliseconds / highestSavings) * 84)
    return { ...item, impactSharePercent: Math.min(100, Math.max(18, computedShare)) }
  })
}

function parseErrorDetail(raw: unknown): PerformanceOpportunitiesErrorDetail | undefined {
  const record = asRecord(raw)
  if (record === undefined) return undefined
  const title = cleanPlainText(readOwn(record, 'title'), MAXIMUM_LABEL_LENGTH)
  const description = cleanPlainText(readOwn(record, 'description'), MAXIMUM_TEXT_LENGTH)
  if (title === undefined || description === undefined) return undefined
  const eyebrow = cleanPlainText(readOwn(record, 'eyebrow'), MAXIMUM_LABEL_LENGTH) ?? 'Render error'
  const metricLabel = cleanPlainText(readOwn(record, 'metricLabel'), MAXIMUM_LABEL_LENGTH)
  const syncCaption = cleanPlainText(readOwn(record, 'syncCaption'), MAXIMUM_TEXT_LENGTH)
  return {
    eyebrow,
    title,
    description,
    ...(metricLabel === undefined ? {} : { metricLabel }),
    ...(syncCaption === undefined ? {} : { syncCaption }),
  }
}

function readMessagingAvailable(record: Readonly<Record<string, unknown>>): boolean {
  const explicit = readOwn(record, 'messagingAvailable')
  if (typeof explicit === 'boolean') return explicit
  const hostFlag = readOwn(record, 'hostSupportsMessaging')
  if (typeof hostFlag === 'boolean') return hostFlag
  return true
}

export function parsePerformanceOpportunitiesModel(
  rawModel: Readonly<Record<string, unknown>>,
): PerformanceOpportunitiesCardModel {
  const { payload, projectIdentifier } = unwrapStructuredContent(rawModel)
  const title = cleanPlainText(readOwn(payload, 'title'), MAXIMUM_LABEL_LENGTH) ?? DEFAULT_CARD_TITLE
  const selectedTimeWindow =
    readTimeWindowFromDays(readOwn(payload, 'window')) ?? DEFAULT_TIME_WINDOW
  const payloadState = readPayloadState(readOwn(payload, 'state'))
  const activeActorCount = readNonNegativeInteger(readOwn(payload, 'activeActorCount'))
  const messagingAvailable = readMessagingAvailable(payload)
  const syncCaption = cleanPlainText(readOwn(payload, 'syncCaption'), MAXIMUM_TEXT_LENGTH)
  const errorDetail = parseErrorDetail(readOwn(payload, 'errorDetail'))
  const privacyFloor = readPrivacyFloor(payload)
  const rawList = readOwn(payload, 'opportunities')
  const entries = Array.isArray(rawList) ? rawList : []
  const parsedEntries = entries.map((entry) => parseSingleOpportunity(entry, privacyFloor))
  const validRecommendations = parsedEntries
    .map((entry) => entry.recommendation)
    .filter((item): item is PerformanceOpportunityRecommendation => item !== undefined)
  const suppressedCount = parsedEntries.filter((entry) => entry.suppressedByPrivacyFloor).length
  const allEntriesSuppressed = entries.length > 0 && validRecommendations.length === 0 && suppressedCount > 0
  const belowActorFloor = activeActorCount !== undefined && activeActorCount < privacyFloor
  const privacyFloorActive = payloadState === 'privacy_floor' || belowActorFloor || allEntriesSuppressed
  const sortedTopRecommendations = privacyFloorActive
    ? []
    : assignImpactShares(
        validRecommendations
          .reduce(insertBySavingsDescending, [])
          .slice(0, MAXIMUM_DISPLAYED_RECOMMENDATIONS),
      )

  return {
    title,
    selectedTimeWindow,
    ...(projectIdentifier === undefined ? {} : { projectIdentifier }),
    ...(payloadState === undefined ? {} : { payloadState }),
    ...(activeActorCount === undefined ? {} : { activeActorCount }),
    privacyFloorActive,
    messagingAvailable,
    ...(syncCaption === undefined ? {} : { syncCaption }),
    ...(errorDetail === undefined ? {} : { errorDetail }),
    recommendations: sortedTopRecommendations,
  }
}

export function resolvePerformanceOpportunitiesRenderState(input: {
  readonly rawState: string
  readonly model: PerformanceOpportunitiesCardModel
  readonly messagingUnavailableAttribute: boolean
}): PerformanceOpportunitiesRenderState {
  const payloadState = input.model.payloadState
  if (input.rawState === 'loading') return 'loading'
  if (input.rawState === 'error' || payloadState === 'error') return 'error'
  if (input.rawState === 'privacy-floor' || input.rawState === 'withheld' || input.model.privacyFloorActive) {
    return 'privacy-floor'
  }
  if (input.rawState === 'empty' || payloadState === 'empty' || input.model.recommendations.length === 0) return 'empty'
  if (input.messagingUnavailableAttribute || !input.model.messagingAvailable) return 'no-messaging'
  return 'active'
}

export function buildPerformanceOpportunitiesFocalPayload(
  model: PerformanceOpportunitiesCardModel,
): Readonly<Record<string, unknown>> {
  const topRecommendation = model.recommendations[0]
  const safeActorCount =
    model.activeActorCount !== undefined && model.activeActorCount >= MINIMUM_PRIVACY_FLOOR_ACTORS
      ? { actorCount: model.activeActorCount }
      : {}
  const aggregates = {
    ...(model.recommendations.length > 0 ? { recommendationCount: model.recommendations.length } : {}),
    ...(topRecommendation === undefined
      ? {}
      : { estimatedSavingsMilliseconds: topRecommendation.estimatedSavingsMilliseconds }),
    ...safeActorCount,
  }
  return {
    ...(model.projectIdentifier === undefined ? {} : { projectIdentifier: model.projectIdentifier }),
    selectedTimeWindow: model.selectedTimeWindow,
    ...(topRecommendation === undefined
      ? {}
      : {
          targetSurfaceHierarchy: topRecommendation.selectedOpportunity.surfaceHierarchy,
          selectedOpportunity: topRecommendation.selectedOpportunity,
        }),
    ...(Object.keys(aggregates).length === 0 ? {} : { aggregates }),
  }
}

export function formatSavingsLabel(milliseconds: number): string {
  return `\u2212${Math.round(milliseconds)} ms`
}

export function formatRecommendationSubtext(recommendation: PerformanceOpportunityRecommendation): string {
  const timingParts = [
    [recommendation.loadDurationMilliseconds, 'load'],
    [recommendation.renderDurationMilliseconds, 'render'],
  ] as const
  return [
    ...timingParts.flatMap(([milliseconds, label]) =>
      milliseconds === undefined ? [] : [`${milliseconds} ms ${label}`],
    ),
    ...(recommendation.interactionPercent === undefined ? [] : [`${recommendation.interactionPercent}% interacted`]),
    recommendation.surfaceLabel,
  ].join(' · ')
}

export function formatRecommendationCountMeta(
  selectedTimeWindow: PerformanceOpportunitiesTimeWindow,
  count: number,
): string {
  const noun = count === 1 ? 'recommendation' : 'recommendations'
  return `${selectedTimeWindow} · ${count} ${noun}`
}

export function formatActiveSyncCaption(model: PerformanceOpportunitiesCardModel): string {
  if (model.syncCaption !== undefined) return model.syncCaption
  const top = model.recommendations[0]
  if (top === undefined) return 'Synced to agent'
  return `Synced to agent · ${top.title} (~${top.estimatedSavingsMilliseconds} ms saved)`
}

