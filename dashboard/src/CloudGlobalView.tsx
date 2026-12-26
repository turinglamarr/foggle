import type { CloudConfig } from '../../demo/src/cloudConfig.js'
import { authReady } from '../../demo/src/cloudConfig.js'
import type { CloudSuggestion, RollupReadData } from './rollups.js'
import { latestUpdatedAt, suggestionsFromRollups } from './rollups.js'

export type CloudUiStatus = 'offline' | 'signed-out' | 'loading' | 'error' | 'live'

export interface CloudUiModel {
  readonly status: CloudUiStatus
  readonly error: string
  readonly data: RollupReadData | null
}

export function cloudUiStatus(input: {
  readonly config: CloudConfig
  readonly accessToken: string
  readonly loading: boolean
  readonly error: string
  readonly data: RollupReadData | null
}): CloudUiStatus {
  if (!authReady(input.config)) return 'offline'
  if (input.accessToken.length === 0) return 'signed-out'
  if (input.loading) return 'loading'
  if (input.error.length > 0) return 'error'
  if (input.data !== null) return 'live'
  return 'loading'
}

function formatUpdatedAt(updatedAt: number | undefined): string {
  if (updatedAt === undefined || updatedAt <= 0) return 'not yet'
  return new Date(updatedAt).toISOString()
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
  accessToken,
  loading,
  error,
  data,
  onSignIn,
  onSignOut,
  onRefresh,
  onUsePersonalized,
}: {
  config: CloudConfig
  accessToken: string
  loading: boolean
  error: string
  data: RollupReadData | null
  onSignIn: () => void
  onSignOut: () => void
  onRefresh: () => void
  onUsePersonalized: () => void
}) {
  const status = cloudUiStatus({ config, accessToken, loading, error, data })
  const suggestions = data === null ? [] : suggestionsFromRollups(data)
  const updatedAt = data === null ? undefined : latestUpdatedAt(data.rollups)

  if (status === 'offline') {
    return (
      <div className="studio-stack">
        <section className="studio-panel studio-global-panel" aria-label="Global source">
          <h2>Global is offline</h2>
          <p>
            This build has no cloud config, so Studio stays in local fixture mode. Personalized scope
            still uses this browser’s events.
          </p>
          <button type="button" className="studio-btn studio-btn-primary" onClick={onUsePersonalized}>
            Back to Personalized
          </button>
        </section>
      </div>
    )
  }

  if (status === 'signed-out') {
    return (
      <div className="studio-stack">
        <section className="studio-panel studio-global-panel" aria-label="Global source">
          <h2>Sign in to read live rollups</h2>
          <p>
            Global metrics come from Foggle Cloud after Cognito sign-in. The access token stays in
            memory only.
          </p>
          {error.length > 0 ? <p role="alert">{error}</p> : null}
          <div className="studio-cloud-actions">
            <button type="button" className="studio-btn studio-btn-primary" onClick={onSignIn}>
              Sign in
            </button>
            <button type="button" className="studio-btn" onClick={onUsePersonalized}>
              Back to Personalized
            </button>
          </div>
        </section>
      </div>
    )
  }

  if (status === 'loading') {
    return (
      <div className="studio-stack">
        <section className="studio-panel studio-global-panel" aria-label="Global source">
          <h2>Loading live rollups</h2>
          <p>Fetching the last 7 days of DailyRollups.</p>
        </section>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="studio-stack">
        <section className="studio-panel studio-global-panel" aria-label="Global source">
          <h2>Could not read live rollups</h2>
          <p role="alert">{error}</p>
          <div className="studio-cloud-actions">
            <button type="button" className="studio-btn studio-btn-primary" onClick={onRefresh}>
              Refresh
            </button>
            <button type="button" className="studio-btn" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="studio-stack">
      <section className="studio-panel studio-global-panel" aria-label="Live cloud rollups">
        <div className="studio-cloud-head">
          <div>
            <h2>Live cloud metrics</h2>
            <p>
              Project <code>{data?.projectId}</code> · {data?.startDate} to {data?.endDate}
            </p>
          </div>
          <div className="studio-cloud-actions">
            <button type="button" className="studio-btn studio-btn-primary" onClick={onRefresh}>
              Refresh
            </button>
            <button type="button" className="studio-btn" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </div>
        <p className="studio-cloud-meta">
          updatedAt {formatUpdatedAt(updatedAt)}. Firehose and the rollup job usually lag 60–90
          seconds behind ingest.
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
