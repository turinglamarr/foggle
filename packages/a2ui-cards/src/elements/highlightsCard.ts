import { html } from 'lit'
import { FoggleCardBase } from './cardBase.js'
import { readBreakdownSlots, suppressionNote, type BreakdownItem, type BreakdownSlots } from './cardSlots.js'
import { readOwn } from '../security/prototype.js'
import { clampFinite, sparklinePaths } from './svgGeometry.js'

export class FoggleHighlightsCard extends FoggleCardBase {
  override render() {
    const state = this.cardState()
    if (state === 'loading') return this.renderLoading()
    if (state === 'empty') return this.renderEmpty()
    if (state === 'error') return this.renderError()
    if (state === 'entitlement-limited') return this.renderEntitlement()
    return this.renderPopulated()
  }

  private slots(): BreakdownSlots {
    return readBreakdownSlots(this.model())
  }

  private renderLoading() {
    const slots = this.slots()
    const rows = loadingHighlightRows(this.model(), slots)
    const note = suppressionNote(slots.actorKind, slots.suppressedGroups)
    return html`
      <section class="card-editorial tight" aria-busy="true" aria-label="Loading breakdown">
        <div class="section-head">
          <span class="section-title skel-copy" aria-hidden="true">${slots.title}</span>
          <span class="section-count skel-copy" aria-hidden="true">${slots.countLabel}</span>
        </div>
        ${highlightList(rows, (row) => this.renderLoadingRow(row, slots.rowVisual))}
        ${slots.footnote === undefined ? html`` : html`<p class="path-note skel-copy" aria-hidden="true">${slots.footnote}</p>`}
        ${note === undefined ? html`` : html`<p class="path-note skel-copy" aria-hidden="true">${note}</p>`}
        ${highlightPills(slots.suggestedPrompts, (prompt) => html`<span class="pill-btn skel-copy" aria-hidden="true">${prompt}</span>`)}
      </section>
    `
  }

  private renderLoadingRow(row: BreakdownItem, visual: BreakdownSlots['rowVisual']) {
    return html`
      <li class="hl-row">
        <div class="hl-copy">
          ${row.eyebrow === undefined ? html`` : html`<span class="hl-eyebrow skel-copy" aria-hidden="true">${row.eyebrow}</span>`}
          <span class="hl-title skel-copy" aria-hidden="true">${row.label}</span>
          ${row.detail === undefined ? html`` : html`<p class="hl-desc skel-copy" aria-hidden="true">${row.detail}</p>`}
        </div>
        ${this.renderLoadingVisual(visual)}
        <span class="hl-status ${row.tone ?? 'neutral'}" aria-hidden="true"><span class="dot ${row.tone ?? 'neutral'}"></span><span class="skel-copy">${rowStatusText(row)}</span></span>
      </li>
    `
  }

  private renderLoadingVisual(visual: BreakdownSlots['rowVisual']) {
    if (visual === 'none') return html``
    if (visual === 'bar') return html`<span class="path-bar skel skel-w-full skel-h-6"></span>`
    return html`<span class="spark skel skel-w-110 skel-h-32"></span>`
  }

  private renderEmpty() {
    const slots = this.slots()
    return html`
      <section class="card-surface" aria-label="Breakdown empty state">
        <h2 class="state-title">${slots.emptyTitle}</h2>
        <p class="state-copy">${slots.emptyCopy}</p>
        <button type="button" class="btn-primary" data-primary-cta="true" aria-label="Check again" @click=${() => this.emitAction('refresh_highlights', { card: 'highlights' })}>Check again</button>
      </section>
    `
  }

  private renderError() {
    const slots = this.slots()
    return html`
      <section class="card-surface" role="alert" aria-label="Breakdown error">
        <span class="live-line"><span class="dot err"></span>Breakdown unavailable</span>
        <h2 class="state-title">${slots.errorTitle}</h2>
        <p class="state-copy">${slots.errorCopy}</p>
        <button type="button" class="btn-primary" data-primary-cta="true" aria-label="Retry breakdown" @click=${() => this.emitAction('retry_highlights', { card: 'highlights' })}>Retry breakdown</button>
      </section>
    `
  }

  private renderEntitlement() {
    return html`
      <section class="card-surface" aria-label="Breakdown plan information">
        <span class="live-line"><span class="dot unused"></span>Free plan · Informational</span>
        <h2 class="state-title">Daily breakdowns stay on Free</h2>
        <p class="state-copy">Longer trend history is on Pro. Plan changes happen on Foggle's website, never inside chat.</p>
        <a class="btn-primary" data-primary-cta="true" href=${this.safeUpgradeHref()} target="_blank" rel="noopener noreferrer" aria-label="View plans on foggle.turinglamarr.xyz">View plans on foggle.turinglamarr.xyz ↗</a>
      </section>
    `
  }

