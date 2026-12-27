import { quoteIdentifier } from '../security/promptGuard.js'
import { humanizePropertyKey, isSafePropertyKey, sanitizeDescription } from '../security/propertyGuard.js'
import { primitiveForQueryShape, surfaceIdForPrimitive, type QueryCardPrimitive } from './slotMapping.js'

export interface CatalogEventLabel {
  readonly name: string
  readonly description?: string
}

export interface CatalogPropertyLabel {
  readonly key: string
  readonly description?: string
}

export interface QueryCardRequest {
  readonly projectId?: string
  readonly template?: 'aggregate' | 'funnel' | 'sequence'
  readonly event?: string
  readonly events?: readonly string[]
  readonly groupBy?: readonly string[]
  readonly filters?: ReadonlyArray<{ readonly key: string; readonly operator: string; readonly value: unknown }>
  readonly measures?: ReadonlyArray<{ readonly function: string; readonly key?: string }>
  readonly steps?: readonly string[]
  readonly first?: string
  readonly then?: string
  readonly withinDays?: number
}

export interface QueryCardResponse {
  readonly template?: string
  readonly rows?: ReadonlyArray<Readonly<Record<string, unknown>>>
  readonly suppressedGroups?: number
  readonly actorKind?: string
}

export interface PendingPropertyInput {
  readonly key?: string
  readonly inferredType?: string
  readonly firstSeen?: string
  readonly seenCount?: number
  readonly suggestedDescription?: string
  readonly label?: string
}

export interface QueryCardInput {
  readonly source?: 'rollups' | 'query' | 'catalog' | 'pending'
  readonly projectConfig?: {
    readonly projectId?: string
    readonly actorKind?: string
    readonly propertyAllowlist?: readonly string[]
  }
  readonly request?: { readonly body?: QueryCardRequest } | QueryCardRequest
  readonly response?: { readonly body?: QueryCardResponse } | QueryCardResponse
  readonly pending?: {
    readonly pendingProperties?: readonly PendingPropertyInput[]
    readonly pendingTruncated?: boolean
  }
  readonly catalog?: {
    readonly events?: readonly CatalogEventLabel[]
    readonly properties?: readonly CatalogPropertyLabel[]
  }
  readonly card?: { readonly primitive?: string }
}

export interface QueryCardResult {
  readonly primitive: string
  readonly element: string
  readonly surfaceId?: string
  readonly preset?: 'product-web'
  readonly source?: string
  readonly model?: Readonly<Record<string, unknown>>
}

const ELEMENT_BY_PRIMITIVE: Readonly<Record<QueryCardPrimitive, string>> = {
  metric_summary: 'foggle-conformance-card',
  breakdown: 'foggle-highlights-card',
  funnel: 'foggle-path-card',
  property_approval: 'foggle-property-approval-card',
}

const COUNT_NOUN: Readonly<Record<string, string>> = {
  $widget: 'widgets',
  $route: 'routes',
  $metric: 'metrics',
  event: 'events',
  date: 'days',
}

function requestBody(request: NonNullable<QueryCardInput['request']>): QueryCardRequest | undefined {
  if (!Object.hasOwn(request, 'body')) return undefined
  const body = (request as { readonly body?: QueryCardRequest }).body
  if (body === undefined) return undefined
  return body
}

function asRequest(input: QueryCardInput): QueryCardRequest | undefined {
  const request = input.request
  if (request === undefined) return undefined
  return requestBody(request) ?? (request as QueryCardRequest)
}

function responseBody(response: NonNullable<QueryCardInput['response']>): QueryCardResponse | undefined {
  if (!Object.hasOwn(response, 'body')) return undefined
  const body = (response as { readonly body?: QueryCardResponse }).body
  if (body === undefined) return undefined
  return body
}

function asResponse(input: QueryCardInput): QueryCardResponse {
  const response = input.response
  if (response === undefined) return {}
  return responseBody(response) ?? (response as QueryCardResponse)
}

function projectIdOf(input: QueryCardInput, request: QueryCardRequest): string {
  return input.projectConfig?.projectId ?? request.projectId ?? ''
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US')
}

function firstMeasure(row: Readonly<Record<string, unknown>>): number {
  const measures = row.measures
  if (measures === null || typeof measures !== 'object' || Array.isArray(measures)) return 0
  const values = Object.values(measures as Record<string, unknown>)
  const first = values.find((value) => typeof value === 'number' && Number.isFinite(value))
  return typeof first === 'number' ? first : 0
}

function groupLabel(row: Readonly<Record<string, unknown>>): string {
  const group = row.group
  if (!Array.isArray(group)) return ''
  return group.map((entry) => String(entry)).join(' / ')
}

