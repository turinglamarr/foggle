import type { ReactNode } from 'react'
import { WIDGET_LABELS } from '../../demo/src/config'
import type { StudioTab } from './studioDataset.js'
import { formatShare } from './globalOverallTotals.js'
import type { ChartTone, DonutSegment } from './studioHighFidelityData.js'

export function widgetDisplayName(widgetId: string): string {
  return Object.hasOwn(WIDGET_LABELS, widgetId) ? (WIDGET_LABELS[widgetId] as string) : widgetId
}


const DONUT_RADIUS = 52
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS
const DONUT_GAP = 2

interface DonutArc extends DonutSegment {
  readonly dashLength: number
  readonly dashOffset: number
}

function donutArcs(segments: readonly DonutSegment[]): readonly DonutArc[] {
  const visibleSegments = segments.filter((segment) => segment.share > 0)
  const gap = visibleSegments.length > 1 ? DONUT_GAP : 0
  return visibleSegments.reduce<readonly DonutArc[]>((arcs, segment) => {
    const startShare = arcs.reduce((sum, arc) => sum + arc.share, 0)
    const dashLength = Math.max(0.5, segment.share * DONUT_CIRCUMFERENCE - gap)
    return [...arcs, { ...segment, dashLength, dashOffset: -startShare * DONUT_CIRCUMFERENCE }]
  }, [])
}

export function Donut({
  segments,
  centerValue,
  centerLabel,
  patternId,
  label,
}: {
  readonly segments: readonly DonutSegment[]
  readonly centerValue: string
  readonly centerLabel: string
  readonly patternId: string
  readonly label: string
}) {
  return (
    <div className="studio-hifi-donut">
      <svg viewBox="0 0 138 138" width="138" height="138" role="img" aria-label={label}>
        <defs>
          <pattern id={patternId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect className="studio-hifi-hatch-ground" width="6" height="6" />
            <rect className="studio-hifi-hatch-line" width="2.5" height="6" />
          </pattern>
        </defs>
        <circle className="studio-hifi-donut-track" cx="69" cy="69" r={DONUT_RADIUS} />
        <g transform="rotate(-90 69 69)">
          {donutArcs(segments).map((arc) => (
            <circle
              key={arc.key}
              className={'studio-hifi-donut-arc studio-hifi-tone-' + arc.tone}
              cx="69"
              cy="69"
              r={DONUT_RADIUS}
              strokeDasharray={arc.dashLength.toFixed(2) + ' ' + (DONUT_CIRCUMFERENCE - arc.dashLength).toFixed(2)}
              strokeDashoffset={arc.dashOffset.toFixed(2)}
              stroke={arc.isSuppressed ? 'url(#' + patternId + ')' : undefined}
            />
          ))}
        </g>
      </svg>
      <div className="studio-hifi-donut-center" aria-hidden="true">
        <strong>{centerValue}</strong>
        <span>{centerLabel}</span>
      </div>
    </div>
  )
}

export function Swatch({ tone, hatched = false }: { readonly tone: ChartTone; readonly hatched?: boolean }) {
  return <span className={'studio-hifi-swatch studio-hifi-fill-' + tone + (hatched ? ' studio-hifi-hatched' : '')} aria-hidden="true" />
}

export function LegendList({ segments }: { readonly segments: readonly DonutSegment[] }) {
  return (
    <ul className="studio-hifi-legend">
      {segments.map((segment) => (
        <li key={segment.key} className={segment.isSuppressed ? 'studio-hifi-legend-muted' : undefined}>
          <Swatch tone={segment.tone} hatched={segment.isSuppressed} />
          <span className="studio-hifi-legend-name">{segment.label}</span>
          <strong className="studio-hifi-number">{segment.eventCount}</strong>
          <span className="studio-hifi-number studio-hifi-share">{formatShare(segment.share)}</span>
        </li>
      ))}
    </ul>
  )
}

export function percentWidth(share: number): string {
  return (Math.max(0, Math.min(1, share)) * 100).toFixed(1) + '%'
}

export function Track({ share, tone, label }: { readonly share: number; readonly tone: ChartTone; readonly label?: string }) {
  return (
    <svg
      className="studio-hifi-track"
      width="100%"
      height="8"
      aria-hidden={label === undefined}
      role={label === undefined ? undefined : 'img'}
      aria-label={label}
      focusable="false"
    >
      <rect className="studio-hifi-track-ground" width="100%" height="8" rx="4" />
      <rect className={'studio-hifi-fill-' + tone} width={percentWidth(share)} height="8" rx="4" />
    </svg>
  )
}

interface StackSegment {
  readonly key: string
  readonly share: number
  readonly tone: ChartTone
  readonly hatched: boolean
}

export function StackedBar({ segments, label, tall = false }: { readonly segments: readonly StackSegment[]; readonly label: string; readonly tall?: boolean }) {
  const placed = segments.reduce<readonly (StackSegment & { readonly start: number })[]>((all, segment) => {
    const start = all.reduce((sum, previous) => sum + previous.share, 0)
    return [...all, { ...segment, start }]
  }, [])
  const height = tall ? 14 : 10
  return (
    <svg className={tall ? 'studio-hifi-stack studio-hifi-stack-tall' : 'studio-hifi-stack'} width="100%" height={height} role="img" aria-label={label}>
      <defs>
        <pattern id="studio-hifi-stack-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect className="studio-hifi-hatch-ground" width="6" height="6" />
          <rect className="studio-hifi-hatch-line" width="2.5" height="6" />
        </pattern>
      </defs>
      <rect className="studio-hifi-track-ground" width="100%" height={height} rx="5" />
      {placed.map((segment) => (
        <rect
          key={segment.key}
          className={'studio-hifi-fill-' + segment.tone}
          x={(segment.start * 100).toFixed(2) + '%'}
          width={(segment.share * 100).toFixed(2) + '%'}
          height={height}
          fill={segment.hatched ? 'url(#studio-hifi-stack-hatch)' : undefined}
        />
      ))}
    </svg>
  )
}

export function CardHead({ eyebrow, title, aside }: { readonly eyebrow: ReactNode; readonly title: ReactNode; readonly aside?: ReactNode }) {
  return (
    <header className="studio-hifi-card-head">
      <div>
        <span className="studio-hifi-eyebrow">{eyebrow}</span>
        <h2 className="studio-hifi-card-title">{title}</h2>
      </div>
      {aside}
    </header>
  )
}

export function Pill({ tone, children }: { readonly tone: 'neutral' | 'accent' | 'good' | 'warn'; readonly children: ReactNode }) {
  return <span className={'studio-hifi-pill studio-hifi-pill-' + tone}>{children}</span>
}

