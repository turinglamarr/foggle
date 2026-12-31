import { BASIC_CATALOG_ID } from '../catalog.js'
import type { A2uiComponent } from '../types.js'
import { validateA2uiMessages } from '../security/validateMessage.js'
import { writePath, type DataModel } from './dataModel.js'
import { readOwn } from '../security/prototype.js'

export type SurfaceState = {
  readonly surfaceId: string
  readonly catalogId: string
  readonly components: Readonly<Record<string, A2uiComponent>>
  readonly dataModel: DataModel
}

export type SurfaceRegistry = Readonly<Record<string, SurfaceState>>

export type IngestResult =
  | { readonly ok: true; readonly surfaces: SurfaceRegistry }
  | { readonly ok: false; readonly code: string; readonly message: string }

type ComponentIndexResult =
  | { readonly ok: true; readonly components: Readonly<Record<string, A2uiComponent>>; readonly count: number }
  | { readonly ok: false; readonly code: string; readonly message: string }

export function ingestMessages(messages: readonly unknown[]): IngestResult {
  return reduceSurfaceState({}, messages)
}

export function reduceSurfaceState(
  currentSurfaces: SurfaceRegistry,
  messages: readonly unknown[],
): IngestResult {
  const validated = validateA2uiMessages(messages)
  if (!validated.ok) return validated
  return validated.messages.reduce<IngestResult>(
    (state, message) => applyMessage(state, message),
    { ok: true, surfaces: currentSurfaces },
  )
}

export function hasRootComponent(surface: SurfaceState): boolean {
  return Object.hasOwn(surface.components, 'root')
}

function applyMessage(state: IngestResult, message: unknown): IngestResult {
  if (!state.ok) return state
  if (message === null || typeof message !== 'object') {
    return { ok: false, code: 'invalid_envelope', message: 'A2UI message must be an object.' }
  }
  if (readOwn(message, 'createSurface') !== undefined) return applyCreate(state.surfaces, readOwn(message, 'createSurface'))
  if (readOwn(message, 'updateComponents') !== undefined) {
    return applyUpdateComponents(state.surfaces, readOwn(message, 'updateComponents'))
  }
  if (readOwn(message, 'updateDataModel') !== undefined) {
    return applyUpdateDataModel(state.surfaces, readOwn(message, 'updateDataModel'))
  }
  if (readOwn(message, 'deleteSurface') !== undefined) {
    return applyDelete(state.surfaces, readOwn(message, 'deleteSurface'))
  }
  return { ok: false, code: 'unsupported_message', message: 'Renderer function calls are not applied as surfaces.' }
}

function applyCreate(
  surfaces: SurfaceRegistry,
  payload: unknown,
): IngestResult {
  if (payload === null || typeof payload !== 'object') {
    return { ok: false, code: 'invalid_envelope', message: 'createSurface is missing.' }
  }
  const surfaceId = readOwn(payload, 'surfaceId')
  if (typeof surfaceId !== 'string') {
    return { ok: false, code: 'invalid_envelope', message: 'surfaceId is required.' }
  }
  if (Object.hasOwn(surfaces, surfaceId)) {
    return { ok: false, code: 'surface_exists', message: 'Surface already exists.' }
  }
  const indexed = indexComponents(readOwn(payload, 'components'))
  if (!indexed.ok) return indexed
  if (indexed.count > 0 && !Object.hasOwn(indexed.components, 'root')) {
    return { ok: false, code: 'missing_root_component', message: 'Surface components must include a "root" component.' }
  }
  const catalogId = typeof readOwn(payload, 'catalogId') === 'string' ? String(readOwn(payload, 'catalogId')) : BASIC_CATALOG_ID
  const dataModel = asModel(readOwn(payload, 'dataModel'))
  return {
    ok: true,
    surfaces: {
      ...surfaces,
      [surfaceId]: { surfaceId, catalogId, components: indexed.components, dataModel },
    },
  }
}

