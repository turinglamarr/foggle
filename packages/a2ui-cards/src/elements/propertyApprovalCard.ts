import { html } from 'lit'
import { FoggleCardBase } from './cardBase.js'
import {
  APPROVAL_PAGE_SIZE,
  readPropertyApprovalSlots,
  type PendingPropertyRow,
  type PropertyApprovalSlots,
} from './cardSlots.js'
import { sanitizeDescription } from '../security/propertyGuard.js'

type Decision = 'approved' | 'ignored'

interface DecisionRecord {
  readonly key: string
  readonly decision: Decision
  readonly label: string
}

interface ApprovalItem {
  readonly key: string
  readonly description?: string
}

export class FogglePropertyApprovalCard extends FoggleCardBase {
  static override properties = {
    ...FoggleCardBase.properties,
    batchOffset: { state: true },
    decisions: { state: true },
    drafts: { state: true },
    liveMessage: { state: true },
    undoKeys: { state: true },
  }

  declare batchOffset: number
  declare decisions: readonly DecisionRecord[]
  declare drafts: Readonly<Record<string, string>>
  declare liveMessage: string
  declare undoKeys: readonly string[]
  private undoTimer: number | undefined

  constructor() {
    super()
    this.batchOffset = 0
    this.decisions = []
    this.drafts = {}
    this.liveMessage = ''
    this.undoKeys = []
  }

  override disconnectedCallback(): void {
    this.clearUndoTimer()
    super.disconnectedCallback()
  }

  override render() {
    const state = this.cardState()
    if (state === 'loading') return this.renderLoading()
    if (state === 'empty') return this.renderEmpty()
    if (state === 'error' || state === 'entitlement-limited') return this.renderError()
    return this.renderPopulated()
  }

  private slots(): PropertyApprovalSlots {
    return readPropertyApprovalSlots(this.model())
  }

  private visibleRows(slots: PropertyApprovalSlots): readonly PendingPropertyRow[] {
    return slots.pending.slice(this.batchOffset, this.batchOffset + APPROVAL_PAGE_SIZE)
  }

  private decisionFor(key: string): Decision | undefined {
    return this.decisions.find((entry) => entry.key === key)?.decision
  }

  private draftFor(row: PendingPropertyRow): string {
    if (Object.hasOwn(this.drafts, row.key)) return this.drafts[row.key] ?? ''
    return row.suggestedDescription
  }

  private renderLoading() {
    const slots = this.slots()
    const rows = this.visibleRows(slots)
    const skeletonRows = rows.length > 0 ? rows : LOADING_ROWS
    const remaining = Math.max(0, slots.pending.length - this.batchOffset - rows.length)
    const showMore = remaining > 0 || slots.pendingTruncated
    const showApproveAll = skeletonRows.length >= 2
    return html`
      <section class="card-editorial tight" aria-busy="true" aria-label="Loading pending fields">
        <span class="live-line skel-copy" aria-hidden="true">${slots.eyebrow}</span>
        <h2 class="state-title skel-copy" aria-hidden="true">${slots.headline}</h2>
        <p class="state-copy skel-copy" aria-hidden="true">${slots.copy}</p>
        ${approvalList(skeletonRows, (row) => this.renderLoadingRow(row))}
        ${showMore
          ? html`
              <p class="path-note skel-copy" aria-hidden="true">${moreWaitingCopy(remaining, slots.pendingTruncated)}</p>
              <span class="skel skel-h-44 skel-w-full" aria-hidden="true"></span>
            `
          : html``}
        ${showApproveAll ? html`<span class="skel skel-h-48 skel-w-full" aria-hidden="true"></span>` : html``}
        <p class="cta-caption skel-copy" aria-hidden="true">${slots.appliesFromNote}</p>
      </section>
    `
  }

  private renderLoadingRow(row: PendingPropertyRow) {
    return html`
      <li class="approval-row">
        <div class="hl-copy">
          <span class="hl-title skel-copy" aria-hidden="true">${row.label}</span>
          <p class="hl-desc skel-copy" aria-hidden="true"><span class="approval-key">${row.key}</span> · ${row.typeLabel} · seen ${row.seenCount} times</p>
          <span class="skel skel-h-44 skel-w-full" aria-hidden="true"></span>
        </div>
        <span class="skel skel-h-44 skel-w-150" aria-hidden="true"></span>
      </li>
    `
  }

