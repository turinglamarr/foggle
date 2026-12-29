import { defineElement } from '../elements/define.js'
import { FoggleDependencyImpactCard, dependencyImpactCardTag } from '../elements/dependencyImpactCard.js'

export { FoggleDependencyImpactCard, dependencyImpactCardTag }
export type {
  DependencyChangeMetricKind,
  DependencyImpactCardModel,
  DependencySeverityLevel,
  DependencyUpstreamCause,
  DependencyUserFlowImpact,
} from '../elements/dependencyImpactModel.js'
export type { FoggleActionDetail, FoggleCardState } from '../elements/cardModel.js'

export function registerDependencyImpactCard(): void {
  if (typeof customElements === 'undefined') return
  defineElement(dependencyImpactCardTag, FoggleDependencyImpactCard)
}

registerDependencyImpactCard()
