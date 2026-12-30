export interface RollupRow {
  readonly date: string
  readonly metric: string
  readonly dimension: string
  readonly counts: number
  readonly uniqueUsers: number
  readonly minUsers: number
  readonly p75?: number
  readonly positionHistogram?: Readonly<Record<string, number>>
  readonly updatedAt: number
}

export interface RollupReadData {
  readonly projectId: string
  readonly startDate: string
  readonly endDate: string
  readonly rollups: readonly RollupRow[]
  readonly truncated?: boolean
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

const CANONICAL_POSITION_KEY = /^(-1|0|[1-9]|1[0-9]|20)$/

function isPositionBucket(bucket: readonly [string, unknown]): bucket is [string, number] {
  const [position, count] = bucket
  return CANONICAL_POSITION_KEY.test(position) && typeof count === 'number' && Number.isInteger(count) && count >= 0
}

function readPositionHistogram(value: unknown): Readonly<Record<string, number>> | undefined {
  if (!isRecord(value)) return undefined
  const buckets = Object.entries(value)
  const validBuckets = buckets.filter(isPositionBucket)
  if (validBuckets.length !== buckets.length) return undefined
  return Object.fromEntries(validBuckets)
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
  const positionHistogram = readPositionHistogram(value.positionHistogram)
  return {
    date,
    metric,
    dimension,
    counts,
    uniqueUsers,
    minUsers,
    updatedAt,
    ...(p75 === undefined ? {} : { p75 }),
    ...(positionHistogram === undefined ? {} : { positionHistogram }),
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
