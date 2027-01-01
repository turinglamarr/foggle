import { performanceOpportunitiesCardTag } from '../src/entries/performanceOpportunities.js'
import type { FogglePerformanceOpportunitiesCard } from '../src/entries/performanceOpportunities.js'

const parameters = new URLSearchParams(window.location.search)
const theme = parameters.get('theme') === 'light' ? 'light' : 'dark'
const requestedState = parameters.get('state') ?? 'active'
document.documentElement.setAttribute('data-theme', theme)

const ACTIVE_MODEL = {
  deliveryMode: 'advisory_recommendation',
  dataClassification: 'untrusted_aggregate_telemetry',
  investigationMode: 'root_cause_diagnostic_v1',
  window: { from: '2026-12-24', to: '2026-12-30', days: 7 },
  privacyFloor: 5,
  projectIdentifier: 'proj-8f42b1c0-3a2d-4c11-9e12-foggle000001',
  activeActorCount: 142,
  opportunities: [
    {
      opportunityId: 'checkout_review_carousel',
      surfaceHierarchy: 'store/checkout',
      widgetName: 'Checkout review carousel',
      renderedActorCount: 142,
      interactionRate: 0.06,
      loadTiming: { p50Milliseconds: 336, p75Milliseconds: 480, p95Milliseconds: 768 },
      renderTiming: { p50Milliseconds: 133, p75Milliseconds: 190 },
      estimatedSavingsMilliseconds: 670,
      recommendedAction: 'code_split',
      recommendationSummary: 'Advisory recommendation: review how Checkout review carousel loads for visitors in this window.',
    },
    {
      opportunityId: 'pricing_comparison_chart',
      surfaceHierarchy: 'marketing/pricing',
      widgetName: 'Pricing comparison chart',
      renderedActorCount: 89,
      interactionRate: 0.11,
      loadTiming: { p50Milliseconds: 217, p75Milliseconds: 310, p95Milliseconds: 496 },
      estimatedSavingsMilliseconds: 310,
      recommendedAction: 'conditional_render',
      recommendationSummary: 'Advisory recommendation: review how Pricing comparison chart loads for visitors in this window.',
    },
    {
      opportunityId: 'support_widget_bundle',
      surfaceHierarchy: 'app/dashboard',
      widgetName: 'Support widget bundle',
      renderedActorCount: 64,
      interactionRate: 0.03,
      loadTiming: { p50Milliseconds: 168, p75Milliseconds: 240, p95Milliseconds: 384 },
      estimatedSavingsMilliseconds: 240,
      recommendedAction: 'defer_load',
      recommendationSummary: 'Advisory recommendation: review how Support widget bundle loads for visitors in this window.',
    },
  ],
}

const STATE_CONFIGS: Readonly<Record<string, {
  readonly state?: FogglePerformanceOpportunitiesCard['state']
  readonly dataModel: Readonly<Record<string, unknown>>
  readonly messagingUnavailable?: boolean
}>> = {
  active: { state: 'populated', dataModel: ACTIVE_MODEL },
  loading: { state: 'loading', dataModel: ACTIVE_MODEL },
  empty: { state: 'empty', dataModel: { ...ACTIVE_MODEL, state: 'empty', opportunities: [] } },
  'privacy-floor': {
    state: 'populated',
    dataModel: { ...ACTIVE_MODEL, state: 'privacy_floor' },
  },
  error: {
    state: 'error',
    dataModel: {
      ...ACTIVE_MODEL,
      state: 'error',
      opportunities: [],
      errorDetail: {
        eyebrow: 'Render failure',
        title: 'Surface failed to render',
        description: '12 of 48 opens timed out before first render. Host returned an empty container.',
        metricLabel: '25.0%',
        syncCaption: 'Error context synced to agent · Empty container timeout',
      },
    },
  },
  'no-messaging': {
    state: 'populated',
    dataModel: ACTIVE_MODEL,
    messagingUnavailable: true,
  },
}

const stage = document.getElementById('performance-stage')
const namesToRender = requestedState === 'all' ? Object.keys(STATE_CONFIGS) : [requestedState]

namesToRender.forEach((name) => {
  const config = STATE_CONFIGS[name] ?? STATE_CONFIGS.active
  const card = document.createElement(performanceOpportunitiesCardTag) as FogglePerformanceOpportunitiesCard
  card.setAttribute('data-sample', name)
  if (config.state !== undefined) card.state = config.state
  card.dataModel = config.dataModel
  if (config.messagingUnavailable === true) card.messagingUnavailable = true
  stage?.appendChild(card)
})
