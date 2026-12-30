import { readFileSync } from 'node:fs'
import { Fragment, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { GLOBAL_TAB_SUBTITLES, GlobalFreshnessNote, GlobalStudioView } from '../dashboard/src/GlobalStudioViews.tsx'
import { GlobalContextStrip } from '../dashboard/src/StudioHighFidelityViews.tsx'
import { parseRollupReadData, type RollupReadData, type RollupRow } from '../dashboard/src/rollups.ts'
import { studioAuditSettings } from '../dashboard/src/studioAuditSettings.ts'
import { liveGlobalLoadState, type GlobalLoadState, type StudioTab } from '../dashboard/src/studioDataset.ts'

const BANNED_GLOBAL_COPY =
  /dailyrollups|firehose|ingest|api url|proj_|project|dev backend|sign-in|sign in|sign out|cognito|rollup|updatedat|fixture|p75|a2ui|cloudglobalview/i

const TABS = Object.keys(GLOBAL_TAB_SUBTITLES) as readonly StudioTab[]

const snapshot = parseRollupReadData(
  JSON.parse(readFileSync(new URL('../fixtures/studio-public-rollups.json', import.meta.url), 'utf8')),
) as RollupReadData

const auditSettings = studioAuditSettings(
  { inputs: {}, outputs: {} },
  ['help.link', 'wallet.balance'].map((id) => ({ id, patterns: [`src/${id}.ts`] })),
)

function row(metric: string, dimension: string, counts: number): RollupRow {
  return { date: '2026-12-28', metric, dimension, counts, uniqueUsers: 6, minUsers: 6, updatedAt: 1_767_000_100_000 }
}

function render(load: GlobalLoadState, tab: StudioTab = 'widgets'): string {
  const dataset = { scope: 'global', buildId: 'build-1', load } as const
  const contextStrip = load.status === 'live' ? createElement(GlobalContextStrip, { load, onRefresh: () => undefined }) : null
  return renderToStaticMarkup(
    createElement(
      Fragment,
      null,
      contextStrip,
      createElement(GlobalStudioView, { dataset, tab, onRefresh: () => undefined, onUsePersonalized: () => undefined, renderAnalyzeView: (analyzeTab) => `shared ${analyzeTab} view` }),
      createElement(GlobalFreshnessNote, { dataset }),
    ),
  )
}

function textOf(markup: string): string {
  return markup.replace(/<[^>]+>/g, ' ').replace(/&lt;/g, '<').replace(/\s+/g, ' ')
}

function renderLive(tab: StudioTab, data: RollupReadData = snapshot): string {
  return render(liveGlobalLoadState(data, auditSettings), tab)
}

describe('Global tab views', () => {
  it.each(TABS)('renders %s with the scope summary, plain copy, and no inline styles', (tab) => {
    const markup = renderLive(tab)
    const text = textOf(markup)
    expect(text).toContain('Global · All visitors')
    expect(text).toContain('Dec 23–29')
    expect(text).toContain('2/2 widgets · 86.4% visible')
    expect(text).toContain('Floor ≥ 5')
    expect(text).toContain('New activity can take a minute or two to show up.')
    expect(text).not.toMatch(BANNED_GLOBAL_COPY)
    expect(GLOBAL_TAB_SUBTITLES[tab]).not.toMatch(BANNED_GLOBAL_COPY)
    expect(markup).not.toContain('style=')
    expect(markup).not.toContain('studio-btn-primary')
  })

  it('renders one ranked widget table with relative bars and the published-days note', () => {
    const markup = renderLive('overview')
    const text = textOf(markup)
    expect(markup.match(/aria-label="Route volume"/g)).toHaveLength(1)
    expect(markup).toContain('<rect class="studio-hifi-fill-indigo" width="100.0%"')
    expect(markup).toContain('<rect class="studio-hifi-fill-sky" width="55.4%"')
    expect(text).toContain('Share of 285 widget events')
    expect(text).toContain('help.link 92 32.3%')
    expect(text).toContain('7 widgets')
    expect(text).toContain(
      'Totals add up each widget’s published days, meaning days with at least 5 visitors. Share is of 285 visible widget events.',
    )
    expect(text).not.toContain('Visitors')
  })

  it('renders the event reconciliation through to the route total', () => {
    const markup = renderLive('overview')
    const text = textOf(markup)
    expect(text).toContain('Impression 153 31.0%')
    expect(text).toContain('427 visible (86.4%)')
    expect(text).toContain('Privacy-suppressed (< 5 visitors) · not in a visible event-kind row 67 13.6%')
    expect(text).toContain('Route total /studio/ 494 100.0%')
    expect(markup).toContain('studio-reconciliation-row-suppressed')
  })

  it('keeps the suppressed row visible at zero', () => {
    const text = textOf(renderLive('overview', { ...snapshot, rollups: [row('route', '/studio/', 40), row('kind', 'load', 40)] }))
    expect(text).toContain('not in a visible event-kind row 0 0.0%')
    expect(text).toContain('Last updated Dec 29, 2025')
  })

  it('omits the visible share when the route total is missing', () => {
    const text = textOf(renderLive('overview', { ...snapshot, rollups: [row('route', '/studio/', 0), row('kind', 'load', 20)] }))
    expect(text).not.toContain('events visible')
    expect(text).not.toContain('Route total')
  })

  it('hands Widgets and Events to the shared views', () => {
    expect(textOf(renderLive('widgets'))).toContain('shared widgets view')
    expect(textOf(renderLive('events'))).toContain('shared events view')
  })

  it('renders the five-card suggestions bento and drops the stale Personalized-only CTR claim', () => {
    const markup = renderLive('suggestions')
    const text = textOf(markup)
    expect(markup.match(/<article/g)).toHaveLength(5)
    expect(text).toContain('Event mix')
    expect(text).toContain('Top widgets')
    expect(text).toContain('Click-through rate')
    expect(text).toContain('Page speed')
    expect(text).toContain('Co-bundled')
    expect(text).toContain('Personalized only')
    expect(text).toContain('< 5 visitor rows')
    expect(text).toContain('Live sessions')
    expect(text).not.toContain('stays in Personalized')
    expect(text).not.toContain('Per-widget click-through rate')
  })

  it('notes a truncated response', () => {
    expect(textOf(renderLive('events', { ...snapshot, truncated: true }))).toContain('The public response was cut short')
    expect(textOf(renderLive('events'))).not.toContain('cut short')
  })

  it.each(TABS)('shows the empty state on %s and keeps Refresh', (tab) => {
    const text = textOf(renderLive(tab, { ...snapshot, rollups: [] }))
    expect(text).toContain('No public activity is showing yet')
    expect(text).toContain('Switch to Personalized')
  })

  it('shows the empty state when only the active tab has no data', () => {
    expect(textOf(renderLive('overview', { ...snapshot, rollups: [{ ...row('vital', 'LCP', 6), p75: 120 }] }))).toContain(
      'No public activity is showing yet',
    )
  })

  it('keeps the loading, error, and offline states without the scope summary', () => {
    const loading = render({ status: 'loading' })
    expect(loading).toContain('Loading public sample data')
    expect(loading).not.toContain('Global coverage and confidence')
    const failed = render({ status: 'error', message: 'Try Refresh in a moment.' })
    expect(failed).toContain('Couldn’t load public sample data')
    expect(failed).toContain('role="alert"')
    expect(failed).toContain('Back to Personalized')
    const offline = render({ status: 'offline' })
    expect(offline).toContain('Global is offline')
    expect(offline).toContain('Global isn’t connected in this build yet')
    const states = [loading, failed, offline]
    states.forEach((markup) => expect(markup).not.toMatch(BANNED_GLOBAL_COPY))
  })
})
