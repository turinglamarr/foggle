/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import { flowCardStyles } from '../src/styles/flowTokens.js'
import { normalizeHostCardAction } from '../src/elements/hostAction.js'
import { MAX_AI_PROMPT_BYTES, sanitizePrompt, utf8Bytes } from '../src/security/promptGuard.js'
import type { FogglePathCard } from '../src/elements/pathCard.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

registerFoggleA2uiElements()

const LIVE_PROMPT = 'Here is my product overview from Foggle. Suggest the single most useful fix and explain why.'
const OVERSIZED_1501 = 'x'.repeat(1501)
const OVERSIZED_10KB = 'x'.repeat(10_240)
const CONTROLS_ONLY = '\u0000\u0001\u007F\u202E'
const ZERO_WIDTH_ONLY = '\u200B\u200C\u200D\uFEFF\u2060\u061C'

afterEach(() => {
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mountPathCard(
  aiPrompt?: string,
  state?: 'populated' | 'empty' | 'loading',
): Promise<FogglePathCard> {
  const card = document.createElement('foggle-path-card') as FogglePathCard
  card.surfaceId = 'foggle_path_acme'
  if (aiPrompt !== undefined) card.aiPrompt = aiPrompt
  if (state !== undefined) card.state = state
  document.body.append(card)
  await card.updateComplete
  return card
}

function copyButton(card: FogglePathCard): HTMLButtonElement | null {
  const buttons = [...(card.shadowRoot?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
  return (
    buttons.find((button) => {
      const label = button.textContent?.trim() ?? ''
      return label === 'Copy prompt for your AI' || label === 'Copied prompt for your AI'
    }) ?? null
  )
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

function stubClipboard(writeText: ((text: string) => Promise<void> | void) | undefined): void {
  if (writeText === undefined) {
    vi.stubGlobal('navigator', { clipboard: undefined })
    return
  }
  vi.stubGlobal('navigator', { clipboard: { writeText } })
}

async function flushCopy(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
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

  it('hides the CTA for oversized, controls-only, and zero-width aiPrompt values', async () => {
    expect(utf8Bytes(OVERSIZED_1501)).toBe(1501)
    expect(sanitizePrompt(OVERSIZED_1501, MAX_AI_PROMPT_BYTES)).toBeUndefined()
    expect(sanitizePrompt(OVERSIZED_10KB, MAX_AI_PROMPT_BYTES)).toBeUndefined()
    expect(sanitizePrompt(CONTROLS_ONLY, MAX_AI_PROMPT_BYTES)).toBeUndefined()
    expect(sanitizePrompt(ZERO_WIDTH_ONLY, MAX_AI_PROMPT_BYTES)).toBeUndefined()

    const oversized = await mountPathCard(OVERSIZED_1501)
    const huge = await mountPathCard(OVERSIZED_10KB)
    const controls = await mountPathCard(CONTROLS_ONLY)
    const zeroWidth = await mountPathCard(ZERO_WIDTH_ONLY)
    const writeText = vi.fn(async () => undefined)
    stubClipboard(writeText)
    const received: FoggleActionDetail[] = []
    ;[oversized, huge, controls, zeroWidth].forEach((card) => {
      card.addEventListener('foggle-action', (event) => {
        received.push((event as CustomEvent<FoggleActionDetail>).detail)
      })
      expect(copyButton(card)).toBeNull()
      expect(card.shadowRoot?.textContent ?? '').not.toContain('Copy prompt for your AI')
    })
    expect(writeText).not.toHaveBeenCalled()
    expect(received).toEqual([])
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

  it('copies the sanitized aiPrompt, confirms for 2000ms, and emits copy_ai_prompt', async () => {
    const writeText = vi.fn(async () => undefined)
    stubClipboard(writeText)
    const card = await mountPathCard(`  ${LIVE_PROMPT}\u200B  `)
    const action = nextAction(card)
    vi.useFakeTimers()
    copyButton(card)?.click()
    await flushCopy()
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
    await flushCopy()
    await card.updateComplete
    vi.advanceTimersByTime(1500)
    copyButton(card)?.click()
    await flushCopy()
    await card.updateComplete
    vi.advanceTimersByTime(1500)
    await card.updateComplete
    expect(copyButton(card)?.textContent?.trim()).toBe('Copied prompt for your AI')
    card.remove()
    expect(() => vi.advanceTimersByTime(2000)).not.toThrow()
  })

  it('keeps the copy label when clipboard write is missing, rejected, or throws', async () => {
    const rejections: unknown[] = []
    const onReject = (event: PromiseRejectionEvent) => {
      rejections.push(event.reason)
    }
    window.addEventListener('unhandledrejection', onReject)

    stubClipboard(undefined)
    const missing = await mountPathCard(LIVE_PROMPT)
    const missingAction = nextAction(missing)
    expect(() => copyButton(missing)?.click()).not.toThrow()
    await flushCopy()
    await missing.updateComplete
    expect(copyButton(missing)?.textContent?.trim()).toBe('Copy prompt for your AI')
    expect(await missingAction).toEqual({
      surfaceId: 'foggle_path_acme',
      actionId: 'copy_ai_prompt',
      payload: { prompt: LIVE_PROMPT },
    })

    const writeText = vi.fn(async () => {
      throw new Error('denied')
    })
    stubClipboard(writeText)
    const rejected = await mountPathCard(LIVE_PROMPT)
    const rejectedAction = nextAction(rejected)
    expect(() => copyButton(rejected)?.click()).not.toThrow()
    await flushCopy()
    await rejected.updateComplete
    expect(copyButton(rejected)?.textContent?.trim()).toBe('Copy prompt for your AI')
    expect(await rejectedAction).toMatchObject({ actionId: 'copy_ai_prompt', payload: { prompt: LIVE_PROMPT } })

    const throwing = vi.fn(() => {
      throw new Error('sync denied')
    })
    stubClipboard(throwing)
    const thrown = await mountPathCard(LIVE_PROMPT)
    const thrownAction = nextAction(thrown)
    expect(() => copyButton(thrown)?.click()).not.toThrow()
    await flushCopy()
    await thrown.updateComplete
    expect(copyButton(thrown)?.textContent?.trim()).toBe('Copy prompt for your AI')
    expect(await thrownAction).toMatchObject({ actionId: 'copy_ai_prompt', payload: { prompt: LIVE_PROMPT } })
    expect(rejections).toEqual([])
    window.removeEventListener('unhandledrejection', onReject)
  })

  it('renders the CTA in empty state when aiPrompt is valid and hides it otherwise', async () => {
    const writeText = vi.fn(async () => undefined)
    stubClipboard(writeText)
    const withPrompt = await mountPathCard(LIVE_PROMPT, 'empty')
    expect(copyButton(withPrompt)?.textContent?.trim()).toBe('Copy prompt for your AI')
    expect(withPrompt.shadowRoot?.querySelectorAll('[data-primary-cta="true"]').length).toBe(1)
    expect(withPrompt.shadowRoot?.querySelector('.btn-secondary')?.textContent?.trim()).toBe('Check local setup')
    const action = nextAction(withPrompt)
    copyButton(withPrompt)?.click()
    await flushCopy()
    await withPrompt.updateComplete
    expect(writeText).toHaveBeenCalledWith(LIVE_PROMPT)
    expect(copyButton(withPrompt)?.textContent?.trim()).toBe('Copied prompt for your AI')
    expect(await action).toEqual({
      surfaceId: 'foggle_path_acme',
      actionId: 'copy_ai_prompt',
      payload: { prompt: LIVE_PROMPT },
    })

    const withoutPrompt = await mountPathCard(undefined, 'empty')
    expect(copyButton(withoutPrompt)).toBeNull()
    expect(withoutPrompt.shadowRoot?.textContent ?? '').not.toContain('Copy prompt for your AI')
    expect(withoutPrompt.shadowRoot?.textContent ?? '').toContain('Check local setup')
    expect(withoutPrompt.shadowRoot?.querySelectorAll('[data-primary-cta="true"]').length).toBe(1)
    expect(withoutPrompt.shadowRoot?.querySelector('[data-primary-cta="true"]')?.textContent?.trim()).toBe(
      'Check local setup',
    )
  })

  it('renders a 48px CTA skeleton while loading when aiPrompt is valid', async () => {
    const loading = await mountPathCard(LIVE_PROMPT, 'loading')
    const skeleton = loading.shadowRoot?.querySelector('.skel-h-48')
    expect(skeleton).not.toBeNull()
    expect(copyButton(loading)).toBeNull()

    const omitted = await mountPathCard(undefined, 'loading')
    expect(omitted.shadowRoot?.querySelector('.skel-h-48')).toBeNull()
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
