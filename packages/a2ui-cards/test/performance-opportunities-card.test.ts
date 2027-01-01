// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from 'vitest'
import { chooseCardActionDelivery } from '../src/contract/actionBridge.js'
import {
  FogglePerformanceOpportunitiesCard,
  performanceOpportunitiesCardTag,
  registerPerformanceOpportunitiesCard,
} from '../src/entries/performanceOpportunities.js'
import {
  buildPerformanceOpportunitiesFocalPayload,
  formatRecommendationSubtext,
  parsePerformanceOpportunitiesModel,
  resolvePerformanceOpportunitiesRenderState,
} from '../src/elements/performanceOpportunitiesModel.js'
import {
  buildSelectedCardContextSlice,
  readSelectedCardFocalFields,
  SEND_TO_AGENT_ACTION_ID,
  SEND_TO_AGENT_LABEL,
} from '../src/sendToAgent/selectedCardContext.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

const ACTIVE_SAMPLE_MODEL = Object.freeze({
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
})

const FORBIDDEN_COPY_PATTERN =
  /\b(?:copy prompt|helpful|not helpful|load_ms|render_ms|dwell_ms|tools\/call|ui:\/\/|teardown|p75|lcp|inp|cls|a2ui|dailyrollups|autodefer|defer_load)\b/i

const SLASH_COMMAND_PATTERN = /(?:^|\s)\/[a-z][a-z0-9-]*(?:\s|$)/i

beforeAll(() => {
  registerPerformanceOpportunitiesCard()
})

async function mountCard(input: {
  readonly state?: string
  readonly dataModel?: Readonly<Record<string, unknown>>
  readonly messagingUnavailable?: boolean
}): Promise<FogglePerformanceOpportunitiesCard> {
  const element = document.createElement(performanceOpportunitiesCardTag) as FogglePerformanceOpportunitiesCard
  if (input.state !== undefined) element.state = input.state as FogglePerformanceOpportunitiesCard['state']
  if (input.dataModel !== undefined) element.dataModel = input.dataModel
  if (input.messagingUnavailable === true) element.messagingUnavailable = true
  document.body.appendChild(element)
  await element.updateComplete
  return element
}

function readShadowText(element: FogglePerformanceOpportunitiesCard): string {
  return element.shadowRoot?.textContent?.replace(/\s+/g, ' ').trim() ?? ''
}

