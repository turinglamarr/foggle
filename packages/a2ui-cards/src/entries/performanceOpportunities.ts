import { defineElement } from '../elements/define.js'
import {
  FogglePerformanceOpportunitiesCard,
  performanceOpportunitiesCardTag,
} from '../elements/performanceOpportunitiesCard.js'

export { FogglePerformanceOpportunitiesCard, performanceOpportunitiesCardTag }
export type {
  PerformanceOpportunitiesCardModel,
  PerformanceOpportunitiesErrorDetail,
  PerformanceOpportunitiesRenderState,
  PerformanceOpportunitiesTimeWindow,
  PerformanceOpportunityRecommendation,
} from '../elements/performanceOpportunitiesModel.js'
export type { FoggleActionDetail, FoggleCardState } from '../elements/cardModel.js'

export function registerPerformanceOpportunitiesCard(): void {
  if (typeof customElements === 'undefined') return
  defineElement(performanceOpportunitiesCardTag, FogglePerformanceOpportunitiesCard)
}

registerPerformanceOpportunitiesCard()
