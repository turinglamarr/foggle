import { toneForKind } from './studioHighFidelityData.js'
import { Fragment, type ReactNode } from 'react'
import type { WidgetReport } from '@foggle/audit'
import { awaitsPublishedUsage, isWithheld } from './globalAudit.js'
import { GlobalIcon } from './GlobalIcon.js'
import type { CopySegment, CoverageNotice } from './globalCoverageCopy.js'
import { countWithNoun } from './globalObservations.js'
import {
  MINIMUM_VISITORS_PER_ROW,
  formatShare,
  shareOf,
  totalEventCount,
  type GlobalEventTotals,
  type GlobalOverallTotals,
  type GlobalWidgetTotals,
  type ReconciledEventTotals,
} from './globalOverallTotals.js'

export type WithheldPresentation = 'below-privacy-floor' | 'not-collected'

interface WithheldCopy {
  readonly verdict: string
  readonly verdictNote: string
  readonly cell: string
  readonly reason: string
}

const WITHHELD_COPY: Readonly<Record<WithheldPresentation, WithheldCopy>> = {
  'below-privacy-floor': {
    verdict: 'Below privacy floor',
    verdictNote: `Under ${MINIMUM_VISITORS_PER_ROW} visitors, not judged`,
    cell: 'Withheld',
    reason: `Under ${MINIMUM_VISITORS_PER_ROW} visitors or no events. Not zero, not judged.`,
  },
  'not-collected': {
    verdict: 'Not published yet',
    verdictNote: 'No per-widget usage, not judged',
    cell: 'Not published yet',
    reason: 'Per-widget impressions and interactions are not published yet.',
  },
}

const WITHHELD_COLUMNS = ['impressions', 'interactions', 'ctr', 'bytes-interaction', 'dead'] as const

function CopySegments({ segments }: { readonly segments: readonly CopySegment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        typeof segment === 'string' ? <Fragment key={index}>{segment}</Fragment> : <code key={index}>{segment.identifier}</code>,
      )}
    </>
  )
}

export function CoverageNoticeBanner({ notice }: { readonly notice: CoverageNotice | null }) {
  if (notice === null) return null
  return (
    <section className="studio-coverage-notice" aria-label="Withheld widget coverage">
      <span className="studio-coverage-notice-icon" aria-hidden="true">
        <GlobalIcon name="lock" />
      </span>
      <div className="studio-coverage-notice-copy">
        <strong>{notice.title}</strong>
        <p>
          <CopySegments segments={notice.detail} />
        </p>
      </div>
      <span className="studio-coverage-notice-badge">{notice.badge}</span>
    </section>
  )
}

export function GlobalSuggestionsHint({ minImpressions, minCtrLabel }: { readonly minImpressions: number; readonly minCtrLabel: string }) {
  return (
    <p className="studio-hint">
      Global joins the same build metafile to public usage from all visitors and all builds in the window. Once a widget
      reaches {minImpressions} effective impressions, its verdict moves from "insufficient data" to "defer" or "keep";
      below {minCtrLabel} corrected CTR it becomes a high-priority <strong>defer</strong>. Widgets under the{' '}
      {MINIMUM_VISITORS_PER_ROW}-visitor floor are called out above the cards, never judged as unused.
    </p>
  )
}

export function withheldPresentationFor(widget: WidgetReport, presentation: WithheldPresentation): WithheldPresentation | undefined {
  return isWithheld(widget) ? presentation : undefined
}

function WithheldPill({ presentation }: { readonly presentation: WithheldPresentation }) {
  return (
    <span className="studio-withheld-pill">
      <GlobalIcon name="lock" size={13} /> {WITHHELD_COPY[presentation].verdict}
    </span>
  )
}