function applyUpdateComponents(
  surfaces: SurfaceRegistry,
  payload: unknown,
): IngestResult {
  const current = requireSurface(surfaces, payload)
  if (!('surface' in current)) return current
  const indexed = indexComponents(readOwn(payload as object, 'components'))
  if (!indexed.ok) return indexed
  const nextComponents = {
    ...current.surface.components,
    ...indexed.components,
  }
  if (!Object.hasOwn(nextComponents, 'root')) {
    return { ok: false, code: 'missing_root_component', message: 'Surface components must include a "root" component.' }
  }
  return replaceSurface(surfaces, { ...current.surface, components: nextComponents })
}

function applyUpdateDataModel(
  surfaces: SurfaceRegistry,
  payload: unknown,
): IngestResult {
  const current = requireSurface(surfaces, payload)
  if (!('surface' in current)) return current
  const path = readOwn(payload as object, 'path')
  const value = readOwn(payload as object, 'value')
  const dataModel = writePath(current.surface.dataModel, typeof path === 'string' ? path : undefined, value)
  return replaceSurface(surfaces, { ...current.surface, dataModel })
}

function applyDelete(
  surfaces: SurfaceRegistry,
  payload: unknown,
): IngestResult {
  if (payload === null || typeof payload !== 'object') {
    return { ok: false, code: 'invalid_envelope', message: 'deleteSurface is missing.' }
  }
  const surfaceId = readOwn(payload, 'surfaceId')
  if (typeof surfaceId !== 'string') {
    return { ok: false, code: 'invalid_envelope', message: 'surfaceId is required.' }
  }
  const next = Object.fromEntries(Object.entries(surfaces).filter(([id]) => id !== surfaceId))
  return { ok: true, surfaces: next }
}

function requireSurface(
  surfaces: SurfaceRegistry,
  payload: unknown,
): { readonly ok: true; readonly surface: SurfaceState } | IngestResult {
  if (payload === null || typeof payload !== 'object') {
    return { ok: false, code: 'invalid_envelope', message: 'Surface update is missing.' }
  }
  const surfaceId = readOwn(payload, 'surfaceId')
  if (typeof surfaceId !== 'string' || !Object.hasOwn(surfaces, surfaceId)) {
    return { ok: false, code: 'unknown_surface', message: 'Surface does not exist.' }
  }
  return { ok: true, surface: surfaces[surfaceId] as SurfaceState }
}

function replaceSurface(
  surfaces: SurfaceRegistry,
  surface: SurfaceState,
): IngestResult {
  return { ok: true, surfaces: { ...surfaces, [surface.surfaceId]: surface } }
}

function indexComponents(raw: unknown): ComponentIndexResult {
  if (raw === undefined) return { ok: true, components: {}, count: 0 }
  if (!Array.isArray(raw)) {
    return { ok: false, code: 'invalid_envelope', message: 'Surface components must be an array.' }
  }
  return raw.reduce<ComponentIndexResult>(
    (accumulator, entry) => appendComponentEntry(accumulator, entry),
    { ok: true, components: {}, count: 0 },
  )
}

function appendComponentEntry(accumulator: ComponentIndexResult, entry: unknown): ComponentIndexResult {
  if (!accumulator.ok) return accumulator
  if (entry === null || typeof entry !== 'object') return accumulator
  const id = readOwn(entry, 'id')
  const component = readOwn(entry, 'component')
  if (typeof id !== 'string' || typeof component !== 'string') return accumulator
  if (Object.hasOwn(accumulator.components, id)) {
    return { ok: false, code: 'duplicate_component_id', message: `Duplicate component id "${id}".` }
  }
  return {
    ok: true,
    components: { ...accumulator.components, [id]: entry as A2uiComponent },
    count: accumulator.count + 1,
  }
}

function asModel(value: unknown): DataModel {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value as DataModel
  return {}
}
