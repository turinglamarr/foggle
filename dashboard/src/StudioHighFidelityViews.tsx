import type { ReactNode } from 'react'
import type { AuditReport } from '@foggle/audit'
import { WIDGET_LABELS } from '../../demo/src/config'
import { GlobalIcon } from './GlobalIcon.js'
import { countWithNoun } from './globalObservations.js'
import {
  MINIMUM_VISITORS_PER_ROW,
  formatShare,
  shareOf,
  type GlobalOverallTotals,
} from './globalOverallTotals.js'
import type { LiveGlobalLoadState, StudioTab } from './studioDataset.js'
import {
  capitalizeLabel,
  coBundledGroupsFrom,
  eventMixFrom,
  formatBytesLabel,
  formatDayLabel,
  formatWindowLabel,
  perWidgetClickThroughFrom,
  routeClickThroughFrom,
  speedGaugeFor,
  toneForKind,
  toneForWidgetPosition,
  widgetActivityRowsFrom,
  type ChartTone,
  type DonutSegment,
  type SpeedGauge,
  type WidgetClickThrough,
} from './studioHighFidelityData.js'

export const HIGH_FIDELITY_TAB_SUBTITLES: Record<StudioTab, string> = {
  demo: 'Public event volume and widget share across all visitors',
  overview: 'Public event volume and widget share across all visitors',
  suggestions: 'Global usage, visibility, speed, and CTR',
  widgets: 'Bundle allocation from esbuild joined to Global widget activity',
  events: 'Reconciled route totals and privacy coverage on /studio/',
}

import { CardHead, Donut, LegendList, Pill, StackedBar, Swatch, Track, percentWidth, widgetDisplayName } from './StudioHighFidelityCharts.js'

function EventMixCard({ totals, patternId }: { readonly totals: GlobalOverallTotals; readonly patternId: string }) {
  const mix = eventMixFrom(totals.events)
  return (
    <article className="studio-hifi-card studio-hifi-event-mix" aria-label="Event mix">
      <CardHead
        eyebrow={<code>{mix.route}</code>}
        title="Event mix"
        aside={mix.visibleShare === null ? undefined : <Pill tone="neutral">{formatShare(mix.visibleShare)} visible</Pill>}
      />
      <div className="studio-hifi-donut-row">
        <Donut
          segments={mix.segments}
          centerValue={String(mix.totalEventCount)}
          centerLabel="events"
          patternId={patternId}
          label={'Event mix of ' + countWithNoun(mix.totalEventCount, 'event')}
        />
        <LegendList segments={mix.segments} />
      </div>
    </article>
  )
}

function WidgetBars({
  totals,
  limit,
  showIdentifier = false,
}: {
  readonly totals: GlobalOverallTotals
  readonly limit?: number
  readonly showIdentifier?: boolean
}) {
  const widgets = limit === undefined ? totals.widgets.widgets : totals.widgets.widgets.slice(0, limit)
  if (widgets.length === 0) return <p className="studio-hifi-muted">No widget has published activity in this window.</p>
  return (
    <ol className="studio-hifi-bars">
      {widgets.map((widget, position) => (
        <li key={widget.name}>
          <div className="studio-hifi-bar-head">
            <span className="studio-hifi-bar-name">
              <strong>{widgetDisplayName(widget.name)}</strong>
              {showIdentifier && <code>{widget.name}</code>}
            </span>
            <span className="studio-hifi-bar-values">
              <strong className="studio-hifi-number">{widget.eventCount}</strong>
              <span className="studio-hifi-number studio-hifi-share">{formatShare(widget.shareOfTotal)}</span>
            </span>
          </div>
          <Track share={widget.shareOfLargest} tone={toneForWidgetPosition(position)} />
        </li>
      ))}
    </ol>
  )
}