export function WithheldVerdict({
  widget,
  presentation,
  buildVerdict,
}: {
  readonly widget: WidgetReport
  readonly presentation: WithheldPresentation
  readonly buildVerdict: ReactNode
}) {
  if (awaitsPublishedUsage(widget)) {
    return (
      <>
        <WithheldPill presentation={presentation} />
        <div className="studio-cell-sub">{WITHHELD_COPY[presentation].verdictNote}</div>
      </>
    )
  }
  return (
    <>
      {buildVerdict}
      <div className="studio-withheld-secondary">
        <WithheldPill presentation={presentation} />
      </div>
    </>
  )
}

export function WithheldEngagementCells({
  widget,
  presentation,
  buildReasons,
}: {
  readonly widget: WidgetReport
  readonly presentation: WithheldPresentation
  readonly buildReasons: ReactNode
}) {
  return (
    <>
      {WITHHELD_COLUMNS.map((column) => (
        <td key={column} className={`studio-num studio-col-${column}`}>
          <span className="studio-withheld-value">{WITHHELD_COPY[presentation].cell}</span>
        </td>
      ))}
      <td className="studio-why-cell studio-col-why">
        {awaitsPublishedUsage(widget) ? (
          <span className="studio-withheld-value">{WITHHELD_COPY[presentation].reason}</span>
        ) : (
          buildReasons
        )}
      </td>
    </>
  )
}

export function globalEventsNote(events: GlobalEventTotals): string {
  if (events.status !== 'reconciled') return 'all visitors · route total unavailable'
  return `all visitors · ${events.visibleEventCount} visible in event kinds · ${events.suppressedEventCount} privacy-suppressed`
}

function EventKindTileBar({ share, kind }: { readonly share: number; readonly kind: string }) {
  return (
    <svg className="studio-hifi-track studio-hifi-kind-tile-bar" width="100%" height="6" aria-hidden="true" focusable="false">
      <rect className="studio-hifi-track-ground" width="100%" height="6" rx="3" />
      <rect className={'studio-hifi-fill-' + toneForKind(kind)} width={percentWidth(share)} height="6" rx="3" />
    </svg>
  )
}

export function GlobalEventKindCount({ events, kind }: { readonly events: GlobalEventTotals; readonly kind: string }) {
  const published = events.eventKinds.find((total) => total.name === kind)
  if (published === undefined) {
    return (
      <>
        <strong className="studio-event-kind-count studio-event-kind-held-back">Held back</strong>
        <EventKindTileBar share={0} kind={kind} />
        <span className="studio-event-kind-note">{'< ' + MINIMUM_VISITORS_PER_ROW + ' visitors'}</span>
      </>
    )
  }
  return (
    <>
      <strong className="studio-event-kind-count">{published.eventCount}</strong>
      <EventKindTileBar share={published.shareOfTotal} kind={kind} />
      <span className="studio-event-kind-note">
        {formatShare(published.shareOfTotal)} of {totalEventCount(events)}
      </span>
    </>
  )
}

function percentWidth(share: number): string {
  return `${(share * 100).toFixed(1)}%`
}

function ReconciliationBar({ events }: { readonly events: ReconciledEventTotals }) {
  const visibleShare = shareOf(events.visibleEventCount, events.routeEventCount)
  const suppressedShare = shareOf(events.suppressedEventCount, events.routeEventCount)
  const label = `${events.visibleEventCount} visible events, ${formatShare(visibleShare)}, and ${events.suppressedEventCount} privacy-suppressed events, ${formatShare(suppressedShare)}, of ${events.routeEventCount}`
  return (
    <svg className="studio-privacy-split-bar" width="100%" height="14" role="img" aria-label={label}>
      <defs>
        <pattern id="studio-suppressed-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect className="studio-privacy-hatch-ground" width="6" height="6" />
          <rect className="studio-privacy-hatch-line" width="3" height="6" />
        </pattern>
      </defs>
      <rect width="100%" height="14" fill="url(#studio-suppressed-hatch)" />
      <rect className="studio-privacy-split-visible" width={percentWidth(visibleShare)} height="14" />
    </svg>
  )
}

