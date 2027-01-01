import { performanceOpportunitiesCardTag } from '../src/entries/performanceOpportunities.js'
import type { FogglePerformanceOpportunitiesCard } from '../src/entries/performanceOpportunities.js'

const parameters = new URLSearchParams(window.location.search)
const theme = parameters.get('theme') === 'light' ? 'light' : 'dark'
const requestedState = parameters.get('state') ?? 'active'
document.documentElement.setAttribute('data-theme', theme)

const ACTIVE_MODEL = {
  title: 'Slowest unused code',
  selectedTimeWindow: '7d',
  projectIdentifier: 'proj-8f42b1c0-3a2d-4c11-9e12-foggle000001',
  activeActorCount: 142,
  recommendations: [
    {
      identifier: 'checkout_review_carousel',
      title: 'Checkout review carousel',
      strategyLabel: 'Code-split',
      surfaceLabel: 'checkout',
      surfaceHierarchy: 'store/checkout',
      estimatedSavingsMilliseconds: 670,
      loadDurationMilliseconds: 480,
      renderDurationMilliseconds: 190,
      interactionPercent: 6,
      impactSharePercent: 84,
      actorCount: 142,
      targetEventName: 'checkout_review_viewed',
    },
    {
      identifier: 'pricing_comparison_chart',
      title: 'Pricing comparison chart',
      strategyLabel: 'Mount on view',
      surfaceLabel: 'pricing',
      surfaceHierarchy: 'marketing/pricing',
      estimatedSavingsMilliseconds: 310,
      loadDurationMilliseconds: 310,
      interactionPercent: 11,
      impactSharePercent: 46,
      actorCount: 89,
      targetEventName: 'pricing_chart_viewed',
    },
    {
      identifier: 'support_widget_bundle',
      title: 'Support widget bundle',
      strategyLabel: 'Load on click',
      surfaceLabel: 'dashboard',
      surfaceHierarchy: 'app/dashboard',
      estimatedSavingsMilliseconds: 240,
      loadDurationMilliseconds: 240,
      interactionPercent: 3,
      impactSharePercent: 32,
      actorCount: 64,
      targetEventName: 'support_widget_opened',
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
  empty: { state: 'empty', dataModel: { title: 'Slowest unused code', recommendations: [] } },
  'privacy-floor': {
    state: 'populated',
    dataModel: { ...ACTIVE_MODEL, activeActorCount: 3 },
  },
  error: {
    state: 'error',
    dataModel: {
      title: 'Slowest unused code',
      selectedTimeWindow: '7d',
      projectIdentifier: 'proj-8f42b1c0-3a2d-4c11-9e12-foggle000001',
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
