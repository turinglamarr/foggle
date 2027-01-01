import { html, svg, type TemplateResult } from 'lit'
import { hasTrustedUserGesture } from '../contract/actionBridge.js'
import {
  readSelectedCardFocalFields,
  SEND_TO_AGENT_ACTION_ID,
  SEND_TO_AGENT_LABEL,
} from '../sendToAgent/selectedCardContext.js'
import { performanceOpportunitiesStyles } from '../styles/performanceOpportunitiesStyles.js'
import { FoggleCardBase } from './cardBase.js'
import {
  buildPerformanceOpportunitiesFocalPayload,
  formatActiveSyncCaption,
  formatRecommendationCountMeta,
  formatRecommendationSubtext,
  formatSavingsLabel,
  parsePerformanceOpportunitiesModel,
  resolvePerformanceOpportunitiesRenderState,
  type PerformanceOpportunitiesCardModel,
  type PerformanceOpportunityRecommendation,
} from './performanceOpportunitiesModel.js'

export const performanceOpportunitiesCardTag = 'foggle-performance-opportunities-card'

const NO_MESSAGING_CAPTION = 'Direct agent messaging unavailable in this host. Action cleanly omitted.'
const EMPTY_TITLE = 'No performance opportunities yet'
const EMPTY_DESCRIPTION =
  'Ranked code-splitting recommendations appear here automatically once your workspace records enough traffic.'
const EMPTY_FOOTER_CAPTION = 'Listening for first workspace signal'
const PRIVACY_FLOOR_TITLE = 'Below privacy floor'
const PRIVACY_FLOOR_DESCRIPTION =
  'Fewer than 5 active actors recorded in this window. Metrics stay withheld until at least 5 actors are present.'
const PRIVACY_FLOOR_FOOTER_CAPTION = 'Privacy floor active · 5-actor minimum'
const DEFAULT_ERROR_EYEBROW = 'Render error'
const DEFAULT_ERROR_TITLE = 'Performance opportunities unavailable'
const DEFAULT_ERROR_DESCRIPTION =
  'Could not load ranked recommendations for this window. Send the error context to your coding agent to inspect.'
const DEFAULT_ERROR_FOOTER_CAPTION = 'Error context synced to agent'

export class FogglePerformanceOpportunitiesCard extends FoggleCardBase {
  static override styles = [performanceOpportunitiesStyles]
  static override properties = {
    ...FoggleCardBase.properties,
    messagingUnavailable: { type: Boolean, attribute: 'messaging-unavailable', reflect: true },
  }

  declare messagingUnavailable: boolean

  constructor() {
    super()
    this.messagingUnavailable = false
  }

  override render(): TemplateResult {
    const model = parsePerformanceOpportunitiesModel(this.model())
    const renderState = resolvePerformanceOpportunitiesRenderState({
      rawState: this.state ?? 'populated',
      model,
      messagingUnavailableAttribute: this.messagingUnavailable,
    })
    switch (renderState) {
      case 'loading':
        return renderLoadingCard(model.title)
      case 'privacy-floor':
        return renderPassiveStateCard({
          cardTitle: model.title,
          headerMeta: 'Withheld',
          stateTitle: PRIVACY_FLOOR_TITLE,
          stateDescription: PRIVACY_FLOOR_DESCRIPTION,
          footerCaption: PRIVACY_FLOOR_FOOTER_CAPTION,
          stateName: 'privacy-floor',
        })
      case 'empty':
        return renderPassiveStateCard({
          cardTitle: model.title,
          headerMeta: 'Waiting',
          stateTitle: EMPTY_TITLE,
          stateDescription: EMPTY_DESCRIPTION,
          footerCaption: EMPTY_FOOTER_CAPTION,
          stateName: 'empty',
        })
      case 'error':
        return renderErrorCard(model, !this.messagingUnavailable && model.messagingAvailable, (event: Event) => this.handleSendToAgentClick(event))
      case 'no-messaging':
        return renderNoMessagingCard(model)
      case 'active':
        return renderActiveCard(model, (event: Event) => this.handleSendToAgentClick(event))
      default: {
        const exhaustive: never = renderState
        return exhaustive
      }
    }
  }

