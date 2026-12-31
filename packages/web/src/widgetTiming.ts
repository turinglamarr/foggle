import type { FogglePrimitive } from '@foggle/core'

/** Known widget timing, in milliseconds. A missing field means the value is not known yet. */
export interface WidgetTimingSnapshot {
  readonly loadMilliseconds?: number
  readonly renderMilliseconds?: number
  readonly dwellMilliseconds?: number
}

export type ReadDwellMilliseconds = () => number | undefined

export interface WidgetTimingRegistry {
  recordLoadMilliseconds(widgetId: string, loadMilliseconds: number): void
  recordRenderMilliseconds(widgetId: string, renderMilliseconds: number): void
  registerDwellReader(widgetId: string, readDwellMilliseconds: ReadDwellMilliseconds): () => void
  readWidgetTiming(widgetId: string): WidgetTimingSnapshot
  clearWidgetTiming(): void
}

interface StoredWidgetTiming {
  readonly loadMilliseconds?: number
  readonly renderMilliseconds?: number
}

const TIMING_WIRE_KEYS = [
  ['load_ms', 'loadMilliseconds'],
  ['render_ms', 'renderMilliseconds'],
  ['dwell_ms', 'dwellMilliseconds'],
] as const

function knownMilliseconds(value: number | undefined): number | undefined {
  if (value === undefined) return undefined
  if (!Number.isFinite(value) || value < 0) return undefined
  return Math.round(value)
}

function withKnownField<Value>(key: string, value: Value | undefined): Record<string, Value> {
  if (value === undefined) return {}
  return { [key]: value }
}

/** Per-provider memory of widget load, render, and live dwell timing. */
export function createWidgetTimingRegistry(): WidgetTimingRegistry {
  const storedByWidget = new Map<string, StoredWidgetTiming>()
  const dwellReadersByWidget = new Map<string, ReadDwellMilliseconds>()

  const storeTiming = (widgetId: string, update: StoredWidgetTiming): void => {
    storedByWidget.set(widgetId, { ...(storedByWidget.get(widgetId) ?? {}), ...update })
  }

  return {
    recordLoadMilliseconds(widgetId, loadMilliseconds) {
      const known = knownMilliseconds(loadMilliseconds)
      if (known === undefined) return
      storeTiming(widgetId, { loadMilliseconds: known })
    },
    recordRenderMilliseconds(widgetId, renderMilliseconds) {
      const known = knownMilliseconds(renderMilliseconds)
      if (known === undefined) return
      if (storedByWidget.get(widgetId)?.renderMilliseconds !== undefined) return
      storeTiming(widgetId, { renderMilliseconds: known })
    },
    registerDwellReader(widgetId, readDwellMilliseconds) {
      dwellReadersByWidget.set(widgetId, readDwellMilliseconds)
      return () => {
        if (dwellReadersByWidget.get(widgetId) !== readDwellMilliseconds) return
        dwellReadersByWidget.delete(widgetId)
      }
    },
    readWidgetTiming(widgetId) {
      const stored = storedByWidget.get(widgetId)
      return {
        ...withKnownField('loadMilliseconds', stored?.loadMilliseconds),
        ...withKnownField('renderMilliseconds', stored?.renderMilliseconds),
        ...withKnownField('dwellMilliseconds', knownMilliseconds(dwellReadersByWidget.get(widgetId)?.())),
      }
    },
    clearWidgetTiming() {
      storedByWidget.clear()
      dwellReadersByWidget.clear()
    },
  }
}

function stampMissingTiming(
  properties: Record<string, FogglePrimitive>,
  timing: WidgetTimingSnapshot,
): Record<string, FogglePrimitive> {
  return TIMING_WIRE_KEYS.reduce<Record<string, FogglePrimitive>>((stamped, [wireKey, snapshotKey]) => {
    if (Object.hasOwn(stamped, wireKey)) return stamped
    const value = timing[snapshotKey]
    if (value === undefined) return stamped
    return { ...stamped, [wireKey]: value }
  }, properties)
}

/**
 * Adds `widget`, `load_ms`, `render_ms`, and `dwell_ms` to an interaction's
 * properties, only for values that are known and only where the caller did not
 * already set the key. Unknown values are omitted, never written as zero.
 */
export function stampAvailableWidgetTiming(
  properties: Record<string, FogglePrimitive>,
  widgetId: string | undefined,
  timing: WidgetTimingSnapshot | undefined,
): Record<string, FogglePrimitive> {
  if (widgetId === undefined || widgetId === '') return properties
  const withWidget = Object.hasOwn(properties, 'widget') ? properties : { ...properties, widget: widgetId }
  if (timing === undefined) return withWidget
  return stampMissingTiming(withWidget, timing)
}
