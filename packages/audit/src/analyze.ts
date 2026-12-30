import type { FoggleEventV2 } from '@foggle/core'
import { engagementLookup, reduceEventsToAggregates, withheldEngagementReason } from './engagementAggregates.js'
import type { AggregateAuditInput } from './engagementAggregates.js'
import { matchAny } from './match.js'
import type {
  AuditReport,
  EngagementPublication,
  EsbuildMetafile,
  Verdict,
  WidgetMapping,
  WidgetReport,
} from './types.js'

type FoggleEvent = FoggleEventV2

export const DEFAULT_INFRA = ['node_modules/', '*/node_modules/*']

export interface AnalyzeOptions {
  metafile: EsbuildMetafile
  widgets: WidgetMapping[]
  /** Modules excluded from widget allocation (framework, runtime). */
  infra?: string[]
  /** Below this allocated size a widget is "keep" regardless of engagement. */
  minBytes?: number
  /** Raw foggle events, used to join bytes to engagement. */
  events?: FoggleEvent[]
  /** When set, only events carrying this buildId are joined. */
  buildId?: string
  /** Effective (position-adjusted) impressions needed before judging usage. */
  minImpressions?: number
  /** Corrected CTR below which an observed widget is low-engagement. */
  minCtr?: number
  now?: number
}

interface WidgetAccumulator {
  ownBytes: number
  sharedBytes: number
  modules: string[]
  sharedModules: Array<{ module: string; bytes: number; widgets: string[] }>
  outputs: Set<string>
  /** Outputs containing modules owned only by this widget. */
  ownOutputs: Set<string>
}

function moduleBytes(metafile: EsbuildMetafile): Map<string, number> {
  const bytes = new Map<string, number>()
  for (const output of Object.values(metafile.outputs)) {
    for (const [path, info] of Object.entries(output.inputs)) {
      bytes.set(path, (bytes.get(path) ?? 0) + info.bytesInOutput)
    }
  }
  return bytes
}

function moduleOutputs(metafile: EsbuildMetafile): Map<string, Set<string>> {
  const outputs = new Map<string, Set<string>>()
  for (const [outputPath, output] of Object.entries(metafile.outputs)) {
    for (const path of Object.keys(output.inputs)) {
      const set = outputs.get(path) ?? new Set<string>()
      set.add(outputPath)
      outputs.set(path, set)
    }
  }
  return outputs
}

/** Transitive closure of a widget's seed modules over the import graph. */
function closure(metafile: EsbuildMetafile, seeds: string[]): Set<string> {
  const seen = new Set<string>()
  const queue = [...seeds]
  while (queue.length) {
    const path = queue.pop()!
    if (seen.has(path)) continue
    const input = metafile.inputs[path]
    if (!input) continue
    seen.add(path)
    for (const imported of input.imports) {
      if (!imported.external && metafile.inputs[imported.path]) queue.push(imported.path)
    }
  }
  return seen
}

function count(value: number): string {
  if (Math.abs(value - Math.round(value)) < 1e-9) return String(Math.round(value))
  return value.toFixed(1)
}

function evidence(impressions: number, effective: number): string {
  if (Math.abs(effective - impressions) < 0.05) {
    return `${count(impressions)} impressions`
  }
  return `${count(effective)} effective impressions (${count(impressions)} raw)`
}

