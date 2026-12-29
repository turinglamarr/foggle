import { html, nothing, svg, type TemplateResult } from 'lit'
import type { DynamicSurfaceFallbackToken } from './dynamicSurfaceFallback.js'
import type { DynamicA2uiComponent } from '../security/dynamicSurfaceValidator.js'
import { dynamicSurfaceIconPath } from './dynamicSurfaceIcons.js'

export interface DynamicSurfaceViewState {
  readonly selectedTabByComponent: ReadonlyMap<string, number>
  readonly selectTab: (componentIdentifier: string, tabIndex: number) => void
}

type ComponentLookup = ReadonlyMap<string, DynamicA2uiComponent>
type TextEmphasis = 'title' | 'lead' | 'value' | 'plain'
type EmphasisFor = (index: number) => TextEmphasis

interface ViewContext {
  readonly components: ComponentLookup
  readonly state: DynamicSurfaceViewState
  readonly emphasis: TextEmphasis
  readonly isTopLevel: boolean
}

const plainText: EmphasisFor = () => 'plain'
const leading = (emphasis: TextEmphasis): EmphasisFor => (index) => (index === 0 ? emphasis : 'plain')

function childComponent(context: ViewContext, identifier: string): DynamicA2uiComponent {
  const component = context.components.get(identifier)
  if (component === undefined) throw new Error('Validated component is missing.')
  return component
}

function nested(context: ViewContext, emphasis: TextEmphasis = 'plain'): ViewContext {
  return { ...context, emphasis, isTopLevel: false }
}

function renderChildren(children: readonly string[], context: ViewContext, emphasisFor: EmphasisFor = plainText) {
  return children.map((identifier, index) => renderComponent(childComponent(context, identifier), nested(context, emphasisFor(index))))
}

const LEAD_EMPHASIS_BY_COLUMN: ReadonlyMap<string, TextEmphasis> = new Map([
  ['top', 'title'],
  ['group', 'lead'],
  ['block', 'value'],
])

function textClass(variant: string | undefined, emphasis: TextEmphasis): string {
  if (variant === 'caption') return 'dynamic-surface-text dynamic-surface-text-caption'
  if (variant !== undefined && variant !== 'body') return 'dynamic-surface-text dynamic-surface-text-title'
  return emphasis === 'plain' ? 'dynamic-surface-text' : 'dynamic-surface-text dynamic-surface-text-' + emphasis
}

function renderColumn(children: readonly string[], columnKind: string, context: ViewContext): TemplateResult {
  return html`<div class="dynamic-surface-column dynamic-surface-column-${columnKind}">${renderChildren(children, context, leading(LEAD_EMPHASIS_BY_COLUMN.get(columnKind) ?? 'plain'))}</div>`
}

function renderRowChild(component: DynamicA2uiComponent, context: ViewContext): TemplateResult {
  if (component.component === 'Column') return renderColumn(component.children, 'block', context)
  return renderComponent(component, nested(context))
}

const isColumnIn = (context: ViewContext) => (identifier: string) => childComponent(context, identifier).component === 'Column'

function renderRow(children: readonly string[], context: ViewContext, layout: string): TemplateResult {
  const rowLayout = children.length > 0 && children.every(isColumnIn(context)) ? 'blocks' : layout
  return html`<div class="dynamic-surface-row dynamic-surface-row-${rowLayout}">${children.map((identifier) => renderRowChild(childComponent(context, identifier), context))}</div>`
}

function renderListItem(component: DynamicA2uiComponent, context: ViewContext): TemplateResult {
  return component.component === 'Row' ? renderRow(component.children, context, 'spread') : renderComponent(component, nested(context))
}

const TAB_STEP_BY_KEY: ReadonlyMap<string, number> = new Map([['ArrowRight', 1], ['ArrowLeft', -1]])

function focusTab(event: KeyboardEvent, tabIndex: number): void {
  const tabList = (event.currentTarget as HTMLElement).parentElement
  tabList?.querySelectorAll('button')[tabIndex]?.focus()
}