  private renderEmpty() {
    return html`
      <section class="card-surface" aria-label="Pending fields empty state">
        <span class="live-line"><span class="dot ok"></span>All caught up</span>
        <h2 class="state-title">No new fields waiting</h2>
        <p class="state-copy">A card appears here whenever new details arrive.</p>
        <button type="button" class="pill-btn" aria-label="View approved fields" @click=${() => this.emitAction('send_prompt', { prompt: 'List approved fields' })}>View approved fields</button>
      </section>
    `
  }

  private renderError() {
    return html`
      <section class="card-surface" role="alert" aria-label="Pending fields error">
        <span class="live-line"><span class="dot err"></span>Could not save approval</span>
        <h2 class="state-title">That field was not updated</h2>
        <p class="state-copy">Nothing was lost. Retry to save your choice.</p>
        <button type="button" class="btn-primary" data-primary-cta="true" aria-label="Retry pending fields" @click=${() => this.emitAction('retry_pending_properties', { card: 'property_approval' })}>Retry</button>
      </section>
    `
  }

  private renderPopulated() {
    const slots = this.slots()
    if (slots.pending.length === 0) return this.renderEmpty()
    const rows = this.visibleRows(slots)
    const undecided = rows.filter((row) => this.decisionFor(row.key) === undefined)
    const remaining = Math.max(0, slots.pending.length - this.batchOffset - rows.length)
    return html`
      <section class="card-editorial tight" aria-label=${slots.headline}>
        <span class="live-line"><span class="dot gold"></span>${this.progressEyebrow(slots)}</span>
        <h2 class="state-title">${slots.headline}</h2>
        <p class="state-copy">${slots.copy}</p>
        ${approvalList(rows, (row) => this.renderRow(row, undecided.length === 1))}
        ${remaining === 0 && slots.pendingTruncated === false
          ? html``
          : html`
              <p class="path-note">${moreWaitingCopy(remaining, slots.pendingTruncated)}</p>
              <button type="button" class="pill-btn" aria-label="Show next batch" @click=${() => this.showNextBatch(slots)}>Show next batch</button>
            `}
        ${undecided.length >= 2
          ? html`<button type="button" class="btn-primary" data-primary-cta="true" aria-label=${`Approve all ${undecided.length} fields`} @click=${() => this.approveAll(undecided)}>Approve all (${undecided.length})</button>`
          : html``}
        <p class="cta-caption">${slots.appliesFromNote}</p>
        <div class="approval-live" aria-live="polite">${this.liveMessage}</div>
      </section>
    `
  }

  private progressEyebrow(slots: PropertyApprovalSlots): string {
    const left = Math.max(0, slots.pending.length - this.decisions.length)
    if (left === 0) return 'All caught up'
    if (this.decisions.length === 0) return slots.eyebrow
    return `${left} left to review`
  }

  private renderRow(row: PendingPropertyRow, singlePrimary: boolean) {
    const decision = this.decisionFor(row.key)
    if (decision !== undefined) return this.renderDecidedRow(row, decision)
    return html`
      <li class="approval-row">
        <div class="hl-copy">
          <span class="hl-title">${row.label}</span>
          <p class="hl-desc"><span class="approval-key">${row.key}</span> · ${row.typeLabel} · seen ${row.seenCount} times</p>
          <input class="approval-note" type="text" maxlength="160" .value=${this.draftFor(row)} placeholder="Add a short note (optional)" aria-label=${`Optional note for ${row.label}`} @input=${(event: Event) => this.onDraft(row.key, event)} />
        </div>
        <div class="actions-row">
          <button type="button" class=${singlePrimary ? 'btn-primary' : 'btn-secondary btn-approve'} data-primary-cta=${singlePrimary ? 'true' : 'false'} aria-label=${`Approve ${row.label}`} @click=${() => this.decide(row, 'approved')}>Approve</button>
          <button type="button" class="btn-secondary" aria-label=${`Ignore ${row.label}`} @click=${() => this.decide(row, 'ignored')}>Ignore</button>
        </div>
      </li>
    `
  }

  private renderDecidedRow(row: PendingPropertyRow, decision: Decision) {
    return html`
      <li class="approval-decided">
        <span class="live-line"><span class="dot ${decision === 'approved' ? 'ok' : 'neutral'}"></span>${decision === 'approved' ? 'Approved' : 'Ignored'} · ${row.label}</span>
        ${this.undoKeys.includes(row.key)
          ? html`<button type="button" class="btn-secondary" aria-label=${`Undo ${row.label}`} @click=${() => this.undo()}>Undo</button>`
          : html``}
      </li>
    `
  }

