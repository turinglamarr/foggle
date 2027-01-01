import { html, nothing, svg } from 'lit'
import { hasTrustedUserGesture } from '../contract/actionBridge.js'
import {
  readSelectedCardFocalFields,
  SEND_TO_AGENT_ACTION_ID,
  SEND_TO_AGENT_LABEL,
} from '../sendToAgent/selectedCardContext.js'
import { dependencyImpactStyles } from '../styles/dependencyImpactStyles.js'
import { flowCardStyles } from '../styles/flowTokens.js'
import { FoggleCardBase } from './cardBase.js'
import { deriveDependencyMonogram, resolveDependencyBrandMark } from './dependencyImpactMarks.js'
import { impactBarPercent, parseDependencyImpactModel } from './dependencyImpactModel.js'
import type {
  DependencyImpactCardModel,
  DependencySeverityLevel,
  DependencyUpstreamCause,
  DependencyUserFlowImpact,
} from './dependencyImpactModel.js'

export const dependencyImpactCardTag = 'foggle-dependency-impact-card'

const COUNT_FORMAT = new Intl.NumberFormat('en-US')
const ONE_DECIMAL_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1, useGrouping: false })
const TWO_DECIMAL_FORMAT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, useGrouping: false })

const SEVERITY_LABELS: Readonly<Record<DependencySeverityLevel, string>> = {
  critical: 'Critical',
  high: 'High',
  elevated: 'Elevated',
}

const STATUS_REASON_PHRASES: ReadonlyMap<number, string> = new Map([
  [400, 'Bad Request'],
  [401, 'Unauthorized'],
  [403, 'Forbidden'],
  [404, 'Not Found'],
  [408, 'Request Timeout'],
  [409, 'Conflict'],
  [429, 'Too Many Requests'],
  [500, 'Internal Server Error'],
  [502, 'Bad Gateway'],
  [503, 'Service Unavailable'],
  [504, 'Gateway Timeout'],
])

export class FoggleDependencyImpactCard extends FoggleCardBase {
  static override styles = [flowCardStyles, dependencyImpactStyles]
  override render() {
    const state = this.cardState()
    if (state === 'loading') return renderLoadingState()
    if (state === 'error') {
      return renderMessageState('Dependency impact unavailable', 'Ask your AI to check this dependency again.', 'alert')
    }
    const model = state === 'populated' ? parseDependencyImpactModel(this.model()) : undefined
    if (model === undefined) {
      return renderMessageState('No dependency impact to show', 'There is not enough data to show an upstream cause.', 'region')
    }
    return html`<article class="dependency-impact-card" aria-label=${describeCard(model)}>
      ${renderUpstreamCause(model.upstreamCause)}
      ${renderDownstreamImpact(model.downstreamUserFlowImpacts)}
      ${renderSendToAgentButton(model.fixPromptForYourAi, (event: Event) => this.sendToAgent(event))}
    </article>`
  }

  private sendToAgent(event: Event): void {
    if (!hasTrustedUserGesture(event, navigator.userActivation)) return
    this.emitAction(SEND_TO_AGENT_ACTION_ID, readSelectedCardFocalFields(this.model()))
  }
}

function renderLoadingState() {
  return html`<section class="dependency-impact-card" aria-busy="true" aria-label="Loading dependency impact">
    <span class="skel skel-h-18 skel-w-150" aria-hidden="true"></span>
    <span class="skel skel-h-32 skel-w-220" aria-hidden="true"></span>
    <span class="skel skel-h-48 skel-w-full" aria-hidden="true"></span>
    <span class="skel skel-h-174 skel-w-full" aria-hidden="true"></span>
    <span class="skel skel-h-48 skel-w-full" aria-hidden="true"></span>
  </section>`
}

function renderMessageState(title: string, message: string, role: 'alert' | 'region') {
  return html`<section class="dependency-impact-card" role=${role} aria-label=${title}>
    <h2 class="state-title">${title}</h2>
    <p class="state-copy">${message}</p>
  </section>`
}