function renderTabs(component: Extract<DynamicA2uiComponent, { component: 'Tabs' }>, context: ViewContext): TemplateResult {
  const tabsIdentifier = component.id
  const selectedIndex = context.state.selectedTabByComponent.get(tabsIdentifier) ?? 0
  const select = (tabIndex: number) => context.state.selectTab(tabsIdentifier, tabIndex)
  const moveSelection = (event: KeyboardEvent) => {
    const step = TAB_STEP_BY_KEY.get(event.key)
    if (step === undefined) return
    event.preventDefault()
    const nextIndex = (selectedIndex + step + component.tabs.length) % component.tabs.length
    select(nextIndex)
    focusTab(event, nextIndex)
  }
  const tabIdentifier = (index: number) => `dynamic-surface-${tabsIdentifier}-tab-${index}`
  const panelIdentifier = `dynamic-surface-${tabsIdentifier}-panel`
  const selectedTab = component.tabs[selectedIndex]
  return html`<div class="dynamic-surface-tabs">
    <div class="dynamic-surface-tab-list" role="tablist" aria-label="Views" @keydown=${moveSelection}>
      ${component.tabs.map((tab, index) => html`<button type="button" class="dynamic-surface-tab" role="tab" id=${tabIdentifier(index)} aria-controls=${panelIdentifier} aria-selected=${index === selectedIndex ? 'true' : 'false'} tabindex=${index === selectedIndex ? '0' : '-1'} @click=${() => select(index)}>${tab.title}</button>`)}
    </div>
    <div class="dynamic-surface-tab-panel" role="tabpanel" id=${panelIdentifier} aria-labelledby=${tabIdentifier(selectedIndex)} tabindex="0">
      ${selectedTab === undefined ? nothing : renderComponent(childComponent(context, selectedTab.child), nested(context))}
    </div>
  </div>`
}

function renderCardChild(child: DynamicA2uiComponent, context: ViewContext): TemplateResult {
  return renderComponent(child, child.component === 'Card' ? nested(context) : context)
}

function renderComponent(component: DynamicA2uiComponent, context: ViewContext): TemplateResult {
  switch (component.component) {
    case 'Text':
      return html`<p class=${textClass(component.variant, context.emphasis)}>${component.text}</p>`
    case 'Icon':
      return html`<svg class="dynamic-surface-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${svg`<path d=${dynamicSurfaceIconPath(component.name)}></path>`}</svg>`
    case 'Column':
      return renderColumn(component.children, context.isTopLevel ? 'top' : 'group', context)
    case 'Row':
      return renderRow(component.children, context, 'inline')
    case 'List':
      return html`<ul class="dynamic-surface-list dynamic-surface-list-${component.direction ?? 'vertical'}" role="list">${component.children.map((identifier) => html`<li class="dynamic-surface-list-item">${renderListItem(childComponent(context, identifier), context)}</li>`)}</ul>`
    case 'Card':
      return html`<div class="dynamic-surface-card dynamic-surface-card-${context.isTopLevel ? 'root' : 'nested'}">${renderCardChild(childComponent(context, component.child), context)}</div>`
    case 'Tabs':
      return renderTabs(component, context)
    case 'Divider':
      return html`<hr class="dynamic-surface-divider dynamic-surface-divider-${component.axis ?? 'horizontal'}" aria-orientation=${component.axis ?? 'horizontal'} />`
    default: {
      const exhaustive: never = component
      return exhaustive
    }
  }
}

export function renderDynamicSurfaceTree(components: readonly DynamicA2uiComponent[], state: DynamicSurfaceViewState): TemplateResult {
  const context: ViewContext = {
    components: new Map(components.map((component) => [component.id, component])),
    state,
    emphasis: 'plain',
    isTopLevel: true,
  }
  return renderComponent(childComponent(context, 'root'), context)
}

function renderFallbackToken(token: DynamicSurfaceFallbackToken): string | TemplateResult {
  switch (token.kind) {
    case 'text':
      return token.value
    case 'code':
      return html`<code>${token.value}</code>`
    case 'strong':
      return html`<strong>${token.value}</strong>`
    case 'lineBreak':
      return html`<br />`
    default: {
      const exhaustive: never = token
      return exhaustive
    }
  }
}

export function renderDynamicSurfaceFallback(tokens: readonly DynamicSurfaceFallbackToken[]): TemplateResult {
  return html`${tokens.map(renderFallbackToken)}`
}
