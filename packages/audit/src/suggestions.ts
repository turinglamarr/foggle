import type { LoadMode } from '@foggle/web'
import type { AuditReport, EngagementPublication, WidgetReport } from './types.js'

export type SuggestionKind = 'split' | 'defer' | 'lazy-load' | 'collect-data' | 'keep'
export type SuggestionPriority = 'high' | 'medium' | 'low'

export interface SuggestionOptions {
  /** Allocated bytes at or above which a lazy-load suggestion is made. Default 100_000. */
  lazyBytes?: number
  /** Allocated bytes at or above which lazy loading prefers intent over visible. Default 150_000. */
  intentBytes?: number
}

export interface Suggestion {
  widget: string
  kind: SuggestionKind
  priority: SuggestionPriority
  title: string
  detail: string
  /** Suggested loading strategy when the suggestion is about deferring code. */
  loadMode?: LoadMode
  allocatedBytes: number
  /** Approximate bytes kept out of the initial path if this action is taken. */
  savingBytes?: number
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} kB`
  return `${bytes} B`
}

function formatPct(value: number | undefined): string {
  return value === undefined ? 'n/a' : `${(value * 100).toFixed(2)}%`
}

function formatCount(value: number): string {
  if (Math.abs(value - Math.round(value)) < 1e-9) return String(Math.round(value))
  return value.toFixed(1)
}

function evidence(widget: WidgetReport): string {
  const impressions = widget.impressions ?? 0
  const effective = widget.effectiveImpressions ?? impressions
  if (Math.abs(effective - impressions) < 0.05) {
    return `${formatCount(impressions)} impressions`
  }
  return `${formatCount(effective)} effective impressions (${formatCount(impressions)} raw)`
}

const UNPUBLISHED_EVIDENCE: Readonly<Record<EngagementPublication['status'], string>> = {
  'not-published': 'Usage counts are withheld because fewer than 5 visitors were seen or there were no events',
  'position-data-incomplete': 'Position data is incomplete, so usage cannot be corrected for placement',
}

function unpublishedEvidence(widget: WidgetReport): string | undefined {
  return widget.engagementPublication && UNPUBLISHED_EVIDENCE[widget.engagementPublication.status]
}

function collectingDataDetail(widget: WidgetReport, timingText: string, bytes: number): string {
  const unpublished = unpublishedEvidence(widget)
  if (unpublished) {
    return `${unpublished}. Load it ${timingText} in the meantime; up to ${formatBytes(bytes)} stays out of the initial load.`
  }
  return `Not enough data to justify eager loading (${evidence(widget)} so far). Load it ${timingText} while collecting data; up to ${formatBytes(bytes)} stays out of the initial load.`
}

function collectDataDetail(widget: WidgetReport, minImpressions: number): string {
  const unpublished = unpublishedEvidence(widget)
  if (unpublished) return `${unpublished}. Keep the widget visible and wait for complete usage data before judging it.`
  return `Only ${evidence(widget)} so far (${minImpressions} effective impressions needed to judge usage). Keep the widget visible and collect more data.`
}

function loadModeFor(bytes: number, opts: Required<SuggestionOptions>): LoadMode {
  return bytes >= opts.intentBytes ? 'intent' : 'visible'
}

function timing(mode: LoadMode): string {
  return mode === 'intent' ? 'on hover or focus (intent)' : 'when it scrolls into view'
}

/**
 * Size-driven loading advice for widgets that are not already deferred by
 * verdict: split widgets after splitting, large engaged widgets, and large
 * widgets still collecting data. Returns null below `lazyBytes`.
 */
function lazySuggestion(
  widget: WidgetReport,
  opts: Required<SuggestionOptions>,
): Suggestion | null {
  const bytes = widget.allocatedBytes
  if (bytes < opts.lazyBytes) return null

  const mode = loadModeFor(bytes, opts)
  const timingText = timing(mode)
  let detail: string

  switch (widget.verdict) {
    case 'split':
      detail = `After splitting, load it ${timingText} instead of eagerly; up to ${formatBytes(bytes)} stays out of the initial load.`
      break
    case 'insufficient-data':
      detail = collectingDataDetail(widget, timingText, bytes)
      break
    case 'keep':
      detail = `Engaged widget, but ${formatBytes(bytes)} is large. Load it ${timingText} to protect the initial load.`
      break
    case 'defer':
      return null
    default: {
      const exhaustive: never = widget.verdict
      throw new Error(`foggle: unexpected verdict "${String(exhaustive)}"`)
    }
  }

  return {
    widget: widget.id,
    kind: 'lazy-load',
    priority: 'medium',
    title: `Load ${widget.id} lazily`,
    detail,
    loadMode: mode,
    allocatedBytes: bytes,
    savingBytes: bytes,
  }
}

/**
 * Turns a widget audit into ranked, explainable actions. Uses only the
 * report's byte allocation and usage joins; thresholds are explicit so the
 * dashboard does not invent hidden policy.
 */
export function suggestWidgets(
  report: AuditReport,
  options: SuggestionOptions = {},
): Suggestion[] {
  const opts: Required<SuggestionOptions> = {
    lazyBytes: options.lazyBytes ?? 100_000,
    intentBytes: options.intentBytes ?? 150_000,
  }
  const minImpressions = report.minImpressions ?? 100
  const minCtr = report.minCtr ?? 0.02
  const out: Suggestion[] = []

  for (const widget of report.widgets) {
    const bytes = widget.allocatedBytes
    const interactions = widget.interactions ?? 0

    if (widget.verdict === 'split') {
      const siblings = widget.coBundledWith.length
        ? widget.coBundledWith.join(', ')
        : 'sibling widgets'
      out.push({
        widget: widget.id,
        kind: 'split',
        priority: 'high',
        title: `Split ${widget.id} from its bundle`,
        detail: `Still bundled with ${siblings}. Split it out first; until it has its own chunk, loading it lazily or caching it separately has no effect.`,
        allocatedBytes: bytes,
      })
    } else if (widget.verdict === 'defer') {
      const usage =
        interactions === 0
          ? `0 interactions across ${evidence(widget)}`
          : `${formatPct(widget.correctedCtr)} corrected CTR (below ${formatPct(minCtr)}) across ${evidence(widget)}`
      const mode = loadModeFor(bytes, opts)
      out.push({
        widget: widget.id,
        kind: 'defer',
        priority: 'high',
        title: `Defer ${widget.id}`,
        detail: `Weak usage: ${usage}. Keep the feature, but load it ${timing(mode)} instead of eagerly; up to ${formatBytes(bytes)} stays out of the initial path.`,
        loadMode: mode,
        allocatedBytes: bytes,
        savingBytes: bytes,
      })
    } else if (widget.verdict === 'insufficient-data') {
      out.push({
        widget: widget.id,
        kind: 'collect-data',
        priority: 'medium',
        title: `Collect more data for ${widget.id}`,
        detail: collectDataDetail(widget, minImpressions),
        allocatedBytes: bytes,
      })
    } else {
      const below = widget.reasons.some((reason) => reason.startsWith('below-threshold'))
      out.push({
        widget: widget.id,
        kind: 'keep',
        priority: 'low',
        title: below ? `Keep ${widget.id} as is` : `Keep ${widget.id} in the main bundle`,
        detail: below
          ? `Below the ${formatBytes(report.minBytes)} threshold; not worth splitting or deferring.`
          : `Engaged: ${formatPct(widget.correctedCtr)} corrected CTR over ${evidence(widget)}. Keep it.`,
        allocatedBytes: bytes,
      })
    }

    // A deferred verdict already carries its loading strategy; no duplicate action.
    const lazy = widget.verdict === 'defer' ? null : lazySuggestion(widget, opts)
    if (lazy) out.push(lazy)
  }

  const priorityRank: Record<SuggestionPriority, number> = { high: 0, medium: 1, low: 2 }
  return out.sort(
    (a, b) =>
      priorityRank[a.priority] - priorityRank[b.priority] ||
      b.allocatedBytes - a.allocatedBytes ||
      a.widget.localeCompare(b.widget) ||
      a.kind.localeCompare(b.kind),
  )
}
