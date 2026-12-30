import { Fragment, type ReactNode } from 'react'
import { countWithNoun, type GlobalObservation, type ObservationSegment, type ObservationTopic } from './globalObservations.js'
import {
  MINIMUM_VISITORS_PER_ROW,
  formatShare,
  hasEventActivity,
  shareOf,
  type GlobalEventTotals,
  type GlobalOverallTotals,
  type GlobalWidgetTotals,
  type RankedEventTotal,
  type ReconciledEventTotals,
} from './globalOverallTotals.js'
import { GlobalIcon, type GlobalIconName } from './GlobalIcon.js'
import { hasGlobalActivity, type GlobalStudioDataset, type LiveGlobalLoadState, type StudioTab } from './studioDataset.js'
import {
  GlobalContextStrip,
  GlobalLoadingSkeleton,
  GlobalOverviewHifi,
  GlobalSuggestionsBento,
  HIGH_FIDELITY_TAB_SUBTITLES,
} from './StudioHighFidelityViews.js'

const TOPIC_ICONS: Record<ObservationTopic, GlobalIconName> = {
  'widget-activity': 'eye',
  'event-volume': 'bars',
  'privacy-coverage': 'lock',
  'page-speed': 'pulse',
}

export const GLOBAL_TAB_SUBTITLES: Record<StudioTab, string> = HIGH_FIDELITY_TAB_SUBTITLES

const UPDATED_AT_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
  timeZoneName: 'short',
})

function Identifier({ children }: { readonly children: string }) {
  return <code className="studio-overall-identifier">{children}</code>
}

function StatusPanel({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <section className="studio-panel studio-global-panel" aria-label="Global source">
      <h2>{title}</h2>
      {children}
    </section>
  )
}

function EmptyActivity({ onUsePersonalized }: { readonly onUsePersonalized: () => void }) {
  return (
    <StatusPanel title="No public activity is showing yet">
      <p>
        Totals appear here once at least {MINIMUM_VISITORS_PER_ROW} visitors have been active on the same day. Try
        Refresh in a minute or two.
      </p>
      <button type="button" className="studio-btn studio-btn-primary" onClick={onUsePersonalized}>
        Switch to Personalized
      </button>
    </StatusPanel>
  )
}

function ExplanatoryNote({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <section className="studio-overall-note" aria-label={label}>
      <GlobalIcon name="shield" size={16} />
      <p>{children}</p>
    </section>
  )
}

function RelativeBar({ shareOfLargest }: { readonly shareOfLargest: number }) {
  return (
    <svg className="studio-relative-bar" width="100%" height="8" aria-hidden="true" focusable="false">
      <rect width={`${(shareOfLargest * 100).toFixed(1)}%`} height="8" rx="4" />
    </svg>
  )
}

function CountCells({ eventCount, share }: { readonly eventCount: number; readonly share: number }) {
  return (
    <>
      <td className="studio-overall-count">{eventCount}</td>
      <td className="studio-overall-count studio-overall-share">{formatShare(share)}</td>
    </>
  )
}

function TotalsPanel({
  label,
  title,
  summary,
  columnTitle,
  rows,
  renderName,
  footer,
  children,
}: {
  readonly label: string
  readonly title: string
  readonly summary: ReactNode
  readonly columnTitle: string
  readonly rows: readonly RankedEventTotal[]
  readonly renderName: (name: string) => ReactNode
  readonly footer?: ReactNode
  readonly children?: ReactNode
}) {
  return (
    <section className="studio-panel" aria-label={label}>
      <header className="studio-overall-header">
        <div className="studio-overall-heading">
          <h2 className="studio-panel-title">{title}</h2>
          <span>Summed across the window, highest first</span>
        </div>
        <span className="studio-overall-summary">{summary}</span>
      </header>
      <table className="studio-overall-table">
        <thead>
          <tr>
            <th scope="col">{columnTitle}</th>
            <th scope="col" className="studio-overall-bar-cell">
              <span className="studio-visually-hidden">Relative events</span>
            </th>
            <th scope="col" className="studio-overall-count">Total events</th>
            <th scope="col" className="studio-overall-count">Share</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((total) => (
            <tr key={total.name}>
              <td>{renderName(total.name)}</td>
              <td className="studio-overall-bar-cell">
                <RelativeBar shareOfLargest={total.shareOfLargest} />
              </td>
              <CountCells eventCount={total.eventCount} share={total.shareOfTotal} />
            </tr>
          ))}
        </tbody>
        {footer}
      </table>
      {children}
    </section>
  )
}