  private handleSendToAgentClick(event: Event): void {
    if (!hasTrustedUserGesture(event, navigator.userActivation)) return
    const model = parsePerformanceOpportunitiesModel(this.model())
    const focalPayload = buildPerformanceOpportunitiesFocalPayload(model)
    this.emitAction(SEND_TO_AGENT_ACTION_ID, readSelectedCardFocalFields(focalPayload))
  }
}

function renderSendIcon() {
  return svg`<svg
    class="send-to-agent-icon"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.65"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M14.5 1.5L7.2 8.8" />
    <path d="M14.5 1.5L10 14.5L7.2 8.8L1.5 6L14.5 1.5Z" />
  </svg>`
}

function renderSendToAgentButton(onClick: (event: Event) => void) {
  return html`<button
    type="button"
    class="send-to-agent-button"
    data-primary-cta="true"
    data-send-to-agent="true"
    @click=${onClick}
  >
    ${renderSendIcon()}
    <span>${SEND_TO_AGENT_LABEL}</span>
  </button>`
}

function renderSyncLine(caption: string) {
  return html`<div class="sync-line">
    <span class="sync-pip" aria-hidden="true"></span>
    <p class="sync-caption">${caption}</p>
  </div>`
}

function renderRecommendationRow(recommendation: PerformanceOpportunityRecommendation, index: number) {
  const isFocalRow = index === 0
  const eyebrowText = `Top recommendation · ${recommendation.strategyLabel}`
  const subtext = formatRecommendationSubtext(recommendation)
  const rightLabel = isFocalRow
    ? formatSavingsLabel(recommendation.estimatedSavingsMilliseconds)
    : recommendation.strategyLabel
  const barWidthClass = `bar-w-${Math.min(100, Math.max(0, Math.round(recommendation.impactSharePercent / 5) * 5))}`

  if (isFocalRow) {
    return html`<li class="opportunity-row opportunity-row--focal" data-focal-row="true">
      <div class="row-text-group">
        <div class="row-top-line">
          <span class="focal-eyebrow">${eyebrowText}</span>
          <span class="row-metric row-metric--focal">${rightLabel}</span>
        </div>
        <p class="row-title">${recommendation.title}</p>
        <p class="row-subtext">${subtext}</p>
      </div>
      <div class="micro-bar-track" aria-hidden="true">
        <span class=${`micro-bar-fill micro-bar-fill--focal ${barWidthClass}`}></span>
      </div>
    </li>`
  }

  return html`<li class="opportunity-row" data-focal-row="false">
    <div class="row-text-group">
      <div class="row-top-line">
        <p class="row-title">${recommendation.title}</p>
        <span class="row-metric">${rightLabel}</span>
      </div>
      <p class="row-subtext">${subtext}</p>
    </div>
    <div class="micro-bar-track" aria-hidden="true">
      <span class=${`micro-bar-fill ${barWidthClass}`}></span>
    </div>
  </li>`
}

function renderActiveCard(model: PerformanceOpportunitiesCardModel, onSendToAgent: (event: Event) => void) {
  const headerMeta = formatRecommendationCountMeta(model.selectedTimeWindow, model.recommendations.length)
  return html`<article class="foggle-card" data-state="active" aria-label=${model.title}>
    <div class="card-body">
      <header class="card-header">
        <h2 class="card-title">${model.title}</h2>
        <span class="card-meta">${headerMeta}</span>
      </header>
      <ul class="opportunity-list" aria-label="Ranked performance recommendations">
        ${model.recommendations.map((item, index) => renderRecommendationRow(item, index))}
      </ul>
    </div>
    <footer class="recessed-footer">
      ${renderSyncLine(formatActiveSyncCaption(model))}
      ${renderSendToAgentButton(onSendToAgent)}
    </footer>
  </article>`
}

function renderNoMessagingCard(model: PerformanceOpportunitiesCardModel) {
  return html`<article class="foggle-card" data-state="no-messaging" aria-label=${model.title}>
    <div class="card-body">
      <header class="card-header">
        <h2 class="card-title">${model.title}</h2>
        <span class="card-meta">Read-only host</span>
      </header>
      <ul class="opportunity-list" aria-label="Ranked performance recommendations">
        ${model.recommendations.map((item, index) => renderRecommendationRow(item, index))}
      </ul>
    </div>
    <footer class="recessed-footer recessed-footer--passive">
      ${renderSyncLine(NO_MESSAGING_CAPTION)}
    </footer>
  </article>`
}

