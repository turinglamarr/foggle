/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import { flowCardStyles } from '../src/styles/flowTokens.js'
import { chooseCardActionDelivery, normalizeHostCardAction } from '../src/elements/hostAction.js'
import { SEND_TO_AGENT_INVESTIGATION_MESSAGE } from '../src/sendToAgent/selectedCardContext.js'
import type { FogglePathCard } from '../src/elements/pathCard.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

registerFoggleA2uiElements()

const LIVE_PROMPT = 'Here is my product overview from Foggle. Suggest the single most useful fix and explain why.'

const FOCAL_MODEL = {
  projectIdentifier: 'proj_links_open',
  selectedTimeWindow: '7d',
  targetEventName: 'checkout_payment_submitted',
  targetSurfaceHierarchy: ['checkout', 'payment'],
  previousEventName: 'checkout_started',
  aggregates: { eventCount: 412, actorCount: 3 },
}

afterEach(() => {
  document.body.replaceChildren()
})

async function mountPathCard(
  aiPrompt?: string,
  state?: 'populated' | 'empty' | 'loading',
  dataModel: Readonly<Record<string, unknown>> = {},
): Promise<FogglePathCard> {
  const card = document.createElement('foggle-path-card') as FogglePathCard
  card.surfaceId = 'foggle_path_acme'
  card.dataModel = dataModel
  if (aiPrompt !== undefined) card.aiPrompt = aiPrompt
  if (state !== undefined) card.state = state
  document.body.append(card)
  await card.updateComplete
  return card
}

function sendToAgentButton(card: FogglePathCard): HTMLButtonElement | null {
  return card.shadowRoot?.querySelector<HTMLButtonElement>('button[data-send-to-agent="true"]') ?? null
}

function recordActions(card: FogglePathCard) {
  const listener = vi.fn<(event: Event) => void>()
  card.addEventListener('foggle-action', listener)
  return listener
}

function recordedDetails(listener: ReturnType<typeof recordActions>): readonly FoggleActionDetail[] {
  return listener.mock.calls.map(([event]) => (event as CustomEvent<FoggleActionDetail>).detail)
}

function clickAsTrustedUser(button: HTMLButtonElement | null): void {
  const click = new MouseEvent('click', { bubbles: true, composed: true })
  Object.defineProperty(click, 'isTrusted', { value: true })
  button?.dispatchEvent(click)
}

