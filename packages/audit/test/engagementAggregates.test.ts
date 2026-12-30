import { describe, expect, it } from 'vitest'
import type { FoggleEventV2 } from '@foggle/core'
import {
  analyze,
  analyzeFromAggregates,
  createAgentPlan,
  reduceEventsToAggregates,
  renderAgentBrief,
  suggestWidgets,
} from '../src/index.js'
import type {
  AggregateAuditInput,
  AuditReport,
  EsbuildMetafile,
  WidgetEngagementAggregate,
  WidgetMapping,
  WithheldEngagement,
} from '../src/index.js'

const NOW = 1_767_000_000_000
const MODULE_BYTES: Readonly<Record<string, number>> = {
  'widget.large': 9_000,
  'widget.medium': 5_000,
  'widget.unseen': 4_000,
  'widget.clicks': 3_000,
  'widget.left': 2_500,
  'widget.right': 2_000,
  'widget.tiny': 300,
}
const CO_BUNDLED = ['widget.left', 'widget.right']
const modulePath = (widgetId: string) => `src/${widgetId}.ts`
const outputFor = (widgetIds: readonly string[]) => ({
  bytes: widgetIds.reduce((total, widgetId) => total + MODULE_BYTES[widgetId], 0),
  inputs: Object.fromEntries(widgetIds.map((widgetId) => [modulePath(widgetId), { bytesInOutput: MODULE_BYTES[widgetId] }])),
})
const metafile: EsbuildMetafile = {
  inputs: Object.fromEntries(Object.entries(MODULE_BYTES).map(([widgetId, bytes]) => [modulePath(widgetId), { bytes, imports: [] }])),
  outputs: {
    ...Object.fromEntries(
      Object.keys(MODULE_BYTES)
        .filter((widgetId) => !CO_BUNDLED.includes(widgetId))
        .map((widgetId) => [`dist/${widgetId}.js`, outputFor([widgetId])]),
    ),
    'dist/pair.js': outputFor(CO_BUNDLED),
  },
}
const widgets: WidgetMapping[] = Object.keys(MODULE_BYTES).map((id) => ({ id, patterns: [modulePath(id)] }))
const options = { metafile, widgets, minBytes: 1_000, minImpressions: 8, minCtr: 0.1, now: NOW }
const suggestionOptions = { lazyBytes: 4_000, intentBytes: 8_000 }

function event(id: string, name: string, widget: string, position?: number, extra: Partial<FoggleEventV2> = {}): FoggleEventV2 {
  return { id, ts: NOW, v: 2, event: name, properties: position === undefined ? { widget } : { widget, position }, ...extra }
}

function seededFraction(seed: number, index: number): number {
  const mixed = Math.imul((seed * 7_919 + index + 1) ^ 0x9e3779b9, 0x85ebca6b)
  const remixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35)
  return ((remixed ^ (remixed >>> 16)) >>> 0) / 4_294_967_296
}

const SEEN_WIDGETS = ['widget.large', 'widget.medium', 'widget.left', 'widget.right', 'widget.tiny', 'widget.unmapped']
const POSITIONS = [undefined, -1, 0, 1, 2, 3]

function pick<T>(choices: readonly T[], fraction: number): T {
  return choices[Math.floor(fraction * choices.length)]
}

function generatedEvents(seed: number, withSampling: boolean): FoggleEventV2[] {
  return Array.from({ length: 240 }, (_, index) => {
    const draw = (slot: number) => seededFraction(seed, index * 8 + slot)
    const widget = draw(0) < 0.05 ? 'widget.clicks' : pick(SEEN_WIDGETS, draw(1))
    const name = widget === 'widget.clicks' ? '$interaction' : pick(['$impression', '$impression', '$impression', '$interaction', '$load'], draw(2))
    const extra: Partial<FoggleEventV2> = {
      ts: NOW + Math.floor(draw(4) * 3) * 86_400_000,
      ...(withSampling
        ? { buildId: pick(['build-a', 'build-a', 'build-b'], draw(5)), sampleRate: pick([1, 1, 0.5, 0.3, 0, -1], draw(6)) }
        : {}),
    }
    return event(`${seed}-${index}`, name, widget, pick(POSITIONS, draw(3)), extra)
  })
}