describe('performanceOpportunitiesModel', () => {
  it('parses canonical opportunities, sorts descending by estimated savings, caps at 3, and preserves immutability', () => {
    const unsorted = Object.freeze({
      window: { from: '2026-12-01', to: '2026-12-30', days: 30 },
      activeActorCount: 40,
      opportunities: Object.freeze([
        {
      opportunityId: 'opportunity_fourth_smallest',
      surfaceHierarchy: 'app/settings',
      widgetName: 'Fourth smallest',
      renderedActorCount: 20,
      interactionRate: 0.02,
      loadTiming: { p50Milliseconds: 120, p75Milliseconds: 120 },
      estimatedSavingsMilliseconds: 120,
      recommendedAction: 'defer_load',
    },
        {
      opportunityId: 'opportunity_second_largest',
      surfaceHierarchy: 'app/pricing',
      widgetName: 'Second largest',
      renderedActorCount: 22,
      interactionRate: 0.11,
      loadTiming: { p50Milliseconds: 310, p75Milliseconds: 310 },
      estimatedSavingsMilliseconds: 310,
      recommendedAction: 'conditional_render',
    },
        {
      opportunityId: 'opportunity_largest_savings',
      surfaceHierarchy: 'store/checkout',
      widgetName: 'Largest savings',
      renderedActorCount: 40,
      interactionRate: 0.06,
      loadTiming: { p50Milliseconds: 480, p75Milliseconds: 480 },
      renderTiming: { p50Milliseconds: 190, p75Milliseconds: 190 },
      estimatedSavingsMilliseconds: 670,
      recommendedAction: 'code_split',
    },
        {
      opportunityId: 'opportunity_third_largest',
      surfaceHierarchy: 'app/dashboard',
      widgetName: 'Third largest',
      renderedActorCount: 15,
      interactionRate: 0.03,
      loadTiming: { p50Milliseconds: 240, p75Milliseconds: 240 },
      estimatedSavingsMilliseconds: 240,
      recommendedAction: 'reorder_preload',
    },
      ]),
    })

    const parsed = parsePerformanceOpportunitiesModel(unsorted)
    expect(parsed.selectedTimeWindow).toBe('30d')
    expect(parsed.recommendations.map((item) => item.title)).toEqual([
      'Largest savings',
      'Second largest',
      'Third largest',
    ])
    expect(parsed.recommendations.map((item) => item.strategyLabel)).toEqual([
      'Code-split',
      'Conditional render',
      'Reorder preload',
    ])
    expect(unsorted.opportunities[0]?.widgetName).toBe('Fourth smallest')
  })

  it('suppresses opportunities with fewer than 5 rendered actors without leaking counts', () => {
    const parsed = parsePerformanceOpportunitiesModel({
      activeActorCount: 18,
      opportunities: [
        {
      opportunityId: 'opportunity_tiny_cohort_widget',
      surfaceHierarchy: 'app/admin',
      widgetName: 'Tiny cohort widget',
      renderedActorCount: 4,
      interactionRate: 0.01,
      loadTiming: { p50Milliseconds: 900, p75Milliseconds: 900 },
      estimatedSavingsMilliseconds: 900,
      recommendedAction: 'code_split',
    },
        {
      opportunityId: 'opportunity_checkout_review_carousel',
      surfaceHierarchy: 'store/checkout',
      widgetName: 'Checkout review carousel',
      renderedActorCount: 18,
      interactionRate: 0.07,
      loadTiming: { p50Milliseconds: 520, p75Milliseconds: 520 },
      estimatedSavingsMilliseconds: 520,
      recommendedAction: 'code_split',
    },
      ],
    })

    expect(parsed.privacyFloorActive).toBe(false)
    expect(parsed.recommendations.map((item) => item.title)).toEqual(['Checkout review carousel'])
  })

  it('activates privacy floor when activeActorCount < 5 or every opportunity is suppressed', () => {
    const lowActors = parsePerformanceOpportunitiesModel({
      ...ACTIVE_SAMPLE_MODEL,
      activeActorCount: 3,
    })
    expect(lowActors.privacyFloorActive).toBe(true)
    expect(lowActors.recommendations).toEqual([])

    const allSuppressed = parsePerformanceOpportunitiesModel({
      opportunities: [
        {
      opportunityId: 'opportunity_private_widget',
      surfaceHierarchy: 'app/private',
      widgetName: 'Private widget',
      renderedActorCount: 2,
      interactionRate: 0.04,
      loadTiming: { p50Milliseconds: 410, p75Milliseconds: 410 },
      estimatedSavingsMilliseconds: 410,
      recommendedAction: 'code_split',
    },
      ],
    })
    expect(allSuppressed.privacyFloorActive).toBe(true)
    expect(allSuppressed.recommendations).toEqual([])
  })

  it('rejects forbidden protocol or internal metric jargon in untrusted labels', () => {
    const parsed = parsePerformanceOpportunitiesModel({
      title: 'load_ms report',
      opportunities: [
        {
      opportunityId: 'opportunity_checkout_carousel',
      surfaceHierarchy: 'store/checkout',
      widgetName: 'Checkout carousel',
      renderedActorCount: 12,
      interactionRate: 0.05,
      loadTiming: { p50Milliseconds: 400, p75Milliseconds: 400 },
      estimatedSavingsMilliseconds: 400,
      recommendedAction: 'code_split',
    },
      ],
    })
    expect(parsed.title).toBe('Slowest unused code')
    expect(parsed.recommendations[0]?.strategyLabel).toBe('Code-split')
  })

  it('builds a clean SelectedCardContextSlice with the real selected opportunity and no invented event name', () => {
    const parsed = parsePerformanceOpportunitiesModel(ACTIVE_SAMPLE_MODEL)
    const focalFields = buildPerformanceOpportunitiesFocalPayload(parsed)
    const slice = buildSelectedCardContextSlice(readSelectedCardFocalFields(focalFields))
    expect(slice).toBeDefined()
    expect(slice?.schemaVersion).toBe(1)
    expect(slice?.dataClassification).toBe('untrusted_aggregate_telemetry')
    expect(slice?.investigationMode).toBe('root_cause_diagnostic_v1')
    expect(slice?.projectIdentifier).toBe('proj-8f42b1c0-3a2d-4c11-9e12-foggle000001')
    expect(slice?.targetEventName).toBeUndefined()
    expect(slice?.targetSurfaceHierarchy).toBe('store/checkout')
    expect(slice?.selectedOpportunity).toEqual({
      opportunityId: 'checkout_review_carousel',
      surfaceHierarchy: 'store/checkout',
      widgetName: 'Checkout review carousel',
      recommendedAction: 'code_split',
      estimatedSavingsMilliseconds: 670,
      interactionRate: 0.06,
      renderedActorCount: 142,
    })
    expect(slice?.aggregates).toEqual({
      recommendationCount: 3,
      estimatedSavingsMilliseconds: 670,
      actorCount: 142,
    })
    expect(resolvePerformanceOpportunitiesRenderState({
      rawState: 'populated',
      model: parsed,
      messagingUnavailableAttribute: false,
    })).toBe('active')
  })

describe('<foggle-performance-opportunities-card>', () => {
  it('renders Active state with Row 1 terracotta cue only, 3 recommendations, and single Send to agent CTA', async () => {
    const card = await mountCard({ dataModel: ACTIVE_SAMPLE_MODEL })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="active"]')).not.toBeNull()
    expect(shadow.querySelectorAll('[data-focal-row="true"]').length).toBe(1)
    expect(shadow.querySelectorAll('[data-focal-row="false"]').length).toBe(2)
    const buttons = shadow.querySelectorAll('button')
    expect(buttons.length).toBe(1)
    expect(buttons[0]?.textContent?.trim()).toBe(SEND_TO_AGENT_LABEL)
    expect(buttons[0]?.getAttribute('data-primary-cta')).toBe('true')
    const text = readShadowText(card)
    expect(text).toContain('Slowest unused code')
    expect(text).toContain('7d · 3 recommendations')
    expect(text).toContain('Checkout review carousel')
    expect(text).toContain('−670 ms')
    expect(FORBIDDEN_COPY_PATTERN.test(text)).toBe(false)
    card.remove()
  })

  it('renders Loading state with aria-busy and zero CTA buttons', async () => {
    const card = await mountCard({ state: 'loading', dataModel: ACTIVE_SAMPLE_MODEL })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="loading"]')?.getAttribute('aria-busy')).toBe('true')
    expect(shadow.querySelectorAll('button').length).toBe(0)
    card.remove()
  })

  it('renders Empty state with Waiting meta and zero CTA buttons', async () => {
    const card = await mountCard({ state: 'empty', dataModel: { ...ACTIVE_SAMPLE_MODEL, state: 'empty', opportunities: [] } })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="empty"]')).not.toBeNull()
    expect(shadow.querySelectorAll('button').length).toBe(0)
    const text = readShadowText(card)
    expect(text).toContain('Waiting')
    expect(text).toContain('No performance opportunities yet')
    expect(FORBIDDEN_COPY_PATTERN.test(text)).toBe(false)
    card.remove()
  })

  it('renders Privacy floor state without leaking actor counts or rendering a CTA', async () => {
    const card = await mountCard({
      dataModel: {
        ...ACTIVE_SAMPLE_MODEL,
        activeActorCount: 3,
      },
    })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="privacy-floor"]')).not.toBeNull()
    expect(shadow.querySelectorAll('button').length).toBe(0)
    const text = readShadowText(card)
    expect(text).toContain('Withheld')
    expect(text).toContain('Below privacy floor')
    expect(text).not.toContain('Checkout review carousel')
    expect(text).not.toContain('670')
    expect(FORBIDDEN_COPY_PATTERN.test(text)).toBe(false)
    card.remove()
  })

  it('renders Error state with single focal terracotta error row and Send to agent CTA', async () => {
    const card = await mountCard({
      state: 'error',
      dataModel: {
        title: 'Slowest unused code',
        selectedTimeWindow: '7d',
        projectIdentifier: 'proj-error-check',
        errorDetail: {
          eyebrow: 'Render failure',
          title: 'Surface failed to render',
          description: '12 of 48 opens timed out before first render. Host returned an empty container.',
          metricLabel: '25.0%',
          syncCaption: 'Error context synced to agent · Empty container timeout',
        },
      },
    })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="error"]')?.getAttribute('role')).toBe('alert')
    expect(shadow.querySelectorAll('[data-focal-row="true"]').length).toBe(1)
    expect(shadow.querySelectorAll('button').length).toBe(1)
    const text = readShadowText(card)
    expect(text).toContain('Surface failed to render')
    expect(FORBIDDEN_COPY_PATTERN.test(text)).toBe(false)
    card.remove()
  })

  it('renders No-Messaging state omitting the button cleanly with zero Copy prompt fallback', async () => {
    const card = await mountCard({
      dataModel: ACTIVE_SAMPLE_MODEL,
      messagingUnavailable: true,
    })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="no-messaging"]')).not.toBeNull()
    expect(shadow.querySelectorAll('button').length).toBe(0)
    expect(shadow.querySelectorAll('[data-focal-row="true"]').length).toBe(1)
    const text = readShadowText(card)
    expect(text).toContain('Read-only host')
    expect(text).toContain('Direct agent messaging unavailable in this host. Action cleanly omitted.')
    expect(FORBIDDEN_COPY_PATTERN.test(text)).toBe(false)
    card.remove()
  })

  it('blocks untrusted synthetic clicks and delivers neutral Send to agent context on trusted clicks', async () => {
    const card = await mountCard({ dataModel: ACTIVE_SAMPLE_MODEL })
    const button = card.shadowRoot!.querySelector('button')!
    let recorded: readonly FoggleActionDetail[] = []
    card.addEventListener('foggle-action', (event) => {
      recorded = [...recorded, (event as CustomEvent<FoggleActionDetail>).detail]
    })

    button.dispatchEvent(new Event('click', { bubbles: true, composed: true }))
    expect(recorded.length).toBe(0)

    const trustedEvent = { isTrusted: true } as unknown as Event
    ;(card as unknown as { handleSendToAgentClick(event: Event): void }).handleSendToAgentClick(trustedEvent)
    expect(recorded.length).toBe(1)
    const detail = recorded[0]!
    expect(detail.actionId).toBe(SEND_TO_AGENT_ACTION_ID)

    const delivery = chooseCardActionDelivery({
      action: {
        surfaceId: detail.surfaceId,
        actionId: detail.actionId,
        payload: detail.payload,
        source: 'foggle-action',
      },
      hostCapabilities: {
        supportsToolsCall: true,
        supportsUiMessage: true,
        supportsUpdateModelContext: true,
      },
      trustedGesture: true,
    })
    expect(delivery.kind).toBe('send_to_agent')
    if (delivery.kind === 'send_to_agent') {
      expect(delivery.modelContextUpdate?.investigationMode).toBe('root_cause_diagnostic_v1')
      expect(delivery.modelContextUpdate?.projectIdentifier).toBe('proj-8f42b1c0-3a2d-4c11-9e12-foggle000001')
      expect(delivery.modelContextUpdate?.targetSurfaceHierarchy).toBe('store/checkout')
      expect(SLASH_COMMAND_PATTERN.test(delivery.message)).toBe(false)
    }
    card.remove()
  })
})
})