function catalogEventDescription(
  catalog: QueryCardInput['catalog'],
  name: string,
): string | undefined {
  return catalog?.events?.find((event) => event.name === name)?.description
}

function catalogPropertyDescription(
  catalog: QueryCardInput['catalog'],
  name: string,
): string | undefined {
  return catalog?.properties?.find((property) => property.key === name)?.description
}

function catalogDescription(catalog: QueryCardInput['catalog'], name: string): string | undefined {
  return catalogEventDescription(catalog, name) ?? catalogPropertyDescription(catalog, name)
}

function displayLabel(name: string, catalog: QueryCardInput['catalog']): string {
  return catalogDescription(catalog, name) ?? quoteIdentifier(name)
}

function metricName(request: QueryCardRequest): string {
  const filter = request.filters?.find((entry) => entry.key === '$metric' || entry.key === 'metric')
  return typeof filter?.value === 'string' ? filter.value : 'metric'
}

function metricKpis(
  measures: Readonly<Record<string, unknown>>,
  metric: string,
): ReadonlyArray<{ readonly value: string; readonly label: string }> {
  const p75 = measures.p75_value
  const count = measures.count
  const p75Kpi =
    typeof p75 === 'number'
      ? [{ value: `${formatCount(p75)} ms`, label: `${metric} p75` }]
      : []
  const countKpi =
    typeof count === 'number' ? [{ value: formatCount(count), label: `${metric} samples` }] : []
  return [...p75Kpi, ...countKpi]
}

function metricHeadline(request: QueryCardRequest, catalog: QueryCardInput['catalog']): string {
  if (request.event === undefined) return 'Metric summary'
  return displayLabel(request.event, catalog)
}

function metricModel(
  request: QueryCardRequest,
  response: QueryCardResponse,
  catalog: QueryCardInput['catalog'],
): Readonly<Record<string, unknown>> {
  const row = response.rows?.[0] ?? {}
  const measures =
    row.measures !== null && typeof row.measures === 'object' && !Array.isArray(row.measures)
      ? (row.measures as Record<string, unknown>)
      : {}
  return {
    statusTone: 'ok',
    windowLabel: 'Last 7 days',
    headline: metricHeadline(request, catalog),
    kpis: metricKpis(measures, metricName(request)),
  }
}

function sparklineItem(
  request: QueryCardRequest,
  rows: ReadonlyArray<Readonly<Record<string, unknown>>>,
  catalog: QueryCardInput['catalog'],
): Readonly<Record<string, unknown>> {
  const ordered = [...rows].sort((left, right) => groupLabel(left).localeCompare(groupLabel(right)))
  const points = ordered.map((row) => firstMeasure(row))
  const total = points.reduce((sum, value) => sum + value, 0)
  const raw = request.event ?? groupLabel(ordered[0] ?? {})
  return {
    label: raw.length === 0 ? quoteIdentifier('event') : displayLabel(raw, catalog),
    valueLabel: formatCount(total),
    sparkPoints: points,
  }
}

function barItems(
  rows: ReadonlyArray<Readonly<Record<string, unknown>>>,
  catalog: QueryCardInput['catalog'],
): ReadonlyArray<Readonly<Record<string, unknown>>> {
  const ranked = [...rows].sort((left, right) => firstMeasure(right) - firstMeasure(left))
  const max = firstMeasure(ranked[0] ?? {})
  return ranked.map((row) => {
    const raw = groupLabel(row)
    const value = firstMeasure(row)
    const barPct = max <= 0 ? 0 : Math.round((value / max) * 100)
    return { label: displayLabel(raw, catalog), valueLabel: formatCount(value), barPct }
  })
}

function countLabelFor(request: QueryCardRequest, itemCount: number, rowCount: number): string {
  const group = request.groupBy?.[0] ?? ''
  const noun = COUNT_NOUN[group] ?? 'groups'
  const count = group === 'date' ? rowCount : itemCount
  return `${count} ${noun}`
}

function suppressionFields(response: QueryCardResponse): Readonly<Record<string, unknown>> {
  const suppressedGroups = response.suppressedGroups ?? 0
  const actorKind = response.actorKind
  const footnote =
    actorKind === 'person' && suppressedGroups > 0 ? 'Groups under 5 excluded for privacy' : undefined
  return {
    suppressedGroups,
    actorKind,
    ...(footnote === undefined ? {} : { footnote }),
  }
}

