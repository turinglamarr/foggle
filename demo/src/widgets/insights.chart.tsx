import { BarChart } from '../lib/charts'
import { formatCurrency, formatPercent } from '../lib/format'
import { Pill } from '../lib/ui'

const weeks = [
  { label: 'W1', value: 410 },
  { label: 'W2', value: 520 },
  { label: 'W3', value: 380 },
  { label: 'W4', value: 640 },
  { label: 'W5', value: 490 },
  { label: 'W6', value: 560 },
  { label: 'W7', value: 310 },
]

// Palette-aligned category dots: accent, amber, positive, violet.
const categories = [
  { name: 'Groceries', share: 0.34, tone: 'accent' },
  { name: 'Dining', share: 0.24, tone: 'warm' },
  { name: 'Transport', share: 0.18, tone: 'positive' },
  { name: 'Other', share: 0.24, tone: 'violet' },
]

export function InsightsChart() {
  return (
    <article className="widget widget-insights" id="widget-insights">
      <header className="widget-head">
        <div>
          <p className="widget-kicker">Spending insights</p>
          <h3>Last 30 days</h3>
        </div>
        <Pill tone="neutral" icon="card">
          {formatCurrency(2_140.6, 0)} spent
        </Pill>
      </header>
      <div className="insights-body">
        <BarChart
          values={weeks.map((week) => week.value)}
          labels={weeks.map((week) => week.label)}
          highlight={weeks.length - 1}
        />
        <ul className="insights-legend">
          {categories.map((category) => (
            <li key={category.name}>
              <span className="legend-label">
                <i className={`dot dot-${category.tone}`} />
                {category.name}
              </span>
              <span className="legend-value">{formatPercent(category.share, 0)}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="widget-note">
        Dining is up 12% from last month. Your grocery spend is right on plan.
      </p>
    </article>
  )
}
