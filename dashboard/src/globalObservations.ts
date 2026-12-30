import {
  MINIMUM_VISITORS_PER_ROW,
  formatShare,
  shareOf,
  type GlobalEventTotals,
  type GlobalOverallTotals,
  type GlobalPageSpeed,
  type GlobalWidgetTotals,
  type PageSpeedReading,
  type RankedEventTotal,
} from './globalOverallTotals.js'

export type ObservationTopic = 'widget-activity' | 'event-volume' | 'privacy-coverage' | 'page-speed'

export type ObservationSegment = string | { readonly identifier: string }

export interface GlobalObservation {
  readonly topic: ObservationTopic
  readonly label: string
  readonly title: readonly ObservationSegment[]
  readonly detail: readonly ObservationSegment[]
  readonly source: string
}

const RUNNER_UP_WIDGET_LIMIT = 3

export function countWithNoun(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`
}

export function observationText(segments: readonly ObservationSegment[]): string {
  return segments.map((segment) => (typeof segment === 'string' ? segment : segment.identifier)).join('')
}

function runnerUpSegments(runnerUps: readonly RankedEventTotal[]): readonly ObservationSegment[] {
  if (runnerUps.length === 0) return []
  const opening = runnerUps.length === 1 ? ' Next is ' : ' Next are '
  const listed = runnerUps.flatMap((widget, index): readonly ObservationSegment[] => [
    ...(index === 0 ? [] : [', ']),
    { identifier: widget.name },
    ` ${widget.eventCount}`,
  ])
  return [opening, ...listed, '.']
}

function widgetActivityObservation({ widgets, visibleEventCount }: GlobalWidgetTotals): readonly GlobalObservation[] {
  const leader = widgets[0]
  if (leader === undefined) return []
  return [
    {
      topic: 'widget-activity',
      label: 'Widget activity',
      title: [{ identifier: leader.name }, ' is the most active widget overall'],
      detail: [
        `${countWithNoun(leader.eventCount, 'event')}, ${formatShare(leader.shareOfTotal)} of the ${visibleEventCount} visible widget events.`,
        ...runnerUpSegments(widgets.slice(1, 1 + RUNNER_UP_WIDGET_LIMIT)),
      ],
      source: 'widget totals',
    },
  ]
}

function eventVolumeDetail(events: GlobalEventTotals): string {
  const leader = events.eventKinds[0]
  if (leader === undefined) return 'No event kind has enough visitors to show yet.'
  const mix = events.eventKinds.map((kind) => `${kind.name} ${kind.eventCount}`).join(', ')
  const basis = events.status === 'reconciled' ? 'route events' : 'visible events'
  return `Visible event kinds are ${mix}, which add up to ${events.visibleEventCount}. The largest kind is ${leader.name}, ${formatShare(leader.shareOfTotal)} of ${basis}.`
}

function eventVolumeObservation(events: GlobalEventTotals): readonly GlobalObservation[] {
  if (events.status !== 'reconciled' && events.eventKinds.length === 0) return []
  const title: readonly ObservationSegment[] =
    events.status === 'reconciled'
      ? [{ identifier: events.route }, ` recorded ${countWithNoun(events.routeEventCount, 'event')} in the window`]
      : [`${countWithNoun(events.visibleEventCount, 'visible event')} in the window`]
  return [
    {
      topic: 'event-volume',
      label: 'Event volume',
      title,
      detail: [eventVolumeDetail(events)],
      source: events.status === 'reconciled' ? 'route + kind totals' : 'kind totals',
    },
  ]
}

function privacyCoverageObservation(events: GlobalEventTotals): readonly GlobalObservation[] {
  if (events.status !== 'reconciled') return []
  const share = formatShare(shareOf(events.suppressedEventCount, events.routeEventCount))
  const detail =
    events.suppressedEventCount === 0
      ? 'Every event in the route total sits in a visible event-kind row. The Events tab shows the reconciliation.'
      : `They are counted in the route total but sit in event-kind rows held back under the ${MINIMUM_VISITORS_PER_ROW}-visitor threshold. The Events tab shows the reconciliation.`
  return [
    {
      topic: 'privacy-coverage',
      label: 'Privacy coverage',
      title: [`${events.suppressedEventCount} of ${countWithNoun(events.routeEventCount, 'event')} (${share}) are privacy-suppressed`],
      detail: [detail],
      source: 'route + kind totals',
    },
  ]
}

function formatPageSpeedReading({ metricName, seventyFifthPercentile }: PageSpeedReading): string {
  const unit = metricName === 'CLS' ? '' : ' ms'
  return `${metricName} ${seventyFifthPercentile}${unit}`
}

function otherDaysSentence(earlierPublishedDayCount: number): string {
  if (earlierPublishedDayCount === 0) return 'No other day in the window has published page speed readings.'
  return `${countWithNoun(earlierPublishedDayCount, 'earlier day')} also ${earlierPublishedDayCount === 1 ? 'has' : 'have'} readings, which are not averaged with these.`
}

function pageSpeedObservation(pageSpeed: GlobalPageSpeed | null): readonly GlobalObservation[] {
  if (pageSpeed === null) return []
  const readings = pageSpeed.readings.map(formatPageSpeedReading).join(', ')
  const title =
    pageSpeed.earlierPublishedDayCount === 0
      ? `Page speed readings are published for ${pageSpeed.latestDate}`
      : `Latest page speed readings are from ${pageSpeed.latestDate}`
  return [
    {
      topic: 'page-speed',
      label: 'Page speed',
      title: [title],
      detail: [`Approximate 75th percentile: ${readings}. ${otherDaysSentence(pageSpeed.earlierPublishedDayCount)}`],
      source: 'page speed readings',
    },
  ]
}

export function observationsFromOverallTotals(totals: GlobalOverallTotals): readonly GlobalObservation[] {
  return [
    ...widgetActivityObservation(totals.widgets),
    ...eventVolumeObservation(totals.events),
    ...privacyCoverageObservation(totals.events),
    ...pageSpeedObservation(totals.pageSpeed),
  ]
}
