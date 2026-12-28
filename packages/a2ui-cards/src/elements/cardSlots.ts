import { html } from 'lit'
import { readOwn } from '../security/prototype.js'
import { sanitizePromptList } from '../security/promptGuard.js'
import { humanizePropertyKey, isSafePropertyKey, plainTypeLabel, sanitizeDescription } from '../security/propertyGuard.js'
import { readModelNumber, readModelString } from './cardModel.js'
import { readSparkPoints } from './svgGeometry.js'

export type CardTone = 'ok' | 'warn' | 'err' | 'neutral'
export type CardPreset = 'product-web' | 'neutral'
export type HeroKind = 'constellation' | 'score_ring' | 'none'

export interface MetricKpi {
  readonly value: string
  readonly label: string
  readonly delta?: string
  readonly deltaTone?: CardTone
}

export interface MetricSummarySlots {
  readonly statusTone: CardTone
  readonly windowLabel: string
  readonly headline: string
  readonly kpis: readonly MetricKpi[]
  readonly heroKind: HeroKind
  readonly heroTitle: string
  readonly scoreLabel: string
  readonly subtitle: string
  readonly legend: readonly { readonly tone: string; readonly label: string }[]
  readonly ariaLabel: string
  readonly emptyEyebrow: string
  readonly emptyTitle: string
  readonly emptyCopy: string
  readonly errorEyebrow: string
  readonly errorTitle: string
  readonly errorCopy: string
  readonly loadingAria: string
}

export interface BreakdownItem {
  readonly eyebrow?: string
  readonly label: string
  readonly detail?: string
  readonly valueLabel: string
  readonly barPct?: number
  readonly sparkPoints?: readonly number[]
  readonly tone?: CardTone
  readonly statusLabel?: string
}

export interface BreakdownSlots {
  readonly title: string
  readonly countLabel: string
  readonly rowVisual: 'bar' | 'sparkline' | 'none'
  readonly items: readonly BreakdownItem[]
  readonly suppressedGroups: number
  readonly actorKind: 'person' | 'device'
  readonly footnote?: string
  readonly suggestedPrompts: readonly string[]
  readonly emptyTitle: string
  readonly emptyCopy: string
  readonly errorTitle: string
  readonly errorCopy: string
}

export interface FunnelStep {
  readonly label: string
  readonly percent: number
  readonly countLabel?: string
  readonly snag?: boolean
}

export interface FunnelSlots {
  readonly title: string
  readonly steps: readonly FunnelStep[]
  readonly insight: string
  readonly suggestedPrompts: readonly string[]
  readonly suppressedGroups: number
  readonly actorKind: 'person' | 'device'
  readonly emptyTitle: string
  readonly emptyCopy: string
  readonly errorTitle: string
  readonly errorCopy: string
}

const PRODUCT_WEB_HIGHLIGHTS: readonly BreakdownItem[] = [
  {
    eyebrow: 'Core flow',
    label: 'Main path stays steady',
    detail: 'Most returning visitors complete their main task without detouring.',
    valueLabel: 'Healthy',
    sparkPoints: [26, 22, 19, 14, 10, 6],
    tone: 'ok',
    statusLabel: 'Healthy',
  },
  {
    eyebrow: 'Needs a look',
    label: 'Checkout slows on Safari',
    detail: 'Mobile Safari visitors pause longer than Chrome visitors before finishing.',
    valueLabel: 'Needs a fix',
    sparkPoints: [8, 10, 14, 19, 23, 26],
    tone: 'err',
    statusLabel: 'Needs a fix',
  },
  {
    eyebrow: 'Quiet corners',
    label: 'Some secondary tools sit idle',
    detail: 'A small ring of older options had almost no clicks this week.',
    valueLabel: 'Low traffic',
    sparkPoints: [18, 20, 18, 21, 20, 21],
    tone: 'warn',
    statusLabel: 'Low traffic',
  },
]

const PRODUCT_WEB_STEPS: readonly FunnelStep[] = [
  { label: 'Landing', percent: 100 },
  { label: 'Pricing', percent: 48 },
  { label: 'Checkout', percent: 19, snag: true },
  { label: 'Completed', percent: 11 },
]

const PRODUCT_WEB_PROMPTS = [
  'Show where people drop off',
  'Who visits most often?',
  'Make my homepage faster',
  'Write a fix for checkout',
] as const

