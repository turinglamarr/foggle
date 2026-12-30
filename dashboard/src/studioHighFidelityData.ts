import type { AuditReport, WidgetReport } from '@foggle/audit'
import {
  MINIMUM_VISITORS_PER_ROW,
  shareOf,
  type GlobalEventTotals,
  type GlobalOverallTotals,
  type PageSpeedReading,
  type RankedEventTotal,
} from './globalOverallTotals.js'

export type ChartTone = 'indigo' | 'sky' | 'teal' | 'violet' | 'amber' | 'slate'

export interface DonutSegment {
  readonly key: string
  readonly label: string
  readonly eventCount: number
  readonly share: number
  readonly tone: ChartTone
  readonly isSuppressed: boolean
}

export interface EventMix {
  readonly totalEventCount: number
  readonly segments: readonly DonutSegment[]
  readonly visibleShare: number | null
  readonly route: string
}

const KIND_TONES: Readonly<Record<string, ChartTone>> = {
  impression: 'indigo',
  navigation: 'sky',
  load: 'teal',
  interaction: 'violet',
  vital: 'amber',
  error: 'slate',
}

const WIDGET_TONES: readonly ChartTone[] = ['indigo', 'sky', 'teal', 'violet', 'amber', 'slate', 'slate']

export const EVENT_KIND_ORDER: readonly string[] = ['impression', 'navigation', 'load', 'interaction', 'vital', 'error']

export function toneForKind(kind: string): ChartTone {
  return Object.hasOwn(KIND_TONES, kind) ? (KIND_TONES[kind] as ChartTone) : 'slate'
}

export function toneForWidgetPosition(position: number): ChartTone {
  return WIDGET_TONES[position % WIDGET_TONES.length] as ChartTone
}

