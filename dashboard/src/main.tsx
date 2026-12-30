import { Fragment, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { analyze, createAgentPlan, renderAgentBrief, suggestWidgets } from '@foggle/audit'
import type {
  AuditReport,
  EsbuildMetafile,
  Suggestion,
  SuggestionKind,
  Verdict,
  WidgetMapping,
  WidgetReport,
} from '@foggle/audit'
import type { FoggleEventV2 } from '@foggle/core'
import { toWebEventView } from '@foggle/web'
import type { FoggleEventKind, WebEventView } from '@foggle/web'

type FoggleEvent = WebEventView

function asViews(events: readonly FoggleEventV2[]): FoggleEvent[] {
  return events.map(toWebEventView)
}
import { WIDGET_LABELS } from '../../demo/src/config'
import { DemoExperience } from '../../demo/src/experience'
import { cloudConfigFromDefines, loadCloudConfig } from '../../demo/src/cloudConfig'
import type { CloudConfig } from '../../demo/src/cloudConfig'
import { useLiveDemo } from '../../demo/src/useLiveDemo'
import type { DemoController } from '../../demo/src/useLiveDemo'
import { EventPayloadDisclosure, EventPayloadInspector } from '../../demo/src/EventPayloadInspector'
import {
  countPayloadFields,
  eventSlotId,
  formatPreviewValue,
  matchesWidgetOrSlot,
  metadataPreview,
} from '../../demo/src/eventPayload'
import { GLOBAL_TAB_SUBTITLES, GlobalFreshnessNote, GlobalStudioView } from './GlobalStudioViews'
import { GlobalContextStrip, GlobalEventsHifiHero, GlobalWidgetsHifiTable } from './StudioHighFidelityViews'
import './studio-hifi.css'
import type { GlobalAnalyzeTab } from './GlobalStudioViews'
import {
  CoverageNoticeBanner,
  GlobalEventKindCount,
  GlobalEventsBreakdown,
  GlobalSuggestionsHint,
  WithheldEngagementCells,
  WithheldVerdict,
  globalEventsNote,
  withheldPresentationFor,
} from './GlobalParityPanels'
import type { WithheldPresentation } from './GlobalParityPanels'
import { NO_PUBLISHED_WIDGETS_TITLE, suggestionsCoverageNotice, widgetsCoverageNotice } from './globalCoverageCopy'
import { totalEventCount } from './globalOverallTotals'
import type { GlobalOverallTotals } from './globalOverallTotals'
import { INTENT_BYTES, LAZY_BYTES, MIN_BYTES, MIN_CTR, MIN_IMPRESSIONS, studioAuditSettings } from './studioAuditSettings'
import { fetchRollups } from './rollups'
import {
  INITIAL_STUDIO_NAVIGATION,
  globalLoadStateFor,
  globalLoadStateFromResult,
  navigationBadgesFor,
  selectStudioDataset,
  studioNavigationReducer,
} from './studioDataset'
import type { GlobalLoadState, GlobalStudioDataset, LiveGlobalLoadState, StudioDataset, StudioScope as Scope, StudioTab as Tab } from './studioDataset'
import '../../demo/src/styles.css'
import './styles.css'

/* ------------------------------------------------------------------ */
/* Injected by dashboard/build.mjs from the real esbuild metafile      */
/* ------------------------------------------------------------------ */

const METAFILE = JSON.parse(__DEMO_METAFILE__) as EsbuildMetafile
const WIDGET_MAP = JSON.parse(__DEMO_WIDGET_MAP__) as WidgetMapping[]
const BUILD_ID = __DEMO_BUILD_ID__

const AUDIT_SETTINGS = studioAuditSettings(METAFILE, WIDGET_MAP)
const GLOBAL_BRIEF_NOTES = [
  'Global scope: usage covers all visitors and all builds in the published window. Withheld usage is unknown, not zero.',
]

const FEED_FLUSH_MS = 300

/* ------------------------------------------------------------------ */
/* Static vocabulary                                                   */
/* ------------------------------------------------------------------ */

type SuggestionFilter = 'all' | SuggestionKind

const VERDICTS: Verdict[] = ['defer', 'split', 'keep', 'insufficient-data']

const VERDICT_LABEL: Record<Verdict, string> = {
  defer: 'Defer',
  split: 'Split first',
  keep: 'Keep',
  'insufficient-data': 'Insufficient data',
}

const VERDICT_BLURB: Record<Verdict, string> = {
  defer: 'Large and rarely used; defer it',
  split: 'Co-bundled; split before deferring',
  keep: 'Stays in the main bundle',
  'insufficient-data': 'Not enough impressions yet',
}

const SUGGESTION_KINDS: SuggestionKind[] = ['split', 'defer', 'lazy-load', 'collect-data', 'keep']

const KIND_LABEL: Record<SuggestionKind, string> = {
  split: 'Split first',
  defer: 'Defer',
  'lazy-load': 'Lazy load',
  'collect-data': 'Measure',
  keep: 'Keep',
}

const KIND_NOUN: Record<SuggestionKind, string> = {
  split: 'split-first',
  defer: 'defer',
  'lazy-load': 'lazy-load',
  'collect-data': 'measurement',
  keep: 'keep',
}

const LOAD_CHIP: Record<string, { label: string; icon: IconName }> = {
  eager: { label: 'Eager', icon: 'bolt' },
  visible: { label: 'Visible', icon: 'eye' },
  intent: { label: 'On intent', icon: 'cursor' },
  idle: { label: 'On idle', icon: 'clock' },
}

function loadChip(mode: string): { label: string; icon: IconName } {
  return LOAD_CHIP[mode] ?? { label: mode, icon: 'eye' }
}

type Priority = Suggestion['priority']

const PRIORITY_LABEL: Record<Priority, string> = {
  high: 'High priority',
  medium: 'Medium priority',
  low: 'Low priority',
}

const KIND_ICON: Record<SuggestionKind, IconName> = {
  split: 'split',
  defer: 'clock',
  'lazy-load': 'eye',
  'collect-data': 'bars',
  keep: 'check',
}

const VERDICT_ICON: Record<Verdict, IconName> = {
  defer: 'clock',
  split: 'split',
  keep: 'check',
  'insufficient-data': 'bars',
}

const EVENT_KIND_ICON: Record<FoggleEventKind, IconName> = {
  impression: 'eye',
  interaction: 'cursor',
  navigation: 'compass',
  load: 'download',
  error: 'alert',
  vital: 'pulse',
}

const GLOBAL_EVENT_KIND_TILE_ORDER: FoggleEventKind[] = ['impression', 'navigation', 'load', 'interaction', 'vital', 'error']

const EVENT_KINDS: FoggleEventKind[] = [
  'impression',
  'interaction',
  'navigation',
  'load',
  'error',
  'vital',
]

const EVENT_KIND_LABEL: Record<FoggleEventKind, string> = {
  impression: 'Impression',
  interaction: 'Interaction',
  navigation: 'Navigation',
  load: 'Load',
  error: 'Error',
  vital: 'Vital',
}

const VIEW_META: Record<Tab, { label: string; title: string; subtitle: string }> = {
  demo: {
    label: 'Live demo',
    title: 'Live demo',
    subtitle: 'The real Northstar widget app. Every impression, click, load and vital feeds the studio.',
  },
  overview: {
    label: 'Overview',
    title: 'Overview',
    subtitle: 'Bundle bytes, live engagement and next steps, computed in this browser.',
  },
  suggestions: {
    label: 'Suggestions',
    title: 'Suggestions',
    subtitle: 'Ranked actions derived live from the widget audit and current usage.',
  },
  widgets: {
    label: 'Widgets',
    title: 'Widgets',
    subtitle: 'Byte allocation from the real esbuild metafile, joined to live usage.',
  },
  events: {
    label: 'Events',
    title: 'Events',
    subtitle: `Raw foggle events captured in this browser and flushed every ${FEED_FLUSH_MS}ms.`,
  },
}

type IconName =
  | 'demo'
  | 'overview'
  | 'suggestions'
  | 'widgets'
  | 'events'
  | 'reset'
  | 'arrow'
  | 'check'
  | 'close'
  | 'bolt'
  | 'split'
  | 'clock'
  | 'eye'
  | 'bars'
  | 'cursor'
  | 'save'
  | 'link'
  | 'pulse'
  | 'cube'
  | 'shield'
  | 'compass'
  | 'download'
  | 'alert'
  | 'list'
  | 'layers'
  | 'package'

const ICON_PATHS: Record<IconName, ReactNode> = {
  demo: (
    <>
      <rect x="2.8" y="3.8" width="14.4" height="12.4" rx="3.2" />
      <path d="M8.4 7.4 12.8 10l-4.4 2.6z" />
    </>
  ),
  overview: (
    <>
      <rect x="3" y="3" width="6" height="6" rx="1.6" />
      <rect x="11" y="3" width="6" height="4" rx="1.6" />
      <rect x="11" y="9" width="6" height="8" rx="1.6" />
      <rect x="3" y="11" width="6" height="6" rx="1.6" />
    </>
  ),
  suggestions: (
    <>
      <path d="M11.2 2.4 4.4 11h4.8l-.6 6.6L15.6 9h-4.9z" />
    </>
  ),
  widgets: (
    <>
      <path d="M10 2.6 16.8 6v8L10 17.4 3.2 14V6z" />
      <path d="M3.2 6 10 9.5 16.8 6M10 9.5v7.9" />
    </>
  ),
  events: (
    <>
      <path d="M2.4 10.6h3.4L8 5.2l3.4 9.6 2-4.2h4.2" />
    </>
  ),
  reset: (
    <>
      <path d="M4 10a6 6 0 1 0 1.9-4.4" />
      <path d="M3.8 3.4v3.4h3.4" />
    </>
  ),
  arrow: <path d="M7.5 5 12.5 10l-5 5" />,
  check: <path d="M4.5 10.5 8.2 14l7.3-8" />,
  close: <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />,
  bolt: <path d="M10.8 2.6 4.6 10.8h4.6l-.6 6.6 6.2-8.2h-4.6z" />,
  split: (
    <>
      <circle cx="5.6" cy="15.2" r="2.1" />
      <circle cx="14.4" cy="15.2" r="2.1" />
      <path d="M7.2 13.7 15.4 3.4M12.8 13.7 4.6 3.4" />
    </>
  ),
  clock: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6.2v4.2l2.7 1.6" />
    </>
  ),
  eye: (
    <>
      <path d="M2.2 10s3-5.1 7.8-5.1 7.8 5.1 7.8 5.1-3 5.1-7.8 5.1S2.2 10 2.2 10Z" />
      <circle cx="10" cy="10" r="2.4" />
    </>
  ),
  bars: <path d="M5 16.4v-5.2M10 16.4V3.8M15 16.4V9" />,
  cursor: <path d="M4.8 3.2 15.4 9.6l-4.6 1.2-2.2 4.6z" />,
  save: <path d="M10 3.6v10.8M5.9 10.4 10 14.5l4.1-4.1" />,
  link: (
    <>
      <path d="M8.5 11.5a3.3 3.3 0 0 0 4.7 0l2.1-2.1a3.3 3.3 0 0 0-4.7-4.7l-.9.9" />
      <path d="M11.5 8.5a3.3 3.3 0 0 0-4.7 0l-2.1 2.1a3.3 3.3 0 0 0 4.7 4.7l.9-.9" />
    </>
  ),
  pulse: <path d="M2.4 10.6h3.4L8 5.2l3.4 9.6 2-4.2h4.2" />,
  cube: (
    <>
      <path d="M10 2.6 16.8 6v8L10 17.4 3.2 14V6z" />
      <path d="M3.2 6 10 9.5 16.8 6M10 9.5v7.9" />
    </>
  ),
  shield: (
    <>
      <path d="M10 2.6 16.2 4.8v4.5c0 3.7-2.5 6.4-6.2 8.1-3.7-1.7-6.2-4.4-6.2-8.1V4.8z" />
      <path d="m7.2 9.9 2 1.9 3.6-3.9" />
    </>
  ),
  compass: (
    <>
      <circle cx="10" cy="10" r="7" />
      <path d="m12.9 7.1-1.7 4.1-4.1 1.7 1.7-4.1z" />
    </>
  ),
  download: (
    <>
      <path d="M10 3.4v8.8M6.3 8.8 10 12.5l3.7-3.7M4 16.6h12" />
    </>
  ),
  alert: (
    <>
      <path d="M10 3.2 17.2 16.2H2.8z" />
      <path d="M10 8v3.6M10 14v.2" />
    </>
  ),
  list: (
    <>
      <path d="M7.2 5.4h9.6M7.2 10h9.6M7.2 14.6h9.6" />
      <path d="M3.6 5.4h.01M3.6 10h.01M3.6 14.6h.01" />
    </>
  ),
  layers: (
    <>
      <path d="m10 2.8 7.2 3.8L10 10.4 2.8 6.6z" />
      <path d="m2.8 10.2 7.2 3.8 7.2-3.8M2.8 13.6 10 17.4l7.2-3.8" />
    </>
  ),
  package: (
    <>
      <rect x="3" y="6.4" width="14" height="10.2" rx="2" />
      <path d="M2.6 3.6h14.8v2.8H2.6zM8 10.2h4" />
    </>
  ),
}

