/**
 * @vitest-environment happy-dom
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerFoggleA2uiElements } from '../src/elements/register.js'
import { dependencyImpactCardTag, FoggleDependencyImpactCard } from '../src/entries/dependencyImpact.js'
import { renderDynamicA2uiSurface } from '../src/entries/dynamicSurface.js'
import { envelopeWith, SINGLE_TEXT } from './dynamicSurfaceFixtures.js'
import type { FogglePathCard } from '../src/elements/pathCard.js'
import samples from './fixtures/dependencyImpactSamples.json'

registerFoggleA2uiElements()

afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

async function renderedRoots(): Promise<readonly ShadowRoot[]> {
  const pathCard = document.createElement('foggle-path-card') as FogglePathCard
  pathCard.aiPrompt = 'Suggest one fix for step 2.'
  document.body.append(pathCard)

  const dependencyCard = document.createElement(dependencyImpactCardTag) as FoggleDependencyImpactCard
  Object.assign(dependencyCard, { dataModel: samples.plaid, state: 'populated' })
  document.body.append(dependencyCard)

  const mountTarget = document.createElement('div')
  document.body.append(mountTarget)
  const dynamicSurface = renderDynamicA2uiSurface(mountTarget, envelopeWith(SINGLE_TEXT, { copyPromptText: 'Explain the groups.' }))

  await Promise.all([pathCard.updateComplete, dependencyCard.updateComplete, dynamicSurface.updateComplete])
  return [pathCard, dependencyCard, dynamicSurface].map((element) => element.shadowRoot!)
}

describe('Send to agent replaces every copy control on all 3 card surfaces', () => {
  it('shows one Send to agent button and no copy button or manual copy box', async () => {
    const roots = await renderedRoots()
    roots.forEach((root) => {
      const labels = [...root.querySelectorAll('button')].map((button) => button.textContent?.trim() ?? '')
      expect(labels).toContain('Send to agent')
      expect(labels.filter((label) => label === 'Send to agent').length).toBe(1)
      expect(root.textContent?.toLowerCase() ?? '').not.toContain('copy prompt')
      expect(root.querySelector('textarea, [data-manual-copy-panel], [data-copy-trigger]')).toBeNull()
    })
  })

  it('keeps every Send to agent button at the 48px primary target height', async () => {
    const roots = await renderedRoots()
    const buttons = roots.flatMap((root) => [...root.querySelectorAll<HTMLButtonElement>('button[data-send-to-agent="true"]')])
    expect(buttons.length).toBe(3)
    buttons.forEach((button) => expect(button.getAttribute('data-primary-cta')).toBe('true'))
  })
})
