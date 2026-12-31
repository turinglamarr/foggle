import { isPollutionKey, ownKeys, readOwn } from '../security/prototype.js'

export type DataModel = Readonly<Record<string, unknown>>

const MAX_DYNAMIC_RESOLUTION_DEPTH = 16

export function readPath(model: unknown, path: string): unknown {
  if (path === '' || path === '/') return model
  const segments = parsePointerSegments(path)
  return segments.reduce<unknown>((current, segment) => readSegment(current, segment), model)
}

function parsePointerSegments(path: string): readonly string[] {
  return path.split('/').filter((segment) => segment.length > 0).map(decodeSegment)
}

function readSegment(current: unknown, segment: string): unknown {
  if (isPollutionKey(segment)) return undefined
  if (current === null || typeof current !== 'object') return undefined
  if (Array.isArray(current)) return readArrayIndex(current, segment)
  return readOwn(current, segment)
}

function readArrayIndex(values: readonly unknown[], segment: string): unknown {
  const index = parseArrayIndex(segment)
  if (index === null) return undefined
  return values[index]
}

function parseArrayIndex(segment: string): number | null {
  if (!/^(?:0|[1-9][0-9]*)$/.test(segment)) return null
  const index = Number(segment)
  if (!Number.isSafeInteger(index) || index < 0) return null
  return index
}

function decodeSegment(segment: string): string {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~')
}

export function writePath(model: DataModel, path: string | undefined, value: unknown): DataModel {
  if (path === undefined || path === '' || path === '/') return asModel(value)
  const segments = parsePointerSegments(path)
  if (segments.some((segment) => isPollutionKey(segment))) return model
  const written = writeNode(model, segments, value)
  return asModel(written)
}

function writeNode(current: unknown, segments: readonly string[], value: unknown): unknown {
  if (segments.length === 0) return value
  const [head, ...rest] = segments
  if (head === undefined) return current
  if (Array.isArray(current)) return writeArraySegment(current, head, rest, value)
  return writeObjectSegment(asModel(current), head, rest, value)
}

function writeArraySegment(
  current: readonly unknown[],
  segment: string,
  rest: readonly string[],
  value: unknown,
): readonly unknown[] {
  if (segment === '-' && rest.length === 0) {
    return value === null ? current : [...current, value]
  }
  const index = parseArrayIndex(segment)
  if (index === null) return current
  if (rest.length === 0) return writeArrayLeaf(current, index, value)
  if (index >= current.length) return current
  const updatedChild = writeNode(current[index], rest, value)
  return current.map((entry, entryIndex) => (entryIndex === index ? updatedChild : entry))
}

function writeArrayLeaf(
  current: readonly unknown[],
  index: number,
  value: unknown,
): readonly unknown[] {
  if (value === null) {
    return current.filter((_, entryIndex) => entryIndex !== index)
  }
  if (index < current.length) {
    return current.map((entry, entryIndex) => (entryIndex === index ? value : entry))
  }
  if (index === current.length) {
    return [...current, value]
  }
  return current
}

function writeObjectSegment(
  model: DataModel,
  key: string,
  rest: readonly string[],
  value: unknown,
): DataModel {
  if (rest.length === 0) return writeObjectLeaf(model, key, value)
  const existingChild = readOwn(model, key)
  const nextChild = writeNode(existingChild, rest, value)
  return { ...model, [key]: nextChild }
}

function writeObjectLeaf(model: DataModel, key: string, value: unknown): DataModel {
  if (value !== null) return { ...model, [key]: value }
  return ownKeys(model)
    .filter((existing) => existing !== key)
    .reduce<Record<string, unknown>>((next, existing) => ({ ...next, [existing]: readOwn(model, existing) }), {})
}

function asModel(value: unknown): DataModel {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return value as DataModel
  }
  return {}
}

export function resolveDynamic(value: unknown, model: unknown, depth = 0): unknown {
  if (depth > MAX_DYNAMIC_RESOLUTION_DEPTH) return value
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return value.map((entry) => resolveDynamic(entry, model, depth + 1))
  const path = readOwn(value, '@path')
  if (typeof path === 'string') return readPath(model, path)
  return resolveObjectBindings(value, model, depth + 1)
}

function resolveObjectBindings(value: object, model: unknown, depth: number): Readonly<Record<string, unknown>> {
  return ownKeys(value).reduce<Record<string, unknown>>((resolved, key) => {
    if (isPollutionKey(key)) return resolved
    return { ...resolved, [key]: resolveDynamic(readOwn(value, key), model, depth) }
  }, {})
}

export function resolveString(value: unknown, model: unknown): string {
  const resolved = resolveDynamic(value, model)
  if (typeof resolved === 'string') return resolved
  if (typeof resolved === 'number' || typeof resolved === 'boolean') return String(resolved)
  return ''
}

export function resolveNumber(value: unknown, model: unknown): number | null {
  const resolved = resolveDynamic(value, model)
  if (typeof resolved === 'number' && Number.isFinite(resolved)) return resolved
  return null
}

export function resolveBoolean(value: unknown, model: unknown): boolean {
  return resolveDynamic(value, model) === true
}