export function readPreset(model: Readonly<Record<string, unknown>>): CardPreset {
  const preset = readOwn(model, 'preset')
  if (preset === 'product-web') return 'product-web'
  if (preset === 'neutral') return 'neutral'
  if (hasDomainSlots(model)) return 'neutral'
  return 'product-web'
}

function hasDomainSlots(model: Readonly<Record<string, unknown>>): boolean {
  if (readOwn(model, 'kpis') !== undefined) return true
  if (readOwn(model, 'items') !== undefined) return true
  if (readOwn(model, 'steps') !== undefined) return true
  if (readOwn(model, 'heroVisual') !== undefined) return true
  if (readOwn(model, 'pending') !== undefined) return true
  return false
}

function readTone(value: unknown, fallback: CardTone): CardTone {
  if (value === 'ok' || value === 'warn' || value === 'err' || value === 'neutral') return value
  return fallback
}

function readActorKind(model: Readonly<Record<string, unknown>>): 'person' | 'device' {
  if (readOwn(model, 'actorKind') === 'device') return 'device'
  return 'person'
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Readonly<Record<string, unknown>>
}

function readHeroKind(model: Readonly<Record<string, unknown>>, preset: CardPreset): HeroKind {
  const hero = asRecord(readOwn(model, 'heroVisual'))
  const kind = hero === undefined ? undefined : readOwn(hero, 'kind')
  if (kind === 'constellation' || kind === 'score_ring' || kind === 'none') return kind
  if (preset === 'product-web') return 'constellation'
  return 'none'
}

function kpiFromUnknown(entry: unknown): readonly MetricKpi[] {
  const record = asRecord(entry)
  if (record === undefined) return []
  const value = readOwn(record, 'value')
  const label = readOwn(record, 'label')
  if (typeof label !== 'string' || label.length === 0) return []
  if (typeof value !== 'string' && typeof value !== 'number') return []
  return [{ value: String(value), label }]
}

function productWebKpis(model: Readonly<Record<string, unknown>>): readonly MetricKpi[] {
  return [
    {
      value: readModelString(model, 'activeToday', '412'),
      label: readModelString(model, 'activeTodayLabel', 'active today'),
    },
    {
      value: readModelString(model, 'smoothVisits', '99%'),
      label: readModelString(model, 'smoothVisitsLabel', 'smooth visits'),
    },
    {
      value: readModelString(model, 'loadTime', '~1 sec'),
      label: readModelString(model, 'loadTimeLabel', 'to load'),
    },
  ]
}

function presentArray(model: Readonly<Record<string, unknown>>, key: string): readonly unknown[] | undefined {
  const raw = readOwn(model, key)
  if (!Array.isArray(raw)) return undefined
  return raw
}

function readKpis(model: Readonly<Record<string, unknown>>, preset: CardPreset): readonly MetricKpi[] {
  const raw = presentArray(model, 'kpis')
  if (raw !== undefined) return raw.slice(0, 3).flatMap(kpiFromUnknown)
  if (preset === 'product-web') return productWebKpis(model)
  return [{ value: '0', label: 'events' }]
}