function Icon({
  name,
  size = 16,
  strokeWidth = 1.7,
}: {
  name: IconName
  size?: number
  strokeWidth?: number
}) {
  return (
    <svg
      className="studio-icon"
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name]}
    </svg>
  )
}

/** Quiet priority indicator: high = two filled bars, medium = one filled + one muted, low = muted bar. */
function PriorityIcon({ priority }: { priority: Priority }) {
  return (
    <svg
      className="studio-icon studio-priority-icon"
      width="12"
      height="12"
      viewBox="0 0 12 12"
      aria-hidden="true"
    >
      <rect
        x="1.4"
        y="6.4"
        width="3.2"
        height="4.6"
        rx="1"
        fill="currentColor"
      />
      <rect
        x="7.4"
        y="1.4"
        width="3.2"
        height="9.6"
        rx="1"
        fill="currentColor"
        opacity={priority === 'high' ? 1 : 0.3}
      />
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Formatters                                                          */
/* ------------------------------------------------------------------ */

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return 'n/a'
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(2)} MB`
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} kB`
  return `${Math.round(bytes)} B`
}

function formatPct(value: number | undefined): string {
  return value === undefined ? 'n/a' : `${(value * 100).toFixed(2)}%`
}

function formatCount(value: number | undefined): string {
  if (value === undefined) return 'n/a'
  if (Number.isInteger(value)) return String(value)
  return Math.abs(value - Math.round(value)) < 1e-9 ? String(Math.round(value)) : value.toFixed(1)
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

function formatDateTime(ts: number): string {
  return new Date(ts).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

function widgetLabel(id: string): string {
  return WIDGET_LABELS[id] ?? id
}

function shortOutput(path: string): string {
  const parts = path.split('/')
  return parts[parts.length - 1] ?? path
}

function pctOf(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0
  return Math.max(1.5, Math.min(100, (value / max) * 100))
}

/* ------------------------------------------------------------------ */
/* Event helpers                                                       */
/* ------------------------------------------------------------------ */

function countEvents(events: FoggleEvent[]): Record<FoggleEventKind, number> {
  const counts: Record<FoggleEventKind, number> = {
    impression: 0,
    interaction: 0,
    navigation: 0,
    load: 0,
    error: 0,
    vital: 0,
  }
  for (const event of events) {
    if (event.kind !== undefined && event.kind in counts) counts[event.kind] += 1
  }
  return counts
}

function formatVitalReading(event: FoggleEvent): string {
  if (event.value === undefined) return event.metric ?? 'vital'
  const value =
    event.metric === 'CLS' ? event.value.toFixed(3) : `${Math.round(event.value)} ms`
  return `${event.metric ?? 'vital'} ${value}`
}

interface EventToken {
  label: string
  value: string
}

function eventTokens(event: FoggleEvent): EventToken[] {
  const tokens: EventToken[] = []
  const push = (label: string, value: string | number | undefined) => {
    if (value !== undefined && value !== '') tokens.push({ label, value: String(value) })
  }
  if (event.kind === undefined) return tokens
  switch (event.kind) {
    case 'impression':
      push('pos', event.position)
      push('load', event.loadMode)
      push('bucket', event.bucket)
      break
    case 'interaction':
      push('type', event.interactionType ?? 'click')
      push('pos', event.position)
      push('bucket', event.bucket)
      break
    case 'navigation':
      push('bucket', event.bucket)
      break
    case 'load':
      push('remote', event.remote)
      push('status', event.remoteStatus)
      push('loadMs', event.loadMs !== undefined ? `${event.loadMs}ms` : undefined)
      push('load', event.loadMode)
      push('error', event.error)
      break
    case 'error':
      push('remote', event.remote)
      push('error', event.error)
      push('load', event.loadMode)
      break
    case 'vital':
      tokens.push({ label: 'reading', value: formatVitalReading(event) })
      push('rating', event.rating)
      break
    default: {
      const exhaustive: never = event.kind
      throw new Error(`foggle: unexpected event kind "${String(exhaustive)}"`)
    }
  }
  if (event.redacted?.length) push('redacted', event.redacted.join(', '))
  return tokens
}

function storedEventFor(storedById: ReadonlyMap<string, FoggleEventV2>, view: FoggleEvent): FoggleEventV2 {
  return storedById.get(view.id) ?? { id: view.id, ts: view.ts, v: 2, event: view.event }
}

function slotToken(slot: string | undefined): EventToken[] {
  if (slot === undefined) return []
  return [{ label: 'slot', value: slot }]
}

function EventDetail({ event, stored }: { event: FoggleEvent; stored: FoggleEventV2 }) {
  const tokens = [...eventTokens(event), ...slotToken(eventSlotId(stored))]
  const preview = metadataPreview(stored)
  return (
    <div className="studio-ev-tokens">
      {tokens.length === 0 && preview.shown.length === 0 && <span className="studio-muted">n/a</span>}
      {tokens.map((token, index) => (
        <span className="studio-ev-token" key={`${token.label}-${index}`}>
          <em>{token.label}</em>
          {token.value}
        </span>
      ))}
      {preview.shown.map((entry) => (
        <span className="studio-ev-token studio-ev-token-metadata" key={`metadata-${entry.name}`} title={`${entry.name}: ${formatPreviewValue(entry.value)}`}>
          <em>{entry.name}</em>
          {formatPreviewValue(entry.value)}
        </span>
      ))}
      {preview.hiddenCount > 0 && (
        <span className="studio-ev-token studio-ev-token-more">+{preview.hiddenCount} more metadata</span>
      )}
      <span className="studio-ev-field-count">{countPayloadFields(stored)} fields</span>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Small building blocks                                               */
/* ------------------------------------------------------------------ */

function EmptyStateMark({ mascot, icon }: { mascot: boolean; icon: IconName }) {
  if (mascot) {
    return (
      <img
        className="studio-empty-foggy"
        src="./brand/foggle-mascot-v2-c.svg"
        width={64}
        height={64}
        alt=""
        aria-hidden="true"
        loading="lazy"
      />
    )
  }
  return (
    <span className="studio-empty-icon" aria-hidden="true">
      <Icon name={icon} size={18} />
    </span>
  )
}

function EmptyState({
  icon = 'events',
  mascot = false,
  title,
  children,
  action,
}: {
  icon?: IconName
  mascot?: boolean
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="studio-empty">
      <EmptyStateMark mascot={mascot} icon={icon} />
      <div className="studio-empty-copy">
        <strong>{title}</strong>
        <p>{children}</p>
      </div>
      {action && <div className="studio-empty-action">{action}</div>}
    </div>
  )
}

function MetricCard({
  icon,
  label,
  value,
  note,
  foot,
}: {
  icon: IconName
  label: string
  value: string
  note: string
  foot: string
}) {
  return (
    <article className="studio-metric">
      <div className="studio-metric-head">
        <span className="studio-metric-icon" aria-hidden="true">
          <Icon name={icon} size={16} />
        </span>
        <span className="studio-metric-label">{label}</span>
      </div>
      <strong className="studio-metric-value">{value}</strong>
      <span className="studio-metric-note">{note}</span>
      <span className="studio-metric-foot">{foot}</span>
    </article>
  )
}

function prioritySummary(suggestions: Suggestion[]): string {
  const high = suggestions.filter((item) => item.priority === 'high').length
  const medium = suggestions.filter((item) => item.priority === 'medium').length
  const low = suggestions.filter((item) => item.priority === 'low').length
  return `${high} high · ${medium} medium · ${low} low`
}

/* ------------------------------------------------------------------ */
/* Sidebar + topbar                                                    */
/* ------------------------------------------------------------------ */

interface NavItem {
  id: Tab
  icon: IconName
  badge?: number
}

const NAV_GROUPS: Array<{ label: string; items: Array<{ id: Tab; icon: IconName }> }> = [
  {
    label: 'Workspace',
    items: [
      { id: 'demo', icon: 'demo' },
      { id: 'overview', icon: 'overview' },
    ],
  },
  {
    label: 'Analyze',
    items: [
      { id: 'suggestions', icon: 'suggestions' },
      { id: 'widgets', icon: 'widgets' },
      { id: 'events', icon: 'events' },
    ],
  },
]

function Sidebar({
  tab,
  dataset,
  onScopeChange,
  onSelectTab,
  controller,
  onReset,
}: {
  tab: Tab
  dataset: StudioDataset
  onScopeChange: (scope: Scope) => void
  onSelectTab: (tab: Tab) => void
  controller: DemoController
  onReset: () => void
}) {
  const { scope } = dataset
  const badges = navigationBadgesFor(dataset)
  const consent = controller.consent

  return (
    <aside className="studio-sidebar">
      <div className="studio-brand">
        <img
          className="studio-brand-mark"
          src="./brand/foggle-icon-a.svg"
          width={30}
          height={30}
          alt=""
          aria-hidden="true"
        />
        <span className="studio-brand-name">foggle</span>
        <span className="studio-brand-pill">Studio</span>
      </div>

      <div
        className="studio-workspace"
        title="Workspace feeding this studio. Scope chooses which data the live demo and report read."
      >
        <div className="studio-workspace-row">
          <span className="studio-workspace-mark" aria-hidden="true">
            N
          </span>
          <span className="studio-workspace-text">
            <span className="studio-workspace-label">Workspace</span>
            <strong className="studio-workspace-name">Northstar</strong>
          </span>
          <span className="studio-workspace-tag">demo</span>
        </div>
        <div className="studio-scope" role="group" aria-label="Data scope">
          <button
            type="button"
            className={`studio-scope-option${scope === 'personalized' ? ' is-active' : ''}`}
            aria-pressed={scope === 'personalized'}
            title="This browser's data: local stats, events and resolved order"
            onClick={() => onScopeChange('personalized')}
          >
            Personalized
          </button>
          <button
            type="button"
            className={`studio-scope-option${scope === 'global' ? ' is-active' : ''}`}
            aria-pressed={scope === 'global'}
            title="Global: public sample usage from Foggle Cloud"
            onClick={() => onScopeChange('global')}
          >
            Global
          </button>
        </div>
      </div>

      <nav className="studio-nav" aria-label="Studio sections">
        {NAV_GROUPS.map((group) => (
          <div className="studio-nav-group" key={group.label}>
            <span className="studio-nav-label">{group.label}</span>
            <ul className="studio-nav-list">
              {group.items.map((item) => {
                const active = tab === item.id
                const badge = badges[item.id]
                const navItem: NavItem = { ...item, badge }
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`studio-nav-item${active ? ' is-active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onSelectTab(item.id)}
                    >
                      <Icon name={navItem.icon} size={17} />
                      <span className="studio-nav-text">{VIEW_META[item.id].label}</span>
                      {navItem.badge !== undefined && (
                        <span className="studio-nav-badge">{navItem.badge}</span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      {scope === 'personalized' ? (
        <section className="studio-capture" aria-label="Event capture controls">
          <div className="studio-capture-head">
            <div className="studio-capture-titles">
              <span className="studio-capture-title">
                <Icon name="shield" size={14} />
                Event capture
              </span>
              <span
                className={`studio-capture-status${consent ? ' is-on' : ' is-off'}`}
                role="status"
              >
                <i className="studio-dot" aria-hidden="true" />
                {consent ? 'Consent on' : 'Consent off'}
              </span>
            </div>
            <label className="studio-switch">
              <input
                type="checkbox"
                role="switch"
                checked={consent}
                onChange={(event) => controller.setConsent(event.target.checked)}
                aria-label="Event capture"
              />
              <span className="studio-switch-track" aria-hidden="true">
                <span className="studio-switch-thumb" />
              </span>
            </label>
          </div>

          <div className="studio-capture-build">
            <span className="studio-capture-build-label">
              <Icon name="cube" size={12} />
              Build
            </span>
            <code>{BUILD_ID}</code>
          </div>

          <div className="studio-capture-actions">
            <button
              type="button"
              className="studio-rail-btn studio-rail-btn-quiet"
              title="Clear all demo data and settings"
              onClick={onReset}
            >
              <Icon name="reset" size={13} />
              Reset demo
            </button>
          </div>

          <p className="studio-capture-note">
            <i aria-hidden="true" />
            {FEED_FLUSH_MS}ms flush · local only
          </p>
        </section>
      ) : (
        <section className="studio-capture" aria-label="Global scope controls">
          <div className="studio-capture-head">
            <div className="studio-capture-titles">
              <span className="studio-capture-title">
                <Icon name="layers" size={14} />
                Global source
              </span>
              <span className="studio-capture-status" role="status">
                <i className="studio-dot" aria-hidden="true" />
                Public sample data
              </span>
            </div>
          </div>
          <p className="studio-capture-note">
            <i aria-hidden="true" />
            Session and reset controls apply to Personalized only
          </p>
        </section>
      )}
    </aside>
  )
}

function Topbar({
  tab,
  scope,
  controller,
  events,
  fromThisBuild,
  notice,
  globalDataset,
  onRefreshGlobal,
}: {
  tab: Tab
  scope: Scope
  controller: DemoController
  events: FoggleEvent[]
  fromThisBuild: number
  notice: string | null
  globalDataset: GlobalStudioDataset
  onRefreshGlobal: () => void
}) {
  const meta = VIEW_META[tab]
  const subtitle = scope === 'global' ? GLOBAL_TAB_SUBTITLES[tab] : meta.subtitle
  const consent = controller.consent
  return (
    <header className="studio-topbar">
      <div className="studio-topbar-head">
        <h1 className="studio-topbar-title">{meta.title}</h1>
        <p className="studio-topbar-sub">{subtitle}</p>
      </div>
      <div className="studio-topbar-chips">
        {notice && (
          <span className="studio-chip studio-chip-notice" role="status" aria-live="polite">
            <Icon name="check" size={13} />
            {notice}
          </span>
        )}
        {scope === 'personalized' && (
          <span
            className={`studio-chip studio-chip-status${consent ? ' is-live' : ' is-paused'}`}
            title={
              consent
                ? 'Consent is on: events are buffered and flushed every 300ms'
                : 'Consent is off: no events are buffered or sent'
            }
          >
            <Icon name="pulse" size={13} />
            {consent ? 'Live' : 'Paused'}
          </span>
        )}
        {scope === 'personalized' ? (
          <span
            className="studio-chip studio-chip-quiet"
            title="Events persisted in this browser, and how many carry this build id"
          >
            <Icon name="list" size={13} />
            <strong>{events.length}</strong> events
            <span className="studio-chip-sep" aria-hidden="true">
              ·
            </span>
            {fromThisBuild} from this build
          </span>
        ) : globalDataset.load.status === 'live' ? (
          <GlobalContextStrip load={globalDataset.load} onRefresh={onRefreshGlobal} />
        ) : (
          <span className="studio-chip studio-chip-quiet" title="Global shows public sample usage from Foggle Cloud">
            <Icon name="layers" size={13} />
            Global · Foggle Cloud
          </span>
        )}
        {scope === 'personalized' && (
        <span className="studio-chip studio-chip-build" title="Build id attached to every emitted event">
          <Icon name="cube" size={13} />
          <span className="studio-chip-label">Build</span>
          <code>{BUILD_ID}</code>
        </span>
        )}
      </div>
    </header>
  )
}

/* ------------------------------------------------------------------ */
/* Overview                                                            */
/* ------------------------------------------------------------------ */

function remoteState(events: FoggleEvent[]): { label: string; note: string; foot: string } {
  const loads = events.filter((event) => event.kind === 'load' || event.kind === 'error')
  const last = loads[loads.length - 1]
  if (!last) {
    return {
      label: 'Idle',
      note: 'No remote fetch yet · help.link loads through loadWidget',
      foot: 'remote support · status comes from load events',
    }
  }
  const status = last.remoteStatus ?? (last.kind === 'error' ? 'error' : undefined)
  const label =
    status === 'ok'
      ? 'Ready'
      : status === 'timeout'
        ? 'Timed out'
        : status === 'error'
          ? 'Failed'
          : 'Loaded'
  const timing = last.loadMs !== undefined ? ` in ${last.loadMs} ms` : ''
  const note =
    status === 'error'
      ? `${last.widget ?? 'help.link'} failed: ${last.error ?? 'remote error'}`
      : `${last.widget ?? 'help.link'} · ${status ?? 'load'}${timing} · ${loads.length} load event${loads.length === 1 ? '' : 's'}`
  return {
    label,
    note,
    foot: last.remote ? `remote ${last.remote} · last load event` : 'last load event',
  }
}

function vitalState(events: FoggleEvent[]): { note: string; foot: string } {
  const vitals = events.filter((event) => event.kind === 'vital')
  const last = vitals[vitals.length - 1]
  if (!last) {
    return {
      note: 'Flushed on hide · LCP, INP, CLS, TTFB, FCP, TBT',
      foot: 'web-vitals observer attached while the demo is mounted',
    }
  }
  return {
    note: `Latest ${formatVitalReading(last)}${last.rating ? ` · ${last.rating}` : ''}`,
    foot: `${vitals.length} vital event${vitals.length === 1 ? '' : 's'} · flushed on hide`,
  }
}

function OverviewView({
  report,
  suggestions,
  events,
  storedEvents,
  consent,
  onOpenDemo,
  onOpenSuggestions,
  onOpenEvents,
}: {
  report: AuditReport
  suggestions: Suggestion[]
  events: FoggleEvent[]
  storedEvents: readonly FoggleEventV2[]
  consent: boolean
  onOpenDemo: () => void
  onOpenSuggestions: (filter: SuggestionFilter) => void
  onOpenEvents: () => void
}) {
  const totals = report.totals
  const counts = useMemo(() => countEvents(events), [events])
  const fromThisBuild = useMemo(
    () => events.filter((event) => event.buildId === BUILD_ID).length,
    [events],
  )
  const lastEvent = events.length > 0 ? events[events.length - 1] : undefined
  const remote = useMemo(() => remoteState(events), [events])
  const vitals = useMemo(() => vitalState(events), [events])

  const widgetShare = totals.outputBytes > 0 ? totals.widgetBytes / totals.outputBytes : 0
  const interactionRate = counts.impression > 0 ? counts.interaction / counts.impression : undefined

  const verdictCounts = useMemo(() => {
    const result: Record<Verdict, number> = {
      defer: 0,
      split: 0,
      keep: 0,
      'insufficient-data': 0,
    }
    for (const widget of report.widgets) result[widget.verdict] += 1
    return result
  }, [report])

  // Engagement chart: busiest widget first; ties keep the report's bytes order.
  const chartRows = useMemo(
    () =>
      [...report.widgets].sort(
        (a, b) =>
          (b.impressions ?? 0) - (a.impressions ?? 0) ||
          (b.interactions ?? 0) - (a.interactions ?? 0),
      ),
    [report],
  )
  const maxEngagement = useMemo(
    () =>
      chartRows.reduce(
        (max, widget) => Math.max(max, widget.impressions ?? 0, widget.interactions ?? 0),
        0,
      ),
    [chartRows],
  )

  const topSuggestions = suggestions.slice(0, 3)
  const recent = useMemo(() => [...events].reverse().slice(0, 5), [events])
  const storedById = useMemo(() => new Map(storedEvents.map((stored) => [stored.id, stored])), [storedEvents])

  const metrics: Array<{
    icon: IconName
    label: string
    value: string
    note: string
    foot: string
  }> = [
    {
      icon: 'cube',
      label: 'Widget bytes',
      value: formatBytes(totals.widgetBytes),
      note: `${Math.round(widgetShare * 100)}% of ${formatBytes(totals.outputBytes)} output · real esbuild metafile`,
      foot: `${report.widgets.length} widgets · ${report.outputs.length} output chunks`,
    },
    {
      icon: 'list',
      label: 'Events captured',
      value: String(events.length),
      note: consent
        ? `${counts.interaction} interactions · ${counts.impression} impressions`
        : 'Capture paused. No events are buffered or sent',
      foot: `${fromThisBuild} from build ${report.buildId ?? BUILD_ID}`,
    },
    {
      icon: 'cursor',
      label: 'Interaction rate',
      value: interactionRate === undefined ? 'n/a' : formatPct(interactionRate),
      note:
        counts.impression > 0
          ? `${counts.interaction} interactions across ${counts.impression} impressions`
          : 'No impressions yet. Scroll the demo feed',
      foot: 'Raw ratio · position-corrected CTR is per widget',
    },
    {
      icon: 'link',
      label: 'Support remote',
      value: remote.label,
      note: remote.note,
      foot: remote.foot,
    },
    {
      icon: 'pulse',
      label: 'Web vitals',
      value: String(counts.vital),
      note: vitals.note,
      foot: vitals.foot,
    },
  ]

  return (
    <div className="studio-stack">
      <section className="studio-hero">
        <div className="studio-hero-copy">
          <p className="studio-eyebrow">
            <Icon name="bolt" size={12} />
            Northstar · build {report.buildId ?? BUILD_ID}
          </p>
          <h2 className="studio-hero-title">See which widgets get enough use for the bytes they ship.</h2>
          <p className="studio-hero-lede">
            Bytes come from a real esbuild metafile of the demo widget modules. Engagement comes
            from the events your scrolls and clicks produce right here. The report recomputes on
            every flush.
          </p>
          <div className="studio-hero-actions">
            <button type="button" className="studio-btn studio-btn-primary" onClick={onOpenDemo}>
              <Icon name="demo" size={15} />
              Open live demo
            </button>
          </div>
        </div>
        <div className="studio-hero-side">
          <span className="studio-hero-side-label">Latest signal</span>
          {lastEvent ? (
            <>
              <span className="studio-hero-signal">
                <i
                  className={`studio-ev-dot studio-ev-kind-${lastEvent.kind ?? 'unknown'}`}
                  aria-hidden="true"
                />
                <span className="studio-hero-signal-label">{EVENT_KIND_LABEL[lastEvent.kind ?? 'navigation']}</span>
                <span className="studio-hero-signal-target">
                  {lastEvent.widget ?? lastEvent.route ?? 'app'}
                </span>
              </span>
              <span className="studio-hero-side-note">
                {formatTime(lastEvent.ts)} · {events.length} event{events.length === 1 ? '' : 's'}{' '}
                captured
              </span>
            </>
          ) : (
            <>
              <span className="studio-hero-signal">
                <i className="studio-dot studio-dot-idle" aria-hidden="true" />
                <span className="studio-hero-signal-label">Quiet so far</span>
              </span>
              <span className="studio-hero-side-note">
                Open the live demo and scroll the feed to start the flow.
              </span>
            </>
          )}
        </div>
      </section>

      <section className="studio-metrics" aria-label="Key metrics">
        {metrics.map((metric) => (
          <MetricCard key={metric.label} {...metric} />
        ))}
      </section>

      <div className="studio-split">
        <section className="studio-panel studio-eng-panel" aria-label="Engagement by widget">
          <header className="studio-panel-head">
            <div>
              <h2 className="studio-panel-title">Engagement by widget</h2>
              <p className="studio-panel-sub">
                Impressions and interactions per widget from the live event join.
              </p>
            </div>
            <div className="studio-legend" aria-hidden="true">
              <span>
                <i className="studio-legend-swatch is-imp" />
                Impressions
              </span>
              <span>
                <i className="studio-legend-swatch is-int" />
                Interactions
              </span>
            </div>
          </header>

          {counts.impression === 0 && (
            <div className="studio-inline-empty">
              <span>
                No impressions yet. Open the live demo and scroll the feed. A widget records an
                impression after one second in view.
              </span>
              <button type="button" className="studio-linkbtn" onClick={onOpenDemo}>
                Open live demo
                <Icon name="arrow" size={13} />
              </button>
            </div>
          )}

          <div className="studio-eng-list">
            {chartRows.map((widget) => {
              const impressions = widget.impressions ?? 0
              const interactions = widget.interactions ?? 0
              return (
                <div className="studio-eng-row" key={widget.id}>
                  <div className="studio-eng-name">
                    <strong>{widgetLabel(widget.id)}</strong>
                    <code>{widget.id}</code>
                  </div>
                  <div className="studio-eng-bars" aria-hidden="true">
                    <div className="studio-eng-track">
                      <span
                        className={`studio-eng-bar is-imp studio-w-${Math.round(pctOf(impressions, maxEngagement))}`}
                      />
                    </div>
                    <div className="studio-eng-track">
                      <span
                        className={`studio-eng-bar is-int studio-w-${Math.round(pctOf(interactions, maxEngagement))}`}
                      />
                    </div>
                  </div>
                  <div className="studio-eng-nums">
                    <span>
                      <strong>{formatCount(widget.impressions)}</strong> imp
                    </span>
                    <span className="is-int">
                      <strong>{formatCount(widget.interactions)}</strong> int
                    </span>
                  </div>
                </div>
              )
            })}
          </div>

          <footer className="studio-panel-foot">
            {maxEngagement > 0
              ? `Both bars share one scale, peaking at ${formatCount(maxEngagement)} across ${report.widgets.length} widgets.`
              : 'Bars fill as impressions and interactions arrive.'}
          </footer>
        </section>

        <section className="studio-panel studio-top-sugs" aria-label="Top suggestions">
          <header className="studio-panel-head">
            <div>
              <h2 className="studio-panel-title">Top suggestions</h2>
              <p className="studio-panel-sub">Ranked actions from the current report.</p>
            </div>
            <button
              type="button"
              className="studio-linkbtn"
              onClick={() => onOpenSuggestions('all')}
            >
              All suggestions
              <span className="studio-count">{suggestions.length}</span>
              <Icon name="arrow" size={13} />
            </button>
          </header>

          {topSuggestions.length === 0 ? (
            <EmptyState icon="suggestions" title="Nothing to suggest yet">
              Suggestions appear once the report has widgets to analyse.
            </EmptyState>
          ) : (
            <>
              <div className="studio-top-sug-list">
                {topSuggestions.map((suggestion, index) => {
                  const load = suggestion.loadMode ? loadChip(suggestion.loadMode) : undefined
                  return (
                    <button
                      type="button"
                      key={`${suggestion.widget}-${suggestion.kind}-${index}`}
                      className={`studio-top-sug studio-kind-${suggestion.kind}`}
                      onClick={() => onOpenSuggestions(suggestion.kind)}
                      title={`Show every ${KIND_LABEL[suggestion.kind]} suggestion`}
                    >
                      <span className="studio-top-sug-head">
                        <span className="studio-pill">
                          <Icon name={KIND_ICON[suggestion.kind]} size={12} strokeWidth={1.8} />
                          {KIND_LABEL[suggestion.kind]}
                        </span>
                        <span className={`studio-priority studio-priority-${suggestion.priority}`}>
                          <PriorityIcon priority={suggestion.priority} />
                          {PRIORITY_LABEL[suggestion.priority]}
                        </span>
                        <span className="studio-sug-rank">#{index + 1}</span>
                      </span>
                      <strong className="studio-top-sug-title">{suggestion.title}</strong>
                      <span className="studio-top-sug-detail">{suggestion.detail}</span>
                      <span className="studio-top-sug-foot">
                        <code>{suggestion.widget}</code>
                        {load && (
                          <span className="studio-meta-chip">
                            <Icon name={load.icon} size={12} strokeWidth={1.8} />
                            {load.label}
                          </span>
                        )}
                        {suggestion.savingBytes !== undefined && (
                          <span className="studio-meta-chip studio-meta-chip-saving">
                            <Icon name="save" size={12} strokeWidth={1.8} />
                            Up to {formatBytes(suggestion.savingBytes)} deferred
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
              <footer className="studio-panel-foot">
                {prioritySummary(suggestions)} · click a card to filter the full list
              </footer>
            </>
          )}
        </section>
      </div>

      <section className="studio-panel studio-verdict-panel" aria-label="Verdict counts">
        <header className="studio-panel-head">
          <div>
            <h2 className="studio-panel-title">Verdicts across {report.widgets.length} widgets</h2>
            <p className="studio-panel-sub">
              Recomputed on every flush. Below {report.minImpressions ?? MIN_IMPRESSIONS} effective
              impressions a large widget stays "insufficient data"; after that, low engagement
              turns it into "defer".
            </p>
          </div>
          <button
            type="button"
            className="studio-linkbtn"
            onClick={() => onOpenSuggestions('all')}
          >
            Explain suggestions
            <Icon name="arrow" size={13} />
          </button>
        </header>
        <div className="studio-verdict-grid">
          {VERDICTS.map((verdict) => (
            <div key={verdict} className={`studio-verdict-tile studio-verdict-${verdict}`}>
              <div className="studio-verdict-top">
                <span className="studio-verdict-icon" aria-hidden="true">
                  <Icon name={VERDICT_ICON[verdict]} size={15} />
                </span>
                <span className="studio-verdict-count">{verdictCounts[verdict]}</span>
              </div>
              <span className="studio-verdict-name">
                <i className="studio-verdict-dot" aria-hidden="true" />
                {VERDICT_LABEL[verdict]}
              </span>
              <span className="studio-verdict-blurb">{VERDICT_BLURB[verdict]}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="studio-panel" aria-label="Recent events">
        <header className="studio-panel-head">
          <div>
            <h2 className="studio-panel-title">Recent events</h2>
            <p className="studio-panel-sub">
              Newest first, straight from the {FEED_FLUSH_MS}ms sink flush.
            </p>
          </div>
          <button type="button" className="studio-linkbtn" onClick={onOpenEvents}>
            All events
            <span className="studio-count">{events.length}</span>
            <Icon name="arrow" size={13} />
          </button>
        </header>
        {recent.length === 0 ? (
          <EmptyState
            mascot
            title="No events yet"
            action={
              <button type="button" className="studio-btn studio-btn-primary" onClick={onOpenDemo}>
                Open live demo
              </button>
            }
          >
            {consent
              ? `Impressions fire after a widget stays half-visible for a second; clicks land at once and batches flush every ${FEED_FLUSH_MS}ms.`
              : 'Event capture is paused. Turn consent on in the capture card to start collecting.'}
          </EmptyState>
        ) : (
          <ul className="studio-recent-list">
            {recent.map((event) => (
              <li className="studio-recent-row" key={event.id}>
                <span className="studio-recent-time">{formatTime(event.ts)}</span>
                <span className={`studio-ev-kind studio-ev-kind-${event.kind ?? 'unknown'}`}>
                  <Icon name={EVENT_KIND_ICON[event.kind ?? 'navigation']} size={13} />
                  {EVENT_KIND_LABEL[event.kind ?? 'navigation']}
                </span>
                <code className="studio-recent-widget">{event.widget ?? 'n/a'}</code>
                <span className="studio-recent-detail">
                  <EventDetail event={event} stored={storedEventFor(storedById, event)} />
                </span>
                <EventPayloadDisclosure event={storedEventFor(storedById, event)} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Suggestions                                                         */
/* ------------------------------------------------------------------ */

function SuggestionCard({
  suggestion,
  rank,
  onShowInWidgets,
}: {
  suggestion: Suggestion
  rank: number
  onShowInWidgets: (widgetId: string) => void
}) {
  const load = suggestion.loadMode ? loadChip(suggestion.loadMode) : undefined
  const hasMeta = Boolean(load) || suggestion.savingBytes !== undefined
  return (
    <article className={`studio-sug studio-kind-${suggestion.kind}`}>
      <header className="studio-sug-head">
        <span className="studio-pill">
          <Icon name={KIND_ICON[suggestion.kind]} size={12} strokeWidth={1.8} />
          {KIND_LABEL[suggestion.kind]}
        </span>
        <span className={`studio-priority studio-priority-${suggestion.priority}`}>
          <PriorityIcon priority={suggestion.priority} />
          {PRIORITY_LABEL[suggestion.priority]}
        </span>
        <span className="studio-sug-rank" title={`Rank ${rank} in the live list`}>
          #{rank}
        </span>
      </header>
      <h3 className="studio-sug-title">{suggestion.title}</h3>
      <p className="studio-sug-detail">{suggestion.detail}</p>
      {hasMeta && (
        <div className="studio-sug-meta">
          {load && (
            <span className="studio-meta-chip">
              <Icon name={load.icon} size={12} strokeWidth={1.8} />
              {load.label}
            </span>
          )}
          {suggestion.savingBytes !== undefined && (
            <span className="studio-meta-chip studio-meta-chip-saving">
              <Icon name="save" size={12} strokeWidth={1.8} />
              Up to {formatBytes(suggestion.savingBytes)} deferred
            </span>
          )}
        </div>
      )}
      <footer className="studio-sug-foot">
        <div className="studio-sug-foot-row">
          <code className="studio-sug-widget">{suggestion.widget}</code>
          <span className="studio-sug-alloc">
            {formatBytes(suggestion.allocatedBytes)} allocated
          </span>
        </div>
        <button
          type="button"
          className="studio-sug-action"
          onClick={() => onShowInWidgets(suggestion.widget)}
        >
          Show in Widgets
          <Icon name="arrow" size={13} />
        </button>
      </footer>
    </article>
  )
}

function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function safeFilename(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-')
}

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  // Fallback for insecure preview origins where the async clipboard API is absent.
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.className = 'studio-clipboard-helper'
  document.body.appendChild(area)
  area.select()
  const copied = document.execCommand('copy')
  area.remove()
  if (!copied) throw new Error('clipboard unavailable')
}

interface GlobalPlanContext {
  readonly notice: ReactNode
  readonly hasNoPublishedWidgets: boolean
}

function emptyPlanCopy(globalPlan: GlobalPlanContext | undefined): { title: string; detail: string } {
  if (globalPlan?.hasNoPublishedWidgets) {
    return { title: NO_PUBLISHED_WIDGETS_TITLE, detail: 'Suggestions appear once enough visitors have seen and used a widget.' }
  }
  return { title: 'No suggestions yet', detail: 'The report has no widgets to analyse yet.' }
}

function SuggestionsView({
  report,
  suggestions,
  filter,
  onFilterChange,
  minBytes,
  minImpressions,
  onOpenDemo,
  onShowInWidgets,
  globalPlan,
}: {
  report: AuditReport
  suggestions: Suggestion[]
  filter: SuggestionFilter
  onFilterChange: (filter: SuggestionFilter) => void
  minBytes: number
  minImpressions: number
  onOpenDemo: () => void
  onShowInWidgets: (widgetId: string) => void
  globalPlan?: GlobalPlanContext
}) {
  const [agentStatus, setAgentStatus] = useState<string | null>(null)
  const agentStatusTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (agentStatusTimer.current !== null) clearTimeout(agentStatusTimer.current)
    },
    [],
  )
  const announceAgent = (message: string) => {
    if (agentStatusTimer.current !== null) clearTimeout(agentStatusTimer.current)
    setAgentStatus(message)
    agentStatusTimer.current = setTimeout(() => {
      agentStatusTimer.current = null
      setAgentStatus(null)
    }, 3200)
  }

  const isGlobal = globalPlan !== undefined
  const emptyPlan = emptyPlanCopy(globalPlan)
  const agentBrief = useMemo(
    () =>
      renderAgentBrief(report, suggestions, {
        lazyBytes: LAZY_BYTES,
        intentBytes: INTENT_BYTES,
        ...(isGlobal ? { notes: GLOBAL_BRIEF_NOTES } : {}),
      }),
    [report, suggestions, isGlobal],
  )
  const handleCopyBrief = async () => {
    try {
      await copyTextToClipboard(agentBrief)
      announceAgent('Agent brief copied to clipboard. Paste it into your coding agent.')
    } catch {
      announceAgent('Clipboard is unavailable here. Use Download .md, then give that file to the agent.')
    }
  }
  const briefStem = `foggle-agent-brief-${safeFilename(isGlobal ? 'global' : (report.buildId ?? 'report'))}`
  const handleDownloadMarkdown = () => {
    downloadText(`${briefStem}.md`, agentBrief, 'text/markdown;charset=utf-8')
    announceAgent(`Downloaded ${briefStem}.md`)
  }
  const handleDownloadPlan = () => {
    const plan = createAgentPlan(report, suggestions, {
      lazyBytes: LAZY_BYTES,
      intentBytes: INTENT_BYTES,
    })
    downloadText(`${briefStem}.json`, JSON.stringify(plan, null, 2), 'application/json;charset=utf-8')
    announceAgent(`Downloaded ${briefStem}.json`)
  }
  const highCount = suggestions.filter((item) => item.priority === 'high').length

  const ranked = useMemo(
    () => suggestions.map((suggestion, index) => ({ suggestion, rank: index + 1 })),
    [suggestions],
  )
  const kindCounts = useMemo(() => {
    const counts: Record<SuggestionKind, number> = {
      split: 0,
      defer: 0,
      'lazy-load': 0,
      'collect-data': 0,
      keep: 0,
    }
    for (const suggestion of suggestions) {
      counts[suggestion.kind] = (counts[suggestion.kind] ?? 0) + 1
    }
    return counts
  }, [suggestions])
  // Keep the active filter visible even when its count drops to zero live.
  const filters = SUGGESTION_KINDS.filter((kind) => kindCounts[kind] > 0 || filter === kind)
  const visible = filter === 'all' ? ranked : ranked.filter((item) => item.suggestion.kind === filter)
  const filterLabel = filter === 'all' ? '' : KIND_NOUN[filter]

  return (
    <div className="studio-stack">
      <section className="studio-panel studio-sug-intro">
        <div className="studio-sug-intro-top">
          <div>
            <h2 className="studio-sug-intro-title">Live action plan</h2>
            <p className="studio-panel-sub">
              Generated by <code>suggestWidgets(report, {'{'} lazyBytes, intentBytes {'}'})</code>{' '}
              from the {isGlobal ? 'Global' : 'current'} report. Nothing here is hard-coded. High priority first, then
              allocated bytes.
            </p>
          </div>
          <div className="studio-sug-intro-actions">
            <button type="button" className="studio-btn studio-btn-primary" onClick={onOpenDemo}>
              <Icon name="demo" size={15} />
              Open live demo
            </button>
          </div>
        </div>

        <div className="studio-thresholds" aria-label="Active thresholds and verdict rates">
          <div className="studio-threshold">
            <span>Min bytes</span>
            <strong>{formatBytes(minBytes)}</strong>
          </div>
          <div className="studio-threshold">
            <span>Min impressions</span>
            <strong>{minImpressions} effective</strong>
          </div>
          <div className="studio-threshold">
            <span>Min corrected CTR</span>
            <strong>{formatPct(MIN_CTR)}</strong>
          </div>
          <div className="studio-threshold">
            <span>Lazy threshold</span>
            <strong>{formatBytes(LAZY_BYTES)}</strong>
          </div>
          <div className="studio-threshold">
            <span>Intent threshold</span>
            <strong>{formatBytes(INTENT_BYTES)}</strong>
          </div>
        </div>

        {isGlobal ? (
          <GlobalSuggestionsHint minImpressions={minImpressions} minCtrLabel={formatPct(MIN_CTR)} />
        ) : (
        <p className="studio-hint">
          Scroll the demo to collect impressions. Once a
          widget reaches {minImpressions} effective impressions, its verdict moves from
          "insufficient data" to "defer" or "keep"; below {formatPct(MIN_CTR)} corrected CTR it
          becomes a high-priority <strong>defer</strong>. Use Holdout in the mode switcher at the top of the demo to
          keep the original order, or On refresh to update the order only when the page reloads.
        </p>
        )}
      </section>

      <section className="studio-panel studio-agent" aria-label="Hand off to a coding agent">
        <span className="studio-agent-mark" aria-hidden="true">
          <Icon name="bolt" size={16} />
        </span>
        <div className="studio-agent-copy">
          <h3 className="studio-agent-title">Hand this plan to a coding agent</h3>
          <p className="studio-panel-sub">
            A deterministic Markdown work order built from the live report and suggestions: what
            to change, the evidence, "Done when" checks, guardrails and the verify command.{' '}
            {highCount === 0
              ? 'No high-priority tasks right now; the brief still lists next steps and what to measure.'
              : `${highCount} high-priority task${highCount === 1 ? '' : 's'} ready to hand off.`}
          </p>
        </div>
        <div className="studio-agent-actions">
          <button type="button" className="studio-btn studio-btn-primary" onClick={handleCopyBrief}>
            <Icon name="list" size={14} />
            Copy brief
          </button>
          <button type="button" className="studio-btn" onClick={handleDownloadMarkdown}>
            <Icon name="download" size={14} />
            Download .md
          </button>
          <button type="button" className="studio-btn" onClick={handleDownloadPlan}>
            <Icon name="package" size={14} />
            Download .json
          </button>
        </div>
        <p className="studio-agent-status" role="status" aria-live="polite">
          {agentStatus}
        </p>
      </section>

      <div className="studio-filterbar" role="group" aria-label="Filter suggestions by kind">
        <button
          type="button"
          className="studio-filter"
          aria-pressed={filter === 'all'}
          onClick={() => onFilterChange('all')}
        >
          <Icon name="layers" size={12} />
          All
          <span className="studio-filter-count">{suggestions.length}</span>
        </button>
        {filters.map((kind) => (
          <button
            type="button"
            key={kind}
            className={`studio-filter studio-kind-${kind}`}
            aria-pressed={filter === kind}
            onClick={() => onFilterChange(kind)}
          >
            <Icon name={KIND_ICON[kind]} size={12} strokeWidth={1.8} />
            {KIND_LABEL[kind]}
            <span className="studio-filter-count">{kindCounts[kind] ?? 0}</span>
          </button>
        ))}
        <span className="studio-filter-summary">{prioritySummary(suggestions)}</span>
      </div>

      {globalPlan?.notice}

      {visible.length === 0 ? (
        <EmptyState
          icon="suggestions"
          title={
            suggestions.length === 0
              ? emptyPlan.title
              : `No ${filterLabel} suggestions right now`
          }
          action={
            filter !== 'all' ? (
              <button type="button" className="studio-btn" onClick={() => onFilterChange('all')}>
                Show all suggestions
              </button>
            ) : undefined
          }
        >
          {suggestions.length === 0
            ? emptyPlan.detail
            : `The live report changed and nothing matches this filter at the moment. Open the live demo to collect more usage, or show every suggestion.`}
        </EmptyState>
      ) : (
        <div className="studio-suggestions">
          {visible.map(({ suggestion, rank }) => (
            <SuggestionCard
              key={`${suggestion.widget}-${suggestion.kind}-${rank}`}
              suggestion={suggestion}
              rank={rank}
              onShowInWidgets={onShowInWidgets}
            />
          ))}
        </div>
      )}

      <section className="studio-panel studio-guide" aria-label="How to read the plan">
        <header className="studio-panel-head">
          <div>
            <h2 className="studio-panel-title">How to read the plan</h2>
            <p className="studio-panel-sub">
              Verdicts describe bytes and usage. How you deliver deferred code is your call.
            </p>
          </div>
        </header>
        <div className="studio-guide-grid">
          <div className="studio-guide-item studio-verdict-defer">
            <div className="studio-guide-head">
              <span className="studio-guide-icon" aria-hidden="true">
                <Icon name="clock" size={15} />
              </span>
              <span className="studio-pill">
                <Icon name="clock" size={12} strokeWidth={1.8} />
                Defer
              </span>
            </div>
            <p>
              Large and rarely used: fewer than {formatPct(MIN_CTR)} corrected CTR, or no
              interactions, after {minImpressions} effective impressions. Move it out of the
              initial path.
            </p>
          </div>
          <div className="studio-guide-item studio-verdict-split">
            <div className="studio-guide-head">
              <span className="studio-guide-icon" aria-hidden="true">
                <Icon name="split" size={15} />
              </span>
              <span className="studio-pill">
                <Icon name="split" size={12} strokeWidth={1.8} />
                Split first
              </span>
            </div>
            <p>
              Co-bundled with another widget. Split the chunk before deferring it; otherwise the
              deferred chunk still ships every sibling.
            </p>
          </div>
          <div className="studio-guide-item studio-verdict-keep">
            <div className="studio-guide-head">
              <span className="studio-guide-icon" aria-hidden="true">
                <Icon name="check" size={15} />
              </span>
              <span className="studio-pill">
                <Icon name="check" size={12} strokeWidth={1.8} />
                Keep
              </span>
            </div>
            <p>
              Below the {formatBytes(minBytes)} threshold, or engaged enough (at least{' '}
              {formatPct(MIN_CTR)} corrected CTR) to stay in the main bundle.
            </p>
          </div>
          <div className="studio-guide-item studio-verdict-insufficient-data">
            <div className="studio-guide-head">
              <span className="studio-guide-icon" aria-hidden="true">
                <Icon name="bars" size={15} />
              </span>
              <span className="studio-pill">
                <Icon name="bars" size={12} strokeWidth={1.8} />
                Insufficient data
              </span>
            </div>
            <p>
              Large and separately bundled, but under {minImpressions} effective impressions. Keep
              collecting before judging.
            </p>
          </div>
        </div>
        <p className="studio-guide-note">
          <strong>Delivery is optional.</strong> A <code>defer</code> verdict only says the code
          should leave the initial path. Loading it when visible, on intent, or through Module
          Federation / <code>loadWidget</code> are all valid ways to do that. The report does not
          prescribe Module Federation.
        </p>
      </section>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Widgets                                                             */
/* ------------------------------------------------------------------ */

function ReasonItem({ reason }: { reason: string }) {
  const match = /^([a-z][a-z-]+):\s*(.*)$/s.exec(reason)
  if (!match) return <li>{reason}</li>
  return (
    <li>
      <span className="studio-reason-token">{match[1]}</span>
      <span>{match[2]}</span>
    </li>
  )
}

function WidgetReasons({ widget }: { widget: WidgetReport }) {
  return (
                <ul className="studio-reasons">
                  {widget.reasons.map((reason) => (
                    <ReasonItem key={reason} reason={reason} />
                  ))}
                </ul>
  )
}

function WidgetVerdict({ widget }: { widget: WidgetReport }) {
  return (
    <>
                <span className={`studio-pill studio-verdict-${widget.verdict}`}>
                  <Icon name={VERDICT_ICON[widget.verdict]} size={12} strokeWidth={1.8} />
                  {VERDICT_LABEL[widget.verdict]}
                </span>
                <div className="studio-cell-sub">{VERDICT_BLURB[widget.verdict]}</div>
    </>
  )
}

function WidgetEngagementCells({ widget }: { widget: WidgetReport }) {
  return (
    <>
              <td className="studio-num studio-col-impressions">
                <strong className="studio-cell-strong">{formatCount(widget.impressions)}</strong>
                {widget.effectiveImpressions !== undefined && (
                  <div className="studio-cell-sub">
                    {formatCount(widget.effectiveImpressions)} effective
                  </div>
                )}
              </td>
              <td className="studio-num studio-col-interactions">{formatCount(widget.interactions)}</td>
              <td className="studio-num studio-col-ctr">
                <strong className="studio-cell-strong">{formatPct(widget.correctedCtr)}</strong>
                <div className="studio-cell-sub">
                  raw {formatPct(widget.rawCtr)}
                  {widget.exposure !== undefined
                    ? ` · exposure ${widget.exposure.toFixed(2)}`
                    : ''}
                </div>
              </td>
              <td className="studio-num studio-col-bytes-interaction">
                {formatBytes(widget.bytesPerInteraction)}
              </td>
              <td className="studio-num studio-col-dead">{formatBytes(widget.deadBytes)}</td>
              <td className="studio-why-cell studio-col-why">
                <WidgetReasons widget={widget} />
              </td>
    </>
  )
}

function WidgetTable({
  widgets,
  focusWidget,
  withheldPresentation = 'below-privacy-floor',
}: {
  widgets: WidgetReport[]
  focusWidget: string | null
  withheldPresentation?: WithheldPresentation
}) {
  const focusedRow = useRef<HTMLTableRowElement | null>(null)
  const tableWrap = useRef<HTMLDivElement | null>(null)
  const [tableScrolledX, setTableScrolledX] = useState(false)

  useEffect(() => {
    if (focusWidget && focusedRow.current) {
      const reduceMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      focusedRow.current.scrollIntoView({
        block: 'center',
        behavior: reduceMotion ? 'auto' : 'smooth',
      })
    }
  }, [focusWidget])

  useEffect(() => {
    const wrap = tableWrap.current
    if (wrap === null) return undefined
    const updateScrolledState = () => {
      setTableScrolledX(wrap.scrollLeft > 0)
    }
    updateScrolledState()
    wrap.addEventListener('scroll', updateScrolledState, { passive: true })
    return () => {
      wrap.removeEventListener('scroll', updateScrolledState)
    }
  }, [widgets.length])

  if (widgets.length === 0) {
    return (
      <EmptyState icon="widgets" title="No widgets in this report">
        The metafile did not match any widget mapping.
      </EmptyState>
    )
  }
  const maxAllocated = Math.max(1, ...widgets.map((widget) => widget.allocatedBytes))
  return (
    <div
      ref={tableWrap}
      className={`studio-table-wrap studio-widget-table-wrap${tableScrolledX ? ' is-scrolled-x' : ''}`}
      role="region"
      aria-label="Widget allocation and usage table"
      tabIndex={0}
    >
      <table className="studio-table studio-widget-table">
        <thead>
          <tr>
            <th scope="col" className="studio-col-widget">
              Widget
            </th>
            <th scope="col" className="studio-col-verdict">
              Verdict
            </th>
            <th scope="col" className="studio-col-allocated">
              Allocated bytes
            </th>
            <th scope="col" className="studio-col-split">
              Split
            </th>
            <th scope="col" className="studio-num studio-col-impressions">
              Impressions
            </th>
            <th scope="col" className="studio-num studio-col-interactions">
              Interactions
            </th>
            <th scope="col" className="studio-num studio-col-ctr">
              Corrected CTR
            </th>
            <th scope="col" className="studio-num studio-col-bytes-interaction">
              Bytes / interaction
            </th>
            <th scope="col" className="studio-num studio-col-dead">
              Dead bytes
            </th>
            <th scope="col" className="studio-col-why">
              Why
            </th>
          </tr>
        </thead>
        <tbody>
          {widgets.map((widget) => {
            const focused = widget.id === focusWidget
            const withheld = withheldPresentationFor(widget, withheldPresentation)
            return (
            <tr
              key={widget.id}
              ref={focused ? focusedRow : undefined}
              className={focused ? 'is-focused' : undefined}
              data-focused={focused ? 'true' : undefined}
              data-withheld={withheld}
            >
              <td className="studio-widget-cell studio-col-widget">
                <strong className="studio-widget-name">{widgetLabel(widget.id)}</strong>
                <code className="studio-widget-code">{widget.id}</code>
                {widget.outputs.length > 0 && (
                  <div
                    className="studio-cell-sub studio-output-list"
                    title={widget.outputs.join('\n')}
                  >
                    {widget.outputs.length} output{widget.outputs.length === 1 ? '' : 's'} ·{' '}
                    {widget.outputs.map(shortOutput).join(', ')}
                  </div>
                )}
              </td>
              <td className="studio-col-verdict">
                {withheld ? (
                  <WithheldVerdict widget={widget} presentation={withheld} buildVerdict={<WidgetVerdict widget={widget} />} />
                ) : (
                  <WidgetVerdict widget={widget} />
                )}
              </td>
              <td className="studio-col-allocated">
                <strong className="studio-cell-strong">{formatBytes(widget.allocatedBytes)}</strong>
                <div className="studio-bar" aria-hidden="true">
                  <span
                    className={`studio-w-${Math.max(2, Math.min(100, Math.round((widget.allocatedBytes / maxAllocated) * 100)))}`}
                  />
                </div>
                <div className="studio-cell-sub">
                  {widget.allocatedBytes.toLocaleString('en-US')} B ·{' '}
                  {formatPct(widget.shareOfBundle)} of output
                </div>
                <div className="studio-cell-sub">
                  {formatBytes(widget.ownBytes)} own + {formatBytes(widget.sharedBytes)} shared
                </div>
              </td>
              <td className="studio-col-split">
                {widget.split ? (
                  <span className="studio-split-pill studio-split-pill-yes">
                    <Icon name="check" size={12} strokeWidth={1.9} />
                    Yes
                  </span>
                ) : (
                  <span className="studio-split-pill studio-split-pill-no">
                    <Icon name="close" size={12} strokeWidth={1.9} />
                    No
                  </span>
                )}
                {!widget.split && widget.coBundledWith.length > 0 && (
                  <div className="studio-cell-sub">co-bundled with {widget.coBundledWith.join(', ')}</div>
                )}
                {widget.split && <div className="studio-cell-sub">no sibling widgets in its outputs</div>}
              </td>
              {withheld ? (
                <WithheldEngagementCells widget={widget} presentation={withheld} buildReasons={<WidgetReasons widget={widget} />} />
              ) : (
                <WidgetEngagementCells widget={widget} />
              )}
            </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

interface GlobalWidgetsContext {
  readonly notice: ReactNode
  readonly withheldPresentation: WithheldPresentation
  readonly totals: GlobalOverallTotals
}

function EngagementSource({ report, isGlobal }: { report: AuditReport; isGlobal: boolean }) {
  if (isGlobal) return <>public Global usage across all builds in the window</>
  return (
    <>
      events from build <code>{report.buildId ?? 'unspecified'}</code>
    </>
  )
}

function WidgetsView({
  report,
  focusWidget,
  globalWidgets,
}: {
  report: AuditReport
  focusWidget: string | null
  globalWidgets?: GlobalWidgetsContext
}) {
  const totals = report.totals
  const share = totals.outputBytes > 0 ? totals.widgetBytes / totals.outputBytes : 0
  const statTiles: Array<{ icon: IconName; label: string; value: string; note: string }> = [
    {
      icon: 'cube',
      label: 'Output chunks',
      value: formatBytes(totals.outputBytes),
      note: `${report.outputs.length} files from the real esbuild metafile`,
    },
    {
      icon: 'bars',
      label: 'Allocated to widgets',
      value: formatBytes(totals.widgetBytes),
      note: `${Math.round(share * 100)}% of output · ${report.widgets.length} widgets`,
    },
    {
      icon: 'link',
      label: 'Shared between widgets',
      value: formatBytes(totals.sharedBytes),
      note: `${report.shared.length} module${report.shared.length === 1 ? '' : 's'} split across owners`,
    },
    {
      icon: 'layers',
      label: 'Infrastructure',
      value: formatBytes(totals.infraBytes),
      note: 'node_modules (React runtime), excluded from widgets',
    },
    {
      icon: 'package',
      label: 'Unowned',
      value: formatBytes(totals.unownedBytes),
      note: 'shell and app code outside any widget closure',
    },
  ]

  return (
    <div className="studio-stack">
      <section className="studio-totals" aria-label="Build totals">
        {statTiles.map((tile) => (
          <article className="studio-total" key={tile.label}>
            <div className="studio-total-head">
              <span className="studio-total-icon" aria-hidden="true">
                <Icon name={tile.icon} size={15} />
              </span>
              <span className="studio-total-label">{tile.label}</span>
            </div>
            <strong className="studio-total-value">{tile.value}</strong>
            <span className="studio-total-note">{tile.note}</span>
          </article>
        ))}
      </section>

      {globalWidgets !== undefined ? (
        <GlobalWidgetsHifiTable report={report} totals={globalWidgets.totals} focusWidget={focusWidget} />
      ) : (
      <section className="studio-panel studio-panel-flush">
        <header className="studio-panel-head studio-panel-head-pad">
          <div>
            <h2 className="studio-panel-title">Widget allocation &amp; usage</h2>
            <p className="studio-panel-sub">
              Bytes come from the real esbuild metafile of the demo widgets; engagement joins{' '}
              <EngagementSource report={report} isGlobal={false} />. A widget needs{' '}
              {report.minImpressions ?? MIN_IMPRESSIONS} effective impressions before size turns
              into a defer or keep verdict.
            </p>
          </div>
          <div className="studio-panel-tags">
            <span className="studio-tag">
              <Icon name="cube" size={12} />
              min bytes {formatBytes(report.minBytes)}
            </span>
            <span className="studio-tag">
              <Icon name="eye" size={12} />
              min impressions {report.minImpressions ?? MIN_IMPRESSIONS}
            </span>
            <span className="studio-tag">
              <Icon name="cursor" size={12} />
              min CTR {formatPct(report.minCtr ?? MIN_CTR)}
            </span>
          </div>
        </header>
        <WidgetTable widgets={report.widgets} focusWidget={focusWidget} />
      </section>
      )}

      {globalWidgets?.notice}

      <div className="studio-split">
        <section className="studio-panel">
          <header className="studio-panel-head">
            <div>
              <h2 className="studio-panel-title">Output chunks</h2>
              <p className="studio-panel-sub">
                What esbuild emitted for the six widget entry points, with their owners.
              </p>
            </div>
            <span className="studio-tag">
              <Icon name="cube" size={12} />
              {report.outputs.length} chunks
            </span>
          </header>
          <ul className="studio-module-list">
            {report.outputs.map((output) => (
              <li key={output.path} title={output.path}>
                <div className="studio-module-main">
                  <code className="studio-module-name">{shortOutput(output.path)}</code>
                  <span className="studio-module-sub">
                    {output.widgets.length === 0
                      ? 'infrastructure / shell'
                      : output.widgets.join(', ')}
                  </span>
                </div>
                <span className="studio-module-bytes">{formatBytes(output.bytes)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="studio-panel">
          <header className="studio-panel-head">
            <div>
              <h2 className="studio-panel-title">Shared modules</h2>
              <p className="studio-panel-sub">
                Reached by more than one widget; cost is split evenly across its owners.
              </p>
            </div>
            <span className="studio-tag">
              <Icon name="link" size={12} />
              {report.shared.length} shared
            </span>
          </header>
          {report.shared.length === 0 ? (
            <EmptyState icon="widgets" title="No shared widget modules">
              Every module in the metafile has a single widget owner.
            </EmptyState>
          ) : (
            <ul className="studio-module-list">
              {report.shared.map((module) => (
                <li key={module.module}>
                  <div className="studio-module-main">
                    <code className="studio-module-name">{module.module}</code>
                    <span className="studio-module-sub">
                      {module.widgets.join(', ')} · {formatBytes(module.bytes / module.widgets.length)}{' '}
                      each
                    </span>
                  </div>
                  <span className="studio-module-bytes">{formatBytes(module.bytes)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Events                                                              */
/* ------------------------------------------------------------------ */

const MAX_VISIBLE_EVENTS = 120

interface EventWidgetFilter {
  readonly widgetOrSlot: string
}

type EventsSource =
  | {
      readonly scope: 'personalized'
      readonly events: FoggleEvent[]
      readonly storedEvents: readonly FoggleEventV2[]
      readonly widgetFilter: EventWidgetFilter | null
      readonly onClearWidgetFilter: () => void
    }
  | {
      readonly scope: 'global'
      readonly totals: GlobalOverallTotals
      readonly localEventCount: number
      readonly onUsePersonalized: () => void
      readonly onOpenLocalEvents: (widgetOrSlot: string | null) => void
    }

const NO_EVENTS: FoggleEvent[] = []

function EventTotalSummary({ source }: { source: EventsSource }) {
  const isGlobal = source.scope === 'global'
  return (
    <div className="studio-event-total">
      <div className="studio-total-head">
        <span className="studio-total-icon" aria-hidden="true">
          <Icon name="list" size={15} />
        </span>
        <span className="studio-total-label">
          {isGlobal ? (
            <>
              Events on <code>{source.totals.events.route}</code>
            </>
          ) : (
            'Events in this browser'
          )}
        </span>
      </div>
      <strong className="studio-total-value">
        {isGlobal ? totalEventCount(source.totals.events) : source.events.length}
      </strong>
      <span className="studio-total-note">
        {isGlobal ? globalEventsNote(source.totals.events) : 'persisted in localStorage · flushed from the live demo'}
      </span>
    </div>
  )
}

function EventsView({ source }: { source: EventsSource }) {
  const events = source.scope === 'personalized' ? source.events : NO_EVENTS
  const counts = useMemo(() => countEvents(events), [events])
  return (
    <div className="studio-stack">
      {source.scope === 'global' && (
        <GlobalEventsHifiHero totals={source.totals} onUsePersonalized={source.onUsePersonalized} />
      )}
      <section className={'studio-event-summary' + (source.scope === 'global' ? ' studio-hifi-event-tiles' : '')} aria-label="Event counts by kind">
        {source.scope === 'personalized' && <EventTotalSummary source={source} />}
        <div className="studio-event-kinds">
          {(source.scope === 'global' ? GLOBAL_EVENT_KIND_TILE_ORDER : EVENT_KINDS).map((kind) => (
            <div className={`studio-event-kind-card studio-ev-kind-${kind}`} key={kind}>
              <div className="studio-event-kind-top">
                <span className="studio-event-kind-icon" aria-hidden="true">
                  <Icon name={EVENT_KIND_ICON[kind]} size={14} />
                </span>
                <span className="studio-event-kind-label">{EVENT_KIND_LABEL[kind]}</span>
              </div>
              {source.scope === 'global' ? (
                <GlobalEventKindCount events={source.totals.events} kind={kind} />
              ) : (
                <strong className="studio-event-kind-count">{counts[kind]}</strong>
              )}
            </div>
          ))}
        </div>
      </section>

      {source.scope === 'global' ? (
        <GlobalEventsBreakdown
          totals={source.totals}
          labelFor={widgetLabel}
          onUsePersonalized={source.onUsePersonalized}
          localEventCount={source.localEventCount}
          onOpenLocalEvents={source.onOpenLocalEvents}
        />
      ) : (
        <LocalEventLog
          events={events}
          storedEvents={source.storedEvents}
          counts={counts}
          widgetFilter={source.widgetFilter}
          onClearWidgetFilter={source.onClearWidgetFilter}
        />
      )}
    </div>
  )
}

interface StoredEventRow {
  readonly view: FoggleEvent
  readonly stored: FoggleEventV2
}

function storedRowsNewestFirst(events: FoggleEvent[], storedEvents: readonly FoggleEventV2[]): StoredEventRow[] {
  return events.map((view, index) => ({ view, stored: storedEvents[index] as FoggleEventV2 })).toReversed()
}

function matchesRowWidget(row: StoredEventRow, widgetFilter: EventWidgetFilter | null): boolean {
  if (widgetFilter === null) return true
  return matchesWidgetOrSlot(row.stored, widgetFilter.widgetOrSlot)
}

function matchesRowKind(row: StoredEventRow, filter: 'all' | FoggleEventKind): boolean {
  if (filter === 'all') return true
  return row.view.kind === filter
}

function toggledIds(current: ReadonlySet<string>, id: string): ReadonlySet<string> {
  if (!current.has(id)) return new Set([...current, id])
  return new Set([...current].filter((existing) => existing !== id))
}

function WidgetFilterChip({
  widgetFilter,
  onClearWidgetFilter,
}: {
  widgetFilter: EventWidgetFilter | null
  onClearWidgetFilter: () => void
}) {
  if (widgetFilter === null) return null
  return (
    <div className="studio-ev-widget-filter" role="status">
      <span>
        Showing events for widget or slot <code>{widgetFilter.widgetOrSlot}</code>
      </span>
      <button type="button" className="studio-ev-widget-filter-clear" onClick={onClearWidgetFilter}>
        Show all events
      </button>
    </div>
  )
}

function EventLogRow({
  row,
  expanded,
  onToggle,
}: {
  row: StoredEventRow
  expanded: boolean
  onToggle: (id: string) => void
}) {
  const { view, stored } = row
  const detailsId = `studio-event-details-${stored.id}`
  return (
    <Fragment>
      <tr className={expanded ? 'studio-ev-row is-expanded' : 'studio-ev-row'}>
        <td className="studio-ev-time" title={formatDateTime(view.ts)}>
          <time dateTime={new Date(view.ts).toISOString()}>{formatTime(view.ts)}</time>
        </td>
        <td>
          <span className={`studio-ev-kind studio-ev-kind-${view.kind ?? 'unknown'}`}>
            <Icon name={EVENT_KIND_ICON[view.kind ?? 'navigation']} size={13} />
            {EVENT_KIND_LABEL[view.kind ?? 'navigation']}
          </span>
        </td>
        <td>
          {view.widget ? (
            <>
              <strong className="studio-ev-widget-name">{widgetLabel(view.widget)}</strong>
              <code className="studio-widget-code">{view.widget}</code>
            </>
          ) : (
            <code className="studio-ev-widget-name">{view.route ?? 'app'}</code>
          )}
        </td>
        <td className="studio-ev-detail">
          <EventDetail event={view} stored={stored} />
        </td>
        <td className="studio-ev-route">
          <code>{view.route ?? 'n/a'}</code>
        </td>
        <td className="studio-ev-meta">
          <code>{view.buildId ?? 'n/a'}</code>
          <span>sample {view.sampleRate ?? 1}</span>
        </td>
        <td className="studio-ev-expand">
          <button
            type="button"
            className="studio-ev-expand-button"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => onToggle(stored.id)}
          >
            <span className="studio-ev-expand-caret" aria-hidden="true">
              {expanded ? '▾' : '▸'}
            </span>
            {expanded ? 'Hide' : 'Details'}
          </button>
        </td>
      </tr>
      {expanded && (
        <tr className="studio-ev-details-row" id={detailsId}>
          <td colSpan={7}>
            <EventPayloadInspector event={stored} />
          </td>
        </tr>
      )}
    </Fragment>
  )
}

function LocalEventLog({
  events,
  storedEvents,
  counts,
  widgetFilter,
  onClearWidgetFilter,
}: {
  events: FoggleEvent[]
  storedEvents: readonly FoggleEventV2[]
  counts: Record<FoggleEventKind, number>
  widgetFilter: EventWidgetFilter | null
  onClearWidgetFilter: () => void
}) {
  const [filter, setFilter] = useState<'all' | FoggleEventKind>('all')
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(new Set())
  const newestFirst = useMemo(() => storedRowsNewestFirst(events, storedEvents), [events, storedEvents])
  const widgetScoped = useMemo(
    () => newestFirst.filter((row) => matchesRowWidget(row, widgetFilter)),
    [newestFirst, widgetFilter],
  )
  const visible = useMemo(
    () => widgetScoped.filter((row) => matchesRowKind(row, filter)),
    [filter, widgetScoped],
  )
  const displayed = visible.slice(0, MAX_VISIBLE_EVENTS)
  const filters: Array<'all' | FoggleEventKind> = ['all', ...EVENT_KINDS]
  const toggleExpanded = (id: string) => setExpandedIds((current) => toggledIds(current, id))

  return (
      <section className="studio-panel studio-panel-flush" aria-label="Event log">
        <header className="studio-panel-head studio-panel-head-pad">
          <div>
            <h2 className="studio-panel-title">Raw event stream</h2>
            <p className="studio-panel-sub">
              Newest first. Every row is an event the provider emitted, carrying{' '}
              <code>buildId</code> and <code>sampleRate</code>; nothing is synthesized here. Open{' '}
              <strong>Details</strong> on any row to see every event field, every metadata key, and the raw JSON.
            </p>
          </div>
          <div className="studio-panel-tags">
            <span className="studio-tag">
              <Icon name="list" size={12} />
              {events.length} captured
            </span>
            <span className="studio-tag">
              <Icon name="eye" size={12} />
              {displayed.length} shown
            </span>
          </div>
        </header>

        <div className="studio-filterbar studio-filterbar-pad" role="group" aria-label="Filter events by kind">
          {filters.map((kind) => (
            <button
              type="button"
              key={kind}
              className={`studio-filter${kind === 'all' ? '' : ` studio-kind-${kind}`}`}
              aria-pressed={filter === kind}
              onClick={() => setFilter(kind)}
            >
              <Icon
                name={kind === 'all' ? 'layers' : EVENT_KIND_ICON[kind]}
                size={12}
                strokeWidth={1.8}
              />
              {kind === 'all' ? 'All' : EVENT_KIND_LABEL[kind]}
              <span className="studio-filter-count">
                {kind === 'all' ? widgetScoped.length : widgetScoped.filter((row) => row.view.kind === kind).length}
              </span>
            </button>
          ))}
        </div>

        <WidgetFilterChip widgetFilter={widgetFilter} onClearWidgetFilter={onClearWidgetFilter} />

        {displayed.length === 0 ? (
          <div className="studio-panel-pad">
            <EmptyState
              mascot={events.length === 0}
              title={events.length === 0 ? 'No events yet' : 'Nothing matches this filter'}
            >
              {events.length === 0
                ? 'Open the live demo and scroll the feed. Impressions land after a widget stays half-visible for a second; clicks, remote loads and vitals follow. Event capture must be on.'
                : 'No events match this filter in this browser yet. Pick another filter or reset the demo to start fresh.'}
            </EmptyState>
          </div>
        ) : (
          <div
            className="studio-table-wrap"
            role="region"
            aria-label="Event stream table"
            tabIndex={0}
          >
            <table className="studio-table studio-events-table">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Widget / route</th>
                  <th scope="col">Detail</th>
                  <th scope="col">Route</th>
                  <th scope="col">Build · sample</th>
                  <th scope="col">
                    <span className="studio-visually-hidden">Event details</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {displayed.map((row) => (
                  <EventLogRow
                    key={row.stored.id}
                    row={row}
                    expanded={expandedIds.has(row.stored.id)}
                    onToggle={toggleExpanded}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {visible.length > MAX_VISIBLE_EVENTS && (
          <footer className="studio-panel-foot studio-panel-foot-pad">
            Showing the newest {MAX_VISIBLE_EVENTS} of {visible.length} matching events.
          </footer>
        )}
      </section>
  )
}

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

function App() {
  const controller = useLiveDemo()
  const [{ tab, scope }, navigate] = useReducer(studioNavigationReducer, INITIAL_STUDIO_NAVIGATION)
  const [suggestionFilter, setSuggestionFilter] = useState<SuggestionFilter>('all')
  const [focusWidget, setFocusWidget] = useState<string | null>(null)
  const [eventWidgetFilter, setEventWidgetFilter] = useState<EventWidgetFilter | null>(null)
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)
  const [cloudConfig, setCloudConfig] = useState<CloudConfig>(cloudConfigFromDefines)
  const [globalLoad, setGlobalLoad] = useState<GlobalLoadState>({ status: 'loading' })
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rollupAbortRef = useRef<AbortController | null>(null)

  useEffect(
    () => () => {
      if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
    },
    [],
  )

  const showNotice = (message: string) => {
    if (noticeTimer.current !== null) clearTimeout(noticeTimer.current)
    setSessionNotice(message)
    noticeTimer.current = setTimeout(() => {
      noticeTimer.current = null
      setSessionNotice(null)
    }, 2500)
  }

  const handleReset = () => {
    controller.reset()
    showNotice('Demo reset · local data cleared')
    setFocusWidget(null)
  }

  const selectTab = (next: Tab) => {
    setFocusWidget(null)
    setEventWidgetFilter(null)
    navigate({ type: 'select-tab', tab: next })
  }

  const selectScope = (next: Scope) => {
    setFocusWidget(null)
    setEventWidgetFilter(null)
    navigate({ type: 'select-scope', scope: next })
  }

  const openLocalEvents = (widgetOrSlot: string | null) => {
    setFocusWidget(null)
    setEventWidgetFilter(widgetOrSlot === null ? null : { widgetOrSlot })
    navigate({ type: 'select-scope', scope: 'personalized' })
    navigate({ type: 'select-tab', tab: 'events' })
  }

  const showInWidgets = (widgetId: string) => {
    setFocusWidget(widgetId)
    navigate({ type: 'select-tab', tab: 'widgets' })
  }

  const events = asViews(controller.events)

  // Counting events is cheap and drives the always-visible Topbar, so it stays
  // urgent. The report (analyze) and suggestions are heavier and only feed the
  // sidebar badges and the non-demo tabs, so they follow a deferred copy of the
  // log: React recomputes them at background priority and coalesces bursts of
  // 300ms flushes into a single pass once scrolling pauses.
  const deferredEvents = useDeferredValue(events)

  const report = useMemo(
    () =>
      analyze({
        ...AUDIT_SETTINGS,
        events: controller.events,
        buildId: BUILD_ID,
        now: Date.now(),
      }),
    [deferredEvents],
  )

  const suggestions = useMemo(
    () => suggestWidgets(report, AUDIT_SETTINGS.suggestionOptions),
    [report],
  )

  const fromThisBuild = useMemo(
    () => events.filter((event) => event.buildId === BUILD_ID).length,
    [events],
  )

  useEffect(() => {
    const abort = new AbortController()
    void loadCloudConfig().then((config) => {
      if (abort.signal.aborted) return
      setCloudConfig(config)
    })
    return () => abort.abort()
  }, [])

  const refreshCloud = () => {
    if (cloudConfig.apiUrl.length === 0) return
    rollupAbortRef.current?.abort()
    const abort = new AbortController()
    rollupAbortRef.current = abort
    setGlobalLoad({ status: 'loading' })
    void fetchRollups({
      apiUrl: cloudConfig.apiUrl,
      signal: abort.signal,
    }).then((result) => {
      if (abort.signal.aborted) return
      setGlobalLoad(globalLoadStateFromResult(result, AUDIT_SETTINGS))
    })
  }

  useEffect(() => {
    if (cloudConfig.apiUrl.length === 0) return
    refreshCloud()
    return () => {
      rollupAbortRef.current?.abort()
    }
  }, [cloudConfig])

  const openSuggestions = (filter: SuggestionFilter) => {
    setSuggestionFilter(filter)
    navigate({ type: 'select-tab', tab: 'suggestions' })
  }

  const usePersonalized = () => selectScope('personalized')

  const renderGlobalAnalyzeView = (analyzeTab: GlobalAnalyzeTab, { audit, totals }: LiveGlobalLoadState) => {
    if (analyzeTab === 'events') {
      return (
        <EventsView
          source={{
            scope: 'global',
            totals,
            localEventCount: controller.events.length,
            onUsePersonalized: usePersonalized,
            onOpenLocalEvents: openLocalEvents,
          }}
        />
      )
    }
    if (analyzeTab === 'widgets') {
      return (
        <WidgetsView
          report={audit.auditReport}
          focusWidget={focusWidget}
          globalWidgets={{
            notice: <CoverageNoticeBanner notice={widgetsCoverageNotice(audit)} />,
            withheldPresentation: audit.status === 'collected' ? 'below-privacy-floor' : 'not-collected',
            totals,
          }}
        />
      )
    }
    if (audit.status !== 'collected') return null
    return (
      <SuggestionsView
        report={audit.auditReport}
        suggestions={audit.auditSuggestions}
        filter={suggestionFilter}
        onFilterChange={setSuggestionFilter}
        minBytes={MIN_BYTES}
        minImpressions={MIN_IMPRESSIONS}
        onOpenDemo={() => selectTab('demo')}
        onShowInWidgets={showInWidgets}
        globalPlan={{
          notice: <CoverageNoticeBanner notice={suggestionsCoverageNotice(audit)} />,
          hasNoPublishedWidgets: audit.publishedWidgetCount === 0,
        }}
      />
    )
  }

  const dataset = selectStudioDataset(
    scope,
    {
      scope: 'personalized',
      buildId: BUILD_ID,
      localEvents: events,
      auditReport: report,
      auditSuggestions: suggestions,
    },
    { scope: 'global', buildId: BUILD_ID, load: globalLoadStateFor(cloudConfig, globalLoad) },
  )

  return (
    <div className="studio-app" data-studio-scope={dataset.scope}>
      <Sidebar
        tab={tab}
        dataset={dataset}
        onScopeChange={selectScope}
        onSelectTab={selectTab}
        controller={controller}
        onReset={handleReset}
      />
      <div className="studio-main">
        <Topbar
          tab={tab}
          scope={scope}
          controller={controller}
          events={events}
          fromThisBuild={fromThisBuild}
          notice={sessionNotice}
          globalDataset={{ scope: 'global', buildId: BUILD_ID, load: globalLoadStateFor(cloudConfig, globalLoad) }}
          onRefreshGlobal={refreshCloud}
        />
        <main className="studio-content">
          {dataset.scope === 'global' ? (
            <GlobalStudioView
              dataset={dataset}
              tab={tab}
              onRefresh={refreshCloud}
              onUsePersonalized={usePersonalized}
              renderAnalyzeView={renderGlobalAnalyzeView}
            />
          ) : (
            <>
              <section className="studio-pane studio-pane-demo" hidden={tab !== 'demo'}>
                <div className="studio-demo-note">
                  <div className="studio-demo-note-copy">
                    <span className="studio-demo-note-label">Live demo</span>
                    <p>
                      This is the real Northstar app, mounted once and kept alive while you switch
                      tabs. Scroll the feed to record impressions, click a card to record an
                      interaction, then watch Overview, Suggestions, Widgets and Events recompute
                      from those events.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="studio-btn studio-btn-primary"
                    onClick={() => selectTab('overview')}
                  >
                    See live report
                    <Icon name="arrow" size={14} />
                  </button>
                </div>
                <DemoExperience controller={controller} showInspector cloudConfig={cloudConfig} />
              </section>

              {tab === 'overview' && (
                <OverviewView
                  report={dataset.auditReport}
                  suggestions={dataset.auditSuggestions}
                  events={deferredEvents}
                  storedEvents={controller.events}
                  consent={controller.consent}
                  onOpenDemo={() => selectTab('demo')}
                  onOpenSuggestions={openSuggestions}
                  onOpenEvents={() => selectTab('events')}
                />
              )}

              {tab === 'suggestions' && (
                <SuggestionsView
                  report={dataset.auditReport}
                  suggestions={dataset.auditSuggestions}
                  filter={suggestionFilter}
                  onFilterChange={setSuggestionFilter}
                  minBytes={MIN_BYTES}
                  minImpressions={MIN_IMPRESSIONS}
                  onOpenDemo={() => selectTab('demo')}
                  onShowInWidgets={showInWidgets}
                />
              )}

              {tab === 'widgets' && <WidgetsView report={dataset.auditReport} focusWidget={focusWidget} />}

              {tab === 'events' && (
                <EventsView
                  source={{
                    scope: 'personalized',
                    events: dataset.localEvents,
                    storedEvents: controller.events,
                    widgetFilter: eventWidgetFilter,
                    onClearWidgetFilter: () => setEventWidgetFilter(null),
                  }}
                />
              )}
            </>
          )}

          <footer className="studio-foot">
            {dataset.scope === 'global' && <GlobalFreshnessNote dataset={dataset} />}
            {scope === 'global'
              ? `Global shows public sample data from Foggle Cloud for all visitors and all builds. Personalized shows live data from this browser for build ${BUILD_ID}. Bytes come from the real esbuild metafile of the demo widgets.`
              : 'Personalized scope uses this browser’s events. When Foggle Cloud is connected, the live demo also sends those events there. Bytes come from the real esbuild metafile of the demo widgets.'}
          </footer>
        </main>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