function breakdownTitle(request: QueryCardRequest, catalog: QueryCardInput['catalog']): string {
  const eventLabel = request.event === undefined ? undefined : displayLabel(request.event, catalog)
  const group = request.groupBy?.[0]
  if (group === 'date' && eventLabel !== undefined) return eventLabel
  if (eventLabel !== undefined && group !== undefined) return `${eventLabel} by ${displayLabel(group, catalog)}`
  if (group !== undefined) return `${displayLabel(group, catalog)} breakdown`
  if (eventLabel !== undefined) return eventLabel
  return 'Breakdown'
}

function breakdownModel(
  request: QueryCardRequest,
  response: QueryCardResponse,
  catalog: QueryCardInput['catalog'],
): Readonly<Record<string, unknown>> {
  const rows = response.rows ?? []
  const spark = request.groupBy?.[0] === 'date'
  const items = spark ? [sparklineItem(request, rows, catalog)] : barItems(rows, catalog)
  return {
    title: breakdownTitle(request, catalog),
    countLabel: countLabelFor(request, items.length, rows.length),
    rowVisual: spark ? 'sparkline' : 'bar',
    items,
    ...suppressionFields(response),
  }
}

function sumSteps(rows: ReadonlyArray<Readonly<Record<string, unknown>>>): readonly number[] {
  return rows.reduce<readonly number[]>((acc, row) => {
    const steps = Array.isArray(row.steps) ? row.steps : []
    return steps.map((value, index) => (acc[index] ?? 0) + (typeof value === 'number' ? value : 0))
  }, [])
}

function funnelSteps(
  labels: readonly string[],
  counts: readonly number[],
): ReadonlyArray<Readonly<Record<string, unknown>>> {
  const start = counts[0] ?? 0
  const drops = counts.map((count, index) => {
    if (index === 0) return 0
    const prev = counts[index - 1] ?? 0
    const prevPct = start <= 0 ? 0 : Math.round((prev / start) * 100)
    const pct = start <= 0 ? 0 : Math.round((count / start) * 100)
    return prevPct - pct
  })
  const snagIndex = drops.reduce((best, drop, index) => (drop > (drops[best] ?? 0) ? index : best), 0)
  return labels.map((label, index) => {
    const count = counts[index] ?? 0
    const pct = start <= 0 ? 0 : Math.round((count / start) * 100)
    return {
      label,
      percent: pct,
      countLabel: formatCount(count),
      ...(index === snagIndex && index > 0 && (drops[snagIndex] ?? 0) >= 50 ? { snag: true } : {}),
    }
  })
}

function largestDropInsight(labels: readonly string[], counts: readonly number[]): string {
  const start = counts[0] ?? 0
  const drops = counts.slice(1).map((count, index) => {
    const prev = counts[index] ?? 0
    const prevPct = start <= 0 ? 0 : Math.round((prev / start) * 100)
    const pct = start <= 0 ? 0 : Math.round((count / start) * 100)
    return { after: labels[index] ?? '', points: prevPct - pct }
  })
  const worst = drops.reduce(
    (best, drop) => (drop.points > best.points ? drop : best),
    drops[0] ?? { after: '', points: 0 },
  )
  return `Largest drop after ${worst.after}, -${worst.points} points.`
}

function funnelTitle(request: QueryCardRequest, catalog: QueryCardInput['catalog']): string {
  const steps = request.steps ?? []
  if (steps.length === 0) return 'Step sequence'
  return steps.map((step) => displayLabel(step, catalog)).join(' to ')
}

function funnelInsight(
  labels: readonly string[],
  counts: readonly number[],
  actorKind: string | undefined,
): string {
  if (actorKind === 'device') return 'Device actors skip the person-group privacy floor.'
  return largestDropInsight(labels, counts)
}

function funnelModel(
  request: QueryCardRequest,
  response: QueryCardResponse,
  catalog: QueryCardInput['catalog'],
): Readonly<Record<string, unknown>> {
  const labels = (request.steps ?? []).map((step) => displayLabel(step, catalog))
  const counts = sumSteps(response.rows ?? [])
  return {
    title: funnelTitle(request, catalog),
    steps: funnelSteps(labels, counts),
    insight: funnelInsight(labels, counts, response.actorKind),
    suggestedPrompts: [],
    ...suppressionFields(response),
  }
}

function sequenceTitle(request: QueryCardRequest, catalog: QueryCardInput['catalog']): string {
  const first = request.first === undefined ? quoteIdentifier('first') : displayLabel(request.first, catalog)
  const then = request.then === undefined ? quoteIdentifier('then') : displayLabel(request.then, catalog)
  return `${first} then ${then}`
}