function expectEquivalent(fromEvents: AuditReport, fromAggregates: AuditReport) {
  expect(fromAggregates).toStrictEqual(fromEvents)
  const eventSuggestions = suggestWidgets(fromEvents, suggestionOptions)
  const aggregateSuggestions = suggestWidgets(fromAggregates, suggestionOptions)
  expect(aggregateSuggestions).toStrictEqual(eventSuggestions)
  expect(createAgentPlan(fromAggregates, aggregateSuggestions, suggestionOptions)).toStrictEqual(
    createAgentPlan(fromEvents, eventSuggestions, suggestionOptions),
  )
  expect(renderAgentBrief(fromAggregates, aggregateSuggestions, suggestionOptions)).toBe(
    renderAgentBrief(fromEvents, eventSuggestions, suggestionOptions),
  )
}

interface DailyRow {
  readonly date: string
  readonly metric: 'widget_impression' | 'widget_interaction'
  readonly dimension: string
  readonly counts: number
  readonly positionHistogram: Readonly<Record<string, number>>
}

const METRIC_BY_EVENT: Readonly<Record<string, DailyRow['metric']>> = {
  $impression: 'widget_impression',
  $interaction: 'widget_interaction',
}

function sumBy<T>(items: readonly T[], countOf: (item: T) => number): number {
  return items.reduce((total, item) => total + countOf(item), 0)
}

function toDailyRows(events: readonly FoggleEventV2[]): readonly DailyRow[] {
  const counted = events
    .filter((candidate) => candidate.event in METRIC_BY_EVENT)
    .map((candidate) => ({
      date: new Date(candidate.ts).toISOString().slice(0, 10),
      metric: METRIC_BY_EVENT[candidate.event],
      dimension: String(candidate.properties?.widget),
      bucket: String(candidate.properties?.position ?? 0),
    }))
  const keyOf = (item: { date: string; metric: string; dimension: string }) => `${item.date}|${item.metric}|${item.dimension}`
  return [...new Set(counted.map(keyOf))].map((key) => {
    const group = counted.filter((item) => keyOf(item) === key)
    const { date, metric, dimension } = group[0]
    const buckets = [...new Set(group.map((item) => item.bucket))]
    return {
      date,
      metric,
      dimension,
      counts: group.length,
      positionHistogram: Object.fromEntries(buckets.map((bucket) => [bucket, group.filter((item) => item.bucket === bucket).length])),
    }
  })
}

function fromDailyRows(rows: readonly DailyRow[]): WidgetEngagementAggregate[] {
  return [...new Set(rows.map((row) => row.dimension))].map((widgetId) => {
    const widgetRows = rows.filter((row) => row.dimension === widgetId)
    const total = (metric: DailyRow['metric'], bucket: string) =>
      sumBy(widgetRows.filter((row) => row.metric === metric), (row) => row.positionHistogram[bucket] ?? 0)
    const positionCounts = [...new Set(widgetRows.flatMap((row) => Object.keys(row.positionHistogram)))].map((bucket) => ({
      position: Number(bucket),
      impressionCount: total('widget_impression', bucket),
      interactionCount: total('widget_interaction', bucket),
    }))
    const hasImpressions = positionCounts.some((counts) => counts.impressionCount > 0)
    return { status: hasImpressions ? 'observed' : 'observed-interactions-only', widgetId, positionCounts }
  })
}

function reportFor(engagement: readonly WidgetEngagementAggregate[], extra: Partial<AggregateAuditInput> = {}): AuditReport {
  return analyzeFromAggregates({ ...options, engagement, positionCurveComplete: true, ...extra })
}

