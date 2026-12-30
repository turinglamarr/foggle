import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { AuditReport, Suggestion } from '@foggle/audit'
import type { WebEventView } from '@foggle/web'
import { observationText, observationsFromOverallTotals, type GlobalObservation } from '../dashboard/src/globalObservations.ts'
import {
  aggregateEventTotals,
  aggregateOverallTotals,
  aggregateWidgetTotals,
  formatShare,
  hasPublicActivity,
  latestPageSpeed,
  shareOf,
  sumEventCounts,
  type RankedEventTotal,
} from '../dashboard/src/globalOverallTotals.ts'
import { studioAuditSettings } from '../dashboard/src/studioAuditSettings.ts'
import { parseRollupReadData, type RollupReadData, type RollupRow } from '../dashboard/src/rollups.ts'
import {
  INITIAL_STUDIO_NAVIGATION,
  globalLoadStateFor,
  globalLoadStateFromResult,
  liveGlobalLoadState,
  navigationBadgesFor,
  selectStudioDataset,
  studioNavigationReducer,
  type GlobalStudioDataset,
  type PersonalizedStudioDataset,
  type StudioDataset,
  type StudioTab,
} from '../dashboard/src/studioDataset.ts'

const snapshot = parseRollupReadData(
  JSON.parse(readFileSync(new URL('../fixtures/studio-public-rollups.json', import.meta.url), 'utf8')),
) as RollupReadData

const snapshotTotals = aggregateOverallTotals(snapshot)
const auditSettings = studioAuditSettings({ inputs: {}, outputs: {} }, [{ id: 'help.link', patterns: ['src/help.ts'] }])

function row(date: string, metric: string, dimension: string, counts: number, extra: Partial<RollupRow> = {}): RollupRow {
  return { date, metric, dimension, counts, uniqueUsers: 11, minUsers: 11, updatedAt: 1_000, ...extra }
}

function dataWith(rollups: readonly RollupRow[]): RollupReadData {
  return { projectId: 'proj_test', startDate: '2026-12-23', endDate: '2026-12-29', rollups }
}

function tableOf(totals: readonly RankedEventTotal[]) {
  return totals.map((total) => [total.name, total.eventCount, formatShare(total.shareOfTotal)])
}

function copyOf(observation: GlobalObservation | undefined) {
  if (observation === undefined) return undefined
  return { title: observationText(observation.title), detail: observationText(observation.detail) }
}

describe('overall widget totals', () => {
  it('sums each widget across days and ranks highest first, breaking ties by name', () => {
    expect(snapshotTotals.widgets.visibleEventCount).toBe(285)
    expect(tableOf(snapshotTotals.widgets.widgets)).toEqual([
      ['help.link', 92, '32.3%'],
      ['wallet.balance', 51, '17.9%'],
      ['insights.chart', 44, '15.4%'],
      ['promo.carousel', 30, '10.5%'],
      ['rewards.banner', 26, '9.1%'],
      ['quick.tip', 21, '7.4%'],
      ['tip.survey', 21, '7.4%'],
    ])
  })

  it('scales bars to the largest widget', () => {
    const [leader, second] = snapshotTotals.widgets.widgets
    expect(leader?.shareOfLargest).toBe(1)
    expect(second?.shareOfLargest).toBeCloseTo(51 / 92)
  })

  it('returns no widgets and a zero total when nothing is published', () => {
    expect(aggregateWidgetTotals([])).toEqual({ widgets: [], visibleEventCount: 0 })
    expect(shareOf(0, 0)).toBe(0)
  })

  it('never carries or sums daily visitor counts', () => {
    const withOtherVisitors = snapshot.rollups.map((snapshotRow) => ({ ...snapshotRow, uniqueUsers: 900, minUsers: 700 }))
    expect(aggregateOverallTotals({ ...snapshot, rollups: withOtherVisitors })).toEqual(snapshotTotals)
    expect(JSON.stringify(snapshotTotals)).not.toMatch(/user|visitor/i)
  })

  it('does not mutate its input', () => {
    const frozenRows = Object.freeze(snapshot.rollups.map((snapshotRow) => Object.freeze({ ...snapshotRow })))
    expect(aggregateOverallTotals({ ...snapshot, rollups: frozenRows })).toEqual(snapshotTotals)
  })
})

