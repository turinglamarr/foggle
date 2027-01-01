import { LitElement, html, nothing, type PropertyValues, type TemplateResult } from 'lit'
import { hasTrustedUserGesture } from '../contract/actionBridge.js'
import {
  buildSelectedCardContextSlice,
  buildSendToAgentMessage,
  readSelectedCardFocalFields,
  SEND_TO_AGENT_ACTION_ID,
  SEND_TO_AGENT_LABEL,
  type SelectedCardContextSlice,
} from '../sendToAgent/selectedCardContext.js'
import { defineElement } from '../elements/define.js'
import { ingestMessages } from '../protocol/surfaceState.js'
import {
  validateDynamicA2uiSurface,
  type DynamicA2uiSurfaceEnvelope,
  type DynamicA2uiValidationFailureCode,
} from '../security/dynamicSurfaceValidator.js'
import { flowCardStyles } from '../styles/flowTokens.js'
import { FIXED_FALLBACK_SENTENCE, sanitizeDynamicSurfaceFallback, tokenizeDynamicSurfaceFallback, warnDynamicSurfaceRejected } from './dynamicSurfaceFallback.js'
import { dynamicSurfaceStyles } from './dynamicSurfaceStyles.js'
import { renderDynamicSurfaceFallback, renderDynamicSurfaceTree } from './dynamicSurfaceView.js'

export const dynamicSurfaceTag = 'foggle-dynamic-surface'

const ROOT_CLASS = 'card-surface dynamic-surface'
const FAILURE_CODE_BY_INGEST_CODE: ReadonlyMap<string, DynamicA2uiValidationFailureCode> = new Map([
  ['schema_invalid', 'component_property_value_invalid'],
  ['prototype_pollution', 'prototype_pollution'],
  ['unknown_component', 'component_type_not_allowed'],
])
const UNEXPECTED_FAILURE: readonly DynamicA2uiValidationFailureCode[] = ['invalid_envelope']

type TabSelection = ReadonlyMap<string, number>

export interface DynamicSurfaceSendToAgentRequest {
  readonly surfaceId: string
  readonly actionId: typeof SEND_TO_AGENT_ACTION_ID
  readonly messageMethod: 'ui/message'
  readonly message: string
  readonly modelContextMethod: 'ui/update-model-context'
  readonly modelContextUpdate: SelectedCardContextSlice | undefined
  readonly modelContextDelivery: 'best_effort'
}

export type DynamicSurfaceSendToAgentHandler = (request: DynamicSurfaceSendToAgentRequest) => void
type ResolvedSurface =
  | { readonly kind: 'surface'; readonly surface: DynamicA2uiSurfaceEnvelope; readonly content: TemplateResult }
  | { readonly kind: 'fallback'; readonly content: string | TemplateResult }

type SelectTab = (componentIdentifier: string, tabIndex: number) => void

function renderContent(surface: DynamicA2uiSurfaceEnvelope, selectedTabByComponent: TabSelection, selectTab: SelectTab): TemplateResult {
  return renderDynamicSurfaceTree(surface.messages[0].createSurface.components, { selectedTabByComponent, selectTab })
}

const FIXED_FALLBACK: ResolvedSurface = { kind: 'fallback', content: FIXED_FALLBACK_SENTENCE }

function rejectUnexpectedly(): ResolvedSurface {
  warnDynamicSurfaceRejected(UNEXPECTED_FAILURE)
  return FIXED_FALLBACK
}

function rejectWithFallback(untrustedSurface: unknown, failureCodes: readonly DynamicA2uiValidationFailureCode[]): ResolvedSurface {
  warnDynamicSurfaceRejected(failureCodes)
  const fallback = sanitizeDynamicSurfaceFallback(untrustedSurface)
  if (fallback === FIXED_FALLBACK_SENTENCE) return FIXED_FALLBACK
  return { kind: 'fallback', content: renderDynamicSurfaceFallback(tokenizeDynamicSurfaceFallback(fallback)) }
}

function ingestFailureCodes(surface: DynamicA2uiSurfaceEnvelope): readonly DynamicA2uiValidationFailureCode[] {
  const ingested = ingestMessages(surface.messages)
  if (ingested.ok) return Object.hasOwn(ingested.surfaces, surface.surfaceId) ? [] : UNEXPECTED_FAILURE
  return [FAILURE_CODE_BY_INGEST_CODE.get(ingested.code) ?? 'invalid_envelope']
}