export function readMetricSummarySlots(
  model: Readonly<Record<string, unknown>>,
  health: 'healthy' | 'degraded',
): MetricSummarySlots {
  const preset = readPreset(model)
  const score = readModelNumber(model, 'scorePercent', health === 'degraded' ? 62 : 88)
  const productHeadline = health === 'degraded' ? 'Your product has a few snags today' : 'Your product is fast and healthy'
  const hero = asRecord(readOwn(model, 'heroVisual'))
  return {
    statusTone: readTone(readOwn(model, 'statusTone'), health === 'degraded' ? 'warn' : 'ok'),
    windowLabel: readModelString(model, 'windowLabel', preset === 'product-web' ? 'Live · Last 24 hours' : 'Last 7 days'),
    headline: readModelString(model, 'headline', preset === 'product-web' ? productHeadline : 'Activity summary'),
    kpis: readKpis(model, preset),
    heroKind: readHeroKind(model, preset),
    heroTitle: readModelString(
      model,
      'heroTitle',
      heroString(hero, 'title', preset === 'product-web' ? 'Golden Path Conformance' : 'Summary score'),
    ),
    scoreLabel: readModelString(model, 'scoreLabel', heroString(hero, 'scoreLabel', `${score}%`)),
    subtitle: readModelString(
      model,
      'subtitle',
      heroString(
        hero,
        'subtitle',
        preset === 'product-web' ? 'Core flows are healthy, with 1 snag to fix.' : 'Latest aggregate for this window.',
      ),
    ),
    legend: readLegend(model, preset),
    ariaLabel: readModelString(model, 'ariaLabel', preset === 'product-web' ? 'Golden Path Conformance overview' : 'Metric summary'),
    emptyEyebrow: preset === 'product-web' ? 'Waiting for first visits' : 'Waiting for first events',
    emptyTitle: preset === 'product-web' ? 'No visitor paths recorded yet' : 'No activity recorded yet',
    emptyCopy:
      preset === 'product-web'
        ? 'Open your app in a browser so Foggle can record its first 3 sessions and map your Golden Path Conformance.'
        : 'Send your first events to see a summary here.',
    errorEyebrow: 'Sync paused',
    errorTitle: preset === 'product-web' ? "Could not load today's conformance pulse" : 'Could not load summary',
    errorCopy:
      preset === 'product-web'
        ? "Your visitor data is safe. Retry the connector query to refresh Golden Path Conformance."
        : 'Retry the query to refresh this summary.',
    loadingAria: preset === 'product-web' ? 'Loading Golden Path Conformance' : 'Loading summary',
  }
}

function heroString(hero: Readonly<Record<string, unknown>> | undefined, key: string, fallback: string): string {
  if (hero === undefined) return fallback
  const value = readOwn(hero, key)
  if (typeof value === 'string' && value.length > 0) return value
  return fallback
}

const LEGEND_TONES = new Set(['ok', 'warn', 'err', 'neutral', 'unused'])

function legendFromUnknown(entry: unknown): readonly { readonly tone: string; readonly label: string }[] {
  const record = asRecord(entry)
  if (record === undefined) return []
  const tone = readOwn(record, 'tone')
  const label = readOwn(record, 'label')
  if (typeof tone !== 'string' || typeof label !== 'string') return []
  if (!LEGEND_TONES.has(tone)) return []
  return [{ tone, label }]
}

function readLegend(
  model: Readonly<Record<string, unknown>>,
  preset: CardPreset,
): readonly { readonly tone: string; readonly label: string }[] {
  const hero = asRecord(readOwn(model, 'heroVisual'))
  const raw = hero === undefined ? undefined : readOwn(hero, 'legend')
  if (Array.isArray(raw)) return raw.slice(0, 3).flatMap(legendFromUnknown)
  if (preset === 'product-web') {
    return [
      { tone: 'ok', label: 'Core flows' },
      { tone: 'unused', label: 'Unused' },
      { tone: 'err', label: 'Needs a fix' },
    ]
  }
  return [
    { tone: 'ok', label: 'Healthy' },
    { tone: 'unused', label: 'Idle' },
    { tone: 'err', label: 'Needs a look' },
  ]
}

function breakdownFromUnknown(entry: unknown): readonly BreakdownItem[] {
  const record = asRecord(entry)
  if (record === undefined) return []
  const label = firstString(record, ['label', 'title'])
  if (label === undefined) return []
  return [
    {
      eyebrow: optionalString(record, 'eyebrow'),
      label,
      detail: firstString(record, ['detail', 'desc']),
      valueLabel: firstString(record, ['valueLabel', 'status']) ?? '',
      barPct: optionalNumber(record, 'barPct'),
      sparkPoints: readSparkPoints(readOwn(record, 'sparkPoints')),
      tone: readTone(readOwn(record, 'tone'), 'neutral'),
      statusLabel: firstString(record, ['statusLabel', 'status']),
    },
  ]
}

function firstString(record: Readonly<Record<string, unknown>>, keys: readonly string[]): string | undefined {
  return keys.map((key) => optionalString(record, key)).find((value) => value !== undefined)
}

function optionalString(record: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const value = readOwn(record, key)
  if (typeof value === 'string' && value.length > 0) return value
  return undefined
}

function optionalNumber(record: Readonly<Record<string, unknown>>, key: string): number | undefined {
  const value = readOwn(record, key)
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return undefined
}