const BACKEND_STRUCTURED_CONTENT = Object.freeze({
  ok: true,
  tool: 'foggle_get_performance_opportunities',
  projectId: 'proj-8f42b1c0-3a2d-4c11-9e12-foggle000001',
  dataClassification: 'untrusted_aggregate_telemetry',
  data: Object.freeze({
    deliveryMode: 'advisory_recommendation',
    dataClassification: 'untrusted_aggregate_telemetry',
    investigationMode: 'root_cause_diagnostic_v1',
    window: { from: '2026-12-01', to: '2026-12-30', days: 30 },
    privacyFloor: 5,
    state: 'active',
    opportunities: [
      {
        opportunityId: 'opp-7f3a',
        surfaceHierarchy: 'checkout-flow/OrderSummary',
        widgetName: 'order_summary_carousel',
        buildIdentifier: 'build-2026-12-30-a1',
        renderedActorCount: 212,
        interactionRate: 0.064,
        loadTiming: { p50Milliseconds: 310, p75Milliseconds: 480, p95Milliseconds: 910 },
        renderTiming: { p50Milliseconds: 120, p75Milliseconds: 190, p95Milliseconds: 340 },
        estimatedSavingsMilliseconds: 670,
        recommendedAction: 'code_split',
        recommendationSummary:
          'Advisory recommendation: consider code splitting this large bundle because observed interaction rate is low.',
        widgetPosition: 2,
      },
      {
        opportunityId: 'opp-2b91',
        surfaceHierarchy: 'Marketing/Pricing-Table',
        widgetName: 'Pricing comparison chart',
        renderedActorCount: 96,
        interactionRate: 0.112,
        loadTiming: { p50Milliseconds: 200, p75Milliseconds: 310 },
        estimatedSavingsMilliseconds: 310,
        recommendedAction: 'conditional_render',
        recommendationSummary: 'Advisory recommendation: review whether this rarely used widget needs to render by default.',
      },
      {
        opportunityId: 'opp-55c0',
        surfaceHierarchy: 'app/dashboard',
        widgetName: 'Support widget bundle',
        renderedActorCount: 64,
        interactionRate: 0.03,
        loadTiming: { p50Milliseconds: 150, p75Milliseconds: 240 },
        renderTiming: { p50Milliseconds: 20, p75Milliseconds: 40 },
        estimatedSavingsMilliseconds: 240,
        recommendedAction: 'defer_load',
        recommendationSummary: 'Advisory recommendation: consider lazy loading this eager widget to reduce upfront load latency.',
      },
      {
        opportunityId: 'opp-9d12',
        surfaceHierarchy: 'app/settings',
        widgetName: 'Settings promo banner',
        renderedActorCount: 31,
        interactionRate: 0.02,
        loadTiming: { p50Milliseconds: 80, p75Milliseconds: 120 },
        estimatedSavingsMilliseconds: 120,
        recommendedAction: 'reorder_preload',
        recommendationSummary: 'Advisory recommendation: investigate slow asset or data loading for this widget.',
      },
    ],
  }),
})

