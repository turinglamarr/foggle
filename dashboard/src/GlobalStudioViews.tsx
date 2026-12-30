import { Fragment, type ReactNode } from 'react'
import { countWithNoun, type GlobalObservation, type ObservationSegment, type ObservationTopic } from './globalObservations.js'
import {
  MINIMUM_VISITORS_PER_ROW,
  formatShare,
  hasEventActivity,
  hasPublicActivity,
  shareOf,
  type GlobalEventTotals,
  type GlobalOverallTotals,
  type GlobalWidgetTotals,
  type RankedEventTotal,
  type ReconciledEventTotals,
} from './globalOverallTotals.js'
import type { GlobalStudioDataset, StudioTab } from './studioDataset.js'

const ICON_PATHS = {
  layers: (
    <>
      <path d="m10 2.8 7.2 3.8L10 10.4 2.8 6.6z" />
      <path d="m2.8 10.2 7.2 3.8 7.2-3.8M2.8 13.6 10 17.4l7.2-3.8" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="4.5" width="14" height="12" rx="2" />
      <path d="M3 8.5h14M7 3v3M13 3v3" />
    </>
  ),
  bars: <path d="M4 16V9M8 16V5M12 16v-4M16 16V7" />,
  refresh: (
    <>
      <path d="M16.5 10a6.5 6.5 0 1 1-1.9-4.6" />
      <path d="M16.8 3.4v3.4h-3.4" />
    </>
  ),
  shield: (
    <>
      <path d="M10 2.6 16.2 4.8v4.5c0 3.7-2.5 6.4-6.2 8.1-3.7-1.7-6.2-4.4-6.2-8.1V4.8z" />
      <path d="m7.2 9.9 2 1.9 3.6-3.9" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="9" width="12" height="8" rx="2" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 10S5.5 4.8 10 4.8 17.5 10 17.5 10 14.5 15.2 10 15.2 2.5 10 2.5 10z" />
      <circle cx="10" cy="10" r="2.2" />
    </>
  ),
  cursor: <path d="M5 3.5 15.5 9l-4.6 1.6L9 15.4z" />,
  pulse: <path d="M2.4 10.6h3.4L8 5.2l3.4 9.6 2-4.2h4.2" />,
} satisfies Record<string, ReactNode>

type GlobalIconName = keyof typeof ICON_PATHS

const TOPIC_ICONS: Record<ObservationTopic, GlobalIconName> = {
  'widget-activity': 'eye',
  'event-volume': 'bars',
  'privacy-coverage': 'lock',
  'page-speed': 'pulse',
}

const STAYS_IN_PERSONALIZED: readonly { readonly icon: GlobalIconName; readonly title: string; readonly detail: string }[] = [
  {
    icon: 'cursor',
    title: 'Per-widget click-through rate',
    detail: 'Widget rows combine impressions, interactions and loads.',
  },
  {
    icon: 'lock',
    title: `Rows under ${MINIMUM_VISITORS_PER_ROW} visitors`,
    detail: 'Dropped before publishing and never named.',
  },
  {
    icon: 'calendar',
    title: 'Raw event times and sessions',
    detail: 'Global only has totals. Personalized shows this browser’s events.',
  },
]

export const GLOBAL_TAB_SUBTITLES: Record<StudioTab, string> = {
  demo: 'Overall event and widget totals from public sample data.',
  overview: 'Overall event and widget totals from public sample data.',
  suggestions: 'Observations drawn only from public overall totals. Nothing is estimated.',
  widgets: 'Overall events per widget from public totals. Bundle sizes stay in Personalized.',
  events: 'Overall totals per event kind from public data. Raw event rows stay in Personalized.',
}

const UPDATED_AT_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
  timeZoneName: 'short',
})