function readBreakdownItems(model: Readonly<Record<string, unknown>>, preset: CardPreset): readonly BreakdownItem[] {
  const raw = presentArray(model, 'items')
  if (raw !== undefined) return raw.slice(0, 5).flatMap(breakdownFromUnknown)
  if (preset === 'product-web') return PRODUCT_WEB_HIGHLIGHTS
  return []
}

function readRowVisual(model: Readonly<Record<string, unknown>>): 'bar' | 'sparkline' | 'none' {
  const visual = readOwn(model, 'rowVisual')
  if (visual === 'bar' || visual === 'sparkline' || visual === 'none') return visual
  return 'sparkline'
}

export function readBreakdownSlots(model: Readonly<Record<string, unknown>>): BreakdownSlots {
  const preset = readPreset(model)
  const items = readBreakdownItems(model, preset)
  return {
    title: readModelString(model, 'title', preset === 'product-web' ? 'What stood out today' : 'Breakdown'),
    countLabel: readModelString(model, 'countLabel', `${items.length} ${items.length === 1 ? 'item' : 'items'}`),
    rowVisual: readRowVisual(model),
    items,
    suppressedGroups: Math.max(0, Math.floor(readModelNumber(model, 'suppressedGroups', 0))),
    actorKind: readActorKind(model),
    footnote: optionalString(model, 'footnote'),
    suggestedPrompts: sanitizePromptList(readOwn(model, 'suggestedPrompts'), 2),
    emptyTitle: preset === 'product-web' ? 'Nothing unusual stood out today' : 'No matching groups found',
    emptyCopy:
      preset === 'product-web'
        ? 'Once Foggle sees enough traffic across your flows, notable wins and slowdowns appear here.'
        : 'Broaden the date range or send more events to fill this breakdown.',
    errorTitle: preset === 'product-web' ? "Could not load today's highlights" : 'Could not load breakdown',
    errorCopy:
      preset === 'product-web'
        ? 'Retry to pull the latest trend sparklines for your core flows.'
        : 'Retry to refresh this breakdown.',
  }
}

function funnelFromUnknown(entry: unknown): readonly FunnelStep[] {
  const record = asRecord(entry)
  if (record === undefined) return []
  const label = firstString(record, ['label', 'name'])
  const percent = optionalNumber(record, 'percent')
  if (label === undefined || percent === undefined) return []
  return [
    {
      label,
      percent,
      countLabel: optionalString(record, 'countLabel'),
      snag: readOwn(record, 'snag') === true,
    },
  ]
}

function readFunnelSteps(model: Readonly<Record<string, unknown>>, preset: CardPreset): readonly FunnelStep[] {
  const raw = presentArray(model, 'steps')
  if (raw !== undefined) return raw.slice(0, 5).flatMap(funnelFromUnknown)
  if (preset === 'product-web') return PRODUCT_WEB_STEPS
  return []
}

function readFunnelPromptSource(model: Readonly<Record<string, unknown>>): unknown {
  const suggested = readOwn(model, 'suggestedPrompts')
  if (suggested !== undefined) return suggested
  return readOwn(model, 'prompts')
}

function readFunnelPrompts(model: Readonly<Record<string, unknown>>, preset: CardPreset): readonly string[] {
  const raw = readFunnelPromptSource(model)
  if (raw === undefined) return productWebPrompts(preset)
  return sanitizePromptList(raw, 4)
}

export function readFunnelSlots(model: Readonly<Record<string, unknown>>): FunnelSlots {
  const preset = readPreset(model)
  return {
    title: readModelString(model, 'title', preset === 'product-web' ? 'Most common path' : 'Step sequence'),
    steps: readFunnelSteps(model, preset),
    insight: readFunnelInsight(model, preset),
    suggestedPrompts: readFunnelPrompts(model, preset),
    suppressedGroups: Math.max(0, Math.floor(readModelNumber(model, 'suppressedGroups', 0))),
    actorKind: readActorKind(model),
    emptyTitle: preset === 'product-web' ? 'No visitor path yet' : 'No step sequence recorded yet',
    emptyCopy:
      preset === 'product-web'
        ? 'Collect a few visitor sessions first so this card can show where people drop off.'
        : 'Send a short sequence of events so this card can show drop-off.',
    errorTitle: preset === 'product-web' ? 'Could not load the most common path' : 'Could not load step sequence',
    errorCopy: 'Retry to refresh the drop-off steps for this chat.',
  }
}

