import { html } from 'lit'
import { hasTrustedUserGesture } from '../contract/actionBridge.js'
import {
  readSelectedCardFocalFields,
  SEND_TO_AGENT_ACTION_ID,
  SEND_TO_AGENT_LABEL,
} from '../sendToAgent/selectedCardContext.js'
import { flowCardStyles } from '../styles/flowTokens.js'
import { FoggleCardBase } from './cardBase.js'
import { readFunnelSlots, cardNote, suppressionNote, type FunnelSlots, type FunnelStep } from './cardSlots.js'
import { MAX_AI_PROMPT_BYTES, sanitizePrompt, sanitizePromptList } from '../security/promptGuard.js'
import { readOwn } from '../security/prototype.js'
import { clampFinite } from './svgGeometry.js'

export class FogglePathCard extends FoggleCardBase {
  static override styles = [flowCardStyles]
  static override properties = {
    ...FoggleCardBase.properties,
    aiPrompt: { type: String, attribute: 'ai-prompt' },
  }

  declare aiPrompt: string | undefined

  constructor() {
    super()
    this.aiPrompt = undefined
  }

  override render() {
    const state = this.cardState()
    if (state === 'loading') return this.renderLoading()
    if (state === 'empty') return this.renderEmpty()
    if (state === 'error') return this.renderError()
    if (state === 'entitlement-limited') return this.renderEntitlement()
    return this.renderPopulated()
  }

  private slots(): FunnelSlots {
    return readFunnelSlots(this.model())
  }

  private safeAiPrompt(): string | undefined {
    return sanitizePrompt(this.aiPrompt, MAX_AI_PROMPT_BYTES)
  }

  private renderLoading() {
    const slots = this.slots()
    const steps = loadingFunnelSteps(this.model(), slots)
    const prompts = loadingFunnelPrompts(this.model(), slots)
    const note = suppressionNote(slots.actorKind, slots.suppressedGroups)
    return html`
      <section class="card-surface" aria-busy="true" aria-label="Loading step sequence">
        <span class="section-title skel-copy" aria-hidden="true">${slots.title}</span>
        ${pathList(steps, loadingStepRow)}
        ${insightNote(slots.insight, true)}
        ${cardNote(note, true)}
        ${promptPills(prompts, (prompt) => html`<span class="pill-btn skel-copy" aria-hidden="true">${prompt}</span>`)}
        ${sendToAgentSkeleton(this.safeAiPrompt())}
      </section>
    `
  }

  private renderEmpty() {
    const slots = this.slots()
    const note = suppressionNote(slots.actorKind, slots.suppressedGroups)
    return html`
      <section class="card-surface" aria-label="Step sequence empty state">
        <h2 class="state-title">${slots.emptyTitle}</h2>
        <p class="state-copy">${slots.emptyCopy}</p>
        ${cardNote(note)}
        ${promptPills(emptyStatePrompts(this.model()), (prompt) => this.renderPromptPill(prompt))}
        ${emptySetupButton(this.safeAiPrompt(), () => this.emitAction('run_first_check', { card: 'path' }))}
        ${this.renderSendToAgentButton()}
      </section>
    `
  }

  private renderError() {
    const slots = this.slots()
    return html`
      <section class="card-surface" role="alert" aria-label="Step sequence error">
        <span class="live-line"><span class="dot err"></span>Sequence unavailable</span>
        <h2 class="state-title">${slots.errorTitle}</h2>
        <p class="state-copy">${slots.errorCopy}</p>
        <button type="button" class="btn-primary" data-primary-cta="true" aria-label="Retry sequence" @click=${() => this.emitAction('retry_path', { card: 'path' })}>Retry sequence</button>
      </section>
    `
  }

  private renderEntitlement() {
    return html`
      <section class="card-surface" aria-label="Step sequence plan information">
        <span class="live-line"><span class="dot unused"></span>Free plan · Informational</span>
        <h2 class="state-title">Sequence follow-ups stay on Free</h2>
        <p class="state-copy">Suggested prompts still send straight into this chat. Plan changes happen on Foggle's website, never inside chat.</p>
        <a class="btn-primary" data-primary-cta="true" href=${this.safeUpgradeHref()} target="_blank" rel="noopener noreferrer" aria-label="View plans on foggle.turinglamarr.xyz">View plans on foggle.turinglamarr.xyz ↗</a>
      </section>
    `
  }

