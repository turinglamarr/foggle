const IDENTITY_COLUMNS = new Set([
  'user',
  'anon',
  'session',
  'id',
  'project_id',
  'bucket',
  'received_at',
])
const BUILTIN_KEYS = new Set(['event', 'date', '$widget', '$route', '$metric'])
const DOLLAR_TO_PROPERTY: Readonly<Record<string, string>> = {
  $widget: 'widget',
  $route: 'route',
  $metric: 'metric',
}
const FILTER_OPS = new Set(['eq', 'neq', 'gt', 'gte', 'lt', 'lte'])
const PROPERTY_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/

export interface QueryValidateRequest {
  readonly projectId?: string
  readonly from?: string
  readonly to?: string
  readonly template?: string
  readonly event?: string
  readonly events?: readonly string[]
  readonly groupBy?: readonly string[]
  readonly filters?: ReadonlyArray<{ readonly key?: string; readonly operator?: string; readonly value?: unknown }>
}

export interface QueryValidateOptions {
  readonly allowlist?: readonly string[]
  readonly member?: boolean
}

export type QueryValidateResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly status: number; readonly code: string; readonly reason?: string }

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

function isoDayStamp(value: string): number | undefined {
  if (!ISO_DAY.test(value)) return undefined
  const stamp = Date.parse(`${value}T00:00:00Z`)
  if (!Number.isFinite(stamp)) return undefined
  if (new Date(stamp).toISOString().slice(0, 10) !== value) return undefined
  return stamp
}

function inclusiveDays(from: string, to: string): number | undefined {
  const start = isoDayStamp(from)
  const end = isoDayStamp(to)
  if (start === undefined || end === undefined) return undefined
  return Math.round((end - start) / 86_400_000) + 1
}

function groupKeyReason(key: string, allowlist: readonly string[]): string | undefined {
  if (IDENTITY_COLUMNS.has(key)) return 'identity_or_internal_column'
  if (key.startsWith('$') && !BUILTIN_KEYS.has(key)) return 'unknown_builtin_key'
  if (BUILTIN_KEYS.has(key) && !key.startsWith('$')) return undefined
  const property = Object.hasOwn(DOLLAR_TO_PROPERTY, key) ? DOLLAR_TO_PROPERTY[key] ?? key : key
  if (!PROPERTY_KEY.test(property)) return 'key_not_allowlisted'
  if (!allowlist.includes(property)) return 'key_not_allowlisted'
  return undefined
}

function firstGroupReason(
  keys: readonly string[],
  allowlist: readonly string[],
): string | undefined {
  return keys.map((key) => groupKeyReason(key, allowlist)).find((reason) => reason !== undefined)
}

function filterRecord(filter: unknown): Readonly<Record<string, unknown>> | undefined {
  if (filter === null || typeof filter !== 'object' || Array.isArray(filter)) return undefined
  return filter as Readonly<Record<string, unknown>>
}

function invalidFilterOp(filters: QueryValidateRequest['filters']): boolean {
  return (filters ?? []).some((filter) => {
    const record = filterRecord(filter)
    if (record === undefined) return true
    return typeof record.operator !== 'string' || !FILTER_OPS.has(record.operator)
  })
}

function filterKeyReason(
  filters: QueryValidateRequest['filters'],
  allowlist: readonly string[],
): string | undefined {
  return (filters ?? [])
    .map((filter) => {
      const record = filterRecord(filter)
      if (record === undefined) return 'invalid_op'
      return typeof record.key === 'string' ? groupKeyReason(record.key, allowlist) : 'key_not_allowlisted'
    })
    .find((reason) => reason !== undefined)
}

function tooManyGroups(template: string | undefined, groupBy: readonly string[]): boolean {
  if (template === 'funnel' || template === 'sequence') return groupBy.length > 1
  return groupBy.length > 2
}

function windowReason(from: string | undefined, to: string | undefined): string | undefined {
  if (from === undefined || to === undefined) return undefined
  const days = inclusiveDays(from, to)
  if (days === undefined) return 'invalid_window'
  if (days < 1) return 'from_after_to'
  if (days > 31) return 'window_over_31_days'
  return undefined
}

export function validateQueryRequest(
  request: QueryValidateRequest,
  options: QueryValidateOptions = {},
): QueryValidateResult {
  if (options.member === false) return { ok: false, status: 403, code: 'not_a_member' }
  const allowlist = options.allowlist ?? []
  const invalidWindow = windowReason(request.from, request.to)
  if (invalidWindow !== undefined) {
    return { ok: false, status: 400, code: 'invalid_input', reason: invalidWindow }
  }
  if (invalidFilterOp(request.filters)) {
    return { ok: false, status: 400, code: 'invalid_input', reason: 'invalid_op' }
  }
  const filterReason = filterKeyReason(request.filters, allowlist)
  if (filterReason !== undefined) {
    return { ok: false, status: 400, code: 'invalid_input', reason: filterReason }
  }
  if ((request.events?.length ?? 0) > 4) {
    return { ok: false, status: 400, code: 'invalid_input', reason: 'too_many_events' }
  }
  const groupBy = request.groupBy ?? []
  if (tooManyGroups(request.template, groupBy)) {
    return { ok: false, status: 400, code: 'invalid_input', reason: 'too_many_group_keys' }
  }
  const groupReason = firstGroupReason(groupBy, allowlist)
  if (groupReason !== undefined) {
    return { ok: false, status: 400, code: 'invalid_input', reason: groupReason }
  }
  return { ok: true }
}

export function resolveBuiltinKey(key: string): string | undefined {
  if (key === 'event') return 'event column'
  if (key === 'date') return 'dt partition, YYYY-MM-DD UTC'
  if (key === '$widget') return 'json path $.widget in properties_json'
  if (key === '$route') return 'json path $.route in properties_json'
  if (key === '$metric') return 'json path $.metric in properties_json'
  return undefined
}
