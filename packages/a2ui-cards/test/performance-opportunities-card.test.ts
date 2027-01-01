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
  parsePerformanceOpportunitiesModel,
  resolvePerformanceOpportunitiesRenderState,
} from '../src/elements/performanceOpportunitiesModel.js'
import {
  buildSelectedCardContextSlice,
  SEND_TO_AGENT_ACTION_ID,
  SEND_TO_AGENT_LABEL,
} from '../src/sendToAgent/selectedCardContext.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

const ACTIVE_SAMPLE_MODEL = Object.freeze({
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
  it('parses, sorts descending by estimated savings, caps at 3, and preserves immutability', () => {
    const unsorted = Object.freeze({
      selectedTimeWindow: '30d',
      activeActorCount: 40,
      recommendations: Object.freeze([
        {
          title: 'Fourth smallest',
          strategyLabel: 'Load on click',
          surfaceHierarchy: 'app/settings',
          estimatedSavingsMilliseconds: 120,
          loadDurationMilliseconds: 120,
          interactionPercent: 2,
          actorCount: 20,
        },
        {
          title: 'Second largest',
          strategyLabel: 'Mount on view',
          surfaceHierarchy: 'app/pricing',
          estimatedSavingsMilliseconds: 310,
          loadDurationMilliseconds: 310,
          interactionPercent: 11,
          actorCount: 22,
        },
        {
          title: 'Largest savings',
          strategyLabel: 'Code-split',
          surfaceHierarchy: 'store/checkout',
          estimatedSavingsMilliseconds: 670,
          loadDurationMilliseconds: 480,
          renderDurationMilliseconds: 190,
          interactionPercent: 6,
          actorCount: 40,
        },
        {
          title: 'Third largest',
          strategyLabel: 'Load on click',
          surfaceHierarchy: 'app/dashboard',
          estimatedSavingsMilliseconds: 240,
          loadDurationMilliseconds: 240,
          interactionPercent: 3,
          actorCount: 15,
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
    expect(unsorted.recommendations[0]?.title).toBe('Fourth smallest')
  })

  it('suppresses recommendations with fewer than 5 actors without leaking counts', () => {
    const parsed = parsePerformanceOpportunitiesModel({
      activeActorCount: 18,
      recommendations: [
        {
          title: 'Tiny cohort widget',
          strategyLabel: 'Code-split',
          surfaceHierarchy: 'app/admin',
          estimatedSavingsMilliseconds: 900,
          loadDurationMilliseconds: 900,
          interactionPercent: 1,
          actorCount: 4,
        },
        {
          title: 'Checkout review carousel',
          strategyLabel: 'Code-split',
          surfaceHierarchy: 'store/checkout',
          estimatedSavingsMilliseconds: 520,
          loadDurationMilliseconds: 520,
          interactionPercent: 7,
          actorCount: 18,
        },
      ],
    })

    expect(parsed.privacyFloorActive).toBe(false)
    expect(parsed.recommendations.map((item) => item.title)).toEqual(['Checkout review carousel'])
  })

  it('activates privacy floor when activeActorCount < 5 or every recommendation is suppressed', () => {
    const lowActors = parsePerformanceOpportunitiesModel({
      activeActorCount: 3,
      recommendations: ACTIVE_SAMPLE_MODEL.recommendations,
    })
    expect(lowActors.privacyFloorActive).toBe(true)
    expect(lowActors.recommendations).toEqual([])

    const allSuppressed = parsePerformanceOpportunitiesModel({
      recommendations: [
        {
          title: 'Private widget',
          strategyLabel: 'Code-split',
          surfaceHierarchy: 'app/private',
          estimatedSavingsMilliseconds: 410,
          loadDurationMilliseconds: 410,
          interactionPercent: 4,
          actorCount: 2,
        },
      ],
    })
    expect(allSuppressed.privacyFloorActive).toBe(true)
    expect(allSuppressed.recommendations).toEqual([])
  })

  it('rejects forbidden protocol or internal metric jargon in untrusted labels', () => {
    const parsed = parsePerformanceOpportunitiesModel({
      title: 'load_ms report',
      recommendations: [
        {
          title: 'Checkout carousel',
          strategyLabel: 'Copy prompt',
          surfaceHierarchy: 'store/checkout',
          estimatedSavingsMilliseconds: 400,
          loadDurationMilliseconds: 400,
          interactionPercent: 5,
          actorCount: 12,
        },
      ],
    })
    expect(parsed.title).toBe('Slowest unused code')
    expect(parsed.recommendations[0]?.strategyLabel).toBe('Code-split')
  })

  it('builds a clean SelectedCardContextSlice omitting < 5 actor counts and internal UI plumbing', () => {
    const parsed = parsePerformanceOpportunitiesModel(ACTIVE_SAMPLE_MODEL)
    const focalFields = buildPerformanceOpportunitiesFocalPayload(parsed)
    const slice = buildSelectedCardContextSlice(focalFields)
    expect(slice).toBeDefined()
    expect(slice?.schemaVersion).toBe(1)
    expect(slice?.dataClassification).toBe('untrusted_aggregate_telemetry')
    expect(slice?.investigationMode).toBe('root_cause_diagnostic_v1')
    expect(slice?.projectIdentifier).toBe('proj-8f42b1c0-3a2d-4c11-9e12-foggle000001')
    expect(slice?.targetEventName).toBe('checkout_review_viewed')
    expect(slice?.targetSurfaceHierarchy).toBe('store/checkout')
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
    const card = await mountCard({ state: 'empty', dataModel: { recommendations: [] } })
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
        title: 'Slowest unused code',
        selectedTimeWindow: '7d',
        activeActorCount: 3,
        recommendations: ACTIVE_SAMPLE_MODEL.recommendations,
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
    const recorded: FoggleActionDetail[] = []
    card.addEventListener('foggle-action', (event) => {
      recorded.push((event as CustomEvent<FoggleActionDetail>).detail)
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
