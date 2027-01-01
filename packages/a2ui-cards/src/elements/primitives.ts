import { LitElement, css, html, nothing } from 'lit'
import { foggleCardTokens, sharedControlStyles } from '../styles/tokens.js'
import { renderMarkdown } from './markdownView.js'
import { sanitizeHttpsUrl } from '../security/urls.js'
import { ICON_NAMES } from '../catalog.js'
import { accessibleName } from './a11y.js'

const primitiveStyles = [
  foggleCardTokens,
  sharedControlStyles,
  css`:host {display: block}.muted {color: var(--foggle-card-muted)}.caption {font-size: 0.8em;color: var(--foggle-card-muted)}.row {display: flex;flex-direction: row;gap: var(--foggle-card-gap)}.column {display: flex;flex-direction: column;gap: var(--foggle-card-gap)}.card {background: var(--foggle-card-bg);border: 1px solid var(--foggle-card-border);border-radius: var(--foggle-card-radius);box-shadow: var(--foggle-card-shadow);padding: var(--foggle-card-padding)}button.a2ui-button {border: 1px solid var(--foggle-card-border);border-radius: 8px;background: #f4f7f5;padding: 8px 12px;cursor: pointer}button.primary {background: var(--foggle-card-accent);color: var(--foggle-card-accent-fg);border-color: var(--foggle-card-accent)}button.borderless {background: transparent;border-color: transparent;color: var(--foggle-card-accent)}img,video,audio {max-width: 100%}img.fit-contain { object-fit: contain; }img.fit-cover { object-fit: cover; }img.fit-fill { object-fit: fill; }img.fit-none { object-fit: none; }img.fit-scale-down { object-fit: scale-down; }.icon {display: inline-flex;width: 24px;height: 24px;align-items: center;justify-content: center;font-size: 12px}hr.horizontal {border: 0;border-top: 1px solid var(--foggle-card-border);width: 100%}.tabs {display: flex;gap: 8px}.tab[aria-selected='true'] {font-weight: 700;border-bottom: 2px solid var(--foggle-card-accent)}dialog.modal {border: 1px solid var(--foggle-card-border);border-radius: var(--foggle-card-radius);padding: var(--foggle-card-padding)}`,
]

export class A2uiText extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    text: { type: String },
    variant: { type: String },
    label: { type: String },
  }
  declare text: string
  declare variant: string
  declare label: string
  constructor() {
    super()
    this.text = ''
    this.variant = 'body'
    this.label = ''
  }
  override render() {
    const className = textVariantClass(this.variant)
    return html`<p class=${className} aria-label=${this.label || nothing}>${renderMarkdown(this.text)}</p>`
  }
}

export class A2uiImage extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    url: { type: String },
    description: { type: String },
    fit: { type: String },
  }
  declare url: string
  declare description: string
  declare fit: string
  constructor() {
    super()
    this.url = ''
    this.description = ''
    this.fit = 'fill'
  }
  override render() {
    const safe = sanitizeHttpsUrl(this.url)
    if (!safe.ok) return html`<span class="muted" role="img" aria-label=${accessibleName(this.description, 'Image unavailable')}></span>`
    return html`<img class=${fitClass(this.fit)} src=${safe.href} alt=${accessibleName(this.description, 'Image')} />`
  }
}

function fitClass(fit: string): string {
  if (fit === 'contain') return 'fit-contain'
  if (fit === 'cover') return 'fit-cover'
  if (fit === 'none') return 'fit-none'
  if (fit === 'scale-down' || fit === 'scaleDown') return 'fit-scale-down'
  return 'fit-fill'
}

export class A2uiIcon extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    name: { type: String },
    label: { type: String },
  }
  declare name: string
  declare label: string
  constructor() {
    super()
    this.name = ''
    this.label = ''
  }
  override render() {
    const allowed = (ICON_NAMES as readonly string[]).includes(this.name) ? this.name : 'help'
    return html`<span class="icon" role="img" aria-label=${accessibleName(this.label, allowed)}>${allowed}</span>`
  }
}

