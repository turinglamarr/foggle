import type { WidgetReport } from '@foggle/audit'
import { awaitsPublishedUsage, type GlobalAudit, type PartialWidgetCoverage } from './globalAudit.js'
import { countWithNoun, type ObservationSegment } from './globalObservations.js'
import { MINIMUM_VISITORS_PER_ROW } from './globalOverallTotals.js'

export type CollectedGlobalAudit = Extract<GlobalAudit, { readonly status: 'collected' }>
export type CopySegment = ObservationSegment

export interface CoverageNotice {
  readonly title: string
  readonly detail: readonly CopySegment[]
  readonly badge: string
}

export const NO_PUBLISHED_WIDGETS_TITLE = `No widget has reached ${MINIMUM_VISITORS_PER_ROW} visitors in this window yet`

const FLOOR = `${MINIMUM_VISITORS_PER_ROW}-visitor floor`

function listSeparator(index: number, length: number): readonly string[] {
  if (index === 0) return []
  return [index === length - 1 ? ' and ' : ', ']
}

function joinList(items: readonly string[]): string {
  return items.map((item, index) => `${listSeparator(index, items.length).join('')}${item}`).join('')
}

function identifierList(identifiers: readonly string[]): readonly CopySegment[] {
  return identifiers.flatMap((identifier, index): readonly CopySegment[] => [
    ...listSeparator(index, identifiers.length),
    { identifier },
  ])
}

function coverageKey({ publishedDates, heldBackDates }: PartialWidgetCoverage): string {
  return `${publishedDates.join(',')}|${heldBackDates.join(',')}`
}

function partialCoverageSentences(coverage: readonly PartialWidgetCoverage[]): readonly CopySegment[] {
  return [...new Set(coverage.map(coverageKey))].flatMap((key): readonly CopySegment[] => {
    const group = coverage.filter((entry) => coverageKey(entry) === key)
    const { publishedDates, heldBackDates } = group[0]
    const isSingle = group.length === 1
    return [
      ...identifierList(group.map((entry) => entry.widgetId)),
      ` ${isSingle ? 'was' : 'were'} published on ${joinList(publishedDates)} but held back on ${joinList(heldBackDates)} under the ${FLOOR}, so ${isSingle ? 'its' : 'their'} Global totals cover ${joinList(publishedDates)} only. `,
    ]
  })
}

function buildOnlySentence(withheldWidgets: readonly WidgetReport[]): readonly CopySegment[] {
  const judged = withheldWidgets.filter((widget) => !awaitsPublishedUsage(widget))
  if (judged.length === 0) return []
  return [...identifierList(judged.map((widget) => widget.id)), judged.length === 1 ? ' still gets a verdict from the build alone. ' : ' still get a verdict from the build alone. ']
}

function curveSentence(audit: CollectedGlobalAudit): readonly CopySegment[] {
  if (audit.positionCurveComplete) return []
  return ['Position data is incomplete, so widgets are not judged on corrected CTR. ']
}

function trimmed(segments: readonly CopySegment[]): readonly CopySegment[] {
  return segments.map((segment, index) =>
    index === segments.length - 1 && typeof segment === 'string' ? segment.trimEnd() : segment,
  )
}

function withheldBadge(count: number): string {
  return `${countWithNoun(count, 'widget')} fully withheld`
}

function withheldIds(audit: CollectedGlobalAudit): readonly CopySegment[] {
  return identifierList(audit.withheldWidgets.map((widget) => widget.id))
}

function suggestionsTitle(audit: CollectedGlobalAudit): string {
  if (audit.publishedWidgetCount === 0) return NO_PUBLISHED_WIDGETS_TITLE
  if (audit.withheldWidgets.length > 0) return `${countWithNoun(audit.withheldWidgets.length, 'widget')} below the privacy floor`
  if (audit.partialCoverage.length > 0) return 'Held back on some days, still in the plan'
  return 'Position data is incomplete'
}

function withheldSuggestionSentences(audit: CollectedGlobalAudit): readonly CopySegment[] {
  if (audit.withheldWidgets.length === 0) return []
  return [
    ...withheldIds(audit),
    ` ${audit.withheldWidgets.length === 1 ? 'has' : 'have'} no day with both impressions and interactions published under the ${FLOOR}. ${audit.withheldWidgets.length === 1 ? 'Its usage is withheld, not zero, so it gets' : 'Their usage is withheld, not zero, so they get'} no usage-based suggestions. `,
    ...buildOnlySentence(audit.withheldWidgets),
  ]
}

function hasCoverageGap(audit: CollectedGlobalAudit): boolean {
  return audit.withheldWidgets.length > 0 || audit.partialCoverage.length > 0 || !audit.positionCurveComplete
}

export function suggestionsCoverageNotice(audit: CollectedGlobalAudit): CoverageNotice | null {
  if (!hasCoverageGap(audit)) return null
  const noneWithheld =
    audit.withheldWidgets.length === 0
      ? ['A widget is left out of Global suggestions only when no day in the window has its usage published. None are in this window. ']
      : []
  return {
    title: suggestionsTitle(audit),
    detail: trimmed([
      ...withheldSuggestionSentences(audit),
      ...partialCoverageSentences(audit.partialCoverage),
      ...curveSentence(audit),
      ...noneWithheld,
    ]),
    badge: withheldBadge(audit.withheldWidgets.length),
  }
}

function withheldWidgetSentences(audit: CollectedGlobalAudit): readonly CopySegment[] {
  if (audit.withheldWidgets.length === 0) return []
  return [
    ...withheldIds(audit),
    ` ${audit.withheldWidgets.length === 1 ? 'is' : 'are'} shown with real bundle size. Engagement is withheld, not zero. `,
    ...buildOnlySentence(audit.withheldWidgets),
  ]
}

export function widgetsCoverageNotice(audit: GlobalAudit): CoverageNotice | null {
  const widgetCount = audit.auditReport.widgets.length
  const badge = `${widgetCount} of ${widgetCount} listed`
  if (audit.status === 'not-collected') {
    return {
      title: 'Per-widget usage is not published yet',
      detail: ['Bundle sizes are real. Impressions and interactions per widget appear here once Foggle Cloud publishes them.'],
      badge,
    }
  }
  if (!hasCoverageGap(audit)) return null
  const isPartialOnly = audit.withheldWidgets.length === 0 && audit.partialCoverage.length > 0
  return {
    title: isPartialOnly ? 'Partial coverage, not missing widgets' : suggestionsTitle(audit),
    detail: trimmed([
      ...withheldWidgetSentences(audit),
      ...partialCoverageSentences(audit.partialCoverage),
      ...curveSentence(audit),
      `All ${widgetCount} widgets are listed.`,
    ]),
    badge,
  }
}