function singleStatusLabel(cause: DependencyUpstreamCause, statusCode: number): string | undefined {
  return cause.httpStatusLabel ?? STATUS_REASON_PHRASES.get(statusCode)
}

function pairedStatusLabels(cause: DependencyUpstreamCause): string {
  const suppliedPhrases = cause.httpStatusLabel?.split(', ') ?? []
  if (suppliedPhrases.length === cause.httpStatusCodes.length) return suppliedPhrases.join(' and ')
  return cause.httpStatusCodes.flatMap((statusCode) => STATUS_REASON_PHRASES.get(statusCode) ?? []).join(' and ')
}

function describeStatus(cause: DependencyUpstreamCause): string {
  const [firstCode] = cause.httpStatusCodes
  if (firstCode === undefined) return ''
  if (cause.httpStatusCodes.length > 1) return ` ${cause.httpStatusCodes.join(' and ')}`
  return ` ${[firstCode, singleStatusLabel(cause, firstCode)].filter((part) => part !== undefined).join(' ')}`
}

function describeCard(model: DependencyImpactCardModel): string {
  const flowCount = model.downstreamUserFlowImpacts.length
  const flows = flowCount === 0 ? '' : ` ${flowCount} downstream ${flowCount === 1 ? 'flow' : 'flows'} affected.`
  return `Dependency impact. ${model.upstreamCause.dependencyServiceName}${describeStatus(model.upstreamCause)}.${flows}`
}