export class A2uiVideo extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    url: { type: String },
    posterUrl: { type: String },
    label: { type: String },
  }
  declare url: string
  declare posterUrl: string
  declare label: string
  constructor() {
    super()
    this.url = ''
    this.posterUrl = ''
    this.label = 'Video'
  }
  override render() {
    const safe = sanitizeHttpsUrl(this.url)
    if (!safe.ok) return html`<p class="muted">Video unavailable</p>`
    const poster = sanitizeHttpsUrl(this.posterUrl)
    return html`<video controls src=${safe.href} poster=${poster.ok ? poster.href : nothing} aria-label=${accessibleName(this.label, 'Video')}></video>`
  }
}

export class A2uiAudioPlayer extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    url: { type: String },
    description: { type: String },
  }
  declare url: string
  declare description: string
  constructor() {
    super()
    this.url = ''
    this.description = 'Audio'
  }
  override render() {
    const safe = sanitizeHttpsUrl(this.url)
    if (!safe.ok) return html`<p class="muted">Audio unavailable</p>`
    return html`<audio controls src=${safe.href} aria-label=${accessibleName(this.description, 'Audio')}></audio>`
  }
}

export class A2uiRow extends LitElement {
  static override styles = primitiveStyles
  override render() {
    return html`<div class="row"><slot></slot></div>`
  }
}

export class A2uiColumn extends LitElement {
  static override styles = primitiveStyles
  override render() {
    return html`<div class="column"><slot></slot></div>`
  }
}

export class A2uiList extends LitElement {
  static override styles = primitiveStyles
  static override properties = { direction: { type: String } }
  declare direction: string
  constructor() {
    super()
    this.direction = 'vertical'
  }
  override render() {
    const className = this.direction === 'horizontal' ? 'row' : 'column'
    return html`<div class=${className} role="list"><slot></slot></div>`
  }
}

export class A2uiCard extends LitElement {
  static override styles = primitiveStyles
  override render() {
    return html`<section class="card"><slot></slot></section>`
  }
}

export class A2uiDivider extends LitElement {
  static override styles = primitiveStyles
  override render() {
    return html`<hr class="horizontal" />`
  }
}

export class A2uiTabs extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    titles: { attribute: false },
    selectedIndex: { type: Number },
  }
  declare titles: readonly string[]
  declare selectedIndex: number
  constructor() {
    super()
    this.titles = []
    this.selectedIndex = 0
  }
  override render() {
    return html`
      <div class="tabs" role="tablist">
        ${this.titles.map(
          (title, index) => html`
            <button
              class="tab"
              role="tab"
              aria-selected=${index === this.selectedIndex ? 'true' : 'false'}
              aria-label=${title}
              @click=${() => this.selectTab(index)}
            >
              ${title}
            </button>
          `,
        )}
      </div>
      <div role="tabpanel"><slot></slot></div>
    `
  }
  private selectTab(index: number): void {
    this.selectedIndex = index
    this.dispatchEvent(new CustomEvent('a2ui-tab-change', { detail: { index }, bubbles: true, composed: true }))
  }
}

export class A2uiModal extends LitElement {
  static override styles = primitiveStyles
  static override properties = { open: { type: Boolean } }
  declare open: boolean
  constructor() {
    super()
    this.open = false
  }
  override render() {
    return html`
      <div @click=${() => this.openModal()}><slot name="trigger"></slot></div>
      ${this.open
        ? html`<dialog class="modal" open aria-label="Dialog">
            <button aria-label="Close dialog" @click=${() => this.closeModal()}>Close</button>
            <slot name="content"></slot>
          </dialog>`
        : nothing}
    `
  }
  private openModal(): void {
    this.open = true
  }
  private closeModal(): void {
    this.open = false
  }
}

