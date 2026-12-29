// Marketing homepage entry. Registers only the four live cards the hero
// chat shows, then fills each card with its sample data.
import { defineElement } from '../packages/a2ui-cards/src/elements/define.js'
import { FoggleConformanceCard, conformanceCardTag } from '../packages/a2ui-cards/src/elements/conformanceCard.js'
import { FoggleHighlightsCard, highlightsCardTag } from '../packages/a2ui-cards/src/elements/highlightsCard.js'
import { FogglePathCard, pathCardTag } from '../packages/a2ui-cards/src/elements/pathCard.js'
import { registerDependencyImpactCard, type DependencyImpactCardModel } from '../packages/a2ui-cards/src/entries/dependencyImpact.js'

defineElement(conformanceCardTag, FoggleConformanceCard)
defineElement(highlightsCardTag, FoggleHighlightsCard)
defineElement(pathCardTag, FogglePathCard)
registerDependencyImpactCard()

const integrationsSample: DependencyImpactCardModel = {
  cardType: 'dependency_impact',
  upstreamCause: {
    dependencyServiceName: 'Plaid Identity API',
    httpStatusCodes: [503],
    httpStatusLabel: 'Service Unavailable',
    outageStartedMinutesAgo: 14,
    isOutageOngoing: true,
    errorRatePercent: 38.4,
    failedCallCount: 412,
    p95LatencySeconds: 4.8,
    p95LatencyBaselineMultiplier: 6.2,
  },
  downstreamUserFlowImpacts: [
    {
      userFlowName: 'Onboarding & ID Verification',
      severityLevel: 'critical',
      changePercent: -41,
      changeMetricKind: 'completion',
      affectedActorCount: 186,
      affectedActorCountLabel: 'users blocked',
    },
    {
      userFlowName: 'Bank Link',
      severityLevel: 'high',
      changePercent: -29,
      changeMetricKind: 'completion',
      affectedActorCount: 94,
      affectedActorCountLabel: 'attempts failed',
    },
    {
      userFlowName: 'Account Activation',
      severityLevel: 'elevated',
      changePercent: -18,
      changeMetricKind: 'conversion',
      affectedActorCount: 62,
      affectedActorCountLabel: 'drop-offs',
    },
  ],
  fixPromptForYourAi: 'Plaid Identity API has returned 503 errors for 14 minutes. Find what is failing in identity verification and propose a fix.',
}

type CardWithData = Element & { dataModel: Readonly<Record<string, unknown>> }

const sampleDataBySurface: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  marketing_checkout_path: {
    title: 'Checkout path',
    steps: [
      { label: 'Checkout', percent: 100 },
      { label: 'Payment', percent: 58, snag: true },
      { label: 'Done', percent: 41 },
    ],
    insight: 'Most people who left stopped at the payment step, right after yesterday\'s deploy.',
    suggestedPrompts: [],
  },
  marketing_slowest_today: {
    title: 'What stood out today',
    rowVisual: 'sparkline',
    items: [
      {
        eyebrow: 'Needs a look',
        label: 'Search results slowed down',
        detail: 'Results take about 4 seconds to show, while most pages take about 1 second.',
        valueLabel: 'Slower',
        sparkPoints: [8, 9, 8, 10, 16, 24],
        tone: 'err',
      },
      {
        eyebrow: 'Steady',
        label: 'Other pages stayed fast',
        detail: 'Most other pages still show in about 1 second.',
        valueLabel: 'Steady',
        sparkPoints: [10, 11, 10, 9, 10, 10],
        tone: 'ok',
      },
    ],
  },
  marketing_usage: {
    preset: 'product-web',
    windowLabel: 'Last 7 days',
    headline: 'Search and saved items bring people back',
    kpis: [
      { value: '64%', label: 'come back weekly' },
      { value: 'Search', label: 'most used' },
      { value: 'Tips panel', label: 'rarely opened' },
    ],
    heroTitle: 'Product health',
    scoreLabel: '88%',
    subtitle: 'People keep coming back for search and saved items.',
  },
  marketing_integrations: { ...integrationsSample },
}

for (const card of document.querySelectorAll('foggle-path-card, foggle-highlights-card, foggle-conformance-card, foggle-dependency-impact-card')) {
  const sampleData = sampleDataBySurface[card.getAttribute('surface-id') ?? '']
  if (sampleData === undefined) continue
  ;(card as CardWithData).dataModel = sampleData
}