function widgetIn(report: AuditReport, widgetId: string) {
  const widget = report.widgets.find((candidate) => candidate.id === widgetId)
  if (!widget) throw new Error(`missing ${widgetId}`)
  return widget
}

const withheld = (widgetId: string, missing: WithheldEngagement = 'interactions'): WidgetEngagementAggregate => ({
  status: 'not-published',
  widgetId,
  missing,
})

const observed = (widgetId: string, impressionCount: number, interactionCount: number): WidgetEngagementAggregate => ({
  status: 'observed',
  widgetId,
  positionCounts: [{ position: 0, impressionCount, interactionCount }],
})

const ENGAGEMENT_FIELDS = ['impressions', 'effectiveImpressions', 'interactions', 'correctedCtr', 'rawCtr', 'exposure', 'bytesPerInteraction', 'deadBytes'] as const

describe('equivalence of event and aggregate audits', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('matches every output for seeded sampled events %i', (seed) => {
    const events = generatedEvents(seed, true)
    const scoped = { ...options, buildId: 'build-a' }
    expectEquivalent(analyze({ ...scoped, events }), analyzeFromAggregates({ ...scoped, ...reduceEventsToAggregates(events, scoped.buildId) }))
    expectEquivalent(analyze({ ...options, events }), analyzeFromAggregates({ ...options, ...reduceEventsToAggregates(events) }))
  })

  it('exercises every verdict and both observed states', () => {
    const events = generatedEvents(1, false)
    const statuses = reduceEventsToAggregates(events).engagement.map((aggregate) => aggregate.status)
    expect(new Set(statuses)).toEqual(new Set(['observed', 'observed-interactions-only']))
    const verdicts = analyze({ ...options, events, minCtr: 0.4 }).widgets.map((widget) => widget.verdict)
    expect(new Set(verdicts)).toEqual(new Set(['keep', 'defer', 'split', 'insufficient-data']))
  })

  it('matches when there are no events', () => {
    expectEquivalent(analyze(options), reportFor([]))
  })

  it.each([11, 12, 13])('matches daily impression and interaction rows with histograms %i', (seed) => {
    const events = generatedEvents(seed, false)
    const rows = toDailyRows(events)
    expect(new Set(rows.map((row) => row.date)).size).toBe(3)
    expectEquivalent(analyze({ ...options, events }), reportFor(fromDailyRows(rows)))
  })
})

describe('reduceEventsToAggregates', () => {
  it('maps a missing position to 0 and keeps -1', () => {
    const { engagement, positionCurveComplete } = reduceEventsToAggregates([
      event('1', '$impression', 'widget.large'),
      event('2', '$impression', 'widget.large', 0),
      event('3', '$interaction', 'widget.large', -1),
    ])
    expect(positionCurveComplete).toBe(true)
    expect(engagement).toEqual([
      {
        status: 'observed',
        widgetId: 'widget.large',
        positionCounts: [
          { position: 0, impressionCount: 2, interactionCount: 0 },
          { position: -1, impressionCount: 0, interactionCount: 1 },
        ],
      },
    ])
  })

  it('weights sampled events and drops unsampled, foreign-build, and non-engagement events', () => {
    const { engagement } = reduceEventsToAggregates(
      [
        event('1', '$interaction', 'widget.clicks', 2, { buildId: 'a', sampleRate: 0.25 }),
        event('2', '$impression', 'widget.large', 0, { buildId: 'a', sampleRate: 0 }),
        event('3', '$impression', 'widget.large', 0, { buildId: 'b' }),
        event('4', '$load', 'widget.large', 0, { buildId: 'a' }),
        { id: '5', ts: NOW, v: 2, event: '$impression', buildId: 'a' },
      ],
      'a',
    )
    expect(engagement).toEqual([
      { status: 'observed-interactions-only', widgetId: 'widget.clicks', positionCounts: [{ position: 2, impressionCount: 0, interactionCount: 4 }] },
    ])
  })
})

