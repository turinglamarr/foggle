import { readOwn } from '../security/prototype.js'
import { matchesIdentifierPattern, serializeTargetSurfaceHierarchy } from '../sendToAgent/selectedCardContext.js'

export const MINIMUM_PRIVACY_FLOOR_ACTORS = 5

export const MAXIMUM_DISPLAYED_RECOMMENDATIONS = 3

export const PERFORMANCE_OPPORTUNITIES_TIME_WINDOWS = ['7d', '30d', '90d'] as const

export type PerformanceOpportunitiesTimeWindow = (typeof PERFORMANCE_OPPORTUNITIES_TIME_WINDOWS)[number]

export interface PerformanceOpportunityRecommendation {
  readonly identifier: string
  readonly title: string
  readonly strategyLabel: string
  readonly surfaceLabel: string
  readonly surfaceHierarchy: string
  readonly estimatedSavingsMilliseconds: number
  readonly loadDurationMilliseconds: number
  readonly renderDurationMilliseconds?: number
  readonly interactionPercent: number
  readonly impactSharePercent: number
  readonly actorCount?: number
  readonly targetEventName?: string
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
  readonly targetEventName?: string
  readonly targetSurfaceHierarchy?: string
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

const DEFAULT_CARD_TITLE = 'Slowest unused code'
const DEFAULT_TIME_WINDOW: PerformanceOpportunitiesTimeWindow = '7d'
const DEFAULT_TARGET_EVENT_NAME = 'performance_opportunity_viewed'
const DEFAULT_SURFACE_HIERARCHY = 'app/overview'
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
  if (normalized.length === 0) return undefined
  if (FORBIDDEN_UI_JARGON_PATTERN.test(normalized)) return undefined
  return normalized.slice(0, maximumLength)
}

function readFiniteNonNegativeNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined
  return value
}

function clampPercentage(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
}

function readTimeWindow(value: unknown): PerformanceOpportunitiesTimeWindow {
  if (typeof value !== 'string') return DEFAULT_TIME_WINDOW
  return (PERFORMANCE_OPPORTUNITIES_TIME_WINDOWS as readonly string[]).includes(value)
    ? (value as PerformanceOpportunitiesTimeWindow)
    : DEFAULT_TIME_WINDOW
}

function readActorCount(record: Readonly<Record<string, unknown>>): number | undefined {
  const candidates = [
    readOwn(record, 'activeActorCount'),
    readOwn(record, 'actorCount'),
    readOwn(record, 'affectedActorCount'),
    readOwn(record, 'userCount'),
  ]
  const found = candidates.find((candidate) => readFiniteNonNegativeNumber(candidate) !== undefined)
  return found === undefined ? undefined : Math.floor(found as number)
}

function readRecommendationActorCount(record: Readonly<Record<string, unknown>>): number | undefined {
  const candidates = [
    readOwn(record, 'actorCount'),
    readOwn(record, 'affectedActorCount'),
    readOwn(record, 'userCount'),
  ]
  const found = candidates.find((candidate) => readFiniteNonNegativeNumber(candidate) !== undefined)
  return found === undefined ? undefined : Math.floor(found as number)
}

function deriveSurfaceLabel(record: Readonly<Record<string, unknown>>, surfaceHierarchy: string): string {
  const explicit = cleanPlainText(readOwn(record, 'surfaceLabel'), MAXIMUM_LABEL_LENGTH)
  if (explicit !== undefined) return explicit
  const segments = surfaceHierarchy.split('/').filter((segment) => segment.length > 0)
  const lastSegment = segments[segments.length - 1] ?? 'app'
  return lastSegment.replace(/_/g, ' ')
}

