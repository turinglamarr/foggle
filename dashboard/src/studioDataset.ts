import type { AuditReport, Suggestion } from '@foggle/audit'
import type { WebEventView } from '@foggle/web'
import type { CloudConfig } from '../../demo/src/cloudConfig.js'
import { buildGlobalAudit, type GlobalAudit } from './globalAudit.js'
import { observationsFromOverallTotals, type GlobalObservation } from './globalObservations.js'
import {
  aggregateOverallTotals,
  hasPublicActivity,
  totalEventCount,
  type GlobalOverallTotals,
} from './globalOverallTotals.js'
import type { RollupReadData, RollupReadResult } from './rollups.js'
import type { StudioAuditSettings } from './studioAuditSettings.js'

export type StudioTab = 'demo' | 'overview' | 'suggestions' | 'widgets' | 'events'
export type StudioScope = 'personalized' | 'global'

export interface PersonalizedStudioDataset {
  readonly scope: 'personalized'
  readonly buildId: string
  readonly localEvents: WebEventView[]
  readonly auditReport: AuditReport
  readonly auditSuggestions: Suggestion[]
}

export interface LiveGlobalLoadState {
  readonly status: 'live'
  readonly totals: GlobalOverallTotals
  readonly observations: readonly GlobalObservation[]
  readonly audit: GlobalAudit
}

export type GlobalLoadState =
  | { readonly status: 'offline' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | LiveGlobalLoadState

export interface GlobalStudioDataset {
  readonly scope: 'global'
  readonly buildId: string
  readonly load: GlobalLoadState
}

export type StudioDataset = PersonalizedStudioDataset | GlobalStudioDataset

export type NavigationBadges = Readonly<Partial<Record<StudioTab, number>>>

export interface StudioNavigation {
  readonly tab: StudioTab
  readonly scope: StudioScope
}

export type StudioNavigationAction =
  | { readonly type: 'select-tab'; readonly tab: StudioTab }
  | { readonly type: 'select-scope'; readonly scope: StudioScope }

export const INITIAL_STUDIO_NAVIGATION: StudioNavigation = { tab: 'demo', scope: 'personalized' }

export function studioNavigationReducer(navigation: StudioNavigation, action: StudioNavigationAction): StudioNavigation {
  if (action.type === 'select-tab') return { ...navigation, tab: action.tab }
  return { ...navigation, scope: action.scope }
}

export function globalLoadStateFromResult(result: RollupReadResult, settings: StudioAuditSettings): GlobalLoadState {
  if (!result.ok) return { status: 'error', message: result.error }
  return liveGlobalLoadState(result.data, settings)
}

export function liveGlobalLoadState(data: RollupReadData, settings: StudioAuditSettings): LiveGlobalLoadState {
  const totals = aggregateOverallTotals(data)
  return {
    status: 'live',
    totals,
    observations: observationsFromOverallTotals(totals),
    audit: buildGlobalAudit(data.rollups, settings, totals.latestUpdatedAtMilliseconds),
  }
}

export function hasGlobalActivity(load: LiveGlobalLoadState): boolean {
  return hasPublicActivity(load.totals) || load.audit.status === 'collected'
}

export function publishedWidgetCount({ audit, totals }: LiveGlobalLoadState): number {
  if (audit.status === 'collected') return audit.publishedWidgetCount
  const activeIds = new Set(totals.widgets.widgets.map((widget) => widget.name))
  return audit.auditReport.widgets.filter((widget) => activeIds.has(widget.id)).length
}

export function globalLoadStateFor(config: CloudConfig, load: GlobalLoadState): GlobalLoadState {
  if (config.apiUrl.length === 0) return { status: 'offline' }
  return load
}

export function selectStudioDataset(
  scope: StudioScope,
  personalized: PersonalizedStudioDataset,
  global: GlobalStudioDataset,
): StudioDataset {
  return scope === 'global' ? global : personalized
}

function globalNavigationBadges(load: GlobalLoadState): NavigationBadges {
  if (load.status !== 'live' || !hasGlobalActivity(load)) return {}
  return {
    suggestions: load.audit.status === 'collected' ? load.audit.auditSuggestions.length : load.observations.length,
    widgets: load.audit.auditReport.widgets.length,
    events: totalEventCount(load.totals.events),
  }
}

export function navigationBadgesFor(dataset: StudioDataset): NavigationBadges {
  if (dataset.scope === 'global') return globalNavigationBadges(dataset.load)
  return {
    suggestions: dataset.auditSuggestions.length,
    widgets: dataset.auditReport.widgets.length,
    events: dataset.localEvents.length,
  }
}
