import { LitElement, html, nothing, svg, type PropertyValues, type TemplateResult } from 'lit'
import { defineElement } from '../elements/define.js'
import { renderMarkdown } from '../elements/markdownView.js'
import { ingestMessages } from '../protocol/surfaceState.js'
import {
  validateDynamicA2uiSurface,
  type DynamicA2uiSurfaceEnvelope,
  type DynamicA2uiValidationFailureCode,
} from '../security/dynamicSurfaceValidator.js'
import { markdownToPlainText, tokenizeMarkdown } from '../security/markdown.js'
import { flowCardStyles } from '../styles/flowTokens.js'
import { FIXED_FALLBACK_SENTENCE, sanitizeDynamicSurfaceFallback, warnDynamicSurfaceRejected } from './dynamicSurfaceFallback.js'
import { dynamicSurfaceStyles } from './dynamicSurfaceStyles.js'
import { renderDynamicSurfaceTree } from './dynamicSurfaceView.js'

export const dynamicSurfaceTag = 'foggle-dynamic-surface'

const COPY_CONFIRMATION_MILLISECONDS = 2000
const COPY_LABEL = 'Copy prompt for your AI'
const COPIED_LABEL = '✓ Copied'
const ROOT_CLASS = 'card-surface dynamic-surface'
const COPY_ICON = svg`<path d="M9 9h10v11H9zM15 9V4H5v11h4"></path>`
const FAILURE_CODE_BY_INGEST_CODE: ReadonlyMap<string, DynamicA2uiValidationFailureCode> = new Map([
  ['schema_invalid', 'component_property_value_invalid'],
  ['prototype_pollution', 'prototype_pollution'],
  ['unknown_component', 'component_type_not_allowed'],
])
const UNEXPECTED_FAILURE: readonly DynamicA2uiValidationFailureCode[] = ['invalid_envelope']

type TabSelection = ReadonlyMap<string, number>
type CopyState = 'idle' | 'copied' | 'manual'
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
  if (markdownToPlainText(tokenizeMarkdown(fallback)).trim() === '') return FIXED_FALLBACK
  return { kind: 'fallback', content: renderMarkdown(fallback) }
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

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator.clipboard?.writeText !== 'function') return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

function selectAllText(event: FocusEvent): void {
  (event.currentTarget as HTMLTextAreaElement).select()
}

function renderManualCopy(copyPromptText: string): TemplateResult {
  return html`<label class="dynamic-surface-manual-copy">
    <span class="dynamic-surface-text dynamic-surface-text-caption" role="status">Copying was blocked. Select and copy this prompt.</span>
    <textarea class="dynamic-surface-manual-copy-box" readonly aria-label="Prompt for your AI" .value=${copyPromptText} @focus=${selectAllText}></textarea>
  </label>`
}

function renderFooter(copyPromptText: string | undefined, copyState: CopyState, copy: () => void) {
  if (copyPromptText === undefined) return nothing
  const isCopied = copyState === 'copied'
  return html`<footer class="dynamic-surface-footer">
    <button type="button" class=${isCopied ? 'dynamic-surface-copy-button dynamic-surface-copy-button-confirmed' : 'dynamic-surface-copy-button'} aria-live="polite" @click=${copy}>${isCopied ? nothing : html`<svg class="dynamic-surface-copy-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${COPY_ICON}</svg>`}<span>${isCopied ? COPIED_LABEL : COPY_LABEL}</span></button>
    ${copyState === 'manual' ? renderManualCopy(copyPromptText) : nothing}
  </footer>`
}

export class FoggleDynamicSurface extends LitElement {
  static override styles = [flowCardStyles, dynamicSurfaceStyles]
  static override properties = {
    dynamicSurface: { attribute: false },
    resolvedSurface: { state: true },
    copyState: { state: true },
  }

  declare dynamicSurface: unknown
  declare resolvedSurface: ResolvedSurface | undefined
  declare copyState: CopyState
  private tabSelection: TabSelection = new Map()
  private inputGeneration: object = {}
  private copyConfirmationTimer: ReturnType<typeof setTimeout> | undefined
  private readonly selectTab: SelectTab = (componentIdentifier, tabIndex) => {
    this.tabSelection = new Map([...this.tabSelection, [componentIdentifier, tabIndex]])
    this.resolvedSurface = refreshContent(this.resolvedSurface, this.tabSelection, this.selectTab)
  }

  constructor() {
    super()
    this.dynamicSurface = undefined
    this.resolvedSurface = undefined
    this.copyState = 'idle'
  }

  override disconnectedCallback(): void {
    this.resetCopyState()
    super.disconnectedCallback()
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
    this.resetCopyState()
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
      ${renderFooter(copyPromptText, this.copyState, () => void this.copyPrompt(copyPromptText))}
    </article>`
  }

  private resetCopyState(): void {
    clearTimeout(this.copyConfirmationTimer)
    this.copyConfirmationTimer = undefined
    this.inputGeneration = {}
    this.copyState = 'idle'
  }

  private async copyPrompt(copyPromptText: string | undefined): Promise<void> {
    if (copyPromptText === undefined) return
    const generation = this.inputGeneration
    const isCopied = await writeClipboard(copyPromptText)
    if (generation !== this.inputGeneration) return
    clearTimeout(this.copyConfirmationTimer)
    this.copyState = isCopied ? 'copied' : 'manual'
    if (!isCopied) return
    this.copyConfirmationTimer = setTimeout(() => {
      this.copyState = 'idle'
    }, COPY_CONFIRMATION_MILLISECONDS)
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