function parseSingleRecommendation(
  entry: unknown,
  index: number,
): { readonly recommendation?: PerformanceOpportunityRecommendation; readonly suppressedByPrivacyFloor: boolean } {
  const record = asRecord(entry)
  if (record === undefined) return { suppressedByPrivacyFloor: false }
  const actorCount = readRecommendationActorCount(record)
  if (actorCount !== undefined && actorCount < MINIMUM_PRIVACY_FLOOR_ACTORS) {
    return { suppressedByPrivacyFloor: true }
  }
  const title = cleanPlainText(readOwn(record, 'title'), MAXIMUM_LABEL_LENGTH)
  if (title === undefined) return { suppressedByPrivacyFloor: false }
  const estimatedSavingsMilliseconds = readFiniteNonNegativeNumber(readOwn(record, 'estimatedSavingsMilliseconds'))
  const loadDurationMilliseconds = readFiniteNonNegativeNumber(readOwn(record, 'loadDurationMilliseconds'))
  if (estimatedSavingsMilliseconds === undefined || loadDurationMilliseconds === undefined) {
    return { suppressedByPrivacyFloor: false }
  }
  const renderDurationMilliseconds = readFiniteNonNegativeNumber(readOwn(record, 'renderDurationMilliseconds'))
  const interactionPercent = clampPercentage(readFiniteNonNegativeNumber(readOwn(record, 'interactionPercent')) ?? 0)
  const rawHierarchy = serializeTargetSurfaceHierarchy(readOwn(record, 'surfaceHierarchy'))
  const surfaceHierarchy = rawHierarchy ?? DEFAULT_SURFACE_HIERARCHY
  const surfaceLabel = deriveSurfaceLabel(record, surfaceHierarchy)
  const strategyLabel = cleanPlainText(readOwn(record, 'strategyLabel'), MAXIMUM_LABEL_LENGTH) ?? 'Code-split'
  const rawIdentifier = readOwn(record, 'identifier')
  const identifier = matchesIdentifierPattern(rawIdentifier) ? rawIdentifier : `recommendation_${index + 1}`
  const rawEventName = readOwn(record, 'targetEventName')
  const targetEventName = matchesIdentifierPattern(rawEventName) ? rawEventName : undefined
  const impactSharePercent = readFiniteNonNegativeNumber(readOwn(record, 'impactSharePercent'))
  return {
    suppressedByPrivacyFloor: false,
    recommendation: {
      identifier,
      title,
      strategyLabel,
      surfaceLabel,
      surfaceHierarchy,
      estimatedSavingsMilliseconds: Math.round(estimatedSavingsMilliseconds),
      loadDurationMilliseconds: Math.round(loadDurationMilliseconds),
      ...(renderDurationMilliseconds === undefined ? {} : { renderDurationMilliseconds: Math.round(renderDurationMilliseconds) }),
      interactionPercent,
      impactSharePercent: impactSharePercent === undefined ? 0 : clampPercentage(impactSharePercent),
      ...(actorCount === undefined ? {} : { actorCount }),
      ...(targetEventName === undefined ? {} : { targetEventName }),
    },
  }
}