function PrivacyLine({
  marker,
  eventCount,
  total,
  isTotal = false,
  children,
}: {
  readonly marker: ReactNode
  readonly eventCount: number
  readonly total: number
  readonly isTotal?: boolean
  readonly children: ReactNode
}) {
  return (
    <li className={isTotal ? 'studio-privacy-line studio-privacy-line-total' : 'studio-privacy-line'}>
      <span className="studio-privacy-marker" aria-hidden="true">
        {marker}
      </span>
      <span className="studio-privacy-label">{children}</span>
      <strong>{eventCount}</strong>
      <span className="studio-privacy-share">{formatShare(shareOf(eventCount, total))}</span>
    </li>
  )
}

function PrivacyReconciliation({ events }: { readonly events: GlobalEventTotals }) {
  if (events.status !== 'reconciled') {
    return (
      <div className="studio-breakdown-panel">
        <h3 className="studio-breakdown-title">Privacy reconciliation</h3>
        <p className="studio-privacy-note">
          Share is of the {events.visibleEventCount} visible events. A complete route total is not available for this
          window, so privacy-suppressed events can’t be counted. Visitor counts are not added across days.
        </p>
      </div>
    )
  }
  const { routeEventCount } = events
  return (
    <div className="studio-breakdown-panel" role="group" aria-label="Reconciliation to the route total">
      <h3 className="studio-breakdown-title">Privacy reconciliation</h3>
      <ReconciliationBar events={events} />
      <ul className="studio-privacy-lines">
        <PrivacyLine marker={<span className="studio-privacy-swatch" />} eventCount={events.visibleEventCount} total={routeEventCount}>
          Visible in event-kind rows ({countWithNoun(events.eventKinds.length, 'kind')})
        </PrivacyLine>
        <PrivacyLine marker={<GlobalIcon name="lock" />} eventCount={events.suppressedEventCount} total={routeEventCount}>
          Privacy-suppressed ({`< ${MINIMUM_VISITORS_PER_ROW} visitors`})
          <small>Counted in the route total, never named</small>
        </PrivacyLine>
        <PrivacyLine marker={null} eventCount={routeEventCount} total={routeEventCount} isTotal>
          Route total <code>{events.route}</code>
        </PrivacyLine>
      </ul>
      <p className="studio-privacy-note">
        Foggle Cloud drops any row seen by fewer than {MINIMUM_VISITORS_PER_ROW} visitors on a day. Privacy-suppressed is
        the route total minus the visible event kinds. Visitor counts are not added across days.
      </p>
    </div>
  )
}

function WidgetEventsLink({
  widgetId,
  label,
  onOpenLocalEvents,
}: {
  readonly widgetId: string
  readonly label: string
  readonly onOpenLocalEvents: ((widgetOrSlot: string | null) => void) | undefined
}) {
  if (onOpenLocalEvents === undefined) return null
  return (
    <button
      type="button"
      className="studio-activity-events-link"
      onClick={() => onOpenLocalEvents(widgetId)}
      aria-label={`See this browser’s events for ${label}`}
    >
      See events
      <GlobalIcon name="chevron" size={13} />
    </button>
  )
}

function WidgetActivityList({
  widgets,
  labelFor,
  onOpenLocalEvents,
}: {
  readonly widgets: GlobalWidgetTotals
  readonly labelFor: (widgetId: string) => string
  readonly onOpenLocalEvents: ((widgetOrSlot: string | null) => void) | undefined
}) {
  if (widgets.widgets.length === 0) return <p className="studio-privacy-note">No widget has published activity in this window.</p>
  return (
    <ol className="studio-activity-list">
      {widgets.widgets.map((widget) => (
        <li key={widget.name} className="studio-activity-row">
          <span className="studio-activity-name">
            <strong>{labelFor(widget.name)}</strong>
            <code>{widget.name}</code>
          </span>
          <svg className="studio-activity-bar" width="100%" height="8" aria-hidden="true" focusable="false">
            <rect width={percentWidth(widget.shareOfLargest)} height="8" rx="4" />
          </svg>
          <span className="studio-activity-count">{widget.eventCount}</span>
          <span className="studio-activity-share">{formatShare(widget.shareOfTotal)}</span>
          <WidgetEventsLink widgetId={widget.name} label={labelFor(widget.name)} onOpenLocalEvents={onOpenLocalEvents} />
        </li>
      ))}
    </ol>
  )
}

