/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import {
  readBreakdownSlots,
  readFunnelSlots,
  readMetricSummarySlots,
  readPropertyApprovalSlots,
} from '../src/elements/cardSlots.js'
import type { FoggleConformanceCard } from '../src/elements/conformanceCard.js'
import type { FoggleHighlightsCard } from '../src/elements/highlightsCard.js'
import type { FogglePathCard } from '../src/elements/pathCard.js'
import type { FogglePropertyApprovalCard } from '../src/elements/propertyApprovalCard.js'

registerFoggleA2uiElements()

const DEMO_MARKERS = [
  '412',
  '99%',
  '~1 sec',
  '88%',
  'Landing',
  'Pricing',
  'Checkout',
  'Completed',
  'Checkout slows on Safari',
  'Main path stays steady',
  'Show where people drop off',
  'Who visits most often?',
  'Make my homepage faster',
  'Write a fix for checkout',
] as const

afterEach(() => {
  document.body.replaceChildren()
})

function demoHits(text: string): readonly string[] {
  return DEMO_MARKERS.filter((marker) => text.includes(marker))
}

async function mountCard<T extends HTMLElement>(
  tag: string,
  model: Readonly<Record<string, unknown>>,
): Promise<T> {
  const card = document.createElement(tag) as T & {
    dataModel: Readonly<Record<string, unknown>>
    updateComplete: Promise<boolean>
  }
  card.dataModel = model
  document.body.append(card)
  await card.updateComplete
  return card
}