function explicitEmptyArray(model: Readonly<Record<string, unknown>>, key: string): boolean {
  const raw = presentArray(model, key)
  if (raw === undefined) return false
  return raw.length === 0
}

function defaultFunnelInsight(model: Readonly<Record<string, unknown>>, preset: CardPreset): string {
  if (explicitEmptyArray(model, 'steps')) return ''
  if (preset === 'product-web') {
    return 'Most people drop off between Pricing and Checkout. Fixing the Safari snag should help right away.'
  }
  return 'The largest drop-off is marked on the step list.'
}

function readFunnelInsight(model: Readonly<Record<string, unknown>>, preset: CardPreset): string {
  return readModelString(model, 'insight', readModelString(model, 'pathNote', defaultFunnelInsight(model, preset)))
}

function productWebPrompts(preset: CardPreset): readonly string[] {
  if (preset === 'product-web') return [...PRODUCT_WEB_PROMPTS]
  return []
}

export function cardNote(text: string | undefined, loading = false) {
  if (text === undefined) return html``
  if (loading) return html`<p class="path-note skel-copy" aria-hidden="true">${text}</p>`
  return html`<p class="path-note">${text}</p>`
}

export function suppressionNote(actorKind: 'person' | 'device', suppressedGroups: number): string | undefined {
  if (actorKind !== 'person') return undefined
  if (suppressedGroups <= 0) return undefined
  return 'Groups under 5 excluded for privacy'
}

export type PendingInferredType = 'string' | 'number' | 'boolean'

export interface PendingPropertyRow {
  readonly key: string
  readonly label: string
  readonly typeLabel: string
  readonly seenCount: number
  readonly suggestedDescription: string
}

export interface PropertyApprovalSlots {
  readonly pending: readonly PendingPropertyRow[]
  readonly pendingTruncated: boolean
  readonly appliesFromNote: string
  readonly eyebrow: string
  readonly headline: string
  readonly copy: string
}

export const APPROVAL_PAGE_SIZE = 3

function pendingEyebrow(remaining: number): string {
  if (remaining === 0) return 'All caught up'
  if (remaining === 1) return '1 new field to review'
  return `${remaining} new fields to review`
}

function pendingLabel(raw: string | undefined, key: string): string {
  const cleaned = sanitizeDescription(raw ?? '')
  if (cleaned !== undefined && cleaned.length > 0) return cleaned
  return humanizePropertyKey(key)
}

function inferredTypeOf(value: unknown): PendingInferredType {
  if (value === 'number' || value === 'boolean' || value === 'string') return value
  return 'string'
}

function pendingFromUnknown(entry: unknown): readonly PendingPropertyRow[] {
  const record = asRecord(entry)
  if (record === undefined) return []
  const key = readOwn(record, 'key')
  if (!isSafePropertyKey(key)) return []
  const inferredType = inferredTypeOf(readOwn(record, 'inferredType'))
  const seen = optionalNumber(record, 'seenCount') ?? 0
  return [
    {
      key,
      label: pendingLabel(firstString(record, ['label']), key),
      typeLabel: plainTypeLabel(inferredType),
      seenCount: Math.max(0, Math.floor(seen)),
      suggestedDescription: sanitizeDescription(readOwn(record, 'suggestedDescription') ?? '') ?? '',
    },
  ]
}

export function readPropertyApprovalSlots(model: Readonly<Record<string, unknown>>): PropertyApprovalSlots {
  const raw = readOwn(model, 'pending')
  const pending = Array.isArray(raw) ? raw.flatMap(pendingFromUnknown) : []
  const remaining = pending.length
  return {
    pending,
    pendingTruncated: readOwn(model, 'pendingTruncated') === true,
    appliesFromNote: readModelString(model, 'appliesFromNote', 'Approved fields apply to events received after approval.'),
    eyebrow: readModelString(model, 'eyebrow', pendingEyebrow(remaining)),
    headline: readModelString(model, 'headline', 'New details waiting for review'),
    copy: readModelString(model, 'copy', 'Approve fields you want to slice and ask questions about.'),
  }
}