function verdictFor(
  allocatedBytes: number,
  coBundledWith: string[],
  minBytes: number,
  engagement:
    | {
        impressions: number
        interactions: number
        correctedCtr: number
        effectiveImpressions: number
      }
    | undefined,
  minImpressions: number,
  minCtr: number,
  publication?: EngagementPublication,
): { verdict: Verdict; reasons: string[] } {
  const reasons: string[] = []
  if (allocatedBytes < minBytes) {
    reasons.push(`below-threshold: ${allocatedBytes} < ${minBytes} bytes`)
    return { verdict: 'keep', reasons }
  }
  if (coBundledWith.length > 0) {
    reasons.push(`not-code-split: bundled with ${coBundledWith.join(', ')}`)
    reasons.push(
      'split before deferring: lazily loading a chunk that still ships every sibling saves nothing',
    )
    return { verdict: 'split', reasons }
  }
  if (publication) {
    return { verdict: 'insufficient-data', reasons: [withheldEngagementReason(publication)] }
  }
  if (!engagement || engagement.impressions <= 0) {
    reasons.push(`insufficient-data: no impressions yet (${minImpressions} needed)`)
    return { verdict: 'insufficient-data', reasons }
  }
  if (engagement.effectiveImpressions < minImpressions - 1e-9) {
    reasons.push(
      `insufficient-data: ${count(engagement.effectiveImpressions)} effective impressions < ${minImpressions} (${count(engagement.impressions)} raw impressions)`,
    )
    return { verdict: 'insufficient-data', reasons }
  }
  const observed = evidence(engagement.impressions, engagement.effectiveImpressions)
  const threshold = `${(minCtr * 100).toFixed(2)}%`
  if (engagement.interactions === 0 || engagement.correctedCtr < minCtr) {
    reasons.push(
      engagement.interactions === 0
        ? `low-engagement: 0 interactions across ${observed}`
        : `low-engagement: corrected CTR ${(engagement.correctedCtr * 100).toFixed(2)}% < ${threshold} over ${observed}`,
    )
    reasons.push(
      `defer: ${allocatedBytes} bytes are loaded every session but rarely used; move it out of the initial path`,
    )
    return { verdict: 'defer', reasons }
  }
  reasons.push(
    `engaged: corrected CTR ${(engagement.correctedCtr * 100).toFixed(2)}% over ${observed}`,
  )
  return { verdict: 'keep', reasons }
}

export function analyze(options: AnalyzeOptions): AuditReport {
  const { events, ...auditOptions } = options
  return analyzeFromAggregates({ ...auditOptions, ...reduceEventsToAggregates(events ?? [], options.buildId) })
}