function sequenceModel(
  request: QueryCardRequest,
  response: QueryCardResponse,
  catalog: QueryCardInput['catalog'],
): Readonly<Record<string, unknown>> {
  const row = response.rows?.[0] ?? {}
  const share = typeof row.share === 'number' ? row.share : 0
  const pct = Math.round(share * 100)
  const group = Array.isArray(row.group) ? String(row.group[0] ?? '') : ''
  const within = request.withinDays ?? 1
  const first = request.first === undefined ? quoteIdentifier('first') : displayLabel(request.first, catalog)
  const then = request.then === undefined ? quoteIdentifier('then') : displayLabel(request.then, catalog)
  const groupLabelText = group.length === 0 ? quoteIdentifier('group') : quoteIdentifier(group)
  return {
    title: sequenceTitle(request, catalog),
    steps: [
      { label: first, percent: 100 },
      { label: then, percent: pct },
    ],
    insight: `${pct}% of ${groupLabelText} completed ${then} within ${within} day after ${first}.`,
    suggestedPrompts: [],
    ...suppressionFields(response),
  }
}

function usesWebBuiltins(request: QueryCardRequest): boolean {
  if (request.event?.startsWith('$') === true) return true
  if (request.events?.some((event) => event.startsWith('$')) === true) return true
  if (request.groupBy?.some((key) => key.startsWith('$')) === true) return true
  return request.filters?.some((filter) => filter.key.startsWith('$')) === true
}

function presetFor(request: QueryCardRequest): 'product-web' | undefined {
  if (usesWebBuiltins(request)) return 'product-web'
  return undefined
}

function entitlementResult(): QueryCardResult {
  return {
    primitive: 'entitlement',
    element: 'foggle-entitlement-card',
    source: 'project entitlement, not query',
  }
}

function pendingRow(
  entry: PendingPropertyInput,
  catalog: QueryCardInput['catalog'],
): Readonly<Record<string, unknown>> | undefined {
  if (!isSafePropertyKey(entry.key)) return undefined
  const description = sanitizeDescription(catalogPropertyDescription(catalog, entry.key) ?? entry.label ?? '')
  const suggested = sanitizeDescription(entry.suggestedDescription ?? '') ?? ''
  return {
    key: entry.key,
    label: description !== undefined && description.length > 0 ? description : humanizePropertyKey(entry.key),
    inferredType: entry.inferredType === 'number' || entry.inferredType === 'boolean' ? entry.inferredType : 'string',
    seenCount: typeof entry.seenCount === 'number' && Number.isFinite(entry.seenCount) ? entry.seenCount : 0,
    ...(suggested.length === 0 ? {} : { suggestedDescription: suggested }),
  }
}

function pendingResult(input: QueryCardInput): QueryCardResult {
  const projectId = input.projectConfig?.projectId ?? ''
  const rows = (input.pending?.pendingProperties ?? []).flatMap((entry) => {
    const row = pendingRow(entry, input.catalog)
    return row === undefined ? [] : [row]
  })
  return {
    primitive: 'property_approval',
    element: ELEMENT_BY_PRIMITIVE.property_approval,
    surfaceId: surfaceIdForPrimitive('property_approval', projectId),
    model: {
      pending: rows,
      pendingTruncated: input.pending?.pendingTruncated === true,
      appliesFromNote: 'Approved fields apply to events received after approval.',
    },
  }
}

function isPendingInput(input: QueryCardInput): boolean {
  if (input.source === 'pending') return true
  if (input.card?.primitive === 'property_approval') return true
  return input.pending !== undefined
}

export function queryToCardSlots(input: QueryCardInput): QueryCardResult {
  if (isPendingInput(input)) return pendingResult(input)
  const request = asRequest(input)
  if (request === undefined) return entitlementResult()
  const response = asResponse(input)
  const projectId = projectIdOf(input, request)
  const primitive = primitiveForQueryShape({
    template: request.template,
    groupBy: request.groupBy,
    source: 'query',
  })
  const resolved = primitive ?? 'metric_summary'
  const model =
    resolved === 'metric_summary'
      ? metricModel(request, response, input.catalog)
      : resolved === 'funnel' && request.template === 'sequence'
        ? sequenceModel(request, response, input.catalog)
        : resolved === 'funnel'
          ? funnelModel(request, response, input.catalog)
          : breakdownModel(request, response, input.catalog)
  const preset = presetFor(request)
  return {
    primitive: resolved,
    element: ELEMENT_BY_PRIMITIVE[resolved],
    surfaceId: surfaceIdForPrimitive(resolved, projectId),
    ...(preset === undefined ? {} : { preset }),
    model,
  }
}
