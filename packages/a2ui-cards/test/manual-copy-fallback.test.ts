/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import { registerDependencyImpactCard } from '../src/entries/dependencyImpact.js'
import { registerDynamicSurface } from '../src/entries/dynamicSurface.js'
import {
  MANUAL_COPY_BLOCKED_COPY,
  MANUAL_COPY_INSTRUCTION_COPY,
  manualCopyPanelStyles,
} from '../src/copyFallback/manualCopyPanel.js'
import type { FogglePathCard } from '../src/elements/pathCard.js'
import type { FoggleDependencyImpactCard } from '../src/elements/dependencyImpactCard.js'
import type { FoggleDynamicSurface } from '../src/dynamicSurface/dynamicSurfaceElement.js'
import { envelopeWith } from './dynamicSurfaceFixtures.js'
import samples from './fixtures/dependencyImpactSamples.json' with { type: 'json' }

registerFoggleA2uiElements()
registerDependencyImpactCard()
registerDynamicSurface()

const PROMPT = 'Suggest one fix for the checkout step dropoff.'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

describe('Option A inline manual-copy panel across all 3 cards', () => {
  it('enforces 48px primary Copy prompt button and 44px Close button via shared flow tokens', async () => {
    const { flowCardStyles } = await import('../src/styles/flowTokens.js')
    expect(flowCardStyles.cssText).toContain('.btn-primary{')
    expect(flowCardStyles.cssText).toContain('min-height:48px')
    expect(flowCardStyles.cssText).toContain('.btn-secondary{')
    expect(flowCardStyles.cssText).toContain('min-height:44px')
    expect(manualCopyPanelStyles.cssText).toContain('.mc-panel{')
  })

  it('opens Option A panel on foggle-path-card when clipboard is blocked, selects textarea, and restores focus on Escape and Close', async () => {
    vi.stubGlobal('navigator', { clipboard: undefined })
    const card = document.createElement('foggle-path-card') as FogglePathCard
    card.surfaceId = 'foggle_path_acme'
    card.aiPrompt = PROMPT
    document.body.append(card)
    await card.updateComplete

    const trigger = card.shadowRoot?.querySelector<HTMLButtonElement>('[data-copy-trigger="true"]')
    expect(trigger).not.toBeNull()
    trigger?.click()
    await flushMicrotasks()
    await card.updateComplete

    const panel = card.shadowRoot?.querySelector<HTMLElement>('[data-manual-copy-panel="true"]')
    const textarea = card.shadowRoot?.querySelector<HTMLTextAreaElement>('[data-manual-copy-box="true"]')
    const status = panel?.querySelector('[role="status"]')
    expect(panel).not.toBeNull()
    expect(textarea?.readOnly).toBe(true)
    expect(textarea?.value).toBe(PROMPT)
    expect(textarea?.selectionStart).toBe(0)
    expect(textarea?.selectionEnd).toBe(PROMPT.length)
    expect(status?.getAttribute('aria-live')).toBe('polite')
    expect(status?.textContent).toContain(MANUAL_COPY_BLOCKED_COPY)
    expect(status?.textContent).toContain(MANUAL_COPY_INSTRUCTION_COPY)
    expect(card.shadowRoot?.querySelectorAll('[data-primary-cta="true"]').length).toBe(1)

    const focusSpy = vi.spyOn(trigger!, 'focus')
    panel?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await card.updateComplete
    await flushMicrotasks()
    expect(card.shadowRoot?.querySelector('[data-manual-copy-panel="true"]')).toBeNull()
    expect(focusSpy).toHaveBeenCalledTimes(1)

    trigger?.click()
    await flushMicrotasks()
    await card.updateComplete
    card.shadowRoot?.querySelector<HTMLButtonElement>('[data-manual-copy-close="true"]')?.click()
    await card.updateComplete
    await flushMicrotasks()
    expect(card.shadowRoot?.querySelector('[data-manual-copy-panel="true"]')).toBeNull()
    expect(focusSpy).toHaveBeenCalledTimes(2)
  })

  it('opens Option A panel on foggle-dependency-impact-card and retries clipboard copy cleanly', async () => {
    const writeText = vi.fn<(_text: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('blocked'))
      .mockResolvedValueOnce(undefined)
    vi.stubGlobal('navigator', { clipboard: { writeText } })

    const card = document.createElement('foggle-dependency-impact-card') as FoggleDependencyImpactCard
    card.surfaceId = 'foggle_dep_acme'
    card.state = 'populated'
    card.dataModel = samples.plaid as unknown as Record<string, unknown>
    document.body.append(card)
    await card.updateComplete

    const trigger = card.shadowRoot?.querySelector<HTMLButtonElement>('[data-copy-trigger="true"]')
    trigger?.click()
    await flushMicrotasks()
    await card.updateComplete

    const textarea = card.shadowRoot?.querySelector<HTMLTextAreaElement>('[data-manual-copy-box="true"]')
    expect(textarea?.readOnly).toBe(true)
    expect(textarea?.value).toBe(samples.plaid.fixPromptForYourAi)

    const focusSpy = vi.spyOn(trigger!, 'focus')
    card.shadowRoot?.querySelector<HTMLButtonElement>('[data-manual-copy-retry="true"]')?.click()
    await flushMicrotasks()
    await card.updateComplete
    expect(card.shadowRoot?.querySelector('[data-manual-copy-panel="true"]')).toBeNull()
    expect(trigger?.textContent).toContain('Copied prompt for your AI')
    expect(focusSpy).toHaveBeenCalledTimes(1)
  })

  it('opens Option A panel on foggle-dynamic-surface and restores focus on Close', async () => {
    vi.stubGlobal('navigator', { clipboard: undefined })
    const surface = envelopeWith([{ id: 'root', component: 'Text', text: 'Summary', variant: 'h1' }], {
      copyPromptText: PROMPT,
    })
    const card = document.createElement('foggle-dynamic-surface') as FoggleDynamicSurface
    card.dynamicSurface = surface
    document.body.append(card)
    await card.updateComplete

    const trigger = card.shadowRoot?.querySelector<HTMLButtonElement>('[data-copy-trigger="true"]')
    trigger?.click()
    await flushMicrotasks()
    await card.updateComplete

    const textarea = card.shadowRoot?.querySelector<HTMLTextAreaElement>('[data-manual-copy-box="true"]')
    expect(textarea?.readOnly).toBe(true)
    expect(textarea?.value).toBe(PROMPT)

    const focusSpy = vi.spyOn(trigger!, 'focus')
    card.shadowRoot?.querySelector<HTMLButtonElement>('[data-manual-copy-close="true"]')?.click()
    await card.updateComplete
    await flushMicrotasks()
    expect(card.shadowRoot?.querySelector('[data-manual-copy-panel="true"]')).toBeNull()
    expect(focusSpy).toHaveBeenCalledTimes(1)
  })
})