  private onDraft(key: string, event: Event): void {
    const target = event.target
    if (!(target instanceof HTMLInputElement)) return
    this.drafts = { ...this.drafts, [key]: target.value }
  }

  private decide(row: PendingPropertyRow, decision: Decision): void {
    if (decision === 'ignored') {
      this.recordDecisions([{ key: row.key, decision, label: row.label }])
      this.emitAction('ignore_property', { key: row.key })
      return
    }
    const item = this.approvalItem(row)
    if (item === undefined) {
      this.liveMessage = `That note for ${row.label} is not allowed.`
      return
    }
    this.recordDecisions([{ key: row.key, decision, label: row.label }])
    this.emitAction('approve_property', approvalPayload(item))
  }

  private approveAll(rows: readonly PendingPropertyRow[]): void {
    const items = rows.map((row) => this.approvalItem(row))
    if (items.some((item) => item === undefined)) {
      this.liveMessage = 'One or more notes are not allowed.'
      return
    }
    const approved = items.filter((item): item is ApprovalItem => item !== undefined)
    this.recordDecisions(rows.map((row) => ({ key: row.key, decision: 'approved' as const, label: row.label })))
    this.emitAction('approve_all_properties', { items: approved.map(approvalPayload) })
  }

  private approvalItem(row: PendingPropertyRow): ApprovalItem | undefined {
    const description = sanitizeDescription(this.draftFor(row))
    if (description === undefined) return undefined
    if (description.length === 0) return { key: row.key }
    return { key: row.key, description }
  }

  private recordDecisions(next: readonly DecisionRecord[]): void {
    const keys = next.map((entry) => entry.key)
    this.decisions = [...this.decisions.filter((entry) => !keys.includes(entry.key)), ...next]
    this.liveMessage = next.length === 1
      ? `${next[0]?.decision === 'approved' ? 'Approved' : 'Ignored'} ${next[0]?.label ?? 'field'}. Undo available.`
      : `Approved ${next.length} fields. Undo available.`
    this.armUndo(keys)
  }

  private undo(): void {
    const keys = this.undoKeys
    if (keys.length === 0) return
    const restored = this.decisions.filter((entry) => keys.includes(entry.key))
    this.decisions = this.decisions.filter((entry) => !keys.includes(entry.key))
    this.liveMessage = restored.length === 1 ? `Restored ${restored[0]?.label ?? 'field'}.` : `Restored ${restored.length} fields.`
    this.undoKeys = []
    this.clearUndoTimer()
    restored.forEach((entry) => this.emitAction('undo_property_decision', { key: entry.key, previousDecision: entry.decision }))
  }

  private showNextBatch(slots: PropertyApprovalSlots): void {
    const next = this.batchOffset + APPROVAL_PAGE_SIZE
    this.batchOffset = next >= slots.pending.length ? 0 : next
    this.emitAction('send_prompt', { prompt: 'Show next pending fields' })
  }

  private armUndo(keys: readonly string[]): void {
    this.clearUndoTimer()
    this.undoKeys = keys
    this.undoTimer = window.setTimeout(() => {
      this.undoKeys = []
      this.undoTimer = undefined
    }, 5000)
  }

  private clearUndoTimer(): void {
    if (this.undoTimer === undefined) return
    window.clearTimeout(this.undoTimer)
    this.undoTimer = undefined
  }
}

function approvalList(rows: readonly PendingPropertyRow[], row: (item: PendingPropertyRow) => unknown) {
  if (rows.length === 0) return html``
  return html`<ul class="hl-list">${rows.map((item) => row(item))}</ul>`
}

const LOADING_ROWS: readonly PendingPropertyRow[] = [
  { key: 'field_one', label: 'Field one', typeLabel: 'Text', seenCount: 1, suggestedDescription: '' },
  { key: 'field_two', label: 'Field two', typeLabel: 'Number', seenCount: 1, suggestedDescription: '' },
  { key: 'field_three', label: 'Field three', typeLabel: 'Yes/No', seenCount: 1, suggestedDescription: '' },
]

function approvalPayload(item: ApprovalItem): Readonly<Record<string, unknown>> {
  if (item.description === undefined) return { key: item.key }
  return { key: item.key, description: item.description }
}

function moreWaitingCopy(remaining: number, truncated: boolean): string {
  if (remaining > 0) return `+ ${remaining} more waiting`
  if (truncated) return 'More fields are waiting'
  return ''
}

export const propertyApprovalCardTag = 'foggle-property-approval-card'