function WidgetTotalsPanel({ widgets }: { readonly widgets: GlobalWidgetTotals }) {
  const widgetCount = widgets.widgets.length
  return (
    <TotalsPanel
      label="Overall widget totals"
      title="Widget totals"
      summary={`${countWithNoun(widgetCount, 'widget')} · ${countWithNoun(widgets.visibleEventCount, 'widget event')}`}
      columnTitle="Widget"
      rows={widgets.widgets}
      renderName={(name) => <Identifier>{name}</Identifier>}
      footer={
        <tfoot>
          <tr>
            <td>
              All visible widgets <span className="studio-no-wrap">({widgetCount})</span>
            </td>
            <td className="studio-overall-bar-cell" />
            <CountCells eventCount={widgets.visibleEventCount} share={shareOf(widgets.visibleEventCount, widgets.visibleEventCount)} />
          </tr>
        </tfoot>
      }
    >
      <div className="studio-overall-footnote">
        <GlobalIcon name="shield" />
        <div>
          Totals add up each widget’s published days, meaning days with at least {MINIMUM_VISITORS_PER_ROW} visitors.
          Share is of {widgets.visibleEventCount} visible widget events.
        </div>
      </div>
    </TotalsPanel>
  )
}

function ReconciliationRow({
  variant,
  eventCount,
  routeEventCount,
  children,
}: {
  readonly variant: 'visible' | 'suppressed' | 'total'
  readonly eventCount: number
  readonly routeEventCount: number
  readonly children: ReactNode
}) {
  return (
    <div className={`studio-reconciliation-row studio-reconciliation-row-${variant}`}>
      <span className="studio-reconciliation-label">{children}</span>
      <span className="studio-overall-count">{eventCount}</span>
      <span className="studio-overall-count studio-overall-share">{formatShare(shareOf(eventCount, routeEventCount))}</span>
    </div>
  )
}

