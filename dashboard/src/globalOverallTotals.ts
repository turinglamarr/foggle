import type { RollupReadData, RollupRow } from './rollups.js'

export const MINIMUM_VISITORS_PER_ROW = 5
export const DEFAULT_STUDIO_ROUTE = '/studio/'

const PAGE_SPEED_ORDER: readonly string[] = ['LCP', 'INP', 'FCP', 'TTFB', 'TBT', 'CLS']

export interface EventCount {
  readonly name: string
  readonly eventCount: number
}

export interface RankedEventTotal extends EventCount {
  readonly shareOfTotal: number
  readonly shareOfLargest: number
}

export interface GlobalWidgetTotals {
  readonly widgets: readonly RankedEventTotal[]
  readonly visibleEventCount: number
}

export interface ReconciledEventTotals {
  readonly status: 'reconciled'
  readonly route: string
  readonly eventKinds: readonly RankedEventTotal[]
  readonly visibleEventCount: number
  readonly suppressedEventCount: number
  readonly routeEventCount: number
  readonly suppressedKindNames: 'unknown'
}

export interface UnreconciledEventTotals {
  readonly status: 'route-total-unavailable'
  readonly route: string
  readonly eventKinds: readonly RankedEventTotal[]
  readonly visibleEventCount: number
}

export type GlobalEventTotals = ReconciledEventTotals | UnreconciledEventTotals

export interface PageSpeedReading {
  readonly metricName: string
  readonly seventyFifthPercentile: number
}

export interface GlobalPageSpeed {
  readonly latestDate: string
  readonly readings: readonly PageSpeedReading[]
  readonly earlierPublishedDayCount: number
}

export interface GlobalOverallTotals {
  readonly startDate: string
  readonly endDate: string
  readonly isTruncated: boolean
  readonly latestUpdatedAtMilliseconds: number
  readonly widgets: GlobalWidgetTotals
  readonly events: GlobalEventTotals
  readonly pageSpeed: GlobalPageSpeed | null
}

export function shareOf(eventCount: number, total: number): number {
  if (total <= 0) return 0
  return eventCount / total
}

export function formatShare(share: number): string {
  return `${(share * 100).toFixed(1)}%`
}

export function sumEventCounts(counts: readonly { readonly eventCount: number }[]): number {
  return counts.reduce((total, count) => total + count.eventCount, 0)
}

function rowsForMetric(rows: readonly RollupRow[], metric: string): readonly RollupRow[] {
  return rows.filter((row) => row.metric === metric)
}

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function compareHighestFirst(left: EventCount, right: EventCount): number {
  return right.eventCount - left.eventCount || compareText(left.name, right.name)
}

function sumAcrossDays(rows: readonly RollupRow[], metric: string): readonly EventCount[] {
  const metricRows = rowsForMetric(rows, metric)
  const names = [...new Set(metricRows.map((row) => row.dimension))]
  return names
    .map((name) => ({
      name,
      eventCount: metricRows
        .filter((row) => row.dimension === name)
        .reduce((total, row) => total + row.counts, 0),
    }))
    .toSorted(compareHighestFirst)
}

function rankEventCounts(counts: readonly EventCount[], total: number): readonly RankedEventTotal[] {
  const largest = counts[0]?.eventCount ?? 0
  return counts.map((count) => ({
    ...count,
    shareOfTotal: shareOf(count.eventCount, total),
    shareOfLargest: shareOf(count.eventCount, largest),
  }))
}

export function aggregateWidgetTotals(rows: readonly RollupRow[]): GlobalWidgetTotals {
  const counts = sumAcrossDays(rows, 'widget')
  const visibleEventCount = sumEventCounts(counts)
  return { widgets: rankEventCounts(counts, visibleEventCount), visibleEventCount }
}

function routeLabel(routes: readonly EventCount[]): string {
  if (routes.length === 0) return DEFAULT_STUDIO_ROUTE
  return routes.map((route) => route.name).join(', ')
}

export function aggregateEventTotals(rows: readonly RollupRow[]): GlobalEventTotals {
  const routes = sumAcrossDays(rows, 'route')
  const kinds = sumAcrossDays(rows, 'kind')
  const route = routeLabel(routes)
  const routeEventCount = sumEventCounts(routes)
  const visibleEventCount = sumEventCounts(kinds)
  if (routeEventCount <= 0 || routeEventCount < visibleEventCount) {
    return {
      status: 'route-total-unavailable',
      route,
      eventKinds: rankEventCounts(kinds, visibleEventCount),
      visibleEventCount,
    }
  }
  return {
    status: 'reconciled',
    route,
    eventKinds: rankEventCounts(kinds, routeEventCount),
    visibleEventCount,
    suppressedEventCount: routeEventCount - visibleEventCount,
    routeEventCount,
    suppressedKindNames: 'unknown',
  }
}

function pageSpeedRank(metricName: string): number {
  const rank = PAGE_SPEED_ORDER.indexOf(metricName)
  return rank === -1 ? PAGE_SPEED_ORDER.length : rank
}

function comparePageSpeed(left: PageSpeedReading, right: PageSpeedReading): number {
  return pageSpeedRank(left.metricName) - pageSpeedRank(right.metricName) || compareText(left.metricName, right.metricName)
}

export function latestPageSpeed(rows: readonly RollupRow[]): GlobalPageSpeed | null {
  const published = rowsForMetric(rows, 'vital').flatMap((row) =>
    row.p75 === undefined ? [] : [{ date: row.date, metricName: row.dimension, seventyFifthPercentile: row.p75 }],
  )
  const datesNewestFirst = [...new Set(published.map((reading) => reading.date))].toSorted((left, right) =>
    compareText(right, left),
  )
  const latestDate = datesNewestFirst[0]
  if (latestDate === undefined) return null
  return {
    latestDate,
    readings: published
      .filter((reading) => reading.date === latestDate)
      .map(({ metricName, seventyFifthPercentile }) => ({ metricName, seventyFifthPercentile }))
      .toSorted(comparePageSpeed),
    earlierPublishedDayCount: datesNewestFirst.length - 1,
  }
}

export function totalEventCount(events: GlobalEventTotals): number {
  return events.status === 'reconciled' ? events.routeEventCount : events.visibleEventCount
}

export function hasEventActivity(events: GlobalEventTotals): boolean {
  return events.status === 'reconciled' || events.eventKinds.length > 0
}

export function hasPublicActivity(totals: GlobalOverallTotals): boolean {
  return totals.widgets.widgets.length > 0 || hasEventActivity(totals.events) || totals.pageSpeed !== null
}

export function aggregateOverallTotals(data: RollupReadData): GlobalOverallTotals {
  return {
    startDate: data.startDate,
    endDate: data.endDate,
    isTruncated: data.truncated === true,
    latestUpdatedAtMilliseconds: data.rollups.reduce((latest, row) => Math.max(latest, row.updatedAt), 0),
    widgets: aggregateWidgetTotals(data.rollups),
    events: aggregateEventTotals(data.rollups),
    pageSpeed: latestPageSpeed(data.rollups),
  }
}