export class A2uiButton extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    variant: { type: String },
    label: { type: String },
    disabled: { type: Boolean },
  }
  declare variant: string
  declare label: string
  declare disabled: boolean
  constructor() {
    super()
    this.variant = 'default'
    this.label = ''
    this.disabled = false
  }
  override render() {
    const variantClass = this.variant === 'primary' || this.variant === 'borderless' ? this.variant : ''
    return html`
      <button
        class="a2ui-button ${variantClass}"
        aria-label=${accessibleName(this.label, 'Action')}
        ?disabled=${this.disabled}
        @click=${(event: Event) => this.onActivate(event)}
      >
        <slot></slot>
      </button>
    `
  }
  private onActivate(event: Event): void {
    event.stopPropagation()
    this.dispatchEvent(
      new CustomEvent('a2ui-activate', {
        detail: { userActivated: isTrustedUserActivation(event) },
        bubbles: true,
        composed: true,
      }),
    )
  }
}

function isTrustedUserActivation(event: Event): boolean {
  if (event.isTrusted !== true) return false
  const activation = navigator.userActivation
  if (activation === undefined) return true
  return activation.isActive !== false
}

export class A2uiTextField extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    label: { type: String },
    value: { type: String },
    variant: { type: String },
  }
  declare label: string
  declare value: string
  declare variant: string
  constructor() {
    super()
    this.label = 'Input'
    this.value = ''
    this.variant = 'shortText'
  }
  override render() {
    const type = this.variant === 'obscured' ? 'password' : this.variant === 'number' ? 'number' : 'text'
    if (this.variant === 'longText') {
      return html`<label>${this.label}<textarea aria-label=${this.label} .value=${this.value}></textarea></label>`
    }
    return html`<label>${this.label}<input aria-label=${this.label} type=${type} .value=${this.value} /></label>`
  }
}

export class A2uiCheckBox extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    label: { type: String },
    checked: { type: Boolean },
  }
  declare label: string
  declare checked: boolean
  constructor() {
    super()
    this.label = 'Checkbox'
    this.checked = false
  }
  override render() {
    return html`<label><input type="checkbox" aria-label=${this.label} .checked=${this.checked} />${this.label}</label>`
  }
}

export class A2uiChoicePicker extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    label: { type: String },
    options: { attribute: false },
  }
  declare label: string
  declare options: readonly { readonly label: string; readonly value: string }[]
  constructor() {
    super()
    this.label = 'Choices'
    this.options = []
  }
  override render() {
    return html`
      <fieldset>
        <legend>${this.label}</legend>
        ${this.options.map(
          (option) => html`<label><input type="radio" name="choice" aria-label=${option.label} value=${option.value} />${option.label}</label>`,
        )}
      </fieldset>
    `
  }
}

export class A2uiSlider extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    label: { type: String },
    value: { type: Number },
    min: { type: Number },
    max: { type: Number },
  }
  declare label: string
  declare value: number
  declare min: number
  declare max: number
  constructor() {
    super()
    this.label = 'Slider'
    this.value = 0
    this.min = 0
    this.max = 100
  }
  override render() {
    return html`<label>${this.label}<input type="range" aria-label=${this.label} min=${this.min} max=${this.max} .value=${String(this.value)} /></label>`
  }
}

export class A2uiDateTimeInput extends LitElement {
  static override styles = primitiveStyles
  static override properties = {
    label: { type: String },
    value: { type: String },
  }
  declare label: string
  declare value: string
  constructor() {
    super()
    this.label = 'Date'
    this.value = ''
  }
  override render() {
    return html`<label>${this.label}<input type="datetime-local" aria-label=${this.label} .value=${this.value} /></label>`
  }
}

export class FoggleCardShell extends LitElement {
  static override styles = primitiveStyles
  static override properties = { heading: { type: String } }
  declare heading: string
  constructor() {
    super()
    this.heading = 'Foggle'
  }
  override render() {
    return html`
      <article class="card" aria-label=${this.heading}>
        <h2>${this.heading}</h2>
        <slot></slot>
      </article>
    `
  }
}

const HEADING_TEXT_VARIANTS = new Set(['h1', 'h2', 'h3', 'h4', 'h5'])

function textVariantClass(variant: string): string {
  if (variant === 'caption') return 'caption'
  if (HEADING_TEXT_VARIANTS.has(variant)) return `heading ${variant}`
  return 'body'
}