describe('empty array props do not leak product-web demo defaults', () => {
  it('keeps omitted kpis, items, steps, and suggestedPrompts on product-web defaults', () => {
    expect(readMetricSummarySlots({}, 'healthy').kpis.map((kpi) => kpi.value)).toEqual(['412', '99%', '~1 sec'])
    expect(readMetricSummarySlots({}, 'healthy').scoreLabel).toBe('88%')
    expect(readBreakdownSlots({}).items.map((item) => item.label)).toContain('Checkout slows on Safari')
    expect(readFunnelSlots({}).steps.map((step) => step.label)).toEqual(['Landing', 'Pricing', 'Checkout', 'Completed'])
    expect(readFunnelSlots({}).suggestedPrompts).toContain('Show where people drop off')
  })

  it('renders empty kpis when kpis is []', async () => {
    expect(readMetricSummarySlots({ kpis: [] }, 'healthy').kpis).toEqual([])
    const card = await mountCard<FoggleConformanceCard>('foggle-conformance-card', {
      preset: 'product-web',
      kpis: [],
    })
    const text = card.shadowRoot?.textContent ?? ''
    expect(card.shadowRoot?.querySelectorAll('.kpi-item').length).toBe(0)
    expect(card.shadowRoot?.querySelector('.kpi-row')).toBeNull()
    expect(text).not.toContain('412')
    expect(text).not.toContain('99%')
    expect(text).not.toContain('~1 sec')
  })

  it('renders empty highlight rows when items is []', async () => {
    expect(readBreakdownSlots({ items: [] }).items).toEqual([])
    const card = await mountCard<FoggleHighlightsCard>('foggle-highlights-card', {
      preset: 'product-web',
      items: [],
    })
    const text = card.shadowRoot?.textContent ?? ''
    expect(card.shadowRoot?.querySelectorAll('.hl-row').length).toBe(0)
    expect(card.shadowRoot?.querySelector('.hl-list')).toBeNull()
    expect(demoHits(text)).toEqual([])
  })

  it('renders empty path steps and pills when steps and suggestedPrompts are []', async () => {
    expect(readFunnelSlots({ steps: [] }).steps).toEqual([])
    expect(readFunnelSlots({ suggestedPrompts: [] }).suggestedPrompts).toEqual([])
    expect(readFunnelSlots({ prompts: [] }).suggestedPrompts).toEqual([])
    const card = await mountCard<FogglePathCard>('foggle-path-card', {
      preset: 'product-web',
      steps: [],
      suggestedPrompts: [],
      insight: 'No live path yet.',
    })
    const text = card.shadowRoot?.textContent ?? ''
    expect(card.shadowRoot?.querySelectorAll('.path-row').length).toBe(0)
    expect(card.shadowRoot?.querySelectorAll('.pill-btn').length).toBe(0)
    expect(card.shadowRoot?.querySelector('.path-list')).toBeNull()
    expect(card.shadowRoot?.querySelector('.pills-grid')).toBeNull()
    expect(demoHits(text)).toEqual([])
  })

  it('omits the default drop-off insight when steps is []', async () => {
    expect(readFunnelSlots({ steps: [] }).insight).toBe('')
    expect(readFunnelSlots({ preset: 'neutral', steps: [] }).insight).toBe('')
    const card = await mountCard<FogglePathCard>('foggle-path-card', {
      preset: 'neutral',
      steps: [],
      suggestedPrompts: [],
    })
    const text = card.shadowRoot?.textContent ?? ''
    expect(text).not.toContain('The largest drop-off is marked on the step list.')
    expect(card.shadowRoot?.querySelector('.path-note')).toBeNull()
  })

  it('draws no loading pills when neutral steps are [] and suggestedPrompts is omitted', async () => {
    const card = document.createElement('foggle-path-card') as FogglePathCard
    card.state = 'loading'
    card.dataModel = { preset: 'neutral', steps: [] }
    document.body.append(card)
    await card.updateComplete
    expect(card.shadowRoot?.querySelectorAll('.path-row').length).toBe(0)
    expect(card.shadowRoot?.querySelectorAll('.pill-btn').length).toBe(0)
    expect(card.shadowRoot?.querySelector('.pills-grid')).toBeNull()
  })

  it('draws no loading highlight rows when items is []', async () => {
    const card = document.createElement('foggle-highlights-card') as FoggleHighlightsCard
    card.state = 'loading'
    card.dataModel = { items: [] }
    document.body.append(card)
    await card.updateComplete
    expect(card.shadowRoot?.querySelectorAll('.hl-row').length).toBe(0)
    expect(card.shadowRoot?.querySelector('.hl-list')).toBeNull()
  })

  it('skips an empty legend container when heroVisual.legend is []', async () => {
    const card = await mountCard<FoggleConformanceCard>('foggle-conformance-card', {
      heroVisual: { kind: 'constellation', legend: [] },
    })
    expect(card.shadowRoot?.querySelector('.gp-legend')).toBeNull()
  })

  it('draws no loading placeholders when steps and suggestedPrompts are []', async () => {
    const card = document.createElement('foggle-path-card') as FogglePathCard
    card.state = 'loading'
    card.dataModel = { steps: [], suggestedPrompts: [] }
    document.body.append(card)
    await card.updateComplete
    expect(card.shadowRoot?.querySelectorAll('.path-row').length).toBe(0)
    expect(card.shadowRoot?.querySelectorAll('.pill-btn').length).toBe(0)
    expect(card.shadowRoot?.querySelector('.path-list')).toBeNull()
    expect(card.shadowRoot?.querySelector('.pills-grid')).toBeNull()
  })

  it('renders an empty legend when heroVisual.legend is []', () => {
    expect(
      readMetricSummarySlots({ heroVisual: { kind: 'constellation', legend: [] } }, 'healthy').legend,
    ).toEqual([])
  })

  it('renders no pending rows when pending is []', async () => {
    expect(readPropertyApprovalSlots({ pending: [] }).pending).toEqual([])
    const card = await mountCard<FogglePropertyApprovalCard>('foggle-property-approval-card', { pending: [] })
    expect(card.shadowRoot?.querySelectorAll('.approval-row').length).toBe(0)
    expect(demoHits(card.shadowRoot?.textContent ?? '')).toEqual([])
  })
})