describe('foggle-path-card Send to agent', () => {
  it('hides the CTA when aiPrompt is omitted, empty, or whitespace', async () => {
    const omitted = await mountPathCard()
    const empty = await mountPathCard('')
    const blank = await mountPathCard('   \n\t  ')
    ;[omitted, empty, blank].forEach((card) => {
      expect(sendToAgentButton(card)).toBeNull()
      expect(card.shadowRoot?.textContent ?? '').not.toContain('Send to agent')
    })
  })

  it('hides the CTA for oversized, controls-only, and zero-width aiPrompt values', async () => {
    const cards = await Promise.all(['x'.repeat(1501), '\u0000\u0001\u007F\u202E', '\u200B\u200C\u200D\uFEFF'].map((aiPrompt) => mountPathCard(aiPrompt)))
    cards.forEach((card) => expect(sendToAgentButton(card)).toBeNull())
  })

  it('renders one 48px primary CTA labeled Send to agent and no copy control', async () => {
    const attributed = document.createElement('foggle-path-card') as FogglePathCard
    attributed.setAttribute('ai-prompt', LIVE_PROMPT)
    document.body.append(attributed)
    await attributed.updateComplete
    expect(sendToAgentButton(attributed)?.textContent?.trim()).toBe('Send to agent')

    const card = await mountPathCard(LIVE_PROMPT)
    const button = sendToAgentButton(card)
    expect(button?.textContent?.trim()).toBe('Send to agent')
    expect(button?.classList.contains('btn-primary')).toBe(true)
    expect(card.shadowRoot?.querySelectorAll('[data-primary-cta="true"]').length).toBe(1)
    expect(card.shadowRoot?.textContent?.toLowerCase() ?? '').not.toContain('copy prompt')
    expect(card.shadowRoot?.querySelector('[data-manual-copy-panel], textarea')).toBeNull()
    expect(flowCardStyles.cssText).toContain('min-height:48px')
  })

  it('emits send_to_agent with only focal fields on a trusted click and never forwards aiPrompt', async () => {
    const card = await mountPathCard(LIVE_PROMPT, 'populated', { ...FOCAL_MODEL, cardIdentifier: 'card_1', headline: 'free text' })
    const listener = recordActions(card)
    clickAsTrustedUser(sendToAgentButton(card))
    const received = recordedDetails(listener)
    expect(received).toEqual([
      {
        surfaceId: 'foggle_path_acme',
        actionId: 'send_to_agent',
        payload: FOCAL_MODEL,
      },
    ])
    const normalized = normalizeHostCardAction(listener.mock.calls[0]![0])
    const delivery = chooseCardActionDelivery({
      action: normalized!,
      hostCapabilities: { supportsToolsCall: true, supportsUiMessage: true, supportsUpdateModelContext: true },
      trustedGesture: true,
    })
    expect(delivery).toEqual({
      kind: 'send_to_agent',
      messageMethod: 'ui/message',
      message: SEND_TO_AGENT_INVESTIGATION_MESSAGE,
      modelContextMethod: 'ui/update-model-context',
      modelContextUpdate: {
        schemaVersion: 1,
        dataClassification: 'untrusted_aggregate_telemetry',
        diagnosticProtocol: 'four_step_investigation_v1',
        projectIdentifier: 'proj_links_open',
        selectedTimeWindow: '7d',
        targetEventName: 'checkout_payment_submitted',
        targetSurfaceHierarchy: 'checkout/payment',
        previousEventName: 'checkout_started',
        aggregates: { eventCount: 412 },
      },
      modelContextDelivery: 'best_effort',
    })
  })

  it('rejects untrusted programmatic clicks without emitting an action', async () => {
    const card = await mountPathCard(LIVE_PROMPT, 'populated', FOCAL_MODEL)
    const listener = recordActions(card)
    sendToAgentButton(card)?.click()
    sendToAgentButton(card)?.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }))
    expect(recordedDetails(listener)).toEqual([])
  })

  it('renders Send to agent in empty state as the only primary CTA with Check local setup secondary', async () => {
    const withPrompt = await mountPathCard(LIVE_PROMPT, 'empty')
    expect(sendToAgentButton(withPrompt)?.textContent?.trim()).toBe('Send to agent')
    expect(withPrompt.shadowRoot?.querySelectorAll('[data-primary-cta="true"]').length).toBe(1)
    expect(withPrompt.shadowRoot?.querySelector('.btn-secondary')?.textContent?.trim()).toBe('Check local setup')

    const withoutPrompt = await mountPathCard(undefined, 'empty')
    expect(sendToAgentButton(withoutPrompt)).toBeNull()
    expect(withoutPrompt.shadowRoot?.querySelector('[data-primary-cta="true"]')?.textContent?.trim()).toBe('Check local setup')
  })

  it('renders a 48px CTA skeleton while loading when aiPrompt is valid', async () => {
    const loading = await mountPathCard(LIVE_PROMPT, 'loading')
    expect(loading.shadowRoot?.querySelector('.skel-h-48')).not.toBeNull()
    expect(sendToAgentButton(loading)).toBeNull()

    const omitted = await mountPathCard(undefined, 'loading')
    expect(omitted.shadowRoot?.querySelector('.skel-h-48')).toBeNull()
  })

  it('drops the removed copy_ai_prompt action at the host boundary', () => {
    const event = new CustomEvent('foggle-action', {
      detail: { surfaceId: 's1', actionId: 'copy_ai_prompt', payload: { prompt: LIVE_PROMPT } },
    })
    expect(normalizeHostCardAction(event)).toBeUndefined()
  })
})