describe('canonical performance opportunities wire contract', () => {
  it('renders every visible row from a realistic structuredContent payload with accurate fields', async () => {
    const card = await mountCard({ dataModel: BACKEND_STRUCTURED_CONTENT })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="active"]')).not.toBeNull()
    const rows = [...shadow.querySelectorAll('.opportunity-row')]
    expect(rows.length).toBe(3)
    const rowTexts = rows.map((row) => row.textContent?.replace(/\s+/g, ' ').trim() ?? '')
    expect(rowTexts[0]).toContain('Top recommendation · Code-split')
    expect(rowTexts[0]).toContain('order summary carousel')
    expect(rowTexts[0]).toContain('−670 ms')
    expect(rowTexts[0]).toContain('480 ms load · 190 ms render · 6% interacted · OrderSummary')
    expect(rowTexts[1]).toContain('Pricing comparison chart')
    expect(rowTexts[1]).toContain('Conditional render')
    expect(rowTexts[1]).toContain('310 ms load · 11% interacted · Pricing Table')
    expect(rowTexts[2]).toContain('Support widget bundle')
    expect(rowTexts[2]).toContain('Defer load')
    expect(readShadowText(card)).toContain('30d · 3 recommendations')
    expect(FORBIDDEN_COPY_PATTERN.test(readShadowText(card))).toBe(false)
    card.remove()
  })

  it('accepts the structuredContent.data object directly and keeps hyphenated and uppercase surfaces', () => {
    const parsed = parsePerformanceOpportunitiesModel(BACKEND_STRUCTURED_CONTENT.data)
    expect(parsed.projectIdentifier).toBeUndefined()
    expect(parsed.recommendations.map((item) => item.selectedOpportunity.surfaceHierarchy)).toEqual([
      'checkout-flow/OrderSummary',
      'Marketing/Pricing-Table',
      'app/dashboard',
    ])
    const wrapped = parsePerformanceOpportunitiesModel(BACKEND_STRUCTURED_CONTENT)
    expect(wrapped.projectIdentifier).toBe('proj-8f42b1c0-3a2d-4c11-9e12-foggle000001')
    expect(wrapped.recommendations[0]?.selectedOpportunity).toEqual({
      opportunityId: 'opp-7f3a',
      surfaceHierarchy: 'checkout-flow/OrderSummary',
      widgetName: 'order_summary_carousel',
      recommendedAction: 'code_split',
      estimatedSavingsMilliseconds: 670,
      interactionRate: 0.064,
      renderedActorCount: 212,
      buildIdentifier: 'build-2026-12-30-a1',
      widgetPosition: 2,
    })
  })

  it('maps every recommended action to its plain-English label', () => {
    const labels = ['code_split', 'defer_load', 'conditional_render', 'reorder_preload'].map((recommendedAction) => {
      const [first] = BACKEND_STRUCTURED_CONTENT.data.opportunities
      return parsePerformanceOpportunitiesModel({
        opportunities: [{ ...first, recommendedAction }],
      }).recommendations[0]?.strategyLabel
    })
    expect(labels).toEqual(['Code-split', 'Defer load', 'Conditional render', 'Reorder preload'])
  })

  it('rejects interaction rates outside 0..1 instead of clamping them', () => {
    const [first] = BACKEND_STRUCTURED_CONTENT.data.opportunities
    const parsed = parsePerformanceOpportunitiesModel({
      opportunities: [
        { ...first, opportunityId: 'too_high', interactionRate: 1.4 },
        { ...first, opportunityId: 'negative', interactionRate: -0.1 },
        { ...first, opportunityId: 'valid', interactionRate: 1 },
      ],
    })
    expect(parsed.recommendations.map((item) => item.selectedOpportunity.opportunityId)).toEqual(['valid'])
    expect(parsed.recommendations[0]?.interactionPercent).toBe(100)
  })

  it('drops rows with missing or invalid surfaceHierarchy instead of inventing a surface', () => {
    const [first, second] = BACKEND_STRUCTURED_CONTENT.data.opportunities
    const withoutSurface = Object.fromEntries(Object.entries(first!).filter(([key]) => key !== 'surfaceHierarchy'))
    const parsed = parsePerformanceOpportunitiesModel({
      opportunities: [
        withoutSurface,
        { ...first, surfaceHierarchy: 'checkout flow/<script>' },
        { ...second },
      ],
    })
    expect(parsed.recommendations.map((item) => item.selectedOpportunity.surfaceHierarchy)).toEqual(['Marketing/Pricing-Table'])
    const focalFields = buildPerformanceOpportunitiesFocalPayload(parsed)
    expect(focalFields.targetSurfaceHierarchy).toBe('Marketing/Pricing-Table')

    const noneValid = parsePerformanceOpportunitiesModel({
      projectIdentifier: 'proj-8f42b1c0-3a2d-4c11-9e12-foggle000001',
      opportunities: [withoutSurface],
    })
    const emptyFocalFields = buildPerformanceOpportunitiesFocalPayload(noneValid)
    expect(emptyFocalFields.targetSurfaceHierarchy).toBeUndefined()
    expect(emptyFocalFields.selectedOpportunity).toBeUndefined()
    expect(emptyFocalFields).toEqual({
      projectIdentifier: 'proj-8f42b1c0-3a2d-4c11-9e12-foggle000001',
      selectedTimeWindow: '7d',
    })
  })

  it('rejects oversized widget labels instead of truncating them', () => {
    const [first, second] = BACKEND_STRUCTURED_CONTENT.data.opportunities
    const oversizedWidgetName = 'W'.repeat(65)
    const parsed = parsePerformanceOpportunitiesModel({
      title: 'T'.repeat(65),
      opportunities: [{ ...first, widgetName: oversizedWidgetName }, { ...second }],
    })
    expect(parsed.title).toBe('Slowest unused code')
    expect(parsed.recommendations.map((item) => item.title)).toEqual(['Pricing comparison chart'])
    expect(JSON.stringify(parsed)).not.toContain('W'.repeat(64))

    const boundary = parsePerformanceOpportunitiesModel({
      opportunities: [{ ...first, widgetName: 'B'.repeat(64) }],
    })
    expect(boundary.recommendations[0]?.title).toBe('B'.repeat(64))
  })

  it('honors canonical payload states for empty and privacy floor', () => {
    const emptyModel = parsePerformanceOpportunitiesModel({ ...BACKEND_STRUCTURED_CONTENT.data, state: 'empty' })
    expect(resolvePerformanceOpportunitiesRenderState({
      rawState: 'populated',
      model: emptyModel,
      messagingUnavailableAttribute: false,
    })).toBe('empty')
    const withheldModel = parsePerformanceOpportunitiesModel({ ...BACKEND_STRUCTURED_CONTENT.data, state: 'privacy_floor' })
    expect(withheldModel.recommendations).toEqual([])
    expect(resolvePerformanceOpportunitiesRenderState({
      rawState: 'populated',
      model: withheldModel,
      messagingUnavailableAttribute: false,
    })).toBe('privacy-floor')
  })

  it('delivers the selected opportunity and investigation mode on a trusted Send to agent click', async () => {
    const card = await mountCard({ dataModel: BACKEND_STRUCTURED_CONTENT })
    let recordedEvents: readonly FoggleActionDetail[] = []
    card.addEventListener('foggle-action', (event) => {
      recordedEvents = [...recordedEvents, (event as CustomEvent<FoggleActionDetail>).detail]
    })
    ;(card as unknown as { handleSendToAgentClick(event: Event): void }).handleSendToAgentClick(
      { isTrusted: true } as unknown as Event,
    )
    expect(recordedEvents.length).toBe(1)
    const delivery = chooseCardActionDelivery({
      action: {
        surfaceId: recordedEvents[0]!.surfaceId,
        actionId: recordedEvents[0]!.actionId,
        payload: recordedEvents[0]!.payload,
        source: 'foggle-action',
      },
      hostCapabilities: { supportsToolsCall: true, supportsUiMessage: true, supportsUpdateModelContext: true },
      trustedGesture: true,
    })
    expect(delivery.kind).toBe('send_to_agent')
    if (delivery.kind === 'send_to_agent') {
      expect(delivery.modelContextUpdate?.investigationMode).toBe('root_cause_diagnostic_v1')
      expect(delivery.modelContextUpdate?.targetSurfaceHierarchy).toBe('checkout-flow/OrderSummary')
      expect(delivery.modelContextUpdate?.selectedOpportunity?.opportunityId).toBe('opp-7f3a')
      expect(delivery.modelContextUpdate?.targetEventName).toBeUndefined()
      expect(Object.hasOwn(delivery.modelContextUpdate ?? {}, 'targetEventName')).toBe(false)
    }
    card.remove()
  })
})