function Reconciliation({ events }: { readonly events: ReconciledEventTotals }) {
  const { routeEventCount } = events
  return (
    <div className="studio-reconciliation" role="group" aria-label="Reconciliation to the route total">
      <ReconciliationRow variant="visible" eventCount={events.visibleEventCount} routeEventCount={routeEventCount}>
        Visible event kinds ({events.eventKinds.length})
      </ReconciliationRow>
      <ReconciliationRow variant="suppressed" eventCount={events.suppressedEventCount} routeEventCount={routeEventCount}>
        <GlobalIcon name="lock" /> Privacy-suppressed ({`< ${MINIMUM_VISITORS_PER_ROW} visitors`}){' '}
        <span className="studio-reconciliation-aside">· not in a visible event-kind row</span>
      </ReconciliationRow>
      <ReconciliationRow variant="total" eventCount={routeEventCount} routeEventCount={routeEventCount}>
        Route total <Identifier>{events.route}</Identifier>
      </ReconciliationRow>
    </div>
  )
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function EventTotalsPanel({ events }: { readonly events: GlobalEventTotals }) {
  const isReconciled = events.status === 'reconciled'
  return (
    <TotalsPanel
      label="Overall event-kind totals"
      title="Event-kind totals"
      summary={
        isReconciled ? (
          <>
            {countWithNoun(events.routeEventCount, 'event')} on <code>{events.route}</code>
          </>
        ) : (
          countWithNoun(events.visibleEventCount, 'visible event')
        )
      }
      columnTitle="Event kind"
      rows={events.eventKinds}
      renderName={(name) => <span className="studio-overall-kind">{capitalize(name)}</span>}
    >
      {isReconciled && <Reconciliation events={events} />}
    </TotalsPanel>
  )
}

function GlobalOverview({ totals, onUsePersonalized }: TabContentProps) {
  if (!hasEventActivity(totals.events) && totals.widgets.widgets.length === 0) return <EmptyActivity onUsePersonalized={onUsePersonalized} />
  return <GlobalOverviewHifi totals={totals} />
}

function GlobalLiveDemo(props: TabContentProps) {
  return (
    <>
      <ExplanatoryNote label="Where the live demo runs">
        <strong>The live demo runs in Personalized.</strong> Global shows overall totals across all visitors instead.
      </ExplanatoryNote>
      <GlobalOverview {...props} />
    </>
  )
}

interface TabContentProps {
  readonly totals: GlobalOverallTotals
  readonly observations: readonly GlobalObservation[]
  readonly onUsePersonalized: () => void
}

export type GlobalAnalyzeTab = 'suggestions' | 'widgets' | 'events'

export type RenderGlobalAnalyzeView = (tab: GlobalAnalyzeTab, load: LiveGlobalLoadState) => ReactNode

function liveTabContent(
  tab: StudioTab,
  load: LiveGlobalLoadState,
  renderAnalyzeView: RenderGlobalAnalyzeView,
  onUsePersonalized: () => void,
): ReactNode {
  if (!hasGlobalActivity(load)) return <EmptyActivity onUsePersonalized={onUsePersonalized} />
  if (tab === 'demo') return <GlobalLiveDemo {...load} onUsePersonalized={onUsePersonalized} />
  if (tab === 'overview') return <GlobalOverview {...load} onUsePersonalized={onUsePersonalized} />
  if (tab === 'suggestions') {
    const collectedSuggestions = load.audit.status === 'collected' ? renderAnalyzeView(tab, load) : null
    return <GlobalSuggestionsBento load={load} onUsePersonalized={onUsePersonalized} collectedSuggestions={collectedSuggestions} />
  }
  return renderAnalyzeView(tab, load)
}

export function GlobalFreshnessNote({ dataset }: { readonly dataset: GlobalStudioDataset }) {
  if (dataset.load.status !== 'live') return null
  const updatedAt = dataset.load.totals.latestUpdatedAtMilliseconds
  const lastUpdated = updatedAt > 0 ? `Last updated ${UPDATED_AT_FORMAT.format(new Date(updatedAt))}. ` : ''
  return <span className="studio-overall-freshness">{lastUpdated}New activity can take a minute or two to show up.</span>
}

export function GlobalStudioView({
  dataset,
  tab,
  onRefresh,
  onUsePersonalized,
  renderAnalyzeView,
}: {
  readonly dataset: GlobalStudioDataset
  readonly tab: StudioTab
  readonly onRefresh: () => void
  readonly onUsePersonalized: () => void
  readonly renderAnalyzeView: RenderGlobalAnalyzeView
}) {
  const { load } = dataset
  if (load.status === 'offline') {
    return (
      <StatusPanel title="Global is offline">
        <p>Global isn’t connected in this build yet, so there’s no public sample data to show. Personalized still uses this browser’s events.</p>
        <button type="button" className="studio-btn studio-btn-primary" onClick={onUsePersonalized}>
          Back to Personalized
        </button>
      </StatusPanel>
    )
  }
  if (load.status === 'loading') {
    return <GlobalLoadingSkeleton />
  }
  if (load.status === 'error') {
    return (
      <StatusPanel title="Couldn’t load public sample data">
        <p role="alert">{load.message}</p>
        <div className="studio-cloud-actions">
          <button type="button" className="studio-btn studio-btn-primary" onClick={onRefresh}>
            Refresh
          </button>
          <button type="button" className="studio-btn" onClick={onUsePersonalized}>
            Back to Personalized
          </button>
        </div>
      </StatusPanel>
    )
  }
  return (
    <div className="studio-stack studio-overall-stack studio-hifi-view">
      {load.totals.isTruncated && (
        <p className="studio-hifi-warning" role="status">
          The public response was cut short, so these totals may be incomplete.
        </p>
      )}
      {liveTabContent(tab, load, renderAnalyzeView, onUsePersonalized)}
    </div>
  )
}
