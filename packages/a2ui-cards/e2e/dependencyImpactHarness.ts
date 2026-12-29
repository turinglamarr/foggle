import { dependencyImpactCardTag } from '../src/entries/dependencyImpact.js'
import type { FoggleDependencyImpactCard } from '../src/entries/dependencyImpact.js'
import samples from '../test/fixtures/dependencyImpactSamples.json'

const parameters = new URLSearchParams(window.location.search)
document.documentElement.setAttribute('data-theme', parameters.get('theme') === 'light' ? 'light' : 'dark')

const selected = Object.entries(samples).filter(([name]) => !parameters.has('sample') || parameters.get('sample') === name)

document.getElementById('dependency-impact-stage')?.append(...selected.map(([name, model]) => {
  const card = Object.assign(document.createElement(dependencyImpactCardTag) as FoggleDependencyImpactCard, { dataModel: model })
  card.setAttribute('data-sample', name)
  return card
}))