describe('live cross-repo performance opportunities rows', () => {
  const liveDataModel = {
  "deliveryMode": "advisory_recommendation",
  "dataClassification": "untrusted_aggregate_telemetry",
  "investigationMode": "root_cause_diagnostic_v1",
  "window": {
    "from": "2026-12-24",
    "to": "2026-12-30",
    "days": 7
  },
  "privacyFloor": 5,
  "opportunities": [
    {
      "opportunityId": "/store/checkout::slash_widget",
      "surfaceHierarchy": "/store/checkout",
      "widgetName": "slash_widget",
      "buildIdentifier": "a1b2c3d4e5f67890",
      "renderedActorCount": 20,
      "interactionRate": 0,
      "loadTiming": {
        "p50Milliseconds": 300,
        "p75Milliseconds": 480,
        "p95Milliseconds": 700
      },
      "renderTiming": {
        "p50Milliseconds": 100,
        "p75Milliseconds": 190,
        "p95Milliseconds": 300
      },
      "estimatedSavingsMilliseconds": 670,
      "recommendedAction": "code_split",
      "recommendationSummary": "Advisory recommendation: consider code splitting this large bundle because observed interaction rate is low.",
      "widgetPosition": 1
    },
    {
      "opportunityId": "app.overview::dotted_widget",
      "surfaceHierarchy": "app.overview",
      "widgetName": "dotted_widget",
      "buildIdentifier": "a1b2c3d4e5f67890",
      "renderedActorCount": 20,
      "interactionRate": 0,
      "loadTiming": {
        "p50Milliseconds": 300,
        "p75Milliseconds": 480,
        "p95Milliseconds": 700
      },
      "renderTiming": {
        "p50Milliseconds": 100,
        "p75Milliseconds": 190,
        "p95Milliseconds": 300
      },
      "estimatedSavingsMilliseconds": 670,
      "recommendedAction": "code_split",
      "recommendationSummary": "Advisory recommendation: consider code splitting this large bundle because observed interaction rate is low.",
      "widgetPosition": 1
    },
    {
      "opportunityId": "app/$checkout::dollar_widget",
      "surfaceHierarchy": "app/$checkout",
      "widgetName": "dollar_widget",
      "buildIdentifier": "a1b2c3d4e5f67890",
      "renderedActorCount": 20,
      "interactionRate": 0,
      "loadTiming": {
        "p50Milliseconds": 300,
        "p75Milliseconds": 480,
        "p95Milliseconds": 700
      },
      "renderTiming": {
        "p50Milliseconds": 100,
        "p75Milliseconds": 190,
        "p95Milliseconds": 300
      },
      "estimatedSavingsMilliseconds": 670,
      "recommendedAction": "code_split",
      "recommendationSummary": "Advisory recommendation: consider code splitting this large bundle because observed interaction rate is low.",
      "widgetPosition": 1
    },
    {
      "opportunityId": "app/settings::settings_promo",
      "surfaceHierarchy": "app/settings",
      "widgetName": "settings_promo",
      "buildIdentifier": "a1b2c3d4e5f67890",
      "renderedActorCount": 20,
      "loadTiming": {
        "p50Milliseconds": 300,
        "p75Milliseconds": 480,
        "p95Milliseconds": 700
      },
      "renderTiming": {
        "p50Milliseconds": 100,
        "p75Milliseconds": 190,
        "p95Milliseconds": 300
      },
      "estimatedSavingsMilliseconds": 670,
      "recommendedAction": "reorder_preload",
      "recommendationSummary": "Advisory recommendation: consider reordering preload so this later widget does not compete with earlier content.",
      "widgetPosition": 4
    },
    {
      "opportunityId": "checkout-flow/OrderSummary::order_summary_carousel",
      "surfaceHierarchy": "checkout-flow/OrderSummary",
      "widgetName": "order_summary_carousel",
      "buildIdentifier": "a1b2c3d4e5f67890",
      "renderedActorCount": 20,
      "interactionRate": 0,
      "loadTiming": {
        "p50Milliseconds": 300,
        "p75Milliseconds": 480,
        "p95Milliseconds": 700
      },
      "renderTiming": {
        "p50Milliseconds": 100,
        "p75Milliseconds": 190,
        "p95Milliseconds": 300
      },
      "estimatedSavingsMilliseconds": 670,
      "recommendedAction": "code_split",
      "recommendationSummary": "Advisory recommendation: consider code splitting this large bundle because observed interaction rate is low.",
      "widgetPosition": 1
    },
    {
      "opportunityId": "Marketing/Pricing-Table::pricing_chart",
      "surfaceHierarchy": "Marketing/Pricing-Table",
      "widgetName": "pricing_chart",
      "buildIdentifier": "a1b2c3d4e5f67890",
      "renderedActorCount": 20,
      "interactionRate": 0,
      "estimatedSavingsMilliseconds": 0,
      "recommendedAction": "conditional_render",
      "recommendationSummary": "Advisory recommendation: consider rendering this rarely used widget only when it is needed.",
      "widgetPosition": 1
    }
  ],
  "state": "active"
} as const

  const survivingRows = liveDataModel.opportunities.map((opportunity) => {
    const parsed = parsePerformanceOpportunitiesModel({ ...liveDataModel, opportunities: [opportunity] })
    return { opportunity, recommendation: parsed.recommendations[0] }
  })

  it('keeps all 6 live rows, including omitted interactionRate and omitted loadTiming', () => {
    expect(liveDataModel.opportunities.length).toBe(6)
    expect(survivingRows.filter(({ recommendation }) => recommendation !== undefined).length).toBe(6)
    expect(survivingRows.map(({ recommendation }) => recommendation?.selectedOpportunity.opportunityId)).toEqual([
      '/store/checkout::slash_widget',
      'app.overview::dotted_widget',
      'app/$checkout::dollar_widget',
      'app/settings::settings_promo',
      'checkout-flow/OrderSummary::order_summary_carousel',
      'Marketing/Pricing-Table::pricing_chart',
    ])
    expect(survivingRows.map(({ recommendation }) => recommendation?.selectedOpportunity.surfaceHierarchy)).toEqual([
      '/store/checkout',
      'app.overview',
      'app/$checkout',
      'app/settings',
      'checkout-flow/OrderSummary',
      'Marketing/Pricing-Table',
    ])
    const settingsPromo = survivingRows[3]!.recommendation!
    expect(settingsPromo.interactionPercent).toBeUndefined()
    expect(Object.hasOwn(settingsPromo.selectedOpportunity, 'interactionRate')).toBe(false)
    expect(formatRecommendationSubtext(settingsPromo)).toBe('480 ms load · 190 ms render · settings')
    const pricingChart = survivingRows[5]!.recommendation!
    expect(pricingChart.loadDurationMilliseconds).toBeUndefined()
    expect(formatRecommendationSubtext(pricingChart)).toBe('0% interacted · Pricing Table')
  })

  it('still drops rows whose interactionRate or loadTiming is present but invalid', () => {
    const [first] = liveDataModel.opportunities
    const invalidRows = [
      { ...first, interactionRate: 1.5 },
      { ...first, interactionRate: Number.NaN },
      { ...first, loadTiming: { p50Milliseconds: 10 } },
    ]
    invalidRows.forEach((opportunity) => {
      expect(parsePerformanceOpportunitiesModel({ ...liveDataModel, opportunities: [opportunity] }).recommendations).toEqual([])
    })
  })

  it('renders the live rows and sends the surface::widget opportunityId without a projectId', async () => {
    const card = await mountCard({ dataModel: liveDataModel })
    const shadow = card.shadowRoot!
    expect(shadow.querySelector('[data-state="active"]')).not.toBeNull()
    expect(shadow.querySelectorAll('.opportunity-row').length).toBe(3)
    const captured: { detail?: FoggleActionDetail } = {}
    card.addEventListener('foggle-action', (event) => {
      captured.detail = (event as CustomEvent<FoggleActionDetail>).detail
    })
    ;(card as unknown as { handleSendToAgentClick(event: Event): void }).handleSendToAgentClick(
      { isTrusted: true } as unknown as Event,
    )
    const detail = captured.detail!
    expect(detail.actionId).toBe(SEND_TO_AGENT_ACTION_ID)
    expect(Object.hasOwn(detail.payload, 'projectIdentifier')).toBe(false)
    const delivery = chooseCardActionDelivery({
      action: { surfaceId: detail.surfaceId, actionId: detail.actionId, payload: detail.payload, source: 'foggle-action' },
      hostCapabilities: { supportsToolsCall: true, supportsUiMessage: true, supportsUpdateModelContext: true },
      trustedGesture: true,
    })
    expect(delivery.kind).toBe('send_to_agent')
    if (delivery.kind === 'send_to_agent') {
      const update = delivery.modelContextUpdate
      expect(update).toBeDefined()
      expect(Object.hasOwn(update ?? {}, 'projectIdentifier')).toBe(false)
      expect(update?.investigationMode).toBe('root_cause_diagnostic_v1')
      expect(update?.selectedOpportunity?.opportunityId).toBe('/store/checkout::slash_widget')
      expect(update?.selectedOpportunity?.opportunityId).not.toBeNull()
      expect(update?.targetSurfaceHierarchy).toBe('/store/checkout')
    }
    card.remove()
  })

  it('still rejects a provided projectIdentifier that fails validation', () => {
    const parsed = parsePerformanceOpportunitiesModel(liveDataModel)
    const focalFields = buildPerformanceOpportunitiesFocalPayload(parsed)
    expect(buildSelectedCardContextSlice(readSelectedCardFocalFields(focalFields))).toBeDefined()
    expect(buildSelectedCardContextSlice({ ...focalFields, projectIdentifier: 'not valid!' })).toBeUndefined()
    expect(buildSelectedCardContextSlice({ ...focalFields, projectId: '-bad' })).toBeUndefined()
    const withoutOpportunity = Object.fromEntries(Object.entries(focalFields).filter(([key]) => key !== 'selectedOpportunity'))
    expect(buildSelectedCardContextSlice(withoutOpportunity)).toBeUndefined()
  })
})