function GlobalIcon({ name, size = 14 }: { readonly name: GlobalIconName; readonly size?: number }) {
  return (
    <svg
      className="studio-icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  )
}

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

function EmptyActivity() {
  return (
    <StatusPanel title="No public activity is showing yet">
      <p>
        Totals appear here once at least {MINIMUM_VISITORS_PER_ROW} visitors have been active on the same day. Try
        Refresh in a minute or two.
      </p>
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

function ScopeSummary({ totals, onRefresh }: { readonly totals: GlobalOverallTotals; readonly onRefresh: () => void }) {
  return (
    <section className="studio-scope-summary" aria-label="Global scope summary">
      <div className="studio-scope-summary-badges">
        <span className="studio-scope-summary-badge studio-scope-summary-badge-accent">
          <GlobalIcon name="layers" /> Global · All visitors · Overall totals
        </span>
        <span className="studio-scope-summary-badge">
          <GlobalIcon name="calendar" /> Window <strong>{totals.startDate}</strong> to <strong>{totals.endDate}</strong>
        </span>
        <span className="studio-scope-summary-badge">
          <GlobalIcon name="bars" /> Route <Identifier>{totals.events.route}</Identifier>
        </span>
      </div>
      <button type="button" className="studio-btn studio-scope-summary-refresh" onClick={onRefresh}>
        <GlobalIcon name="refresh" /> Refresh
      </button>
      {totals.isTruncated && (
        <p className="studio-scope-summary-warning" role="status">
          The public response was cut short, so these totals may be incomplete.
        </p>
      )}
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
          Share is of {widgets.visibleEventCount} visible widget events. Per-widget CTR stays in Personalized.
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

function EventReadingNote({ events }: { readonly events: GlobalEventTotals }) {
  const closing =
    'Visitor counts are not added across days, because the same visitor can return. Raw timestamps stay in Personalized.'
  if (events.status !== 'reconciled') {
    return (
      <ExplanatoryNote label="How to read this table">
        <strong>How to read this.</strong> Share is of the {events.visibleEventCount} visible events. A complete route
        total is not available for this window, so privacy-suppressed events can’t be counted. {closing}
      </ExplanatoryNote>
    )
  }
  return (
    <ExplanatoryNote label="How to read this table">
      <strong>How to read this.</strong> Share is of the {events.routeEventCount} route events. Foggle Cloud drops any
      row seen by fewer than {MINIMUM_VISITORS_PER_ROW} visitors on a day and never names the dropped rows, so
      Privacy-suppressed is the route total minus the visible event kinds. {closing}
    </ExplanatoryNote>
  )
}

function ObservationCopy({ segments }: { readonly segments: readonly ObservationSegment[] }) {
  return (
    <>
      {segments.map((segment, index) =>
        typeof segment === 'string' ? (
          <Fragment key={index}>{segment}</Fragment>
        ) : (
          <Identifier key={index}>{segment.identifier}</Identifier>
        ),
      )}
    </>
  )
}

function ObservationCard({ observation, position }: { readonly observation: GlobalObservation; readonly position: number }) {
  return (
    <article className="studio-sug studio-observation">
      <header className="studio-sug-head">
        <span className="studio-observation-topic">
          <GlobalIcon name={TOPIC_ICONS[observation.topic]} size={13} /> {observation.label}
        </span>
        <span className="studio-sug-rank">#{position}</span>
      </header>
      <h3 className="studio-sug-title">
        <ObservationCopy segments={observation.title} />
      </h3>
      <p className="studio-sug-detail">
        <ObservationCopy segments={observation.detail} />
      </p>
      <footer className="studio-sug-foot">
        <span className="studio-sug-alloc">From public totals · {observation.source}</span>
      </footer>
    </article>
  )
}

interface TabContentProps {
  readonly totals: GlobalOverallTotals
  readonly observations: readonly GlobalObservation[]
}

function GlobalWidgets({ totals }: TabContentProps) {
  if (totals.widgets.widgets.length === 0) return <EmptyActivity />
  return <WidgetTotalsPanel widgets={totals.widgets} />
}

function GlobalEvents({ totals }: TabContentProps) {
  if (!hasEventActivity(totals.events)) return <EmptyActivity />
  return (
    <>
      <EventTotalsPanel events={totals.events} />
      <EventReadingNote events={totals.events} />
    </>
  )
}

function GlobalSuggestions({ totals, observations }: TabContentProps) {
  if (observations.length === 0) return <EmptyActivity />
  return (
    <>
      <section className="studio-panel studio-observation-intro">
        <h2 className="studio-panel-title">Observations from overall totals</h2>
        <p className="studio-panel-sub">
          Each card uses totals across {totals.startDate} to {totals.endDate}. Cards describe what the totals show. They
          do not rank fixes, because Global has no CTR or bundle data.
        </p>
      </section>
      <div className="studio-observation-grid">
        {observations.map((observation, index) => (
          <ObservationCard key={observation.topic} observation={observation} position={index + 1} />
        ))}
      </div>
      <section className="studio-panel studio-personalized-only" aria-label="What stays in Personalized">
        <header className="studio-panel-head studio-panel-head-pad">
          <div>
            <h2 className="studio-panel-title">What stays in Personalized</h2>
            <p className="studio-panel-sub">
              These need data that Foggle Cloud does not publish. They are not missing because of an error.
            </p>
          </div>
        </header>
        <ul className="studio-personalized-only-list">
          {STAYS_IN_PERSONALIZED.map((item) => (
            <li key={item.title}>
              <GlobalIcon name={item.icon} size={16} />
              <div>
                <strong>{item.title}</strong>
                <span>{item.detail}</span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function GlobalOverview({ totals }: TabContentProps) {
  if (!hasEventActivity(totals.events) && totals.widgets.widgets.length === 0) return <EmptyActivity />
  return (
    <>
      {hasEventActivity(totals.events) && <EventTotalsPanel events={totals.events} />}
      {totals.widgets.widgets.length > 0 && <WidgetTotalsPanel widgets={totals.widgets} />}
    </>
  )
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

const GLOBAL_TAB_CONTENT: Record<StudioTab, (props: TabContentProps) => ReactNode> = {
  demo: GlobalLiveDemo,
  overview: GlobalOverview,
  suggestions: GlobalSuggestions,
  widgets: GlobalWidgets,
  events: GlobalEvents,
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
}: {
  readonly dataset: GlobalStudioDataset
  readonly tab: StudioTab
  readonly onRefresh: () => void
  readonly onUsePersonalized: () => void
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
    return (
      <StatusPanel title="Loading public sample data">
        <p>Getting the last 7 days of public sample data from Foggle Cloud.</p>
      </StatusPanel>
    )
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
  const TabContent = GLOBAL_TAB_CONTENT[tab]
  return (
    <div className="studio-stack studio-overall-stack">
      <ScopeSummary totals={load.totals} onRefresh={onRefresh} />
      {hasPublicActivity(load.totals) ? <TabContent totals={load.totals} observations={load.observations} /> : <EmptyActivity />}
    </div>
  )
}
