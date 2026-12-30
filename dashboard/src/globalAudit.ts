import { analyzeFromAggregates, suggestWidgets } from '@foggle/audit'
import type {
  AuditReport,
  EngagementAggregates,
  PositionKindCounts,
  Suggestion,
  WidgetEngagementAggregate,
  WidgetReport,
  WithheldEngagement,
} from '@foggle/audit'
import type { RollupRow } from './rollups.js'
import type { StudioAuditSettings } from './studioAuditSettings.js'

const IMPRESSION_METRIC = 'widget_impression'
const INTERACTION_METRIC = 'widget_interaction'
const ACTIVITY_METRIC = 'widget'

export interface PartialWidgetCoverage {
  readonly widgetId: string
  readonly publishedDates: readonly string[]
  readonly heldBackDates: readonly string[]
}

export type GlobalAudit =
  | {
      readonly status: 'not-collected'
      readonly auditReport: AuditReport
    }
  | {
      readonly status: 'collected'
      readonly auditReport: AuditReport
      readonly auditSuggestions: Suggestion[]
      readonly publishedWidgetCount: number
      readonly withheldWidgets: readonly WidgetReport[]
      readonly partialCoverage: readonly PartialWidgetCoverage[]
      readonly positionCurveComplete: boolean
    }

interface WidgetDay {
  readonly date: string
  readonly impressions: RollupRow | undefined
  readonly interactions: RollupRow | undefined
}

interface PublishedWidgetDay {
  readonly date: string
  readonly impressions: RollupRow
  readonly interactions: RollupRow
}

function isEngagementRow(row: RollupRow): boolean {
  return row.metric === IMPRESSION_METRIC || row.metric === INTERACTION_METRIC
}

function sortedDates(rows: readonly RollupRow[]): readonly string[] {
  return [...new Set(rows.map((row) => row.date))].toSorted()
}

function coveredRows(rows: readonly RollupRow[]): readonly RollupRow[] {
  const firstImpressionDate = sortedDates(rows.filter((row) => row.metric === IMPRESSION_METRIC))[0]
  if (firstImpressionDate === undefined) return []
  return rows.filter((row) => row.date >= firstImpressionDate)
}

function widgetDays(rows: readonly RollupRow[], widgetId: string): readonly WidgetDay[] {
  const widgetRows = rows.filter((row) => row.dimension === widgetId && (isEngagementRow(row) || row.metric === ACTIVITY_METRIC))
  const rowOn = (date: string, metric: string) => widgetRows.find((row) => row.date === date && row.metric === metric)
  return sortedDates(widgetRows).map((date) => ({
    date,
    impressions: rowOn(date, IMPRESSION_METRIC),
    interactions: rowOn(date, INTERACTION_METRIC),
  }))
}

function publishedDays(days: readonly WidgetDay[]): readonly PublishedWidgetDay[] {
  return days.flatMap(({ date, impressions, interactions }) =>
    impressions && interactions ? [{ date, impressions, interactions }] : [],
  )
}

function withheldEngagement(days: readonly WidgetDay[]): WithheldEngagement {
  const hasImpressions = days.some((day) => day.impressions !== undefined)
  const hasInteractions = days.some((day) => day.interactions !== undefined)
  if (hasImpressions && !hasInteractions) return 'interactions'
  if (hasInteractions && !hasImpressions) return 'impressions'
  return 'impressions-and-interactions'
}

function hasCompleteHistogram(row: RollupRow): boolean {
  if (row.positionHistogram === undefined) return false
  return Object.values(row.positionHistogram).reduce((total, count) => total + count, 0) === row.counts
}

function histogramOf(row: RollupRow): Readonly<Record<string, number>> {
  return hasCompleteHistogram(row) && row.positionHistogram ? row.positionHistogram : { '0': row.counts }
}

function countAt(rows: readonly RollupRow[], position: string): number {
  return rows.reduce((total, row) => total + (histogramOf(row)[position] ?? 0), 0)
}

function positionCountsAcross(days: readonly PublishedWidgetDay[]): readonly PositionKindCounts[] {
  const impressions = days.map((day) => day.impressions)
  const interactions = days.map((day) => day.interactions)
  const positions = [...new Set([...impressions, ...interactions].flatMap((row) => Object.keys(histogramOf(row))))]
  return positions.map((position) => ({
    position: Number(position),
    impressionCount: countAt(impressions, position),
    interactionCount: countAt(interactions, position),
  }))
}

function aggregateForWidget(widgetId: string, days: readonly WidgetDay[]): WidgetEngagementAggregate {
  const published = publishedDays(days)
  if (published.length === 0) return { status: 'not-published', widgetId, missing: withheldEngagement(days) }
  return { status: 'observed', widgetId, positionCounts: positionCountsAcross(published) }
}

function engagementWidgetIds(rows: readonly RollupRow[], configuredIds: readonly string[]): readonly string[] {
  return [...new Set([...configuredIds, ...rows.filter(isEngagementRow).map((row) => row.dimension)])]
}

export function engagementFromPublicRows(rows: readonly RollupRow[], configuredIds: readonly string[]): EngagementAggregates {
  const covered = coveredRows(rows)
  const coverage = engagementWidgetIds(covered, configuredIds).map((widgetId) => ({ widgetId, days: widgetDays(covered, widgetId) }))
  return {
    engagement: coverage.map(({ widgetId, days }) => aggregateForWidget(widgetId, days)),
    positionCurveComplete: coverage
      .flatMap(({ days }) => publishedDays(days))
      .every((day) => hasCompleteHistogram(day.impressions) && hasCompleteHistogram(day.interactions)),
  }
}

function partialCoverageFor(rows: readonly RollupRow[], widgetId: string): readonly PartialWidgetCoverage[] {
  const days = widgetDays(rows, widgetId)
  const publishedDates = publishedDays(days).map((day) => day.date)
  const heldBackDates = days.map((day) => day.date).filter((date) => !publishedDates.includes(date))
  if (publishedDates.length === 0 || heldBackDates.length === 0) return []
  return [{ widgetId, publishedDates, heldBackDates }]
}

export function isWithheld(widget: WidgetReport): boolean {
  return widget.engagementPublication?.status === 'not-published'
}

export function awaitsPublishedUsage(widget: WidgetReport): boolean {
  return isWithheld(widget) && widget.verdict === 'insufficient-data'
}

export function buildGlobalAudit(rows: readonly RollupRow[], settings: StudioAuditSettings, now: number): GlobalAudit {
  const { suggestionOptions, ...auditSettings } = settings
  const configuredIds = settings.widgets.map((widget) => widget.id)
  const covered = coveredRows(rows)
  const aggregates = engagementFromPublicRows(covered, configuredIds)
  const auditReport = analyzeFromAggregates({ ...auditSettings, ...aggregates, now })
  if (covered.length === 0) return { status: 'not-collected', auditReport }
  const withheldWidgets = auditReport.widgets.filter(isWithheld)
  const excludedIds = new Set(auditReport.widgets.filter(awaitsPublishedUsage).map((widget) => widget.id))
  return {
    status: 'collected',
    auditReport,
    auditSuggestions: suggestWidgets(auditReport, suggestionOptions).filter((suggestion) => !excludedIds.has(suggestion.widget)),
    publishedWidgetCount: auditReport.widgets.length - withheldWidgets.length,
    withheldWidgets,
    partialCoverage: auditReport.widgets.flatMap((widget) => partialCoverageFor(covered, widget.id)),
    positionCurveComplete: aggregates.positionCurveComplete,
  }
}
