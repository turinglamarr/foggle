export interface RollupRow {
  readonly date: string
  readonly metric: string
  readonly dimension: string
  readonly counts: number
  readonly uniqueUsers: number
  readonly minUsers: number
  readonly p75?: number
  readonly updatedAt: number
}

export interface RollupReadData {
  readonly projectId: string
  readonly startDate: string
  readonly endDate: string
  readonly rollups: readonly RollupRow[]
  readonly truncated?: boolean
}

export interface CloudSuggestion {
  readonly title: string
  readonly detail: string
  readonly priority: 'high' | 'medium' | 'low'
}

export type RollupReadResult =
  | { readonly ok: true; readonly data: RollupReadData }
  | { readonly ok: false; readonly status: number; readonly error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseRollupRow(value: unknown): RollupRow | null {
  if (!isRecord(value)) return null
  const date = typeof value.date === 'string' ? value.date : ''
  const metric = typeof value.metric === 'string' ? value.metric : ''
  const dimension = typeof value.dimension === 'string' ? value.dimension : ''
  const counts = readNumber(value.counts)
  const uniqueUsers = readNumber(value.uniqueUsers)
  const minUsers = readNumber(value.minUsers)
  const updatedAt = readNumber(value.updatedAt)
  if (
    !date ||
    !metric ||
    counts === undefined ||
    uniqueUsers === undefined ||
    minUsers === undefined ||
    updatedAt === undefined
  ) {
    return null
  }
  const p75 = readNumber(value.p75)
  return {
    date,
    metric,
    dimension,
    counts,
    uniqueUsers,
    minUsers,
    updatedAt,
    ...(p75 === undefined ? {} : { p75 }),
  }
}

export function parseRollupReadData(raw: unknown): RollupReadData | null {
  if (!isRecord(raw)) return null
  if (typeof raw.projectId !== 'string' || typeof raw.startDate !== 'string' || typeof raw.endDate !== 'string') {
    return null
  }
  if (!Array.isArray(raw.rollups)) return null
  const rollups = raw.rollups.map(parseRollupRow).filter((row): row is RollupRow => row !== null)
  return {
    projectId: raw.projectId,
    startDate: raw.startDate,
    endDate: raw.endDate,
    rollups,
    truncated: raw.truncated === true,
  }
}

export const DEFAULT_ROLLUP_DAYS = 7

export function publicStudioRollupsUrl(apiUrl: string, days: number = DEFAULT_ROLLUP_DAYS): string {
  return `${apiUrl.replace(/\/$/, '')}/v1/public/studio-demo/rollups?days=${encodeURIComponent(String(days))}`
}

export async function fetchRollups(input: {
  readonly apiUrl: string
  readonly days?: number
  readonly fetchImpl?: typeof fetch
  readonly signal?: AbortSignal
}): Promise<RollupReadResult> {
  const fetchImpl = input.fetchImpl ?? fetch
  try {
    const response = await fetchImpl(publicStudioRollupsUrl(input.apiUrl, input.days), {
      cache: 'no-store',
      signal: input.signal,
    })
    if (!response.ok) {
      return { ok: false, status: response.status, error: `Foggle Cloud couldn’t return the public sample data (error ${response.status}). Try Refresh in a moment.` }
    }
    const parsed = parseRollupReadData(await response.json())
    if (parsed === null) return { ok: false, status: 500, error: 'Foggle Cloud sent public sample data that Studio couldn’t read. Try Refresh in a moment.' }
    return { ok: true, data: parsed }
  } catch {
    return { ok: false, status: 0, error: 'Couldn’t reach Foggle Cloud. Check your connection and try Refresh.' }
  }
}

function sumCounts(rows: readonly RollupRow[], metric: string): number {
  return rows.filter((row) => row.metric === metric).reduce((total, row) => total + row.counts, 0)
}

function widgetRows(rows: readonly RollupRow[]): readonly RollupRow[] {
  return rows.filter((row) => row.metric === 'widget')
}

function busiestWidget(rows: readonly RollupRow[]): RollupRow | undefined {
  return rows.reduce<RollupRow | undefined>((best, row) => {
    if (best === undefined) return row
    if (row.counts > best.counts) return row
    return best
  }, undefined)
}

export function latestUpdatedAt(rows: readonly RollupRow[]): number | undefined {
  if (rows.length === 0) return undefined
  return rows.reduce((latest, row) => Math.max(latest, row.updatedAt), 0)
}

export function suggestionsFromRollups(data: RollupReadData): readonly CloudSuggestion[] {
  if (data.rollups.length === 0) {
    return [
      {
        title: 'Collect the first cloud events',
        detail:
          'No public sample data has arrived for the last 7 days yet. Try the live demo, then refresh in a minute or two.',
        priority: 'high',
      },
    ]
  }
  const impressions = sumCounts(data.rollups, 'kind')
  const widgets = widgetRows(data.rollups)
  const quiet = widgets.filter((row) => row.counts < 3)
  const busy = busiestWidget(widgets)
  const measure: readonly CloudSuggestion[] =
    impressions < 10
      ? [
          {
            title: 'Keep measuring before ranking widgets',
            detail: `${impressions} kind-level events in ${data.startDate}–${data.endDate}. Wait for more impressions before deferring code.`,
            priority: 'medium',
          },
        ]
      : []
  const quietSuggestion: readonly CloudSuggestion[] =
    quiet.length > 0
      ? [
          {
            title: `Review ${quiet.length} quiet widget${quiet.length === 1 ? '' : 's'}`,
            detail: `These widgets have fewer than 3 events: ${quiet.map((row) => row.dimension).join(', ')}.`,
            priority: 'medium',
          },
        ]
      : []
  const busySuggestion: readonly CloudSuggestion[] = busy
    ? [
        {
          title: `${busy.dimension} is the busiest widget`,
          detail: `${busy.counts} events across ${busy.uniqueUsers} users. Keep it on the critical path.`,
          priority: 'low',
        },
      ]
    : []
  const collected = [...measure, ...quietSuggestion, ...busySuggestion]
  if (collected.length > 0) return collected
  return [
    {
      title: 'Public sample data looks healthy',
      detail: `${data.rollups.length} daily totals from ${data.startDate} to ${data.endDate}. Refresh in a minute or two to see newer activity.`,
      priority: 'low',
    },
  ]
}