describe('analyzeFromAggregates engagement states', () => {
  it('judges observed widgets', () => {
    const report = reportFor([observed('widget.large', 20, 10), observed('widget.medium', 20, 0)])
    expect(widgetIn(report, 'widget.large')).toMatchObject({ verdict: 'keep', impressions: 20, interactions: 10, correctedCtr: 0.5 })
    expect(widgetIn(report, 'widget.medium').verdict).toBe('defer')
    expect(widgetIn(report, 'widget.large')).not.toHaveProperty('engagementPublication')
  })

  it('keeps interactions without impressions as measured zeros', () => {
    const widget = widgetIn(
      reportFor([{ status: 'observed-interactions-only', widgetId: 'widget.clicks', positionCounts: [{ position: 1, impressionCount: 0, interactionCount: 3 }] }]),
      'widget.clicks',
    )
    expect(widget).toMatchObject({ verdict: 'insufficient-data', impressions: 0, interactions: 3, bytesPerInteraction: 1_000 })
    expect(widget.reasons[0]).toContain('no impressions yet')
  })

  it.each<WithheldEngagement>(['impressions', 'interactions', 'impressions-and-interactions'])(
    'leaves counts undefined when %s are not published',
    (missing) => {
      const report = reportFor([withheld('widget.large', missing), observed('widget.medium', 20, 10)])
      const widget = widgetIn(report, 'widget.large')
      expect(widget.verdict).toBe('insufficient-data')
      expect(widget.allocatedBytes).toBe(9_000)
      expect(widget.engagementPublication).toEqual({ status: 'not-published', missing })
      ENGAGEMENT_FIELDS.forEach((field) => expect(widget[field]).toBeUndefined())
      expect(widget.reasons.join(' ')).toMatch(/^not-published: .*withheld/)
      expect(widget.reasons.join(' ')).not.toMatch(/no impressions yet|0 interactions/)

      const suggestions = suggestWidgets(report, suggestionOptions).filter((suggestion) => suggestion.widget === 'widget.large')
      expect(suggestions.map((suggestion) => suggestion.kind).toSorted()).toEqual(['collect-data', 'lazy-load'])
      suggestions.forEach((suggestion) => {
        expect(suggestion.detail).toContain('withheld')
        expect(suggestion.detail).not.toMatch(/\d+ impressions|impressions so far/)
      })
    },
  )

  it('runs build-only checks before withheld engagement', () => {
    const report = reportFor([withheld('widget.tiny'), withheld('widget.left')])
    expect(widgetIn(report, 'widget.tiny')).toMatchObject({ verdict: 'keep', engagementPublication: { status: 'not-published' } })
    expect(widgetIn(report, 'widget.left')).toMatchObject({ verdict: 'split', engagementPublication: { status: 'not-published' } })
    expect(widgetIn(report, 'widget.left').impressions).toBeUndefined()
  })

  it('withholds position-corrected verdicts when the position curve is incomplete', () => {
    const report = reportFor([observed('widget.large', 20, 1), observed('widget.left', 20, 1)], { positionCurveComplete: false })
    const widget = widgetIn(report, 'widget.large')
    expect(widget).toMatchObject({ verdict: 'insufficient-data', impressions: 20, interactions: 1, rawCtr: 0.05 })
    expect(widget.reasons[0]).toContain('position data incomplete')
    const correctedFields = ['correctedCtr', 'exposure', 'effectiveImpressions', 'deadBytes'] as const
    correctedFields.forEach((field) => expect(widget[field]).toBeUndefined())
    expect(widgetIn(report, 'widget.left').verdict).toBe('split')
    const collect = suggestWidgets(report).find((suggestion) => suggestion.widget === 'widget.large')
    expect(collect?.detail).toContain('Position data is incomplete')
  })
})
