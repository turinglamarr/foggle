import { readFileSync } from 'node:fs'
import { createElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { analyze, suggestWidgets } from '@foggle/audit'
import type { EsbuildMetafile } from '@foggle/audit'
import type { FoggleEventV2 } from '@foggle/core'
import {
  CoverageNoticeBanner,
  GlobalEventKindCount,
  GlobalEventsBreakdown,
  GlobalSuggestionsHint,
  WithheldEngagementCells,
  WithheldVerdict,
} from '../dashboard/src/GlobalParityPanels.tsx'
import { GlobalStudioView } from '../dashboard/src/GlobalStudioViews.tsx'
import { buildGlobalAudit, engagementFromPublicRows } from '../dashboard/src/globalAudit.ts'
import { suggestionsCoverageNotice, widgetsCoverageNotice, type CollectedGlobalAudit } from '../dashboard/src/globalCoverageCopy.ts'
import { observationText } from '../dashboard/src/globalObservations.ts'
import { aggregateOverallTotals } from '../dashboard/src/globalOverallTotals.ts'
import { parseRollupReadData, type RollupReadData, type RollupRow } from '../dashboard/src/rollups.ts'
import { studioAuditSettings } from '../dashboard/src/studioAuditSettings.ts'
import { liveGlobalLoadState, navigationBadgesFor } from '../dashboard/src/studioDataset.ts'

const BANNED_GLOBAL_COPY = /dailyrollups|firehose|ingest|project|rollup|updatedat|fixture|p75|a2ui|cloudglobalview/i
const DAY_ONE = '2026-12-28'
const DAY_TWO = '2026-12-29'

const metafile: EsbuildMetafile = {
  inputs: { 'a.ts': { bytes: 5_000, imports: [] }, 'b.ts': { bytes: 3_000, imports: [] }, 'c.ts': { bytes: 2_500, imports: [] }, 'd.ts': { bytes: 2_000, imports: [] } },
  outputs: {
    'a.js': { bytes: 5_000, inputs: { 'a.ts': { bytesInOutput: 5_000 } } },
    'b.js': { bytes: 3_000, inputs: { 'b.ts': { bytesInOutput: 3_000 } } },
    'pair.js': { bytes: 4_500, inputs: { 'c.ts': { bytesInOutput: 2_500 }, 'd.ts': { bytesInOutput: 2_000 } } },
  },
}
const IDS = ['a', 'b', 'c', 'd']
const settings = studioAuditSettings(metafile, IDS.map((id) => ({ id, patterns: [`${id}.ts`] })))

const fixture = parseRollupReadData(
  JSON.parse(readFileSync(new URL('../fixtures/studio-public-engagement.json', import.meta.url), 'utf8')),
) as RollupReadData

function row(metric: string, dimension: string, counts: number, date = DAY_ONE, positionHistogram?: Record<string, number>): RollupRow {
  return { date, metric, dimension, counts, uniqueUsers: 6, minUsers: 6, updatedAt: 1_000, ...(positionHistogram ? { positionHistogram } : {}) }
}
const impressions = (id: string, counts: number, date = DAY_ONE) => row('widget_impression', id, counts, date, { '0': counts })
const interactions = (id: string, counts: number, date = DAY_ONE) => row('widget_interaction', id, counts, date, { '0': counts })
const pair = (id: string, seen: number, used: number, date = DAY_ONE) => [impressions(id, seen, date), interactions(id, used, date)]
const dataWith = (rollups: readonly RollupRow[]): RollupReadData => ({ projectId: 'demo', startDate: '2026-12-23', endDate: DAY_TWO, rollups })

function collected(rows: readonly RollupRow[]): CollectedGlobalAudit {
  const audit = buildGlobalAudit(rows, settings, 1_000)
  if (audit.status !== 'collected') throw new Error('expected collected usage')
  return audit
}
function widgetOf(audit: CollectedGlobalAudit, id: string) {
  const widget = audit.auditReport.widgets.find((candidate) => candidate.id === id)
  if (!widget) throw new Error(`missing ${id}`)
  return widget
}
const markupOf = (element: ReactElement) => renderToStaticMarkup(element)
const textOf = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim()
const events = (name: string, widget: string, position: number, count: number): FoggleEventV2[] =>
  Array.from({ length: count }, (_, index) => ({ id: `${name}${widget}${position}${index}`, ts: 0, v: 2, event: name, properties: { widget, position } }))

describe('position histogram parsing', () => {
  const parse = (positionHistogram: unknown) =>
    parseRollupReadData(dataWith([{ ...row('widget_impression', 'a', 5), positionHistogram } as RollupRow]))?.rollups[0]

  it('keeps valid buckets, including -1', () => {
    expect(parse({ '-1': 2, '0': 3 })?.positionHistogram).toEqual({ '-1': 2, '0': 3 })
  })

  it('keeps every canonical position from -1 to 20 and zero counts', () => {
    const histogram = Object.fromEntries(Array.from({ length: 22 }, (_, index) => [String(index - 1), index]))
    expect(parse(histogram)?.positionHistogram).toEqual(histogram)
  })

  it.each([[{ top: 5 }], [{ '0': '5' }], [[5]]])('drops a malformed histogram %j', (histogram) => {
    expect(parse(histogram)).not.toHaveProperty('positionHistogram')
  })

  it.each(['999999', '-2', '21', '01', '-0', '1.5', ' 1'])('drops a histogram with the invalid position key "%s"', (position) => {
    expect(parse({ '0': 3, [position]: 2 })).not.toHaveProperty('positionHistogram')
  })

  it.each([1.5, -1, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN])('drops a histogram with the invalid count %s', (count) => {
    expect(parse({ '0': 3, '1': count })).not.toHaveProperty('positionHistogram')
  })

  it.each([
    ['__proto__', '{"__proto__":5,"constructor":2,"0":3}'],
    ['__proto__', '{"__proto__":2,"0":3}'],
    ['constructor', '{"constructor":2,"0":3}'],
  ])('drops a histogram with the own key %s in %s', (key, json) => {
    const histogram: object = JSON.parse(json)
    expect(Object.hasOwn(histogram, key)).toBe(true)
    expect(parse(histogram)).not.toHaveProperty('positionHistogram')
  })
})

describe('Global engagement from public rows', () => {
  it('matches the Personalized audit when every row is published', () => {
    const local = [...events('$impression', 'a', -1, 10), ...events('$interaction', 'a', -1, 5), ...events('$impression', 'b', 2, 12), ...events('$interaction', 'b', 2, 3), ...events('$impression', 'c', 0, 8), ...events('$interaction', 'c', 0, 2), ...events('$impression', 'd', 0, 8), ...events('$interaction', 'd', 0, 4)]
    const rows = [
      row('widget_impression', 'a', 10, DAY_ONE, { '-1': 10 }),
      row('widget_interaction', 'a', 5, DAY_ONE, { '-1': 5 }),
      row('widget_impression', 'b', 6, DAY_ONE, { '2': 6 }),
      row('widget_interaction', 'b', 1, DAY_ONE, { '2': 1 }),
      row('widget_impression', 'b', 6, DAY_TWO, { '2': 6 }),
      row('widget_interaction', 'b', 2, DAY_TWO, { '2': 2 }),
      ...pair('c', 8, 2),
      ...pair('d', 8, 4),
    ]
    const { suggestionOptions, ...auditSettings } = settings
    const expected = analyze({ ...auditSettings, events: local, now: 1_000 })
    const audit = collected(rows)
    expect(audit.auditReport).toStrictEqual(expected)
    expect(audit.auditSuggestions).toStrictEqual(suggestWidgets(expected, suggestionOptions))
    expect(audit.auditReport).toMatchObject({ minBytes: 750, minImpressions: 3, minCtr: 0.02 })
    expect(audit.auditReport.buildId).toBeUndefined()
    expect(suggestionsCoverageNotice(audit)).toBeNull()
  })

  it('classifies each missing combination without inventing zeros', () => {
    const { engagement } = engagementFromPublicRows([impressions('a', 20), interactions('b', 6), ...pair('c', 10, 5)], IDS)
    expect(engagement).toEqual([
      { status: 'not-published', widgetId: 'a', missing: 'interactions' },
      { status: 'not-published', widgetId: 'b', missing: 'impressions' },
      { status: 'observed', widgetId: 'c', positionCounts: [{ position: 0, impressionCount: 10, interactionCount: 5 }] },
      { status: 'not-published', widgetId: 'd', missing: 'impressions-and-interactions' },
    ])
  })

  it('never turns a withheld interaction row into 0 interactions or a defer', () => {
    const audit = collected([impressions('a', 40), ...pair('b', 20, 8)])
    const widget = widgetOf(audit, 'a')
    expect(widget.verdict).toBe('insufficient-data')
    expect(widget.allocatedBytes).toBe(5_000)
    expect([widget.impressions, widget.interactions, widget.correctedCtr, widget.deadBytes]).toEqual([undefined, undefined, undefined, undefined])
    expect(audit.auditSuggestions.some((suggestion) => suggestion.widget === 'a')).toBe(false)
    expect(widgetOf(audit, 'c').verdict).toBe('split')
    expect(audit.auditSuggestions.some((suggestion) => suggestion.widget === 'c' && suggestion.kind === 'split')).toBe(true)
  })

  it('sums only fully published days and reports the held-back day', () => {
    const audit = collected([row('widget', 'a', 30, '2026-12-27'), ...pair('a', 20, 8), impressions('a', 50, DAY_TWO)])
    expect(widgetOf(audit, 'a')).toMatchObject({ impressions: 20, interactions: 8 })
    expect(audit.partialCoverage).toEqual([{ widgetId: 'a', publishedDates: [DAY_ONE], heldBackDates: [DAY_TWO] }])
  })

  it('marks the curve incomplete when a histogram is missing or short', () => {
    const missing = collected([row('widget_impression', 'a', 20), interactions('a', 8)])
    expect(missing.positionCurveComplete).toBe(false)
    expect(widgetOf(missing, 'a')).toMatchObject({ verdict: 'insufficient-data', impressions: 20, interactions: 8 })
    expect(widgetOf(missing, 'a').correctedCtr).toBeUndefined()
    expect(collected([row('widget_impression', 'a', 20, DAY_ONE, { '0': 15 }), interactions('a', 8)]).positionCurveComplete).toBe(false)
  })

  it('reports usage as not collected before any per-widget impressions exist', () => {
    const audit = buildGlobalAudit([row('widget', 'a', 30)], settings, 1_000)
    expect(audit.status).toBe('not-collected')
    expect(audit.auditReport.widgets.every((widget) => widget.impressions === undefined)).toBe(true)
    expect(widgetsCoverageNotice(audit)?.title).toBe('Per-widget usage is not published yet')
  })
})

describe('Global coverage notices', () => {
  const all = IDS.flatMap((id) => pair(id, 20, 8))

  it('explains partial coverage', () => {
    const notice = suggestionsCoverageNotice(collected([...all, impressions('a', 9, DAY_TWO)]))
    expect(notice?.title).toBe('Held back on some days, still in the plan')
    expect(notice?.badge).toBe('0 widgets fully withheld')
    expect(observationText(notice?.detail ?? [])).toContain('a was published on 2026-12-28 but held back on 2026-12-29')
  })

  it('names withheld widgets and the build-only exception', () => {
    const audit = collected([...pair('a', 20, 8), ...pair('c', 20, 8)])
    const notice = suggestionsCoverageNotice(audit)
    expect(notice?.title).toBe('2 widgets below the privacy floor')
    expect(observationText(notice?.detail ?? [])).toContain('d still gets a verdict from the build alone.')
    expect(widgetsCoverageNotice(audit)?.badge).toBe('4 of 4 listed')
  })

  it('says so when no widget is published', () => {
    expect(suggestionsCoverageNotice(collected([impressions('a', 9)]))?.title).toBe('No widget has reached 5 visitors in this window yet')
  })
})

describe('Global parity panels', () => {
  const audit = collected([...pair('b', 20, 8)])
  const totals = aggregateOverallTotals(fixture)
  const breakdown = (source = totals) => markupOf(createElement(GlobalEventsBreakdown, { totals: source, labelFor: (id: string) => id, onUsePersonalized: () => undefined }))
  const kind = (name: string) => textOf(markupOf(createElement(GlobalEventKindCount, { events: totals.events, kind: name })))
  const verdict = (id: string, presentation: 'below-privacy-floor' | 'not-collected' = 'below-privacy-floor') =>
    markupOf(createElement(WithheldVerdict, { widget: widgetOf(audit, id), presentation, buildVerdict: 'Split first' }))
  const cells = (id: string) =>
    markupOf(createElement('table', null, createElement('tbody', null, createElement('tr', null, createElement(WithheldEngagementCells, { widget: widgetOf(audit, id), presentation: 'below-privacy-floor', buildReasons: 'build reason' })))))
  const banner = markupOf(createElement(CoverageNoticeBanner, { notice: suggestionsCoverageNotice(audit) }))
  const hint = markupOf(createElement(GlobalSuggestionsHint, { minImpressions: 3, minCtrLabel: '2.00%' }))

  it('renders withheld verdicts and cells', () => {
    expect(textOf(verdict('a'))).toBe('Below privacy floor Under 5 visitors, not judged')
    expect(textOf(verdict('c'))).toBe('Split first Below privacy floor')
    expect(textOf(verdict('a', 'not-collected'))).toContain('Not published yet')
    expect(cells('a').match(/>Withheld</g)).toHaveLength(5)
    expect(cells('c')).toContain('build reason')
  })

  it('shows Held back for an unpublished kind', () => {
    expect(kind('error')).toBe('Held back No error row published')
    expect(kind('impression')).toBe('153 31.0% of 494')
  })

  it('reconciles events and lists widget activity', () => {
    const text = textOf(breakdown())
    expect(text).toContain('Visible in event-kind rows (5 kinds) 427 86.4%')
    expect(text).toContain('Privacy-suppressed (< 5 visitors) Counted in the route total, never named 67 13.6%')
    expect(text).toContain('Route total /studio/ 494 100.0%')
    expect(text).toContain('285 visible widget events · 1 route, /studio/')
    expect(text).toContain('help.link help.link 92 32.3%')
    expect(text).toContain('Switch to Personalized')
  })

  it('handles zero suppression and a missing route total', () => {
    const clean = textOf(breakdown(aggregateOverallTotals(dataWith([row('route', '/studio/', 40), row('kind', 'load', 40)]))))
    expect(clean).toContain('never named 0 0.0%')
    expect(clean).toContain('No widget has published activity')
    const unreconciled = textOf(breakdown(aggregateOverallTotals(dataWith([row('kind', 'load', 20)]))))
    expect(unreconciled).toContain('A complete route total is not available')
    expect(unreconciled).not.toContain('Route total')
  })

  it('uses plain copy and no inline styles', () => {
    const markups = [banner, hint, verdict('a'), cells('a'), breakdown()]
    markups.forEach((markup) => {
      expect(markup).not.toContain('style=')
      expect(textOf(markup)).not.toMatch(BANNED_GLOBAL_COPY)
    })
    expect(textOf(hint)).toContain('all builds in the window')
  })

  it('feeds badges and the shared Suggestions view from the Global audit', () => {
    const load = liveGlobalLoadState(dataWith([row('route', '/studio/', 60), row('kind', 'impression', 50), ...pair('a', 20, 8)]), settings)
    const dataset = { scope: 'global', buildId: 'build-1', load } as const
    expect(navigationBadgesFor(dataset)).toEqual({ suggestions: collected(pair('a', 20, 8)).auditSuggestions.length, widgets: 4, events: 60 })
    const text = textOf(markupOf(createElement(GlobalStudioView, { dataset, tab: 'suggestions', onRefresh: () => undefined, onUsePersonalized: () => undefined, renderAnalyzeView: () => 'shared plan' })))
    expect(text).toContain('1 of 4 widgets published')
    expect(text).toContain('shared plan')
  })
})