describe('overall event totals and reconciliation', () => {
  it('reconciles visible kinds plus suppressed events to the route total', () => {
    const events = snapshotTotals.events
    expect(tableOf(events.eventKinds)).toEqual([
      ['impression', 153, '31.0%'],
      ['navigation', 86, '17.4%'],
      ['interaction', 77, '15.6%'],
      ['load', 74, '15.0%'],
      ['vital', 37, '7.5%'],
    ])
    expect(events).toMatchObject({
      status: 'reconciled',
      route: '/studio/',
      visibleEventCount: 427,
      suppressedEventCount: 67,
      routeEventCount: 494,
      suppressedKindNames: 'unknown',
    })
    expect(sumEventCounts(events.eventKinds) + 67).toBe(494)
    expect(formatShare(shareOf(427, 494))).toBe('86.4%')
    expect(formatShare(shareOf(67, 494))).toBe('13.6%')
    expect(formatShare(shareOf(494, 494))).toBe('100.0%')
  })

  it('keeps a zero suppressed count when every event is visible', () => {
    const events = aggregateEventTotals([row('2026-12-28', 'route', '/studio/', 40), row('2026-12-28', 'kind', 'load', 40)])
    expect(events).toMatchObject({ status: 'reconciled', suppressedEventCount: 0, routeEventCount: 40 })
  })

  it('treats the whole route total as suppressed when no kind is visible', () => {
    const events = aggregateEventTotals([row('2026-12-28', 'route', '/studio/', 12)])
    expect(events).toMatchObject({ status: 'reconciled', eventKinds: [], visibleEventCount: 0, suppressedEventCount: 12 })
  })

  it.each([
    ['missing', []],
    ['zero', [row('2026-12-28', 'route', '/studio/', 0)]],
    ['smaller than the visible kinds', [row('2026-12-28', 'route', '/studio/', 10)]],
  ])('does not invent a reconciliation when the route total is %s', (_label, routeRows) => {
    const events = aggregateEventTotals([...routeRows, row('2026-12-28', 'kind', 'load', 30), row('2026-12-28', 'kind', 'vital', 10)])
    expect(events).toMatchObject({ status: 'route-total-unavailable', route: '/studio/', visibleEventCount: 40 })
    expect(events).not.toHaveProperty('suppressedEventCount')
    expect(tableOf(events.eventKinds)).toEqual([
      ['load', 30, '75.0%'],
      ['vital', 10, '25.0%'],
    ])
  })

  it('adds every published route, because event kinds span all routes', () => {
    const events = aggregateEventTotals([
      row('2026-12-28', 'route', '/studio/', 80),
      row('2026-12-28', 'route', '/studio', 20),
      row('2026-12-28', 'kind', 'load', 90),
    ])
    expect(events).toMatchObject({ route: '/studio/, /studio', routeEventCount: 100, suppressedEventCount: 10 })
  })

  it('reports no public activity for an empty window', () => {
    expect(hasPublicActivity(aggregateOverallTotals(dataWith([])))).toBe(false)
    expect(hasPublicActivity(snapshotTotals)).toBe(true)
  })
})

describe('overall observations', () => {
  const observations = observationsFromOverallTotals(snapshotTotals)

  it('cites the exact overall totals in four cards', () => {
    expect(observations.map((observation) => observation.label)).toEqual([
      'Widget activity',
      'Event volume',
      'Privacy coverage',
      'Page speed',
    ])
    expect(observations.map(copyOf)).toEqual([
      {
        title: 'help.link is the most active widget overall',
        detail: '92 events, 32.3% of the 285 visible widget events. Next are wallet.balance 51, insights.chart 44, promo.carousel 30.',
      },
      {
        title: '/studio/ recorded 494 events in the window',
        detail:
          'Visible event kinds are impression 153, navigation 86, interaction 77, load 74, vital 37, which add up to 427. The largest kind is impression, 31.0% of route events.',
      },
      {
        title: '67 of 494 events (13.6%) are privacy-suppressed',
        detail:
          'They are counted in the route total but sit in event-kind rows held back under the 5-visitor threshold. The Events tab shows the reconciliation.',
      },
      {
        title: 'Page speed readings are published for 2026-12-28',
        detail:
          'Approximate 75th percentile: LCP 158 ms, FCP 158 ms, TTFB 55 ms, CLS 0.001. No other day in the window has published page speed readings.',
      },
    ])
  })

  it('ranks widgets by their overall total instead of their best single day', () => {
    const totals = aggregateOverallTotals(
      dataWith([
        row('2026-12-28', 'widget', 'steady', 6),
        row('2026-12-29', 'widget', 'steady', 6),
        row('2026-12-29', 'widget', 'spike', 8),
      ]),
    )
    expect(copyOf(observationsFromOverallTotals(totals)[0])).toEqual({
      title: 'steady is the most active widget overall',
      detail: '12 events, 60.0% of the 20 visible widget events. Next is spike 8.',
    })
  })

  it('no longer treats the sum of all kinds as impressions or emits verdicts', () => {
    const totals = aggregateOverallTotals(
      dataWith([
        row('2026-12-28', 'route', '/studio/', 8),
        row('2026-12-28', 'kind', 'navigation', 6),
        row('2026-12-28', 'kind', 'impression', 2),
        row('2026-12-28', 'widget', 'quiet', 2),
      ]),
    )
    const copy = observationsFromOverallTotals(totals)
      .map((observation) => Object.values(copyOf(observation) ?? {}).join(' '))
      .join(' ')
    expect(copy).toContain('navigation 6, impression 2, which add up to 8')
    expect(copy).toContain('0 of 8 events (0.0%) are privacy-suppressed')
    expect(copy).not.toMatch(/kind-level|Keep measuring|quiet widget|critical path|users/i)
  })

  it('uses only the latest day of page speed and never averages percentiles', () => {
    const rows = [
      row('2026-12-27', 'vital', 'LCP', 9, { p75: 900 }),
      row('2026-12-29', 'vital', 'CLS', 9, { p75: 0.02 }),
      row('2026-12-29', 'vital', 'LCP', 9, { p75: 300 }),
      row('2026-12-30', 'vital', 'FCP', 9),
    ]
    expect(latestPageSpeed(rows)).toEqual({
      latestDate: '2026-12-29',
      readings: [
        { metricName: 'LCP', seventyFifthPercentile: 300 },
        { metricName: 'CLS', seventyFifthPercentile: 0.02 },
      ],
      earlierPublishedDayCount: 1,
    })
    expect(copyOf(observationsFromOverallTotals(aggregateOverallTotals(dataWith(rows)))[0])?.detail).toContain(
      '1 earlier day also has readings',
    )
  })

  it('omits privacy coverage without a route total and returns nothing for an empty window', () => {
    const totals = aggregateOverallTotals(dataWith([row('2026-12-28', 'kind', 'load', 20)]))
    expect(observationsFromOverallTotals(totals).map((observation) => observation.topic)).toEqual(['event-volume'])
    expect(observationsFromOverallTotals(aggregateOverallTotals(dataWith([])))).toEqual([])
  })
})

