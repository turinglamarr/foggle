import type { EsbuildMetafile, SuggestionOptions, WidgetMapping } from '@foggle/audit'

// Thresholds tuned against the real widget metafile (see the build output):
// help.link (~694 B) stays under MIN_BYTES while the smallest real widget
// (tip.survey, ~769 B) sits above it. LAZY_BYTES / INTENT_BYTES are set against
// the actual allocated bytes so both "visible" and "intent" load modes appear.
export const MIN_IMPRESSIONS = 3
export const MIN_BYTES = 750
export const MIN_CTR = 0.02
export const LAZY_BYTES = 1_800
export const INTENT_BYTES = 2_100

export interface StudioAuditSettings {
  readonly metafile: EsbuildMetafile
  readonly widgets: WidgetMapping[]
  readonly minBytes: number
  readonly minImpressions: number
  readonly minCtr: number
  readonly suggestionOptions: SuggestionOptions
}

export function studioAuditSettings(metafile: EsbuildMetafile, widgets: WidgetMapping[]): StudioAuditSettings {
  return {
    metafile,
    widgets,
    minBytes: MIN_BYTES,
    minImpressions: MIN_IMPRESSIONS,
    minCtr: MIN_CTR,
    suggestionOptions: { lazyBytes: LAZY_BYTES, intentBytes: INTENT_BYTES },
  }
}