function TopWidgetsCard({ totals, limit }: { readonly totals: GlobalOverallTotals; readonly limit?: number }) {
  const leader = totals.widgets.widgets[0]
  return (
    <article className="studio-hifi-card studio-hifi-top-widgets" aria-label="Top widgets">
      <CardHead eyebrow="Widget share" title="Top widgets" aside={<Pill tone="neutral">{countWithNoun(totals.widgets.visibleEventCount, 'event')}</Pill>} />
      {leader && (
        <p className="studio-hifi-hero">
          <strong className="studio-hifi-number">{formatShare(leader.shareOfTotal)}</strong>
          <span>{widgetDisplayName(leader.name)}</span>
        </p>
      )}
      <WidgetBars totals={totals} limit={limit} />
    </article>
  )
}

type PublishedClickThrough = Extract<WidgetClickThrough, { status: 'published' }>

function PerWidgetClickThroughLine({ summary }: { readonly summary: ReturnType<typeof perWidgetClickThroughFrom> }) {
  const published = summary.widgets.filter((widget): widget is PublishedClickThrough => widget.status === 'published')
  if (published.length === 0) {
    return (
      <div className="studio-hifi-ctr-widgets">
        <div>
          <strong>Per-widget CTR</strong>
          <span>Floor ≥ {MINIMUM_VISITORS_PER_ROW} visitors</span>
        </div>
        <span className="studio-hifi-number studio-hifi-muted">
          {summary.publishedCount}/{summary.widgetCount} published
        </span>
        <Pill tone="neutral">Held back</Pill>
      </div>
    )
  }
  return (
    <div className="studio-hifi-ctr-widgets studio-hifi-ctr-widgets-published">
      <div className="studio-hifi-ctr-widgets-head">
        <strong>Per-widget CTR</strong>
        <span className="studio-hifi-number studio-hifi-muted">
          {summary.publishedCount}/{summary.widgetCount} published
        </span>
      </div>
      <ul className="studio-hifi-ctr-list">
        {summary.widgets.map((widget) => (
          <li key={widget.widgetId}>
            <span>{widgetDisplayName(widget.widgetId)}</span>
            {widget.status === 'published' ? (
              <>
                <Track share={widget.ratio} tone="violet" />
                <strong className="studio-hifi-number">{formatShare(widget.ratio)}</strong>
              </>
            ) : (
              <>
                <span className="studio-hifi-muted">Under {MINIMUM_VISITORS_PER_ROW} visitors</span>
                <Pill tone="neutral">Below privacy floor</Pill>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

function ClickThroughCard({ totals, report }: { readonly totals: GlobalOverallTotals; readonly report: AuditReport }) {
  const routeClickThrough = routeClickThroughFrom(totals.events)
  const summary = perWidgetClickThroughFrom(report)
  return (
    <article className="studio-hifi-card studio-hifi-ctr" aria-label="Click-through rate">
      <CardHead
        eyebrow="Global CTR"
        title="Click-through rate"
        aside={
          <Pill tone="neutral">
            {summary.publishedCount}/{summary.widgetCount} per-widget
          </Pill>
        }
      />
      {routeClickThrough === null ? (
        <p className="studio-hifi-muted">No impression events are published in this window, so the route ratio can’t be computed.</p>
      ) : (
        <>
          <p className="studio-hifi-hero">
            <strong className="studio-hifi-number">{formatShare(routeClickThrough.ratio)}</strong>
            <span className="studio-hifi-number">
              {routeClickThrough.interactionCount} / {routeClickThrough.impressionCount} route
            </span>
          </p>
          <Track share={routeClickThrough.ratio} tone="violet" label={'Route interactions over impressions: ' + formatShare(routeClickThrough.ratio)} />
        </>
      )}
      <PerWidgetClickThroughLine summary={summary} />
    </article>
  )
}

function SpeedTile({ gauge }: { readonly gauge: SpeedGauge }) {
  const isGood = gauge.rating === 'Good'
  return (
    <div className="studio-hifi-speed-tile">
      <div className="studio-hifi-speed-head">
        <span>{gauge.metricName}</span>
        {gauge.rating !== null && <Pill tone={isGood ? 'good' : 'warn'}>{gauge.rating}</Pill>}
      </div>
      <strong className="studio-hifi-number studio-hifi-speed-value">{gauge.valueLabel}</strong>
      <svg className="studio-hifi-gauge" width="100%" height="5" aria-hidden="true" focusable="false">
        <rect className="studio-hifi-track-ground" width="100%" height="5" rx="2.5" />
        <rect
          className={isGood ? 'studio-hifi-fill-teal' : 'studio-hifi-fill-amber'}
          width={percentWidth(Math.max(0.02, gauge.fillShare))}
          height="5"
          rx="2.5"
        />
      </svg>
    </div>
  )
}

const SPEED_TILE_ORDER: readonly string[] = ['LCP', 'FCP', 'TTFB', 'CLS']

function PageSpeedCard({ totals }: { readonly totals: GlobalOverallTotals }) {
  const pageSpeed = totals.pageSpeed
  const gauges = (pageSpeed?.readings ?? []).map(speedGaugeFor)
  const ordered = [
    ...SPEED_TILE_ORDER.flatMap((name) => gauges.filter((gauge) => gauge.metricName === name)),
    ...gauges.filter((gauge) => !SPEED_TILE_ORDER.includes(gauge.metricName)),
  ]
  const goodCount = ordered.filter((gauge) => gauge.rating === 'Good').length
  return (
    <article className="studio-hifi-card studio-hifi-speed" aria-label="Page speed">
      <CardHead
        eyebrow={pageSpeed === null ? 'Page speed' : 'Seventy-fifth percentile · ' + formatDayLabel(pageSpeed.latestDate)}
        title="Page speed"
        aside={ordered.length > 0 ? <Pill tone={goodCount === ordered.length ? 'good' : 'neutral'}>{goodCount}/{ordered.length} Good</Pill> : undefined}
      />
      {ordered.length === 0 ? (
        <p className="studio-hifi-muted">No page speed readings are published in this window.</p>
      ) : (
        <div className="studio-hifi-speed-grid">
          {ordered.map((gauge) => (
            <SpeedTile key={gauge.metricName} gauge={gauge} />
          ))}
        </div>
      )}
    </article>
  )
}

function CoBundledCard({ report }: { readonly report: AuditReport }) {
  const groups = coBundledGroupsFrom(report)
  const largestGroup = groups.toSorted((left, right) => right.bytes - left.bytes)[0]
  const members = largestGroup === undefined ? [] : report.widgets.filter((widget) => largestGroup.widgetIds.includes(widget.id))
  const largestMemberBytes = Math.max(1, ...members.map((widget) => widget.allocatedBytes))
  const allocatedTotal = report.widgets.reduce((sum, widget) => sum + widget.allocatedBytes, 0)
  return (
    <article className="studio-hifi-card studio-hifi-cobundled" aria-label="Co-bundled widgets">
      <CardHead eyebrow="Bundle" title="Co-bundled" aside={largestGroup !== undefined && <Pill tone="warn">Split first</Pill>} />
      {largestGroup === undefined ? (
        <p className="studio-hifi-muted">Every widget ships in its own chunk.</p>
      ) : (
        <>
          <p className="studio-hifi-hero">
            <strong className="studio-hifi-number">{formatBytesLabel(largestGroup.bytes)}</strong>
            <code>{largestGroup.outputName}</code>
          </p>
          <ul className="studio-hifi-bars">
            {members.map((widget) => (
              <li key={widget.id}>
                <div className="studio-hifi-bar-head">
                  <span className="studio-hifi-bar-name">
                    <strong>{widgetDisplayName(widget.id)}</strong>
                  </span>
                  <span className="studio-hifi-bar-values">
                    <strong className="studio-hifi-number">{formatBytesLabel(widget.allocatedBytes)}</strong>
                    <span className="studio-hifi-number studio-hifi-share">{formatShare(shareOf(widget.allocatedBytes, allocatedTotal))}</span>
                  </span>
                </div>
                <Track share={shareOf(widget.allocatedBytes, largestMemberBytes)} tone="amber" />
              </li>
            ))}
          </ul>
        </>
      )}
    </article>
  )
}

function PersonalizedOnlyFooter({ onUsePersonalized }: { readonly onUsePersonalized: () => void }) {
  return (
    <footer className="studio-hifi-footer" aria-label="Personalized only">
      <div className="studio-hifi-footer-chips">
        <strong>Personalized only</strong>
        <span className="studio-hifi-chip">{'< ' + MINIMUM_VISITORS_PER_ROW + ' visitor rows'}</span>
        <span className="studio-hifi-chip">Live sessions</span>
      </div>
      <button type="button" className="studio-hifi-link-button" onClick={onUsePersonalized}>
        Personalized →
      </button>
    </footer>
  )
}

export function GlobalSuggestionsBento({
  load,
  onUsePersonalized,
  collectedSuggestions,
}: {
  readonly load: LiveGlobalLoadState
  readonly onUsePersonalized: () => void
  readonly collectedSuggestions?: ReactNode
}) {
  const { totals, audit } = load
  return (
    <div className="studio-hifi-stack">
      <div className="studio-hifi-bento-top">
        <EventMixCard totals={totals} patternId="studio-hifi-suggestions-hatch" />
        <TopWidgetsCard totals={totals} limit={4} />
      </div>
      <div className="studio-hifi-bento-bottom">
        <ClickThroughCard totals={totals} report={audit.auditReport} />
        <PageSpeedCard totals={totals} />
        <CoBundledCard report={audit.auditReport} />
      </div>
      <PersonalizedOnlyFooter onUsePersonalized={onUsePersonalized} />
      {collectedSuggestions}
    </div>
  )
}

function RouteVolumeCard({ totals }: { readonly totals: GlobalOverallTotals }) {
  const mix = eventMixFrom(totals.events)
  const events = totals.events
  return (
    <article className="studio-hifi-card studio-hifi-kpi" aria-label="Route volume">
      <span className="studio-hifi-eyebrow">
        Route volume · <code>{mix.route}</code>
      </span>
      <p className="studio-hifi-hero">
        <strong className="studio-hifi-number">{mix.totalEventCount}</strong>
        <span>total events</span>
      </p>
      {events.status === 'reconciled' ? (
        <>
          <StackedBar
            tall
            label={mix.totalEventCount + ' events split into visible and privacy-suppressed'}
            segments={[
              { key: 'visible', share: shareOf(events.visibleEventCount, events.routeEventCount), tone: 'indigo', hatched: false },
              { key: 'suppressed', share: shareOf(events.suppressedEventCount, events.routeEventCount), tone: 'slate', hatched: true },
            ]}
          />
          <div className="studio-hifi-kpi-foot">
            <span>
              <Swatch tone="indigo" /> {events.visibleEventCount} visible ({formatShare(shareOf(events.visibleEventCount, events.routeEventCount))})
            </span>
            <span>
              <Swatch tone="slate" hatched /> {events.suppressedEventCount} held back (
              {formatShare(shareOf(events.suppressedEventCount, events.routeEventCount))})
            </span>
          </div>
        </>
      ) : (
        <>
          <StackedBar tall label={countWithNoun(events.visibleEventCount, 'visible event')} segments={[{ key: 'visible', share: 1, tone: 'indigo', hatched: false }]} />
          <div className="studio-hifi-kpi-foot">
            <span>{countWithNoun(events.visibleEventCount, 'visible event')} · route total unavailable</span>
          </div>
        </>
      )}
    </article>
  )
}

function TopWidgetKpi({ totals }: { readonly totals: GlobalOverallTotals }) {
  const leader = totals.widgets.widgets[0]
  return (
    <article className="studio-hifi-card studio-hifi-kpi" aria-label="Top widget">
      <span className="studio-hifi-eyebrow">Top widget</span>
      {leader === undefined ? (
        <p className="studio-hifi-muted">No widget activity published.</p>
      ) : (
        <>
          <p className="studio-hifi-hero">
            <strong className="studio-hifi-number">{formatShare(leader.shareOfTotal)}</strong>
            <span>{widgetDisplayName(leader.name)}</span>
          </p>
          <Track share={leader.shareOfTotal} tone="indigo" />
          <div className="studio-hifi-kpi-foot">
            <span>
              {leader.eventCount} of {totals.widgets.visibleEventCount} widget events
            </span>
            <span>{countWithNoun(totals.widgets.widgets.length, 'widget')} published</span>
          </div>
        </>
      )}
    </article>
  )
}

function TopEventKindKpi({ totals }: { readonly totals: GlobalOverallTotals }) {
  const mix = eventMixFrom(totals.events)
  const leader = totals.events.eventKinds[0]
  const runnerUp = totals.events.eventKinds[1]
  return (
    <article className="studio-hifi-card studio-hifi-kpi" aria-label="Top event kind">
      <span className="studio-hifi-eyebrow">Top event kind</span>
      {leader === undefined ? (
        <p className="studio-hifi-muted">No event kinds published.</p>
      ) : (
        <>
          <p className="studio-hifi-hero">
            <strong className="studio-hifi-number">{formatShare(shareOf(leader.eventCount, mix.totalEventCount))}</strong>
            <span>{capitalizeLabel(leader.name)}</span>
          </p>
          <Track share={shareOf(leader.eventCount, mix.totalEventCount)} tone={toneForKind(leader.name)} />
          <div className="studio-hifi-kpi-foot">
            <span>{countWithNoun(leader.eventCount, 'event')}</span>
            {runnerUp && (
              <span>
                {capitalizeLabel(runnerUp.name)} {formatShare(shareOf(runnerUp.eventCount, mix.totalEventCount))}
              </span>
            )}
          </div>
        </>
      )}
    </article>
  )
}

function EventKindsBreakdown({ totals }: { readonly totals: GlobalOverallTotals }) {
  const mix = eventMixFrom(totals.events)
  const events = totals.events
  return (
    <article className="studio-hifi-card" aria-label="Event kinds">
      <CardHead
        eyebrow="Event kinds"
        title={'Reconciled share of ' + countWithNoun(mix.totalEventCount, 'event')}
        aside={<Pill tone="neutral">{countWithNoun(events.eventKinds.length, 'visible kind')}</Pill>}
      />
      <ol className="studio-hifi-bars">
        {events.eventKinds.map((kind) => (
          <li key={kind.name}>
            <div className="studio-hifi-bar-head">
              <span className="studio-hifi-bar-name">
                <strong>{capitalizeLabel(kind.name)}</strong>
              </span>
              <span className="studio-hifi-bar-values">
                <strong className="studio-hifi-number">{kind.eventCount}</strong>
                <span className="studio-hifi-number studio-hifi-share">{formatShare(shareOf(kind.eventCount, mix.totalEventCount))}</span>
              </span>
            </div>
            <Track share={kind.shareOfLargest} tone={toneForKind(kind.name)} />
          </li>
        ))}
      </ol>
      {events.status === 'reconciled' && (
        <div className="studio-hifi-reconcile-lines" role="group" aria-label="Reconciliation to the route total">
          <p className="studio-hifi-total-line studio-reconciliation-row-suppressed">
            <span>Privacy-suppressed ({'< ' + MINIMUM_VISITORS_PER_ROW + ' visitors'}) · not in a visible event-kind row</span>
            <strong className="studio-hifi-number">{events.suppressedEventCount}</strong>
            <span className="studio-hifi-number studio-hifi-share">{formatShare(shareOf(events.suppressedEventCount, events.routeEventCount))}</span>
          </p>
          <p className="studio-hifi-total-line">
            <span>
              Route total <code>{events.route}</code>
            </span>
            <strong className="studio-hifi-number">{events.routeEventCount}</strong>
            <span className="studio-hifi-number studio-hifi-share">100.0%</span>
          </p>
        </div>
      )}
    </article>
  )
}

function WidgetTotalsBreakdown({ totals }: { readonly totals: GlobalOverallTotals }) {
  return (
    <article className="studio-hifi-card" aria-label="Widget totals">
      <CardHead
        eyebrow="Widget totals"
        title={'Share of ' + countWithNoun(totals.widgets.visibleEventCount, 'widget event')}
        aside={<Pill tone="neutral">{countWithNoun(totals.widgets.widgets.length, 'widget')}</Pill>}
      />
      <WidgetBars totals={totals} showIdentifier />
      <p className="studio-hifi-note">
        Totals add up each widget’s published days, meaning days with at least {MINIMUM_VISITORS_PER_ROW} visitors. Share is of{' '}
        {totals.widgets.visibleEventCount} visible widget events.
      </p>
    </article>
  )
}

export function GlobalOverviewHifi({ totals }: { readonly totals: GlobalOverallTotals }) {
  return (
    <div className="studio-hifi-stack">
      <div className="studio-hifi-kpi-row">
        <RouteVolumeCard totals={totals} />
        <TopWidgetKpi totals={totals} />
        <TopEventKindKpi totals={totals} />
      </div>
      <div className="studio-hifi-two-col">
        <EventKindsBreakdown totals={totals} />
        <WidgetTotalsBreakdown totals={totals} />
      </div>
    </div>
  )
}

function GlobalClickThroughCell({ clickThrough }: { readonly clickThrough: WidgetClickThrough }) {
  if (clickThrough.status === 'held-back') return <Pill tone="neutral">Below privacy floor</Pill>
  return (
    <span className="studio-hifi-ctr-cell">
      <strong className="studio-hifi-number">{formatShare(clickThrough.ratio)}</strong>
      <span className="studio-hifi-number studio-hifi-muted">
        {clickThrough.interactionCount} / {clickThrough.impressionCount}
      </span>
    </span>
  )
}

export function GlobalWidgetsHifiTable({
  report,
  totals,
  focusWidget,
}: {
  readonly report: AuditReport
  readonly totals: GlobalOverallTotals
  readonly focusWidget: string | null
}) {
  const rows = widgetActivityRowsFrom(report, totals)
  const largestAllocatedShare = Math.max(0.0001, ...rows.map((row) => row.shareOfAllocated))
  return (
    <section className="studio-hifi-card studio-hifi-widgets-card" aria-label="Global widget share vs bundle allocation">
      <CardHead
        eyebrow={'Activity distribution · ' + countWithNoun(totals.widgets.visibleEventCount, 'widget event')}
        title="Global widget share vs bundle allocation"
        aside={
          <Pill tone="neutral">
            min {formatBytesLabel(report.minBytes)} · CTR floor ≥ {MINIMUM_VISITORS_PER_ROW} visitors
          </Pill>
        }
      />
      <StackedBar
        tall
        label="Share of widget activity by widget"
        segments={rows.map((row) => ({ key: row.widget.id, share: row.shareOfActivity, tone: row.tone, hatched: false }))}
      />
      <div className="studio-hifi-table-wrap" role="region" aria-label="Widget allocation and usage table" tabIndex={0}>
        <table className="studio-hifi-table">
          <thead>
            <tr>
              <th scope="col">Widget</th>
              <th scope="col" className="studio-col-verdict">
                Build status
              </th>
              <th scope="col" className="studio-col-allocated">
                Allocated bytes
              </th>
              <th scope="col">Global activity</th>
              <th scope="col" className="studio-col-global-ctr">
                Global CTR
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const focused = row.widget.id === focusWidget
              return (
                <tr
                  key={row.widget.id}
                  className={focused ? 'is-focused' : undefined}
                  data-focused={focused ? 'true' : undefined}
                  data-withheld={row.clickThrough.status === 'held-back' ? 'below-privacy-floor' : undefined}
                >
                  <td className="studio-col-widget">
                    <span className="studio-hifi-widget-name">
                      <Swatch tone={row.tone} />
                      <strong>{widgetDisplayName(row.widget.id)}</strong>
                    </span>
                    <code>{row.widget.id}</code>
                  </td>
                  <td className="studio-col-verdict">
                    <span className="studio-hifi-cell-label">Build status</span>
                    {row.widget.split ? <Pill tone="good">Split · Ready</Pill> : <Pill tone="warn">Split first</Pill>}
                  </td>
                  <td className="studio-col-allocated">
                    <span className="studio-hifi-cell-label">Allocated bytes</span>
                    <span className="studio-hifi-activity-cell">
                      <strong className="studio-hifi-number">{formatBytesLabel(row.widget.allocatedBytes)}</strong>
                      <span className="studio-hifi-number studio-hifi-share">{formatShare(row.shareOfAllocated)}</span>
                    </span>
                    <Track share={row.shareOfAllocated / largestAllocatedShare} tone={row.widget.split ? 'indigo' : 'amber'} />
                  </td>
                  <td>
                    <span className="studio-hifi-cell-label">Global activity</span>
                    <span className="studio-hifi-activity-cell">
                      <strong className="studio-hifi-number">{countWithNoun(row.eventCount, 'event')}</strong>
                      <span className="studio-hifi-number studio-hifi-share">{formatShare(row.shareOfActivity)}</span>
                    </span>
                    <Track share={row.shareOfLargestActivity} tone={row.tone} />
                  </td>
                  <td className="studio-col-global-ctr">
                    <span className="studio-hifi-cell-label">Global CTR</span>
                    <GlobalClickThroughCell clickThrough={row.clickThrough} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function reconciliationSegments(totals: GlobalOverallTotals): readonly DonutSegment[] {
  const events = totals.events
  if (events.status !== 'reconciled') return eventMixFrom(events).segments
  return [
    {
      key: 'visible',
      label: 'Visible',
      eventCount: events.visibleEventCount,
      share: shareOf(events.visibleEventCount, events.routeEventCount),
      tone: 'indigo',
      isSuppressed: false,
    },
    {
      key: 'suppressed',
      label: 'Suppressed',
      eventCount: events.suppressedEventCount,
      share: shareOf(events.suppressedEventCount, events.routeEventCount),
      tone: 'slate',
      isSuppressed: true,
    },
  ]
}

export function GlobalEventsHifiHero({
  totals,
  onUsePersonalized,
}: {
  readonly totals: GlobalOverallTotals
  readonly onUsePersonalized: () => void
}) {
  const mix = eventMixFrom(totals.events)
  const events = totals.events
  return (
    <div className="studio-hifi-two-col studio-hifi-events-hero">
      <article className="studio-hifi-card" aria-label="Route reconciliation">
        <CardHead
          eyebrow={
            <>
              Route reconciliation · <code>{mix.route}</code>
            </>
          }
          title="Visible vs privacy-suppressed"
          aside={<Pill tone="neutral">Floor ≥ {MINIMUM_VISITORS_PER_ROW} visitors</Pill>}
        />
        <div className="studio-hifi-donut-row">
          <Donut
            segments={reconciliationSegments(totals)}
            centerValue={String(mix.totalEventCount)}
            centerLabel={events.status === 'reconciled' ? 'route total' : 'visible'}
            patternId="studio-hifi-events-hatch"
            label={'Route reconciliation of ' + countWithNoun(mix.totalEventCount, 'event')}
          />
          {events.status === 'reconciled' ? (
            <ul className="studio-hifi-reconcile">
              <li>
                <Swatch tone="indigo" />
                <span>Visible event kinds ({events.eventKinds.length})</span>
                <strong className="studio-hifi-number">{events.visibleEventCount}</strong>
                <span className="studio-hifi-number studio-hifi-share">{formatShare(shareOf(events.visibleEventCount, events.routeEventCount))}</span>
              </li>
              <li>
                <Swatch tone="slate" hatched />
                <span>Suppressed ({'< ' + MINIMUM_VISITORS_PER_ROW + ' visitors'})</span>
                <strong className="studio-hifi-number">{events.suppressedEventCount}</strong>
                <span className="studio-hifi-number studio-hifi-share">{formatShare(shareOf(events.suppressedEventCount, events.routeEventCount))}</span>
              </li>
              <li className="studio-hifi-reconcile-total">
                <span className="studio-hifi-swatch-spacer" aria-hidden="true" />
                <span>
                  Route total <code>{events.route}</code>
                </span>
                <strong className="studio-hifi-number">{events.routeEventCount}</strong>
                <span className="studio-hifi-number studio-hifi-share">100.0%</span>
              </li>
            </ul>
          ) : (
            <p className="studio-hifi-muted">Route total unavailable. Share is of {events.visibleEventCount} visible events.</p>
          )}
        </div>
      </article>
      <article className="studio-hifi-card" aria-label="Top widgets on this route">
        <CardHead
          eyebrow={'Widget share · ' + countWithNoun(totals.widgets.visibleEventCount, 'event')}
          title={
            <>
              Top widgets on <code>{mix.route}</code>
            </>
          }
          aside={
            <button type="button" className="studio-hifi-link-button" onClick={onUsePersonalized}>
              Personalized →
            </button>
          }
        />
        <WidgetBars totals={totals} limit={4} showIdentifier />
      </article>
    </div>
  )
}

function widgetsWithActivity({ audit, totals }: LiveGlobalLoadState): number {
  const activeIds = new Set(totals.widgets.widgets.map((widget) => widget.name))
  return audit.auditReport.widgets.filter((widget) => activeIds.has(widget.id)).length
}

export function GlobalContextStrip({ load, onRefresh }: { readonly load: LiveGlobalLoadState; readonly onRefresh: () => void }) {
  const { totals, audit } = load
  const mix = eventMixFrom(totals.events)
  return (
    <section className="studio-hifi-context" aria-label="Global coverage and confidence">
      <Pill tone="accent">Global · All visitors</Pill>
      <Pill tone="neutral">{formatWindowLabel(totals.startDate, totals.endDate)}</Pill>
      <Pill tone="neutral">
        {widgetsWithActivity(load)}/{audit.auditReport.widgets.length} widgets
        {mix.visibleShare === null ? '' : ' · ' + formatShare(mix.visibleShare) + ' visible'}
      </Pill>
      <Pill tone="neutral">Floor ≥ {MINIMUM_VISITORS_PER_ROW}</Pill>
      <button type="button" className="studio-hifi-refresh" onClick={onRefresh}>
        <GlobalIcon name="refresh" /> Refresh
      </button>
    </section>
  )
}

export function GlobalLoadingSkeleton() {
  return (
    <div className="studio-hifi-stack" role="status" aria-label="Loading public sample data">
      <span className="studio-visually-hidden">Loading public sample data</span>
      <div className="studio-hifi-bento-top" aria-hidden="true">
        <div className="studio-hifi-card studio-hifi-skeleton studio-hifi-skeleton-tall" />
        <div className="studio-hifi-card studio-hifi-skeleton studio-hifi-skeleton-tall" />
      </div>
      <div className="studio-hifi-bento-bottom" aria-hidden="true">
        <div className="studio-hifi-card studio-hifi-skeleton" />
        <div className="studio-hifi-card studio-hifi-skeleton" />
        <div className="studio-hifi-card studio-hifi-skeleton" />
      </div>
    </div>
  )
}
