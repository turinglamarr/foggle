/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import type { FoggleCardBase } from '../src/elements/cardBase.js'
import type { FoggleActionDetail } from '../src/elements/cardModel.js'

registerFoggleA2uiElements()

const PRIVACY_NOTE = 'Groups under 5 excluded for privacy'
const EMPTY_PROMPTS = ['Why is this empty?', 'Show all steps'] as const

afterEach(() => {
  document.body.replaceChildren()
})

async function mountEmptyCard(
  tag: string,
  model: Readonly<Record<string, unknown>>,
  aiPrompt?: string,
): Promise<FoggleCardBase> {
  const card = document.createElement(tag) as FoggleCardBase & { aiPrompt?: string }
  card.state = 'empty'
  card.dataModel = model
  if (aiPrompt !== undefined) card.aiPrompt = aiPrompt
  document.body.append(card)
  await card.updateComplete
  return card
}

function privacyNotes(card: FoggleCardBase): readonly string[] {
  return [...(card.shadowRoot?.querySelectorAll('.path-note') ?? [])].map((note) => note.textContent?.trim() ?? '')
}

function promptPills(card: FoggleCardBase): readonly HTMLButtonElement[] {
  return [...(card.shadowRoot?.querySelectorAll<HTMLButtonElement>('.pills-grid .pill-btn') ?? [])]
}

function primaryCtaLabels(card: FoggleCardBase): readonly string[] {
  return [...(card.shadowRoot?.querySelectorAll('[data-primary-cta="true"]') ?? [])].map(
    (cta) => cta.textContent?.trim() ?? '',
  )
}

describe('highlights card empty state privacy note', () => {
  it('shows the privacy note when suppressedGroups is above 0 for person actors', async () => {
    const card = await mountEmptyCard('foggle-highlights-card', {
      preset: 'neutral',
      items: [],
      suppressedGroups: 3,
      actorKind: 'person',
    })
    expect(privacyNotes(card)).toEqual([PRIVACY_NOTE])
  })

  it('hides the privacy note when suppressedGroups is 0 or omitted', async () => {
    const zero = await mountEmptyCard('foggle-highlights-card', { preset: 'neutral', items: [], suppressedGroups: 0 })
    const omitted = await mountEmptyCard('foggle-highlights-card', { preset: 'neutral', items: [] })
    expect(privacyNotes(zero)).toEqual([])
    expect(privacyNotes(omitted)).toEqual([])
  })

  it('hides the privacy note for device actors, matching the populated state', async () => {
    const card = await mountEmptyCard('foggle-highlights-card', {
      preset: 'neutral',
      items: [],
      suppressedGroups: 3,
      actorKind: 'device',
    })
    expect(privacyNotes(card)).toEqual([])
  })
})

describe('path card empty state privacy note', () => {
  it('shows the privacy note when suppressedGroups is above 0 for person actors', async () => {
    const card = await mountEmptyCard('foggle-path-card', {
      preset: 'neutral',
      steps: [],
      suppressedGroups: 2,
      actorKind: 'person',
    })
    expect(privacyNotes(card)).toEqual([PRIVACY_NOTE])
  })

  it('hides the privacy note when suppressedGroups is 0 or omitted', async () => {
    const zero = await mountEmptyCard('foggle-path-card', { preset: 'neutral', steps: [], suppressedGroups: 0 })
    const omitted = await mountEmptyCard('foggle-path-card', { preset: 'neutral', steps: [] })
    expect(privacyNotes(zero)).toEqual([])
    expect(privacyNotes(omitted)).toEqual([])
  })
})

describe('path card empty state suggested prompt pills', () => {
  it('renders provided prompts as pills that send the prompt on click', async () => {
    const card = await mountEmptyCard('foggle-path-card', {
      preset: 'neutral',
      steps: [],
      suggestedPrompts: [...EMPTY_PROMPTS],
    })
    const pills = promptPills(card)
    expect(pills.map((pill) => pill.textContent?.trim())).toEqual([...EMPTY_PROMPTS])
    const received = new Promise<FoggleActionDetail>((resolve) => {
      card.addEventListener('foggle-action', (event) => resolve((event as CustomEvent<FoggleActionDetail>).detail), {
        once: true,
      })
    })
    pills[1]?.click()
    const detail = await received
    expect(detail.actionId).toBe('send_prompt')
    expect(detail.payload).toEqual({ prompt: 'Show all steps' })
  })

  it('renders no pill grid when suggestedPrompts is empty or omitted', async () => {
    const emptyList = await mountEmptyCard('foggle-path-card', { preset: 'neutral', steps: [], suggestedPrompts: [] })
    const omittedNeutral = await mountEmptyCard('foggle-path-card', { preset: 'neutral', steps: [] })
    const omittedProductWeb = await mountEmptyCard('foggle-path-card', { steps: [] })
    for (const card of [emptyList, omittedNeutral, omittedProductWeb]) {
      expect(card.shadowRoot?.querySelector('.pills-grid')).toBeNull()
    }
    expect(omittedProductWeb.shadowRoot?.textContent ?? '').not.toContain('Show where people drop off')
  })

  it('keeps one primary CTA when pills and the copy prompt button both render', async () => {
    const withPrompt = await mountEmptyCard(
      'foggle-path-card',
      { preset: 'neutral', steps: [], suggestedPrompts: [...EMPTY_PROMPTS], suppressedGroups: 1 },
      'Help me set up tracking',
    )
    const withoutPrompt = await mountEmptyCard('foggle-path-card', {
      preset: 'neutral',
      steps: [],
      suggestedPrompts: [...EMPTY_PROMPTS],
    })
    expect(primaryCtaLabels(withPrompt)).toEqual(['Copy prompt for your AI'])
    expect(primaryCtaLabels(withoutPrompt)).toEqual(['Check local setup'])
  })
})
