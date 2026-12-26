import { useId } from 'react'

// Chart colours mirror the shared palette tokens in styles.css.
const TONES = {
  accent: '#2f4fd8',
  positive: '#1f7a58',
  warm: '#a85a1f',
} as const

export function Sparkline({
  points,
  height = 48,
  tone = 'accent',
  label,
}: {
  points: number[]
  height?: number
  tone?: 'accent' | 'positive' | 'warm'
  label?: string
}) {
  const gradientId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const width = 220
  const max = Math.max(...points)
  const min = Math.min(...points)
  const span = max - min || 1
  const coords = points.map((value, index) => {
    const x = (index / Math.max(1, points.length - 1)) * width
    const y = height - 6 - ((value - min) / span) * (height - 14)
    return [x, y] as const
  })
  const line = coords.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const area = `${line} L${width} ${height} L0 ${height} Z`
  const color = TONES[tone]

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      height={height}
      preserveAspectRatio="none"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.16" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {coords.length > 0 && (
        <circle cx={coords[coords.length - 1][0]} cy={coords[coords.length - 1][1]} r="3" fill={color} />
      )}
    </svg>
  )
}

export function BarChart({
  values,
  labels,
  highlight,
}: {
  values: number[]
  labels: string[]
  highlight?: number
}) {
  const max = Math.max(...values, 1)
  return (
    <div className="bar-chart" role="img" aria-label="Weekly spending chart">
      {values.map((value, index) => (
        <div className="bar-chart-col" key={labels[index] ?? index}>
          <span className="bar-chart-value">{value > 0 ? Math.round(value) : ''}</span>
          <span
            className={`bar-chart-bar bar-h-${Math.max(6, Math.round((value / max) * 100))}${highlight === index ? ' is-highlight' : ''}`}
          />
          <span className="bar-chart-label">{labels[index]}</span>
        </div>
      ))}
    </div>
  )
}

export function Ring({
  value,
  size = 68,
  label,
}: {
  value: number
  size?: number
  label?: string
}) {
  const pct = Math.min(1, Math.max(0, value))
  const radius = 26
  const circumference = 2 * Math.PI * radius
  return (
    <svg className="ring" width={size} height={size} viewBox="0 0 68 68" role="img" aria-label={label}>
      <circle className="ring-track" cx="34" cy="34" r={radius} fill="none" stroke="var(--positive-line)" strokeWidth="7" />
      <circle
        cx="34"
        cy="34"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={`${circumference * pct} ${circumference}`}
        transform="rotate(-90 34 34)"
      />
      <text x="34" y="37" textAnchor="middle" className="ring-text">
        {Math.round(pct * 100)}%
      </text>
    </svg>
  )
}