export function capitalizeLabel(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function kindSegment(kind: RankedEventTotal, totalEventCount: number): DonutSegment {
  return {
    key: kind.name,
    label: capitalizeLabel(kind.name),
    eventCount: kind.eventCount,
    share: shareOf(kind.eventCount, totalEventCount),
    tone: toneForKind(kind.name),
    isSuppressed: false,
  }
}

export function eventMixFrom(events: GlobalEventTotals): EventMix {
  if (events.status !== 'reconciled') {
    return {
      totalEventCount: events.visibleEventCount,
      segments: events.eventKinds.map((kind) => kindSegment(kind, events.visibleEventCount)),
      visibleShare: null,
      route: events.route,
    }
  }
  const suppressed: DonutSegment = {
    key: 'suppressed',
    label: `Suppressed (< ${MINIMUM_VISITORS_PER_ROW})`,
    eventCount: events.suppressedEventCount,
    share: shareOf(events.suppressedEventCount, events.routeEventCount),
    tone: 'slate',
    isSuppressed: true,
  }
  return {
    totalEventCount: events.routeEventCount,
    segments: [...events.eventKinds.map((kind) => kindSegment(kind, events.routeEventCount)), suppressed],
    visibleShare: shareOf(events.visibleEventCount, events.routeEventCount),
    route: events.route,
  }
}

export interface RouteClickThrough {
  readonly impressionCount: number
  readonly interactionCount: number
  readonly ratio: number
}

function kindCount(events: GlobalEventTotals, kind: string): number {
  return events.eventKinds.find((total) => total.name === kind)?.eventCount ?? 0
}

export function routeClickThroughFrom(events: GlobalEventTotals): RouteClickThrough | null {
  const impressionCount = kindCount(events, 'impression')
  if (impressionCount === 0) return null
  const interactionCount = kindCount(events, 'interaction')
  return { impressionCount, interactionCount, ratio: shareOf(interactionCount, impressionCount) }
}

export type WidgetClickThrough =
  | {
      readonly status: 'published'
      readonly widgetId: string
      readonly impressionCount: number
      readonly interactionCount: number
      readonly ratio: number
    }
  | { readonly status: 'held-back'; readonly widgetId: string }

function hasPublishedEngagement(widget: WidgetReport): widget is WidgetReport & { impressions: number; interactions: number } {
  return widget.impressions !== undefined && widget.interactions !== undefined
}

export function widgetClickThroughFor(widget: WidgetReport): WidgetClickThrough {
  if (!hasPublishedEngagement(widget)) return { status: 'held-back', widgetId: widget.id }
  return {
    status: 'published',
    widgetId: widget.id,
    impressionCount: widget.impressions,
    interactionCount: widget.interactions,
    ratio: shareOf(widget.interactions, widget.impressions),
  }
}

export interface PerWidgetClickThroughSummary {
  readonly widgets: readonly WidgetClickThrough[]
  readonly publishedCount: number
  readonly widgetCount: number
}

export function perWidgetClickThroughFrom(report: AuditReport): PerWidgetClickThroughSummary {
  const widgets = report.widgets.map(widgetClickThroughFor)
  return {
    widgets,
    publishedCount: widgets.filter((widget) => widget.status === 'published').length,
    widgetCount: widgets.length,
  }
}

export type SpeedRating = 'Good' | 'Needs work' | 'Poor'

interface SpeedThresholds {
  readonly goodAtOrBelow: number
  readonly needsWorkAtOrBelow: number
  readonly gaugeCeiling: number
}

const SPEED_THRESHOLDS: Readonly<Record<string, SpeedThresholds>> = {
  LCP: { goodAtOrBelow: 2500, needsWorkAtOrBelow: 4000, gaugeCeiling: 4000 },
  FCP: { goodAtOrBelow: 1800, needsWorkAtOrBelow: 3000, gaugeCeiling: 3000 },
  INP: { goodAtOrBelow: 200, needsWorkAtOrBelow: 500, gaugeCeiling: 500 },
  TTFB: { goodAtOrBelow: 800, needsWorkAtOrBelow: 1800, gaugeCeiling: 1800 },
  CLS: { goodAtOrBelow: 0.1, needsWorkAtOrBelow: 0.25, gaugeCeiling: 0.25 },
}

export interface SpeedGauge {
  readonly metricName: string
  readonly valueLabel: string
  readonly rating: SpeedRating | null
  readonly fillShare: number
}

function thresholdsFor(metricName: string): SpeedThresholds | undefined {
  return Object.hasOwn(SPEED_THRESHOLDS, metricName) ? SPEED_THRESHOLDS[metricName] : undefined
}

function ratingFor(value: number, thresholds: SpeedThresholds): SpeedRating {
  if (value <= thresholds.goodAtOrBelow) return 'Good'
  if (value <= thresholds.needsWorkAtOrBelow) return 'Needs work'
  return 'Poor'
}

export function formatSpeedValue(metricName: string, value: number): string {
  if (metricName === 'CLS') return value.toFixed(3)
  return `${Math.round(value)} ms`
}

export function speedGaugeFor(reading: PageSpeedReading): SpeedGauge {
  const thresholds = thresholdsFor(reading.metricName)
  const valueLabel = formatSpeedValue(reading.metricName, reading.seventyFifthPercentile)
  if (thresholds === undefined) {
    return { metricName: reading.metricName, valueLabel, rating: null, fillShare: 0 }
  }
  return {
    metricName: reading.metricName,
    valueLabel,
    rating: ratingFor(reading.seventyFifthPercentile, thresholds),
    fillShare: Math.min(1, shareOf(reading.seventyFifthPercentile, thresholds.gaugeCeiling)),
  }
}

export function formatBytesLabel(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} kB`
  return `${Math.round(bytes)} B`
}

export interface CoBundledGroup {
  readonly outputName: string
  readonly bytes: number
  readonly widgetIds: readonly string[]
}

function outputNameOf(path: string): string {
  return path.split('/').pop() ?? path
}

function coBundledGroupFor(widget: WidgetReport, report: AuditReport): CoBundledGroup | null {
  const sharedOutput = report.outputs.find(
    (output) =>
      widget.outputs.includes(output.path) &&
      output.widgets.length > 1 &&
      output.widgets.every((owner) => widget.coBundledWith.includes(owner) || owner === widget.id),
  )
  if (sharedOutput === undefined) return null
  return { outputName: outputNameOf(sharedOutput.path), bytes: sharedOutput.bytes, widgetIds: sharedOutput.widgets }
}

export function coBundledGroupsFrom(report: AuditReport): readonly CoBundledGroup[] {
  const groups = report.widgets
    .filter((widget) => !widget.split)
    .flatMap((widget) => {
      const group = coBundledGroupFor(widget, report)
      return group === null ? [] : [group]
    })
  return groups.filter((group, index) => groups.findIndex((other) => other.outputName === group.outputName) === index)
}

export interface WidgetActivityRow {
  readonly widget: WidgetReport
  readonly eventCount: number
  readonly shareOfActivity: number
  readonly shareOfLargestActivity: number
  readonly shareOfAllocated: number
  readonly clickThrough: WidgetClickThrough
  readonly tone: ChartTone
}

function activityCountFor(totals: GlobalOverallTotals, widgetId: string): number {
  return totals.widgets.widgets.find((widget) => widget.name === widgetId)?.eventCount ?? 0
}

export function widgetActivityRowsFrom(report: AuditReport, totals: GlobalOverallTotals): readonly WidgetActivityRow[] {
  const counts = report.widgets.map((widget) => activityCountFor(totals, widget.id))
  const largestActivity = Math.max(0, ...counts)
  const allocatedTotal = report.widgets.reduce((sum, widget) => sum + widget.allocatedBytes, 0)
  const rows = report.widgets.map((widget, index) => ({
    widget,
    eventCount: counts[index] as number,
    shareOfActivity: shareOf(counts[index] as number, totals.widgets.visibleEventCount),
    shareOfLargestActivity: shareOf(counts[index] as number, largestActivity),
    shareOfAllocated: shareOf(widget.allocatedBytes, allocatedTotal),
    clickThrough: widgetClickThroughFor(widget),
    tone: 'indigo' as ChartTone,
  }))
  const ordered = rows.toSorted(
    (left, right) => right.eventCount - left.eventCount || right.widget.allocatedBytes - left.widget.allocatedBytes,
  )
  return ordered.map((row, position) => ({ ...row, tone: toneForWidgetPosition(position) }))
}

const MONTH_DAY_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const DAY_FORMAT = new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: 'UTC' })
const MONTH_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' })

function parseDay(date: string): Date | null {
  const parsed = new Date(`${date}T00:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function formatWindowLabel(startDate: string, endDate: string): string {
  const start = parseDay(startDate)
  const end = parseDay(endDate)
  if (start === null || end === null) return `${startDate} to ${endDate}`
  if (MONTH_FORMAT.format(start) === MONTH_FORMAT.format(end)) {
    return `${MONTH_DAY_FORMAT.format(start)}–${DAY_FORMAT.format(end)}`
  }
  return `${MONTH_DAY_FORMAT.format(start)}–${MONTH_DAY_FORMAT.format(end)}`
}

export function formatDayLabel(date: string): string {
  const day = parseDay(date)
  return day === null ? date : MONTH_DAY_FORMAT.format(day)
}
