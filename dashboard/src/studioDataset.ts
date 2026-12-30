import type { AuditReport, Suggestion } from '@foggle/audit'
import type { WebEventView } from '@foggle/web'
import type { CloudConfig } from '../../demo/src/cloudConfig.js'
import { observationsFromOverallTotals, type GlobalObservation } from './globalObservations.js'
import { aggregateOverallTotals, type GlobalOverallTotals } from './globalOverallTotals.js'
import type { RollupReadData, RollupReadResult } from './rollups.js'

export type StudioTab = 'demo' | 'overview' | 'suggestions' | 'widgets' | 'events'
export type StudioScope = 'personalized' | 'global'

export interface PersonalizedStudioDataset {
  readonly scope: 'personalized'
  readonly buildId: string
  readonly localEvents: readonly WebEventView[]
  readonly auditReport: AuditReport
  readonly auditSuggestions: readonly Suggestion[]
}

export type GlobalLoadState =
  | { readonly status: 'offline' }
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'live'
      readonly totals: GlobalOverallTotals
      readonly observations: readonly GlobalObservation[]
    }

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

export function globalLoadStateFromResult(result: RollupReadResult): GlobalLoadState {
  if (!result.ok) return { status: 'error', message: result.error }
  return liveGlobalLoadState(result.data)
}

export function liveGlobalLoadState(data: RollupReadData): GlobalLoadState {
  const totals = aggregateOverallTotals(data)
  return { status: 'live', totals, observations: observationsFromOverallTotals(totals) }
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

export function navigationBadgesFor(dataset: StudioDataset): NavigationBadges {
  if (dataset.scope === 'global') return {}
  return {
    suggestions: dataset.auditSuggestions.length,
    widgets: dataset.auditReport.widgets.length,
    events: dataset.localEvents.length,
  }
}