function resolveSurface(untrustedSurface: unknown, selectTab: SelectTab): ResolvedSurface {
  try {
    const result = validateDynamicA2uiSurface(untrustedSurface)
    if (!result.ok) return rejectWithFallback(untrustedSurface, result.failureCodes)
    const failureCodes = ingestFailureCodes(result.surface)
    if (failureCodes.length > 0) return rejectWithFallback(untrustedSurface, failureCodes)
    return { kind: 'surface', surface: result.surface, content: renderContent(result.surface, new Map(), selectTab) }
  } catch {
    return rejectUnexpectedly()
  }
}

function refreshContent(resolved: ResolvedSurface | undefined, selection: TabSelection, selectTab: SelectTab): ResolvedSurface | undefined {
  if (resolved?.kind !== 'surface') return resolved
  try {
    return { ...resolved, content: renderContent(resolved.surface, selection, selectTab) }
  } catch {
    return rejectUnexpectedly()
  }
}

function renderFooter(copyPromptText: string | undefined, sendToAgent: (event: Event) => void) {
  if (copyPromptText === undefined) return nothing
  return html`<footer class="dynamic-surface-footer">
    <button type="button" data-send-to-agent="true" data-primary-cta="true" class="dynamic-surface-send-to-agent-button" @click=${sendToAgent}>${SEND_TO_AGENT_LABEL}</button>
  </footer>`
}

export class FoggleDynamicSurface extends LitElement {
  static override styles = [flowCardStyles, dynamicSurfaceStyles]
  static override properties = {
    dynamicSurface: { attribute: false },
    onSendToAgent: { attribute: false },
    resolvedSurface: { state: true },
  }

  declare dynamicSurface: unknown
  declare resolvedSurface: ResolvedSurface | undefined
  declare onSendToAgent: DynamicSurfaceSendToAgentHandler | undefined
  private tabSelection: TabSelection = new Map()
  private readonly selectTab: SelectTab = (componentIdentifier, tabIndex) => {
    this.tabSelection = new Map([...this.tabSelection, [componentIdentifier, tabIndex]])
    this.resolvedSurface = refreshContent(this.resolvedSurface, this.tabSelection, this.selectTab)
  }

  constructor() {
    super()
    this.dynamicSurface = undefined
    this.resolvedSurface = undefined
    this.onSendToAgent = undefined
  }

  protected override willUpdate(changedProperties: PropertyValues<this>): void {
    if (!changedProperties.has('dynamicSurface')) return
    if (this.dynamicSurface === undefined && this.resolvedSurface === undefined ) return
    this.resolveInput(this.dynamicSurface)
  }

  showDynamicSurface(untrustedSurface: unknown): void {
    this.resolveInput(untrustedSurface)
  }

  private resolveInput(untrustedSurface: unknown): void {
    this.tabSelection = new Map()
    this.resolvedSurface = resolveSurface(untrustedSurface, this.selectTab)
  }

  override render() {
    const resolved = this.resolvedSurface
    if (resolved === undefined) return nothing
    if (resolved.kind === 'fallback') {
      return html`<div class=${ROOT_CLASS}><p class="dynamic-surface-fallback" role="status">${resolved.content}</p></div>`
    }
    const copyPromptText = resolved.surface.copyPromptText
    return html`<article class=${ROOT_CLASS} aria-label="Analytics answer">
      <div class="dynamic-surface-body">${resolved.content}</div>
      ${renderFooter(copyPromptText, (event: Event) => this.sendToAgent(event, resolved.surface.surfaceId))}
    </article>`
  }

  private sendToAgent(event: Event, surfaceId: string): void {
    if (!hasTrustedUserGesture(event, navigator.userActivation)) return
    if (this.onSendToAgent === undefined) return
    this.onSendToAgent({
      surfaceId,
      actionId: SEND_TO_AGENT_ACTION_ID,
      messageMethod: 'ui/message',
      message: buildSendToAgentMessage(),
      modelContextMethod: 'ui/update-model-context',
      modelContextUpdate: buildSelectedCardContextSlice(readSelectedCardFocalFields(this.dynamicSurface)),
      modelContextDelivery: 'best_effort',
    })
  }
}

export function registerDynamicSurface(): void {
  if (typeof customElements === 'undefined') return
  defineElement(dynamicSurfaceTag, FoggleDynamicSurface)
}

export function renderDynamicA2uiSurface(mountTarget: Element, untrustedSurface: unknown): FoggleDynamicSurface {
  registerDynamicSurface()
  const element = document.createElement(dynamicSurfaceTag) as FoggleDynamicSurface
  element.showDynamicSurface(untrustedSurface)
  mountTarget.replaceChildren(element)
  return element
}
