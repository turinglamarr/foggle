import { html } from 'lit'
import { FoggleCardBase } from './cardBase.js'
import { readMetricSummarySlots, type MetricSummarySlots } from './cardSlots.js'
import { clampFinite } from './svgGeometry.js'
import { drawGoldenPathCanvas, type GoldenPathMode } from './goldenPathCanvas.js'

export class FoggleConformanceCard extends FoggleCardBase {
  override render() {
    const state = this.cardState()
    if (state === 'loading') return this.renderLoading()
    if (state === 'empty') return this.renderEmpty()
    if (state === 'error') return this.renderError()
    if (state === 'entitlement-limited') return this.renderEntitlement()
    return this.renderPopulated()
  }

  override updated(): void {
    this.paintCanvas()
  }

  private slots(): MetricSummarySlots {
    return readMetricSummarySlots(this.model(), this.healthMode())
  }

  private renderLoading() {
    const slots = this.slots()
    return html`
      <section class="card-editorial" aria-busy="true" aria-label=${slots.loadingAria}>
        <span class="live-line skel-copy" aria-hidden="true">${slots.windowLabel}</span>
        <span class="hero-h1 skel-copy" aria-hidden="true">${slots.headline}</span>
        ${kpiRow(slots.kpis, true)}
        ${this.renderLoadingHero(slots)}
      </section>
    `
  }

  private renderEmpty() {
    const slots = this.slots()
    return html`
      <section class="card-surface" aria-label=${`${slots.ariaLabel} empty state`}>
        <span class="live-line"><span class="dot unused"></span>${slots.emptyEyebrow}</span>
        <h2 class="state-title">${slots.emptyTitle}</h2>
        <p class="state-copy">${slots.emptyCopy}</p>
        <button type="button" class="btn-primary" data-primary-cta="true" aria-label="Check local setup" @click=${() => this.emitAction('run_first_check', { card: 'conformance' })}>Check local setup</button>
      </section>
    `
  }

  private renderError() {
    const slots = this.slots()
    return html`
      <section class="card-surface" role="alert" aria-label=${`${slots.ariaLabel} error`}>
        <span class="live-line"><span class="dot err"></span>${slots.errorEyebrow}</span>
        <h2 class="state-title">${slots.errorTitle}</h2>
        <p class="state-copy">${slots.errorCopy}</p>
        <button type="button" class="btn-primary" data-primary-cta="true" aria-label="Retry overview" @click=${() => this.emitAction('retry_conformance', { card: 'conformance' })}>Retry overview</button>
      </section>
    `
  }

  private renderEntitlement() {
    return html`
      <section class="card-surface" aria-label="Summary plan information">
        <span class="live-line"><span class="dot unused"></span>Free plan · Informational</span>
        <h2 class="state-title">90-day history is on Pro</h2>
        <p class="state-copy">Live summary stays available. Plan changes happen on Foggle's website, never inside chat.</p>
        <a class="btn-primary" data-primary-cta="true" href=${this.safeUpgradeHref()} target="_blank" rel="noopener noreferrer" aria-label="View plans on foggle.turinglamarr.xyz">View plans on foggle.turinglamarr.xyz ↗</a>
      </section>
    `
  }

  private renderPopulated() {
    const slots = this.slots()
    return html`
      <section class="card-editorial" aria-label=${slots.ariaLabel}>
        <span class="live-line"><span class="dot ${slots.statusTone}"></span>${slots.windowLabel}</span>
        <h1 class="hero-h1">${slots.headline}</h1>
        ${kpiRow(slots.kpis, false)}
        ${this.renderHero(slots)}
      </section>
    `
  }

  private renderLoadingHero(slots: MetricSummarySlots) {
    if (slots.heroKind === 'none') return html``
    if (slots.heroKind === 'score_ring') {
      return html`
        <div class="gp-panel">
          <div class="gp-copy">
            <span class="gp-title skel-copy" aria-hidden="true">${slots.heroTitle}</span>
            <span class="gp-score skel-copy" aria-hidden="true">${slots.scoreLabel}</span>
            <p class="gp-sub skel-copy" aria-hidden="true">${slots.subtitle}</p>
          </div>
          <span class="skel skel-w-96 skel-h-96"></span>
        </div>
      `
    }
    return html`
      <div class="gp-panel">
        <div class="gp-copy">
          <span class="gp-title skel-copy" aria-hidden="true">${slots.heroTitle}</span>
          <span class="gp-score skel-copy" aria-hidden="true">${slots.scoreLabel}</span>
          <p class="gp-sub skel-copy" aria-hidden="true">${slots.subtitle}</p>
          <span class="skel skel-w-220 skel-h-40"></span>
        </div>
        <span class="skel skel-w-full skel-h-174"></span>
      </div>
    `
  }