  private renderPopulated() {
    const slots = this.slots()
    const note = suppressionNote(slots.actorKind, slots.suppressedGroups)
    return html`
      <section class="card-editorial tight" aria-label=${slots.title}>
        <div class="section-head">
          <h2 class="section-title">${slots.title}</h2>
          <span class="section-count">${slots.countLabel}</span>
        </div>
        ${highlightList(slots.items, (row) => this.renderRow(row, slots.rowVisual))}
        ${slots.footnote === undefined ? html`` : html`<p class="path-note">${slots.footnote}</p>`}
        ${note === undefined ? html`` : html`<p class="path-note">${note}</p>`}
        ${highlightPills(
          slots.suggestedPrompts,
          (prompt) => html`<button type="button" class="pill-btn" aria-label=${prompt} @click=${() => this.emitAction('send_prompt', { prompt })}>${prompt}</button>`,
        )}
      </section>
    `
  }

  private renderRow(row: BreakdownItem, visual: BreakdownSlots['rowVisual']) {
    const tone = row.tone ?? 'neutral'
    return html`
      <li class="hl-row">
        <div class="hl-copy">
          ${row.eyebrow === undefined ? html`` : html`<span class="hl-eyebrow">${row.eyebrow}</span>`}
          <span class="hl-title">${row.label}</span>
          ${row.detail === undefined ? html`` : html`<p class="hl-desc">${row.detail}</p>`}
        </div>
        ${this.renderVisual(row, visual)}
        <span class="hl-status ${tone}"><span class="dot ${tone}"></span>${rowStatusText(row)}</span>
      </li>
    `
  }

  private renderVisual(row: BreakdownItem, visual: BreakdownSlots['rowVisual']) {
    if (visual === 'none') return html``
    if (visual === 'bar') {
      const width = clampFinite(row.barPct, 0, 100, 0)
      return html`
        <svg class="path-bar ${row.tone === 'err' ? 'snag' : ''}" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
          <rect class="track" x="0" y="0" width="100" height="6" rx="3"></rect>
          <rect class="fill" x="0" y="0" width=${width} height="6" rx="3"></rect>
        </svg>
      `
    }
    const paths = sparklinePaths(row.sparkPoints ?? [18, 20, 18, 21, 20, 21])
    const tone = row.tone ?? 'neutral'
    return html`
      <svg class="spark ${tone}" viewBox="0 0 110 32" preserveAspectRatio="none" aria-hidden="true">
        <path class="area" d=${paths.area} stroke="none"></path>
        <path class="line" d=${paths.line}></path>
      </svg>
    `
  }
}

const PRODUCT_LOADING_ROWS: readonly BreakdownItem[] = [
  { label: 'row-1', valueLabel: '', eyebrow: 'Core flow', detail: 'detail' },
  { label: 'row-2', valueLabel: '', eyebrow: 'Needs a look', detail: 'detail' },
  { label: 'row-3', valueLabel: '', eyebrow: 'Quiet corners', detail: 'detail' },
]

function loadingHighlightRows(
  model: Readonly<Record<string, unknown>>,
  slots: BreakdownSlots,
): readonly BreakdownItem[] {
  const raw = readOwn(model, 'items')
  if (Array.isArray(raw) && raw.length === 0) return []
  if (slots.items.length > 0) return slots.items
  return PRODUCT_LOADING_ROWS
}

function highlightList(rows: readonly BreakdownItem[], row: (item: BreakdownItem) => unknown) {
  if (rows.length === 0) return html``
  return html`<ul class="hl-list">${rows.map((item) => row(item))}</ul>`
}

function highlightPills(prompts: readonly string[], pill: (prompt: string) => unknown) {
  if (prompts.length === 0) return html``
  return html`<div class="pills-grid">${prompts.map((prompt) => pill(prompt))}</div>`
}

function rowStatusText(row: BreakdownItem): string {
  if (row.statusLabel === undefined) return row.valueLabel
  if (row.valueLabel.length === 0) return row.statusLabel
  if (row.statusLabel === row.valueLabel) return row.statusLabel
  return `${row.valueLabel} · ${row.statusLabel}`
}

export const highlightsCardTag = 'foggle-highlights-card'
