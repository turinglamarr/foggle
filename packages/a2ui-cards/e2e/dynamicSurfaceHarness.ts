import { renderDynamicA2uiSurface } from '../src/entries/dynamicSurface.js'

interface HarnessVector {
  readonly name: string
  readonly input?: Record<string, unknown>
}

const parameters = new URLSearchParams(window.location.search)
document.documentElement.setAttribute('data-theme', parameters.get('theme') === 'light' ? 'light' : 'dark')

const fixture = await (await fetch('./dynamic-surface-vectors.json')).json() as { dynamicA2uiSurface: { vectors: readonly HarnessVector[] } }
const vectors = fixture.dynamicA2uiSurface.vectors
const stage = document.getElementById('dynamic-surface-stage')!

function show(input: unknown, replace = true) {
  const slot = document.createElement('div')
  if (replace) stage.querySelectorAll('div').forEach((existing) => existing.remove())
  stage.append(slot)
  return renderDynamicA2uiSurface(slot, input).updateComplete
}

Object.assign(window, { showDynamicSurface: show, dynamicSurfaceVectors: vectors })

const requested = parameters.get('sample')
const selected = vectors.filter((vector) => (requested === null ? vector.name.endsWith(' recipe') : vector.name === requested))
await Promise.all(selected.map(({ input }) => show(parameters.has('fallback') ? { ...input, envelopeVersion: '0' } : input, false)))
document.body.setAttribute('data-harness-ready', 'true')
