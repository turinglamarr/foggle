export interface EsbuildImport {
  path: string
  kind: string
  external?: boolean
}

export interface EsbuildInput {
  bytes: number
  imports: EsbuildImport[]
}

export interface EsbuildOutput {
  bytes: number
  entryPoint?: string
  inputs: Record<string, { bytesInOutput: number }>
}

export interface EsbuildMetafile {
  inputs: Record<string, EsbuildInput>
  outputs: Record<string, EsbuildOutput>
}

export interface WidgetMapping {
  id: string
  /** Path patterns: exact, prefix ("src/widgets/a/"), or glob ("src/widgets/a/*"). */
  patterns: string[]
}

export type Verdict = 'defer' | 'split' | 'keep' | 'insufficient-data'

export type WithheldEngagement = 'impressions' | 'interactions' | 'impressions-and-interactions'

export type EngagementPublication =
  | { readonly status: 'not-published'; readonly missing: WithheldEngagement }
  | { readonly status: 'position-data-incomplete' }

export interface WidgetReport {
  id: string
  ownBytes: number
  sharedBytes: number
  allocatedBytes: number
  shareOfBundle: number
  modules: string[]
  sharedModules: Array<{ module: string; bytes: number; widgets: string[] }>
  outputs: string[]
  coBundledWith: string[]
  split: boolean
  impressions?: number
  /** Impressions weighted by examination probability: the evidence behind correctedCtr. */
  effectiveImpressions?: number
  interactions?: number
  correctedCtr?: number
  rawCtr?: number
  exposure?: number
  bytesPerInteraction?: number
  deadBytes?: number
  engagementPublication?: EngagementPublication
  verdict: Verdict
  reasons: string[]
}

export interface AuditReport {
  v: 1
  generatedAt: number
  buildId?: string
  minBytes: number
  minImpressions?: number
  minCtr?: number
  totals: {
    outputBytes: number
    widgetBytes: number
    sharedBytes: number
    infraBytes: number
    unownedBytes: number
  }
  widgets: WidgetReport[]
  shared: Array<{ module: string; bytes: number; widgets: string[] }>
  infra: Array<{ module: string; bytes: number }>
  unowned: Array<{ module: string; bytes: number }>
  outputs: Array<{ path: string; bytes: number; widgets: string[] }>
}
