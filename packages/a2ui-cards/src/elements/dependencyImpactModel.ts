import { MAX_AI_PROMPT_BYTES, sanitizePrompt } from '../security/promptGuard.js'
import { readOwn } from '../security/prototype.js'
import { clampFinite } from './svgGeometry.js'

export type DependencySeverityLevel = 'critical' | 'high' | 'elevated'
export type DependencyChangeMetricKind = 'completion' | 'conversion'

export interface DependencyUpstreamCause {
  readonly dependencyServiceName: string
  readonly dependencyMarkIdentifier?: string
  readonly httpStatusCodes: readonly number[]
  readonly httpStatusLabel?: string
  readonly outageStartedMinutesAgo?: number
  readonly isOutageOngoing: boolean
  readonly errorRatePercent: number
  readonly failedCallCount: number
  readonly p95LatencySeconds?: number
  readonly p95LatencyBaselineMultiplier?: number
}

export interface DependencyUserFlowImpact {
  readonly userFlowName: string
  readonly severityLevel: DependencySeverityLevel
  readonly changePercent: number
  readonly changeMetricKind: DependencyChangeMetricKind
  readonly affectedActorCount: number
  readonly affectedActorCountLabel: string
}

export interface DependencyImpactCardModel {
  readonly cardType: 'dependency_impact'
  readonly upstreamCause: DependencyUpstreamCause
  readonly downstreamUserFlowImpacts: readonly DependencyUserFlowImpact[]
  readonly fixPromptForYourAi?: string
}

export const MAXIMUM_DEPENDENCY_LABEL_LENGTH = 64
export const MAXIMUM_STATUS_CODES = 2
export const MAXIMUM_USER_FLOW_IMPACTS = 3
export const MAXIMUM_COUNT = 1_000_000_000
export const MAXIMUM_OUTAGE_MINUTES = 129_600
export const MAXIMUM_LATENCY_SECONDS = 600
export const MAXIMUM_BASELINE_MULTIPLIER = 1_000
export const MAXIMUM_CHANGE_PERCENT = 1_000
export const DEPENDENCY_LABEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._/:&()-]{0,63}$/

const FULL_BAR_CHANGE_PERCENT = 50
const SEVERITY_LEVELS: ReadonlySet<unknown> = new Set(['critical', 'high', 'elevated'])
const DEFAULT_COUNT_LABELS: ReadonlyMap<unknown, string> = new Map([
  ['completion', 'users blocked'],
  ['conversion', 'drop-offs'],
])
const DISPLAY_TEXT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ._/&,'()-]{0,63}$/

export function impactBarPercent(changePercent: number): number {
  return Math.round(clampFinite((Math.abs(changePercent) / FULL_BAR_CHANGE_PERCENT) * 100, 0, 100, 0) * 10) / 10
}

function asRecord(value: unknown): object | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value
}

function readText(record: object, key: string, pattern: RegExp): string | undefined {
  const value = readOwn(record, key)
  if (typeof value !== 'string' || value.length > MAXIMUM_DEPENDENCY_LABEL_LENGTH) return undefined
  const trimmed = value.trim()
  return pattern.test(trimmed) ? trimmed : undefined
}

function readNumber(record: object, key: string, minimum: number, maximum: number): number | undefined {
  const value = readOwn(record, key)
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined
  return clampFinite(value, minimum, maximum, minimum)
}

function readCount(record: object, key: string, maximum = MAXIMUM_COUNT): number | undefined {
  const value = readNumber(record, key, 0, maximum)
  return value === undefined ? undefined : Math.round(value)
}

function readBoundedList(record: object, key: string, maximum: number): readonly unknown[] {
  const value = readOwn(record, key)
  return Array.isArray(value) ? value.slice(0, maximum) : []
}

function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>)
}

function isFailingStatusCode(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 400 && value <= 599
}

