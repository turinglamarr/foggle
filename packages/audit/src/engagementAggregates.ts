import type { FoggleEventV2 } from '@foggle/core'
import { correctedRates, toWebEventView } from '@foggle/web'
import type { CorrectedRate, PositionSample, WebEventView } from '@foggle/web'
import type { EngagementPublication, EsbuildMetafile, WidgetMapping, WithheldEngagement } from './types.js'

export interface PositionKindCounts {
  readonly position: number
  readonly impressionCount: number
  readonly interactionCount: number
}

export type WidgetEngagementAggregate =
  | {
      readonly status: 'observed'
      readonly widgetId: string
      readonly positionCounts: readonly PositionKindCounts[]
    }
  | {
      readonly status: 'observed-interactions-only'
      readonly widgetId: string
      readonly positionCounts: readonly PositionKindCounts[]
    }
  | {
      readonly status: 'not-published'
      readonly widgetId: string
      readonly missing: WithheldEngagement
    }

export interface EngagementAggregates {
  readonly engagement: readonly WidgetEngagementAggregate[]
  /** False when any position bucket needed by the examination curve is withheld. */
  readonly positionCurveComplete: boolean
}

export interface AggregateAuditInput extends EngagementAggregates {
  readonly metafile: EsbuildMetafile
  readonly widgets: readonly WidgetMapping[]
  readonly infra?: readonly string[]
  readonly minBytes?: number
  readonly minImpressions?: number
  readonly minCtr?: number
  readonly buildId?: string
  readonly now?: number
}

export interface WidgetEngagement {
  readonly rate: CorrectedRate | undefined
  readonly publication: EngagementPublication | undefined
}

const DEFAULT_POSITION = 0

const WITHHELD_ENGAGEMENT_LABEL: Readonly<Record<WithheldEngagement, string>> = {
  impressions: 'impressions',
  interactions: 'interactions',
  'impressions-and-interactions': 'impressions and interactions',
}

function sampleWeight(sampleRate: number | undefined): number {
  return typeof sampleRate === 'number' && sampleRate < 1 ? 1 / sampleRate : 1
}

function isCountedEvent(event: WebEventView, buildId: string | undefined): boolean {
  if (buildId !== undefined && event.buildId !== buildId) return false
  return !(typeof event.sampleRate === 'number' && event.sampleRate <= 0)
}

function sampleFromEvent(raw: FoggleEventV2, buildId: string | undefined): readonly PositionSample[] {
  const event = toWebEventView(raw)
  if (!event.widget || !isCountedEvent(event, buildId)) return []
  const weight = sampleWeight(event.sampleRate)
  const position = event.position ?? DEFAULT_POSITION
  if (event.kind === 'impression') return [{ widget: event.widget, position, impressions: weight, interactions: 0 }]
  if (event.kind === 'interaction') return [{ widget: event.widget, position, impressions: 0, interactions: weight }]
  return []
}

function groupSamples<Key>(samples: readonly PositionSample[], keyOf: (sample: PositionSample) => Key) {
  const keys = [...new Set(samples.map(keyOf))]
  return keys.map((key) => ({ key, samples: samples.filter((sample) => keyOf(sample) === key) }))
}

function countsAtPosition(position: number, samples: readonly PositionSample[]): PositionKindCounts {
  return {
    position,
    impressionCount: samples.reduce((total, sample) => total + sample.impressions, 0),
    interactionCount: samples.reduce((total, sample) => total + sample.interactions, 0),
  }
}

function aggregateForWidget(widgetId: string, samples: readonly PositionSample[]): WidgetEngagementAggregate {
  const positionCounts = groupSamples(samples, (sample) => sample.position).map((group) =>
    countsAtPosition(group.key, group.samples),
  )
  const hasImpressions = positionCounts.some((counts) => counts.impressionCount > 0)
  return { status: hasImpressions ? 'observed' : 'observed-interactions-only', widgetId, positionCounts }
}

export function reduceEventsToAggregates(events: readonly FoggleEventV2[], buildId?: string): EngagementAggregates {
  const samples = events.flatMap((event) => sampleFromEvent(event, buildId))
  return {
    engagement: groupSamples(samples, (sample) => sample.widget).map((group) => aggregateForWidget(group.key, group.samples)),
    positionCurveComplete: true,
  }
}

function insertByPosition(ordered: readonly PositionKindCounts[], counts: PositionKindCounts): readonly PositionKindCounts[] {
  return [
    ...ordered.filter((existing) => existing.position <= counts.position),
    counts,
    ...ordered.filter((existing) => existing.position > counts.position),
  ]
}

function samplesFromAggregate(aggregate: WidgetEngagementAggregate): readonly PositionSample[] {
  if (aggregate.status === 'not-published') return []
  return aggregate.positionCounts.reduce(insertByPosition, []).map((counts) => ({
    widget: aggregate.widgetId,
    position: counts.position,
    impressions: counts.impressionCount,
    interactions: counts.interactionCount,
  }))
}

function publicationFor(
  aggregate: WidgetEngagementAggregate,
  positionCurveComplete: boolean,
): EngagementPublication | undefined {
  if (aggregate.status === 'not-published') return { status: 'not-published', missing: aggregate.missing }
  return positionCurveComplete ? undefined : { status: 'position-data-incomplete' }
}

export function engagementLookup({ engagement, positionCurveComplete }: EngagementAggregates) {
  const rates = correctedRates(engagement.flatMap(samplesFromAggregate))
  const publications = new Map(
    engagement.map((aggregate) => [aggregate.widgetId, publicationFor(aggregate, positionCurveComplete)] as const),
  )
  return (widgetId: string): WidgetEngagement => {
    const publication = publications.get(widgetId)
    return { rate: publication?.status === 'not-published' ? undefined : rates[widgetId], publication }
  }
}

export function withheldEngagementReason(publication: EngagementPublication): string {
  if (publication.status === 'position-data-incomplete') {
    return 'position-data-incomplete: position data incomplete, so there is no position-corrected verdict'
  }
  return `not-published: ${WITHHELD_ENGAGEMENT_LABEL[publication.missing]} withheld, fewer than 5 visitors or no events`
}