  private renderPopulated() {
    const slots = this.slots()
    const note = suppressionNote(slots.actorKind, slots.suppressedGroups)
    return html`
      <section class="card-surface" aria-label=${slots.title}>
        <h2 class="section-title">${slots.title}</h2>
        ${pathList(slots.steps, (step) => populatedStepRow(step))}
        ${insightNote(slots.insight, false)}
        ${cardNote(note)}
        ${promptPills(slots.suggestedPrompts, (prompt) => this.renderPromptPill(prompt))}
        ${this.renderSendToAgentButton()}
      </section>
    `
  }

  private renderPromptPill(prompt: string) {
    return html`<button type="button" class="pill-btn" aria-label=${prompt} @click=${() => this.emitAction('send_prompt', { prompt })}>${prompt}</button>`
  }

  private renderSendToAgentButton() {
    if (this.safeAiPrompt() === undefined) return html``
    return html`<button type="button" class="btn-primary" data-primary-cta="true" data-send-to-agent="true" aria-label=${SEND_TO_AGENT_LABEL} @click=${(event: Event) => this.sendToAgent(event)}>${SEND_TO_AGENT_LABEL}</button>`
  }

  private sendToAgent(event: Event): void {
    if (!hasTrustedUserGesture(event, navigator.userActivation)) return
    this.emitAction(SEND_TO_AGENT_ACTION_ID, readSelectedCardFocalFields(this.model()))
  }
}

function emptyStatePrompts(model: Readonly<Record<string, unknown>>): readonly string[] {
  const suggested = readOwn(model, 'suggestedPrompts')
  const raw = suggested !== undefined ? suggested : readOwn(model, 'prompts')
  return sanitizePromptList(raw, 4)
}

function emptySetupButton(safePrompt: string | undefined, onCheck: () => void) {
  if (safePrompt === undefined) {
    return html`<button type="button" class="btn-primary" data-primary-cta="true" aria-label="Check local setup" @click=${onCheck}>Check local setup</button>`
  }
  return html`<button type="button" class="btn-secondary" aria-label="Check local setup" @click=${onCheck}>Check local setup</button>`
}

function sendToAgentSkeleton(safePrompt: string | undefined) {
  if (safePrompt === undefined) return html``
  return html`<span class="skel skel-h-48 skel-w-full" aria-hidden="true"></span>`
}

function pathList(steps: readonly FunnelStep[], row: (step: FunnelStep) => unknown) {
  if (steps.length === 0) return html``
  return html`<ul class="path-list">${steps.map((step) => row(step))}</ul>`
}

function promptPills(prompts: readonly string[], pill: (prompt: string) => unknown) {
  if (prompts.length === 0) return html``
  return html`<div class="pills-grid">${prompts.map((prompt) => pill(prompt))}</div>`
}

function insightNote(insight: string, loading: boolean) {
  if (insight.length === 0) return html``
  if (loading) return html`<p class="path-note skel-copy" aria-hidden="true">${insight}</p>`
  return html`<p class="path-note">${insight}</p>`
}

function loadingStepRow(step: FunnelStep) {
  return html`<li class="path-row"><span class="path-name skel-copy" aria-hidden="true">${step.label}</span><span class="skel skel-w-full skel-h-6"></span><span class="path-pct skel-copy" aria-hidden="true">${step.percent}%</span></li>`
}

function populatedStepRow(step: FunnelStep) {
  const width = clampFinite(step.percent, 0, 100, 0)
  return html`
    <li class="path-row">
      <span class="path-name">${step.label}</span>
      <svg class="path-bar ${step.snag === true ? 'snag' : ''}" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
        <rect class="track" x="0" y="0" width="100" height="6" rx="3"></rect>
        <rect class="fill" x="0" y="0" width=${width} height="6" rx="3"></rect>
      </svg>
      <span class="path-pct">${width}%</span>
    </li>
  `
}

function loadingFunnelSteps(model: Readonly<Record<string, unknown>>, slots: FunnelSlots): readonly FunnelStep[] {
  const raw = readOwn(model, 'steps')
  if (Array.isArray(raw) && raw.length === 0) return []
  if (slots.steps.length > 0) return slots.steps
  return PRODUCT_LOADING_STEPS
}

function loadingFunnelPrompts(model: Readonly<Record<string, unknown>>, slots: FunnelSlots): readonly string[] {
  const suggested = readOwn(model, 'suggestedPrompts')
  const raw = suggested !== undefined ? suggested : readOwn(model, 'prompts')
  if (Array.isArray(raw) && raw.length === 0) return []
  return slots.suggestedPrompts
}

const PRODUCT_LOADING_STEPS: readonly FunnelStep[] = [
  { label: 'a', percent: 100 },
  { label: 'b', percent: 100 },
  { label: 'c', percent: 100 },
  { label: 'd', percent: 100 },
]
export const pathCardTag = 'foggle-path-card'