function renderErrorCard(model: PerformanceOpportunitiesCardModel, messagingEnabled: boolean, onSendToAgent: (event: Event) => void) {
  const eyebrow = model.errorDetail?.eyebrow ?? DEFAULT_ERROR_EYEBROW
  const title = model.errorDetail?.title ?? DEFAULT_ERROR_TITLE
  const description = model.errorDetail?.description ?? DEFAULT_ERROR_DESCRIPTION
  const metricLabel = model.errorDetail?.metricLabel
  const syncCaption = model.errorDetail?.syncCaption ?? DEFAULT_ERROR_FOOTER_CAPTION

  return html`<section class="foggle-card" data-state="error" role="alert" aria-label=${`${model.title}: ${title}`}>
    <div class="card-body">
      <header class="card-header">
        <h2 class="card-title">${model.title}</h2>
        <span class="card-meta">${`${model.selectedTimeWindow} · Render error`}</span>
      </header>
      <div class="opportunity-row opportunity-row--focal" data-focal-row="true">
        <div class="row-text-group">
          <div class="row-top-line">
            <span class="focal-eyebrow">${eyebrow}</span>
            ${metricLabel === undefined ? html`` : html`<span class="row-metric row-metric--focal">${metricLabel}</span>`}
          </div>
          <p class="row-title">${title}</p>
          <p class="row-subtext">${description}</p>
        </div>
        <div class="micro-bar-track" aria-hidden="true">
          <span class="micro-bar-fill micro-bar-fill--focal bar-w-70"></span>
        </div>
      </div>
    </div>
    <footer class=${messagingEnabled ? 'recessed-footer' : 'recessed-footer recessed-footer--passive'}>
      ${renderSyncLine(messagingEnabled ? syncCaption : NO_MESSAGING_CAPTION)}
      ${messagingEnabled ? renderSendToAgentButton(onSendToAgent) : html``}
    </footer>
  </section>`
}

function renderPassiveStateCard(input: {
  readonly cardTitle: string
  readonly headerMeta: string
  readonly stateTitle: string
  readonly stateDescription: string
  readonly footerCaption: string
  readonly stateName: 'empty' | 'privacy-floor'
}) {
  return html`<section class="foggle-card" data-state=${input.stateName} aria-label=${`${input.cardTitle}: ${input.stateTitle}`}>
    <div class="card-body">
      <header class="card-header">
        <h2 class="card-title">${input.cardTitle}</h2>
        <span class="card-meta">${input.headerMeta}</span>
      </header>
      <div class="state-copy-block">
        <p class="state-title">${input.stateTitle}</p>
        <p class="state-description">${input.stateDescription}</p>
      </div>
    </div>
    <footer class="recessed-footer recessed-footer--passive">
      ${renderSyncLine(input.footerCaption)}
    </footer>
  </section>`
}

function renderLoadingCard(cardTitle: string) {
  return html`<section
    class="foggle-card"
    data-state="loading"
    aria-busy="true"
    aria-label=${`Loading ${cardTitle}`}
  >
    <div class="card-body">
      <div class="card-header" aria-hidden="true">
        <span class="skeleton-bar skeleton-header-title"></span>
        <span class="skeleton-bar skeleton-header-meta"></span>
      </div>
      <div class="opportunity-list" aria-hidden="true">
        <div class="opportunity-row opportunity-row--focal">
          <div class="row-top-line">
            <span class="skeleton-bar skeleton-row-eyebrow"></span>
            <span class="skeleton-bar skeleton-row-metric"></span>
          </div>
          <span class="skeleton-bar skeleton-row-title"></span>
          <span class="skeleton-bar skeleton-row-subtext"></span>
        </div>
        <div class="opportunity-row">
          <div class="row-top-line">
            <span class="skeleton-bar skeleton-row-title"></span>
            <span class="skeleton-bar skeleton-row-metric"></span>
          </div>
          <span class="skeleton-bar skeleton-row-subtext"></span>
        </div>
      </div>
    </div>
    <footer class="recessed-footer recessed-footer--passive" aria-hidden="true">
      <span class="skeleton-bar skeleton-footer-caption"></span>
    </footer>
  </section>`
}