  private renderHero(slots: MetricSummarySlots) {
    if (slots.heroKind === 'none') return html``
    if (slots.heroKind === 'score_ring') return this.renderScoreRing(slots)
    return html`
      <div class="gp-panel">
        <div class="gp-copy">
          <span class="gp-title">${slots.heroTitle}</span>
          <span class="gp-score">${slots.scoreLabel}</span>
          <p class="gp-sub">${slots.subtitle}</p>
          ${legendList(slots.legend)}
        </div>
        <div class="gp-canvas-wrap">
          <canvas aria-hidden="true"></canvas>
        </div>
      </div>
    `
  }

  private renderScoreRing(slots: MetricSummarySlots) {
    const score = clampFinite(Number.parseFloat(slots.scoreLabel), 0, 100, 0)
    const radius = 36
    const circumference = 2 * Math.PI * radius
    const filled = (score / 100) * circumference
    return html`
      <div class="gp-panel">
        <div class="gp-copy">
          <span class="gp-title">${slots.heroTitle}</span>
          <span class="gp-score">${slots.scoreLabel}</span>
          <p class="gp-sub">${slots.subtitle}</p>
        </div>
        <svg class="score-ring" viewBox="0 0 96 96" aria-hidden="true">
          <circle class="track" cx="48" cy="48" r=${radius} fill="none"></circle>
          <circle class="fill" cx="48" cy="48" r=${radius} fill="none" stroke-dasharray=${`${filled} ${circumference}`} transform="rotate(-90 48 48)"></circle>
        </svg>
      </div>
    `
  }

  private healthMode(): GoldenPathMode {
    if (this.health === 'degraded') return 'degraded'
    return 'healthy'
  }

  private paintCanvas(): void {
    if (this.shadowRoot?.querySelector('canvas') === null) return
    const mode = this.resolvedMode()
    const isLight = this.isLightTheme()
    if (prefersReducedMotion()) {
      drawStaticCanvas(this.shadowRoot, mode, isLight)
      return
    }
    requestAnimationFrame(() => drawGoldenPathCanvas(this.shadowRoot, mode, isLight))
  }

  private resolvedMode(): GoldenPathMode {
    const score = Number.parseFloat(this.slots().scoreLabel)
    if (Number.isFinite(score) && score < 75) return 'degraded'
    return this.healthMode()
  }

  private isLightTheme(): boolean {
    if (this.theme === 'light') return true
    if (this.theme === 'dark') return false
    return document.documentElement.getAttribute('data-theme') === 'light'
  }
}

function legendList(legend: MetricSummarySlots['legend']) {
  if (legend.length === 0) return html``
  return html`
    <div class="gp-legend" aria-label=${`Legend: ${legend.map((item) => item.label).join(', ')}`}>
      ${legend.map(
        (item) => html`<span class="gp-leg-item"><span class="dot ${item.tone}"></span>${item.label}</span>`,
      )}
    </div>
  `
}

function kpiRow(kpis: MetricSummarySlots['kpis'], loading: boolean) {
  if (kpis.length === 0) return html``
  if (loading) {
    return html`
      <div class="kpi-row">
        ${kpis.map(
          (kpi) => html`<div class="kpi-item"><span class="kpi-num skel-copy" aria-hidden="true">${kpi.value}</span><span class="kpi-lbl skel-copy" aria-hidden="true">${kpi.label}</span></div>`,
        )}
      </div>
    `
  }
  return html`
    <div class="kpi-row" role="group" aria-label="Key metrics">
      ${kpis.map(
        (kpi) => html`
          <div class="kpi-item">
            <span class="kpi-num">${kpi.value}</span>
            <span class="kpi-lbl">${kpi.label}</span>
          </div>
        `,
      )}
    </div>
  `
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function drawStaticCanvas(root: ShadowRoot | null, mode: GoldenPathMode, isLight: boolean): void {
  const width = drawGoldenPathCanvas(root, mode, isLight)
  if (width > 0) return
  queueMicrotask(() => drawGoldenPathCanvas(root, mode, isLight))
}

export const conformanceCardTag = 'foggle-conformance-card'
