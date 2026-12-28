import type { CloudConfig } from '../../demo/src/cloudConfig.js'
import type { CloudSuggestion, RollupReadData } from './rollups.js'
import { latestUpdatedAt, suggestionsFromRollups } from './rollups.js'

export type CloudUiStatus = 'offline' | 'loading' | 'error' | 'live'

export interface CloudUiModel {
  readonly status: CloudUiStatus
  readonly error: string
  readonly data: RollupReadData | null
}

export function cloudUiStatus(input: {
  readonly config: CloudConfig
  readonly loading: boolean
  readonly error: string
  readonly data: RollupReadData | null
}): CloudUiStatus {
  if (input.config.apiUrl.length === 0) return 'offline'
  if (input.loading) return 'loading'
  if (input.error.length > 0) return 'error'
  if (input.data !== null) return 'live'
  return 'loading'
}

const UPDATED_AT_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
  timeZoneName: 'short',
})

function formatUpdatedAt(updatedAt: number | undefined): string {
  if (updatedAt === undefined || updatedAt <= 0) return 'not yet'
  return UPDATED_AT_FORMAT.format(new Date(updatedAt))
}

function SuggestionList({ suggestions }: { suggestions: readonly CloudSuggestion[] }) {
  return (
    <ul className="studio-cloud-suggestions">
      {suggestions.map((suggestion) => (
        <li key={suggestion.title}>
          <strong>{suggestion.title}</strong>
          <p>{suggestion.detail}</p>
        </li>
      ))}
    </ul>
  )
}

export function CloudGlobalView({
  config,
  loading,
  error,
  data,
  onRefresh,
  onUsePersonalized,
}: {
  config: CloudConfig
  loading: boolean
  error: string
  data: RollupReadData | null
  onRefresh: () => void
  onUsePersonalized: () => void
}) {
  const status = cloudUiStatus({ config, loading, error, data })
  const suggestions = data === null ? [] : suggestionsFromRollups(data)
  const updatedAt = data === null ? undefined : latestUpdatedAt(data.rollups)

  if (status === 'offline') {
    return (
      <div className="studio-stack">
        <section className="studio-panel studio-global-panel" aria-label="Global source">
          <h2>Global is offline</h2>
          <p>
            Global isn’t connected in this build yet, so there’s no public sample data to
            show. Personalized still uses this browser’s events.
          </p>
          <button type="button" className="studio-btn studio-btn-primary" onClick={onUsePersonalized}>
            Back to Personalized
          </button>
        </section>
      </div>
    )
  }

  if (status === 'loading') {
    return (
      <div className="studio-stack">
        <section className="studio-panel studio-global-panel" aria-label="Global source">
          <h2>Loading public sample data</h2>
          <p>Getting the last 7 days of public sample data from Foggle Cloud.</p>
        </section>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="studio-stack">
        <section className="studio-panel studio-global-panel" aria-label="Global source">
          <h2>Couldn’t load public sample data</h2>
          <p role="alert">{error}</p>
          <div className="studio-cloud-actions">
            <button type="button" className="studio-btn studio-btn-primary" onClick={onRefresh}>
              Refresh
            </button>
            <button type="button" className="studio-btn" onClick={onUsePersonalized}>
              Back to Personalized
            </button>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="studio-stack">
      <section className="studio-panel studio-global-panel" aria-label="Live public sample data">
        <div className="studio-cloud-head">
          <div>
            <h2>Live public sample data</h2>
            <p>
              {data?.startDate} to {data?.endDate}
            </p>
          </div>
          <div className="studio-cloud-actions">
            <button type="button" className="studio-btn studio-btn-primary" onClick={onRefresh}>
              Refresh
            </button>
          </div>
        </div>
        <p className="studio-cloud-meta">
          Last updated {formatUpdatedAt(updatedAt)}. New activity can take a minute or two to
          show up.
        </p>
        <table className="studio-cloud-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Metric</th>
              <th>Dimension</th>
              <th>Counts</th>
              <th>Users</th>
            </tr>
          </thead>
          <tbody>
            {(data?.rollups ?? []).map((row) => (
              <tr key={`${row.date}-${row.metric}-${row.dimension}`}>
                <td>{row.date}</td>
                <td>{row.metric}</td>
                <td>{row.dimension}</td>
                <td>{row.counts}</td>
                <td>{row.uniqueUsers}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <SuggestionList suggestions={suggestions} />
      </section>
    </div>
  )
}