export function analyzeFromAggregates(input: AggregateAuditInput): AuditReport {
  const {
    metafile,
    widgets,
    infra = DEFAULT_INFRA,
    minBytes = 20_000,
    buildId,
    minImpressions = 100,
    minCtr = 0.02,
    now = Date.now(),
  } = input

  const bytesByModule = moduleBytes(metafile)
  const outputsByModule = moduleOutputs(metafile)
  const owners = new Map<string, Set<string>>()

  for (const widget of widgets) {
    const seeds = Object.keys(metafile.inputs).filter((path) =>
      matchAny(path, widget.patterns),
    )
    for (const path of closure(metafile, seeds)) {
      const set = owners.get(path) ?? new Set<string>()
      set.add(widget.id)
      owners.set(path, set)
    }
  }

  const accumulators = new Map<string, WidgetAccumulator>()
  for (const widget of widgets) {
    accumulators.set(widget.id, {
      ownBytes: 0,
      sharedBytes: 0,
      modules: [],
      sharedModules: [],
      outputs: new Set(),
      ownOutputs: new Set(),
    })
  }

  const shared: Array<{ module: string; bytes: number; widgets: string[] }> = []
  const infraModules: Array<{ module: string; bytes: number }> = []
  const unowned: Array<{ module: string; bytes: number }> = []

  for (const path of Object.keys(metafile.inputs)) {
    const bytes = bytesByModule.get(path) ?? 0
    if (matchAny(path, infra)) {
      infraModules.push({ module: path, bytes })
      continue
    }
    const moduleOwners = owners.get(path)
    if (!moduleOwners || moduleOwners.size === 0) {
      unowned.push({ module: path, bytes })
      continue
    }
    if (moduleOwners.size === 1) {
      const [owner] = [...moduleOwners]
      const acc = accumulators.get(owner)!
      acc.ownBytes += bytes
      acc.modules.push(path)
      for (const output of outputsByModule.get(path) ?? []) {
        acc.outputs.add(output)
        acc.ownOutputs.add(output)
      }
      continue
    }

    const list = [...moduleOwners].sort()
    shared.push({ module: path, bytes, widgets: list })
    const share = bytes / list.length
    for (const owner of list) {
      const acc = accumulators.get(owner)!
      acc.sharedBytes += share
      acc.sharedModules.push({ module: path, bytes: share, widgets: list })
      for (const output of outputsByModule.get(path) ?? []) acc.outputs.add(output)
    }
  }

  const engagementFor = engagementLookup(input)

  const widgetReports: WidgetReport[] = []
  for (const widget of widgets) {
    const acc = accumulators.get(widget.id)!
    const allocatedBytes = Math.round(acc.ownBytes + acc.sharedBytes)
    const coBundledWith = new Set<string>()
    for (const output of acc.ownOutputs) {
      for (const [otherId, other] of accumulators) {
        if (otherId !== widget.id && other.ownOutputs.has(output)) coBundledWith.add(otherId)
      }
    }
    const { rate, publication } = engagementFor(widget.id)
    const correctedRate = publication ? undefined : rate
    const effective = rate ? rate.impressions * rate.exposure : 0
    const engagement = rate
      ? {
          impressions: rate.impressions,
          interactions: rate.interactions,
          correctedCtr: rate.corrected,
          effectiveImpressions: effective,
        }
      : undefined
    const { verdict, reasons } = verdictFor(
      allocatedBytes,
      [...coBundledWith],
      minBytes,
      engagement,
      minImpressions,
      minCtr,
      publication,
    )
    const deadBytes =
      correctedRate && correctedRate.impressions > 0
        ? Math.round(allocatedBytes * Math.max(0, 1 - Math.min(1, correctedRate.corrected)))
        : undefined

    widgetReports.push({
      id: widget.id,
      ownBytes: Math.round(acc.ownBytes),
      sharedBytes: Math.round(acc.sharedBytes),
      allocatedBytes,
      shareOfBundle: 0,
      modules: acc.modules.sort(),
      sharedModules: acc.sharedModules,
      outputs: [...acc.outputs].sort(),
      coBundledWith: [...coBundledWith].sort(),
      split: coBundledWith.size === 0,
      impressions: rate?.impressions,
      effectiveImpressions: correctedRate ? effective : undefined,
      interactions: rate?.interactions,
      correctedCtr: correctedRate?.corrected,
      rawCtr: rate?.raw,
      exposure: correctedRate?.exposure,
      bytesPerInteraction:
        rate && rate.interactions > 0 ? Math.round(allocatedBytes / rate.interactions) : undefined,
      deadBytes,
      ...(publication ? { engagementPublication: publication } : {}),
      verdict,
      reasons,
    })
  }

  const outputBytes = Object.values(metafile.outputs).reduce((n, o) => n + o.bytes, 0)
  const widgetBytes = widgetReports.reduce((n, w) => n + w.allocatedBytes, 0)
  const sharedBytes = shared.reduce((n, m) => n + m.bytes, 0)
  const infraBytes = infraModules.reduce((n, m) => n + m.bytes, 0)
  const unownedBytes = unowned.reduce((n, m) => n + m.bytes, 0)

  for (const report of widgetReports) {
    report.shareOfBundle = outputBytes > 0 ? report.allocatedBytes / outputBytes : 0
  }

  const outputs = Object.entries(metafile.outputs).map(([path, output]) => {
    const ids = new Set<string>()
    for (const input of Object.keys(output.inputs)) {
      for (const owner of owners.get(input) ?? []) ids.add(owner)
    }
    return { path, bytes: output.bytes, widgets: [...ids].sort() }
  })

  widgetReports.sort((a, b) => b.allocatedBytes - a.allocatedBytes || a.id.localeCompare(b.id))
  shared.sort((a, b) => b.bytes - a.bytes)
  infraModules.sort((a, b) => b.bytes - a.bytes)
  unowned.sort((a, b) => b.bytes - a.bytes)
  outputs.sort((a, b) => b.bytes - a.bytes)

  return {
    v: 1,
    generatedAt: now,
    ...(buildId !== undefined ? { buildId } : {}),
    minBytes,
    minImpressions,
    minCtr,
    totals: { outputBytes, widgetBytes, sharedBytes, infraBytes, unownedBytes },
    widgets: widgetReports,
    shared,
    infra: infraModules,
    unowned,
    outputs,
  }
}
