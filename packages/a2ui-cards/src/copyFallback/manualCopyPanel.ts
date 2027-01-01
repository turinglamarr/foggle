import { css, html, type TemplateResult } from 'lit'

export const COPY_CONFIRMATION_MILLISECONDS = 2000

export const MANUAL_COPY_BLOCKED_COPY = 'Copying was blocked. Select and copy this prompt.'

export const MANUAL_COPY_INSTRUCTION_COPY = 'Press Cmd+C or Ctrl+C, then paste into chat.'

export type CopyPanelStatus = 'ready' | 'prompt_copied' | 'manual_copy_shown'

export interface ManualCopyPanelOptions {
  readonly promptText: string
  readonly onRetryCopy: () => void
  readonly onClose: () => void
}

export const manualCopyPanelStyles = css`
.mc-panel{display:flex;flex-direction:column;gap:8px;margin-top:8px;padding:12px;border:1px solid var(--foggle-outline-variant);border-radius:10px;background:var(--foggle-surface-elevated)}
.mc-status{margin:0;font-size:12.5px;line-height:18px;color:var(--foggle-on-surface-variant);overflow-wrap:anywhere}
.mc-box{width:100%;min-height:88px;max-height:160px;overflow-y:auto;padding:10px 12px;border:1px solid var(--foggle-outline);border-radius:10px;background:var(--foggle-surface);color:var(--foggle-on-surface);font:400 13px/19px var(--foggle-font-sans,"Inter",sans-serif);overflow-wrap:anywhere;resize:vertical}
.mc-box:focus-visible{outline:2px solid var(--foggle-focus-ring);outline-offset:2px}
.mc-actions{display:flex;flex-wrap:wrap;gap:8px}
.mc-actions>.btn-primary{flex:1 1 160px;width:auto}
.mc-actions>.btn-secondary{min-width:88px;width:auto}
@container foggle-card (max-width:340px){.mc-actions{flex-direction:column}.mc-actions>button{width:100%;flex:none}}
@media (prefers-reduced-motion:reduce){.mc-panel,.mc-actions>button{transition:none}}
`

export async function tryWriteClipboardText(text: string): Promise<boolean> {
  try {
    if (typeof navigator.clipboard?.writeText !== 'function') return false
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function selectManualCopyTextarea(shadowRoot: ShadowRoot | null): void {
  shadowRoot?.querySelector<HTMLTextAreaElement>('textarea[data-manual-copy-box]')?.select()
}

export function restoreManualCopyTriggerFocus(shadowRoot: ShadowRoot | null, triggerSelector: string): void {
  shadowRoot?.querySelector<HTMLElement>(triggerSelector)?.focus()
}

function selectAllOnFocus(event: FocusEvent): void {
  if (event.currentTarget instanceof HTMLTextAreaElement) event.currentTarget.select()
}

export function renderManualCopyPanel(options: ManualCopyPanelOptions): TemplateResult {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    options.onClose()
  }
  return html`<div class="mc-panel" data-manual-copy-panel="true" @keydown=${onKeyDown}>
    <p class="mc-status" role="status" aria-live="polite">${MANUAL_COPY_BLOCKED_COPY} ${MANUAL_COPY_INSTRUCTION_COPY}</p>
    <textarea class="mc-box" data-manual-copy-box="true" readonly aria-label="Prompt for your AI" .value=${options.promptText} @focus=${selectAllOnFocus}></textarea>
    <div class="mc-actions">
      <button type="button" class="btn-primary" data-primary-cta="true" data-manual-copy-retry="true" @click=${options.onRetryCopy}>Copy prompt</button>
      <button type="button" class="btn-secondary" data-manual-copy-close="true" @click=${options.onClose}>Close</button>
    </div>
  </div>`
}