function localEventsCopy(localEventCount: number): string {
  if (localEventCount === 0) {
    return 'This browser has no captured events yet. Use the live demo in Personalized to record some.'
  }
  return `${countWithNoun(localEventCount, 'event')} captured in this browser, each with its full payload.`
}

function LocalEventsDrilldown({
  localEventCount,
  onOpenLocalEvents,
}: {
  readonly localEventCount: number
  readonly onOpenLocalEvents: (widgetOrSlot: string | null) => void
}) {
  return (
    <div className="studio-full-events-drilldown">
      <div className="studio-full-events-copy">
        <h3 className="studio-breakdown-title">Full event payloads</h3>
        <p className="studio-privacy-note">{localEventsCopy(localEventCount)}</p>
        <p className="studio-privacy-note">
          Global only receives daily totals from Foggle Cloud, so individual events stored by Foggle Cloud can’t be
          opened here yet.
        </p>
      </div>
      <button type="button" className="studio-switch-to-personalized-button" onClick={() => onOpenLocalEvents(null)}>
        Open all events in this browser
        <GlobalIcon name="chevron" size={13} />
      </button>
    </div>
  )
}

export function GlobalEventsBreakdown({
  totals,
  labelFor,
  onUsePersonalized,
  localEventCount,
  onOpenLocalEvents,
}: {
  readonly totals: GlobalOverallTotals
  readonly labelFor: (widgetId: string) => string
  readonly onUsePersonalized: () => void
  readonly localEventCount: number
  readonly onOpenLocalEvents: (widgetOrSlot: string | null) => void
}) {
  const { events, widgets } = totals
  const routeCount = events.route.split(', ').length
  return (
    <section className="studio-panel studio-breakdown" aria-label="Global aggregate breakdown and privacy reconciliation">
      <header className="studio-panel-head studio-panel-head-pad">
        <div>
          <h2 className="studio-panel-title">Aggregate breakdown</h2>
          <p className="studio-panel-sub">
            Global publishes totals, not individual events. This panel replaces the raw event stream and reconciles every
            event on <code>{events.route}</code>.
          </p>
        </div>
        <span className="studio-tag">Overall totals</span>
      </header>
      <div className="studio-breakdown-grid">
        <PrivacyReconciliation events={events} />
        <div className="studio-breakdown-panel" role="group" aria-label="Widget activity">
          <div className="studio-activity-head">
            <h3 className="studio-breakdown-title">Widget activity</h3>
            <span className="studio-activity-summary">
              {countWithNoun(widgets.visibleEventCount, 'visible widget event')} · {countWithNoun(routeCount, 'route')},{' '}
              <code>{events.route}</code>
            </span>
          </div>
          <WidgetActivityList
            widgets={widgets}
            labelFor={labelFor}
            onOpenLocalEvents={localEventCount > 0 ? onOpenLocalEvents : undefined}
          />
          <LocalEventsDrilldown localEventCount={localEventCount} onOpenLocalEvents={onOpenLocalEvents} />
          <div className="studio-switch-to-personalized">
            <span>Need individual timestamps or session traces?</span>
            <button type="button" className="studio-switch-to-personalized-button" onClick={onUsePersonalized}>
              Switch to Personalized
              <GlobalIcon name="chevron" size={13} />
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