function assignImpactShares(
  recommendations: readonly PerformanceOpportunityRecommendation[],
): readonly PerformanceOpportunityRecommendation[] {
  if (recommendations.length === 0) return []
  const highestSavings = Math.max(1, recommendations[0]?.estimatedSavingsMilliseconds ?? 1)
  return recommendations.map((item) => {
    if (item.impactSharePercent > 0) return item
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

function readProjectIdentifier(record: Readonly<Record<string, unknown>>): string | undefined {
  const named = readOwn(record, 'projectIdentifier')
  if (typeof named === 'string' && named.length > 0) return named
  const legacy = readOwn(record, 'projectId')
  return typeof legacy === 'string' && legacy.length > 0 ? legacy : undefined
}

export function parsePerformanceOpportunitiesModel(
  rawModel: Readonly<Record<string, unknown>>,
): PerformanceOpportunitiesCardModel {
  const title = cleanPlainText(readOwn(rawModel, 'title'), MAXIMUM_LABEL_LENGTH) ?? DEFAULT_CARD_TITLE
  const selectedTimeWindow = readTimeWindow(readOwn(rawModel, 'selectedTimeWindow'))
  const projectIdentifier = readProjectIdentifier(rawModel)
  const rawEventName = readOwn(rawModel, 'targetEventName')
  const targetEventName = matchesIdentifierPattern(rawEventName) ? rawEventName : undefined
  const targetSurfaceHierarchy = serializeTargetSurfaceHierarchy(readOwn(rawModel, 'targetSurfaceHierarchy'))
  const activeActorCount = readActorCount(rawModel)
  const messagingAvailable = readMessagingAvailable(rawModel)
  const syncCaption = cleanPlainText(readOwn(rawModel, 'syncCaption'), MAXIMUM_TEXT_LENGTH)
  const errorDetail = parseErrorDetail(readOwn(rawModel, 'errorDetail'))
  const explicitPrivacyFloor = readOwn(rawModel, 'privacyFloorActive') === true
  const rawList = readOwn(rawModel, 'recommendations')
  const entries = Array.isArray(rawList) ? rawList : []
  const parsedEntries = entries.map((entry, index) => parseSingleRecommendation(entry, index))
  const validRecommendations = parsedEntries
    .map((entry) => entry.recommendation)
    .filter((item): item is PerformanceOpportunityRecommendation => item !== undefined)
  const suppressedCount = parsedEntries.filter((entry) => entry.suppressedByPrivacyFloor).length
  const allEntriesSuppressed = entries.length > 0 && validRecommendations.length === 0 && suppressedCount > 0
  const belowActorFloor = activeActorCount !== undefined && activeActorCount < MINIMUM_PRIVACY_FLOOR_ACTORS
  const privacyFloorActive = explicitPrivacyFloor || belowActorFloor || allEntriesSuppressed
  const sortedTopRecommendations = privacyFloorActive
    ? []
    : assignImpactShares(
        [...validRecommendations]
          .sort((left, right) => right.estimatedSavingsMilliseconds - left.estimatedSavingsMilliseconds)
          .slice(0, MAXIMUM_DISPLAYED_RECOMMENDATIONS),
      )

  return {
    title,
    selectedTimeWindow,
    ...(projectIdentifier === undefined ? {} : { projectIdentifier }),
    ...(targetEventName === undefined ? {} : { targetEventName }),
    ...(targetSurfaceHierarchy === undefined ? {} : { targetSurfaceHierarchy }),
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
  if (input.rawState === 'loading') return 'loading'
  if (input.rawState === 'error') return 'error'
  if (input.rawState === 'privacy-floor' || input.rawState === 'withheld' || input.model.privacyFloorActive) {
    return 'privacy-floor'
  }
  if (input.rawState === 'empty' || input.model.recommendations.length === 0) return 'empty'
  if (input.messagingUnavailableAttribute || !input.model.messagingAvailable) return 'no-messaging'
  return 'active'
}

export function buildPerformanceOpportunitiesFocalPayload(
  model: PerformanceOpportunitiesCardModel,
): Readonly<Record<string, unknown>> {
  const topRecommendation = model.recommendations[0]
  const targetEventName = topRecommendation?.targetEventName ?? model.targetEventName ?? DEFAULT_TARGET_EVENT_NAME
  const targetSurfaceHierarchy =
    topRecommendation?.surfaceHierarchy ?? model.targetSurfaceHierarchy ?? DEFAULT_SURFACE_HIERARCHY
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
    targetEventName,
    targetSurfaceHierarchy,
    ...(Object.keys(aggregates).length === 0 ? {} : { aggregates }),
  }
}

export function formatSavingsLabel(milliseconds: number): string {
  return `\u2212${Math.round(milliseconds)} ms`
}

export function formatRecommendationSubtext(recommendation: PerformanceOpportunityRecommendation): string {
  const renderPart =
    recommendation.renderDurationMilliseconds === undefined
      ? []
      : [`${recommendation.renderDurationMilliseconds} ms render`]
  return [
    `${recommendation.loadDurationMilliseconds} ms load`,
    ...renderPart,
    `${recommendation.interactionPercent}% interacted`,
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