function readMarkIdentifier(record: object): string | undefined {
  if (!Object.hasOwn(record, 'dependencyMarkIdentifier')) return undefined
  const value = readOwn(record, 'dependencyMarkIdentifier')
  return typeof value === 'string' && value.length <= MAXIMUM_DEPENDENCY_LABEL_LENGTH ? value : ''
}

function parseUpstreamCause(raw: unknown): DependencyUpstreamCause | undefined {
  const record = asRecord(raw)
  if (record === undefined) return undefined
  const dependencyServiceName = readText(record, 'dependencyServiceName', DEPENDENCY_LABEL_PATTERN)
  const errorRatePercent = readNumber(record, 'errorRatePercent', 0, 100)
  const failedCallCount = readCount(record, 'failedCallCount')
  if (dependencyServiceName === undefined || errorRatePercent === undefined || failedCallCount === undefined) return undefined
  return {
    dependencyServiceName,
    ...optional('dependencyMarkIdentifier', readMarkIdentifier(record)),
    httpStatusCodes: readBoundedList(record, 'httpStatusCodes', MAXIMUM_STATUS_CODES).filter(isFailingStatusCode),
    ...optional('httpStatusLabel', readText(record, 'httpStatusLabel', DISPLAY_TEXT_PATTERN)),
    ...optional('outageStartedMinutesAgo', readCount(record, 'outageStartedMinutesAgo', MAXIMUM_OUTAGE_MINUTES)),
    isOutageOngoing: readOwn(record, 'isOutageOngoing') === true,
    errorRatePercent,
    failedCallCount,
    ...optional('p95LatencySeconds', readNumber(record, 'p95LatencySeconds', 0, MAXIMUM_LATENCY_SECONDS)),
    ...optional('p95LatencyBaselineMultiplier', readNumber(record, 'p95LatencyBaselineMultiplier', 0, MAXIMUM_BASELINE_MULTIPLIER)),
  }
}

function parseUserFlowImpact(raw: unknown): readonly DependencyUserFlowImpact[] {
  const record = asRecord(raw)
  if (record === undefined) return []
  const userFlowName = readText(record, 'userFlowName', DEPENDENCY_LABEL_PATTERN)
  const severityLevel = readOwn(record, 'severityLevel')
  const changePercent = readNumber(record, 'changePercent', -100, MAXIMUM_CHANGE_PERCENT)
  const changeMetricKind = readOwn(record, 'changeMetricKind')
  const affectedActorCount = readCount(record, 'affectedActorCount')
  const defaultCountLabel = DEFAULT_COUNT_LABELS.get(changeMetricKind)
  if (!SEVERITY_LEVELS.has(severityLevel) || defaultCountLabel === undefined) return []
  if (userFlowName === undefined || changePercent === undefined || affectedActorCount === undefined) return []
  return [{
    userFlowName,
    severityLevel: severityLevel as DependencySeverityLevel,
    changePercent,
    changeMetricKind: changeMetricKind as DependencyChangeMetricKind,
    affectedActorCount,
    affectedActorCountLabel: readText(record, 'affectedActorCountLabel', DISPLAY_TEXT_PATTERN) ?? defaultCountLabel,
  }]
}

export function parseDependencyImpactModel(model: object): DependencyImpactCardModel | undefined {
  if (readOwn(model, 'cardType') !== 'dependency_impact') return undefined
  const upstreamCause = parseUpstreamCause(readOwn(model, 'upstreamCause'))
  if (upstreamCause === undefined) return undefined
  return {
    cardType: 'dependency_impact',
    upstreamCause,
    downstreamUserFlowImpacts: readBoundedList(model, 'downstreamUserFlowImpacts', MAXIMUM_USER_FLOW_IMPACTS).flatMap(parseUserFlowImpact),
    ...optional('fixPromptForYourAi', sanitizePrompt(readOwn(model, 'fixPromptForYourAi'), MAX_AI_PROMPT_BYTES)),
  }
}
