/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import { flowCardStyles } from '../src/styles/flowTokens.js'
import { normalizeHostCardAction } from '../src/elements/hostAction.js'
import type { FogglePathCard } from '../src/elements/pathCard.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

registerFoggleA2uiElements()

const LIVE_PROMPT = 'Here is my product overview from Foggle. Suggest the single most useful fix and explain why.'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mountPathCard(aiPrompt?: string): Promise<FogglePathCard> {
  const card = document.createElement('foggle-path-card') as FogglePathCard
  card.surfaceId = 'foggle_path_acme'
  if (aiPrompt !== undefined) card.aiPrompt = aiPrompt
  document.body.append(card)
  await card.updateComplete
  return card
}

function copyButton(card: FogglePathCard): HTMLButtonElement | null {
  return card.shadowRoot?.querySelector<HTMLButtonElement>('[data-primary-cta="true"]') ?? null
}

function nextAction(card: FogglePathCard): Promise<FoggleActionDetail> {
  return new Promise((resolve) => {
    card.addEventListener(
      'foggle-action',
      (event) => {
        resolve((event as CustomEvent<FoggleActionDetail>).detail)
      },
      { once: true },
    )
  })
}

function stubClipboard(writeText: ((text: string) => Promise<void>) | undefined): void {
  if (writeText === undefined) {
    vi.stubGlobal('navigator', { clipboard: undefined })
    return
  }
  vi.stubGlobal('navigator', { clipboard: { writeText } })
}

describe('foggle-path-card Copy prompt for your AI', () => {
  it('hides the CTA when aiPrompt is omitted, empty, or whitespace', async () => {
    const omitted = await mountPathCard()
    expect(copyButton(omitted)).toBeNull()
    expect(omitted.shadowRoot?.textContent ?? '').not.toContain('Copy prompt for your AI')

    const empty = await mountPathCard('')
    expect(copyButton(empty)).toBeNull()

    const blank = await mountPathCard('   \n\t  ')
    expect(copyButton(blank)).toBeNull()
    expect(blank.shadowRoot?.textContent ?? '').not.toContain('Copy prompt for your AI')
  })

  it('renders a 48px primary CTA labeled Copy prompt for your AI', async () => {
    const attributed = document.createElement('foggle-path-card') as FogglePathCard
    attributed.setAttribute('ai-prompt', LIVE_PROMPT)
    document.body.append(attributed)
    await attributed.updateComplete
    expect(copyButton(attributed)?.textContent?.trim()).toBe('Copy prompt for your AI')

    const card = await mountPathCard(LIVE_PROMPT)
    const button = copyButton(card)
    expect(button).not.toBeNull()
    expect(button?.textContent?.trim()).toBe('Copy prompt for your AI')
    expect(button?.getAttribute('aria-live')).toBe('polite')
    expect(button?.classList.contains('btn-primary')).toBe(true)
    expect(flowCardStyles.cssText).toContain('min-height:48px')
  })

  it('copies aiPrompt, confirms for 2000ms, and emits copy_ai_prompt', async () => {
    const writeText = vi.fn(async () => undefined)
    stubClipboard(writeText)
    const card = await mountPathCard(LIVE_PROMPT)
    const action = nextAction(card)
    vi.useFakeTimers()
    copyButton(card)?.click()
    await Promise.resolve()
    await card.updateComplete
    expect(writeText).toHaveBeenCalledWith(LIVE_PROMPT)
    expect(copyButton(card)?.textContent?.trim()).toBe('Copied prompt for your AI')
    expect(copyButton(card)?.getAttribute('aria-live')).toBe('polite')
    expect(await action).toEqual({
      surfaceId: 'foggle_path_acme',
      actionId: 'copy_ai_prompt',
      payload: { prompt: LIVE_PROMPT },
    })
    vi.advanceTimersByTime(1999)
    await card.updateComplete
    expect(copyButton(card)?.textContent?.trim()).toBe('Copied prompt for your AI')
    vi.advanceTimersByTime(1)
    await card.updateComplete
    expect(copyButton(card)?.textContent?.trim()).toBe('Copy prompt for your AI')
  })

  it('clears the confirmation timer on re-click and on disconnect', async () => {
    stubClipboard(vi.fn(async () => undefined))
    const card = await mountPathCard(LIVE_PROMPT)
    vi.useFakeTimers()
    copyButton(card)?.click()
    await card.updateComplete
    vi.advanceTimersByTime(1500)
    copyButton(card)?.click()
    await card.updateComplete
    vi.advanceTimersByTime(1500)
    await card.updateComplete
    expect(copyButton(card)?.textContent?.trim()).toBe('Copied prompt for your AI')
    card.remove()
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow()
  })

  it('does not throw when clipboard write is missing or rejected', async () => {
    stubClipboard(undefined)
    const missing = await mountPathCard(LIVE_PROMPT)
    expect(() => copyButton(missing)?.click()).not.toThrow()
    await missing.updateComplete
    expect(copyButton(missing)?.textContent?.trim()).toBe('Copied prompt for your AI')

    const writeText = vi.fn(async () => {
      throw new Error('denied')
    })
    stubClipboard(writeText)
    const rejected = await mountPathCard(LIVE_PROMPT)
    expect(() => copyButton(rejected)?.click()).not.toThrow()
    await Promise.resolve()
    await rejected.updateComplete
    expect(copyButton(rejected)?.textContent?.trim()).toBe('Copied prompt for your AI')
  })

  it('normalizes copy_ai_prompt host actions with the overview prompt payload', () => {
    const event = new CustomEvent('foggle-action', {
      detail: { surfaceId: 's1', actionId: 'copy_ai_prompt', payload: { prompt: LIVE_PROMPT } },
    })
    expect(normalizeHostCardAction(event)).toEqual({
      surfaceId: 's1',
      actionId: 'copy_ai_prompt',
      payload: { prompt: LIVE_PROMPT },
      source: 'foggle-action',
    })
  })
})