function formatElapsed(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / 1440)}d`
}

function formatSignedChange(changePercent: number): string {
  const magnitude = ONE_DECIMAL_FORMAT.format(Math.abs(changePercent))
  if (magnitude === '0') return '0%'
  return `${changePercent < 0 ? '−' : '+'}${magnitude}%`
}

function renderMarkTile(cause: DependencyUpstreamCause) {
  const mark = resolveDependencyBrandMark(cause.dependencyMarkIdentifier, cause.dependencyServiceName)
  if (mark === undefined) {
    return html`<span class="dependency-impact-mark-tile" data-dependency-mark="monogram" aria-hidden="true"><span class="dependency-impact-mark-monogram">${deriveDependencyMonogram(cause.dependencyServiceName)}</span></span>`
  }
  return html`<span class="dependency-impact-mark-tile" data-dependency-mark=${mark.markIdentifier} aria-hidden="true"><svg class="dependency-impact-mark-icon" aria-hidden="true" focusable="false" viewBox=${mark.viewBox}>${svg`<path fill="currentColor" fill-rule=${mark.fillRule} d=${mark.pathData}></path>`}</svg></span>`
}

function renderStatusCode(statusCode: number) {
  return html`<span class="dependency-impact-status-code">${statusCode}</span>`
}

function renderStatusBadge(cause: DependencyUpstreamCause) {
  const [firstCode, secondCode] = cause.httpStatusCodes
  if (firstCode === undefined) return nothing
  if (secondCode === undefined) {
    return html`<span class="dependency-impact-status-badge">${renderStatusCode(firstCode)} ${singleStatusLabel(cause, firstCode) ?? ''}</span>`
  }
  return html`<span class="dependency-impact-status-badge">${renderStatusCode(firstCode)} <span aria-hidden="true">·</span> ${renderStatusCode(secondCode)}<span class="dependency-impact-visually-hidden"> ${pairedStatusLabels(cause)}</span></span>`
}

function renderOutageStart(cause: DependencyUpstreamCause) {
  if (cause.outageStartedMinutesAgo === undefined) return nothing
  const liveDot = cause.isOutageOngoing ? html`<span class="dependency-impact-live-dot" aria-hidden="true"></span>` : nothing
  return html`<p class="dependency-impact-started">${liveDot}Started ${formatElapsed(cause.outageStartedMinutesAgo)} ago</p>`
}

function renderTelemetryItem(label: string, value: unknown) {
  return html`<div class="dependency-impact-telemetry-item"><dt class="dependency-impact-telemetry-label">${label}</dt><dd class="dependency-impact-telemetry-value">${value}</dd></div>`
}

function renderLatency(cause: DependencyUpstreamCause) {
  if (cause.p95LatencySeconds === undefined) return nothing
  const multiplier = cause.p95LatencyBaselineMultiplier
  const delta = multiplier === undefined
    ? nothing
    : html`<span class="dependency-impact-telemetry-delta">${multiplier < 1 ? '' : '+'}${ONE_DECIMAL_FORMAT.format(multiplier)}x</span>`
  return renderTelemetryItem('p95 latency', html`${(cause.p95LatencySeconds < 1 ? TWO_DECIMAL_FORMAT : ONE_DECIMAL_FORMAT).format(cause.p95LatencySeconds)}s${delta}`)
}

function renderUpstreamCause(cause: DependencyUpstreamCause) {
  return html`<section class="dependency-impact-upstream" aria-label="Upstream cause">
    <div class="dependency-impact-eyebrow-row"><p class="dependency-impact-eyebrow">Upstream cause</p>${renderOutageStart(cause)}</div>
    <div class="dependency-impact-cause-row">
      <div class="dependency-impact-service-identity">${renderMarkTile(cause)}<h3 class="dependency-impact-service-name">${cause.dependencyServiceName}</h3></div>
      ${renderStatusBadge(cause)}
    </div>
    <dl class="dependency-impact-telemetry">
      ${renderTelemetryItem('Error rate', `${ONE_DECIMAL_FORMAT.format(cause.errorRatePercent)}%`)}
      ${renderTelemetryItem('Failed calls', COUNT_FORMAT.format(cause.failedCallCount))}
      ${renderLatency(cause)}
    </dl>
  </section>`
}

function renderUserFlowImpact(impact: DependencyUserFlowImpact) {
  return html`<li class="dependency-impact-row" data-severity-level=${impact.severityLevel}>
    <div class="dependency-impact-row-heading">
      <span class="dependency-impact-flow-name">${impact.userFlowName}</span>
      <span class="dependency-impact-severity" data-severity-level=${impact.severityLevel}><span class="dependency-impact-severity-marker" aria-hidden="true"></span>${SEVERITY_LABELS[impact.severityLevel]}</span>
    </div>
    <div class="dependency-impact-row-measure">
      <p class="dependency-impact-row-detail"><strong>${formatSignedChange(impact.changePercent)}</strong> ${impact.changeMetricKind} · ${COUNT_FORMAT.format(impact.affectedActorCount)} ${impact.affectedActorCountLabel}</p>
      <svg class="dependency-impact-bar" aria-hidden="true" focusable="false">${svg`<rect class="dependency-impact-bar-fill" x="0" y="0" width="${impactBarPercent(impact.changePercent)}%" height="4" rx="2"></rect>`}</svg>
    </div>
  </li>`
}

function renderDownstreamImpact(impacts: readonly DependencyUserFlowImpact[]) {
  if (impacts.length === 0) return nothing
  return html`<div class="dependency-impact-connector">
    <span class="dependency-impact-connector-line" aria-hidden="true"></span>
    <span class="dependency-impact-connector-label"><svg class="dependency-impact-connector-arrow" aria-hidden="true" focusable="false" viewBox="0 0 16 16">${svg`<path d="M8 2.5v10M4 8.5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path>`}</svg>Downstream user impact</span>
    <span class="dependency-impact-connector-line" aria-hidden="true"></span>
  </div>
  <ol class="dependency-impact-downstream" aria-label="Downstream user-flow impact">${impacts.map(renderUserFlowImpact)}</ol>`
}

function renderSendToAgentButton(prompt: string | undefined, onSendToAgent: (event: Event) => void) {
  if (prompt === undefined) return nothing
  return html`<button class="dependency-impact-send-to-agent-button" data-send-to-agent="true" data-primary-cta="true" type="button" @click=${onSendToAgent}>${SEND_TO_AGENT_LABEL}</button>`
}