describe('studio dataset and navigation', () => {
  const personalized: PersonalizedStudioDataset = {
    scope: 'personalized',
    buildId: 'build-1',
    localEvents: [{}, {}, {}] as unknown as readonly WebEventView[],
    auditReport: { widgets: [{}, {}] } as unknown as AuditReport,
    auditSuggestions: [{}] as unknown as readonly Suggestion[],
  }
  const global: GlobalStudioDataset = { scope: 'global', buildId: 'build-1', load: liveGlobalLoadState(snapshot, auditSettings) }
  const config = { ingestUrl: '', writeKey: '', apiUrl: 'https://api.example.test', cognitoDomain: '', clientId: '', projectId: '' }

  it('selects the dataset for the active scope and keeps local data out of Global', () => {
    const selected: StudioDataset = selectStudioDataset('global', personalized, global)
    expect(selected.scope).toBe('global')
    expect(Object.keys(selected).toSorted()).toEqual(['buildId', 'load', 'scope'])
    expect(selectStudioDataset('personalized', personalized, global)).toBe(personalized)
  })

  it('shows count badges for the active scope', () => {
    expect(navigationBadgesFor(personalized)).toEqual({ suggestions: 1, widgets: 2, events: 3 })
    expect(navigationBadgesFor(global)).toEqual({ suggestions: 4, widgets: 1, events: 494 })
    expect(navigationBadgesFor({ ...global, load: { status: 'loading' } })).toEqual({})
  })

  it.each<StudioTab>(['demo', 'overview', 'suggestions', 'widgets', 'events'])('stays on %s across scope changes', (tab) => {
    const onTab = studioNavigationReducer(INITIAL_STUDIO_NAVIGATION, { type: 'select-tab', tab })
    const inGlobal = studioNavigationReducer(onTab, { type: 'select-scope', scope: 'global' })
    expect(inGlobal).toEqual({ tab, scope: 'global' })
    expect(studioNavigationReducer(inGlobal, { type: 'select-scope', scope: 'personalized' })).toEqual({ tab, scope: 'personalized' })
  })

  it('maps fetch results and missing config to load states', () => {
    expect(globalLoadStateFor({ ...config, apiUrl: '' }, { status: 'loading' })).toEqual({ status: 'offline' })
    expect(globalLoadStateFor(config, { status: 'loading' })).toEqual({ status: 'loading' })
    expect(globalLoadStateFromResult({ ok: false, status: 503, error: 'down' }, auditSettings)).toEqual({ status: 'error', message: 'down' })
    expect(globalLoadStateFromResult({ ok: true, data: snapshot }, auditSettings)).toMatchObject({ status: 'live', totals: snapshotTotals })
  })
})
