import { cloudSink } from './cloudSink.js'
import { createEmitter } from './events.js'
import type {
  FoggleClient,
  FoggleTrackPropertiesInput,
  FoggleClientOptions,
  FoggleDomainAdapter,
  FoggleEventV2,
  FogglePrimitive,
  FoggleSink,
} from './types.js'
import { adapterMayRegister, isSafeEventName, sanitizeProperties } from './validate.js'

const RESERVED_ADAPTER_NAMES = new Set(['product-web'])

interface ClientRuntime {
  readonly adapters: readonly FoggleDomainAdapter[]
}

function registeredEventNames(adapters: readonly FoggleDomainAdapter[]): ReadonlySet<string> {
  return new Set(adapters.flatMap((adapter) => adapter.events.map((definition) => definition.event)))
}

function redactWithAdapter(
  event: FoggleEventV2 | undefined,
  adapter: FoggleDomainAdapter,
): FoggleEventV2 | undefined {
  if (event === undefined) return undefined
  if (adapter.redact === undefined) return event
  try {
    return adapter.redact(event)
  } catch {
    return undefined
  }
}

function applyAdapterRedaction(
  adapters: readonly FoggleDomainAdapter[],
  event: FoggleEventV2,
): FoggleEventV2 | undefined {
  return adapters.reduce(redactWithAdapter, event)
}

function startCollector(
  collector: NonNullable<FoggleDomainAdapter['collectors']>[number],
  emit: (event: string, properties?: Record<string, FogglePrimitive>) => void,
): void {
  try {
    collector.start(emit)
  } catch {
    return
  }
}

function stopCollector(collector: NonNullable<FoggleDomainAdapter['collectors']>[number]): void {
  try {
    collector.stop()
  } catch {
    return
  }
}

function adapterRejects(adapter: FoggleDomainAdapter): boolean {
  return adapter.events.some(
    (definition) => !adapterMayRegister(adapter.name, definition.event, RESERVED_ADAPTER_NAMES),
  )
}

export function createFoggleClient(options: FoggleClientOptions): FoggleClient {
  const cloud = cloudSink({
    endpoint: options.endpoint,
    writeKey: options.writeKey,
    consent: options.consent,
    anonymousConsent: options.anonymousConsent,
  })
  const sinks: FoggleSink[] = [...(options.sinks ?? []), cloud]
  const emitter = createEmitter({
    sinks,
    consent: options.consent,
    anonymousConsent: options.anonymousConsent,
    owner: options.owner,
  })
  const runtime: { current: ClientRuntime } = { current: { adapters: [] } }

  const emitTracked = (event: string, properties?: Record<string, FogglePrimitive>): void => {
    if (!isSafeEventName(event)) return
    const known = registeredEventNames(runtime.current.adapters)
    if (known.size > 0 && !known.has(event)) return
    const cleaned = sanitizeProperties(properties as Record<string, unknown> | undefined)
    if (properties !== undefined && cleaned === undefined) return
    const draft: FoggleEventV2 = {
      id: 'e_pending',
      ts: 0,
      v: 2,
      event,
      ...(cleaned ? { properties: cleaned } : {}),
    }
    const redacted = applyAdapterRedaction(runtime.current.adapters, draft)
    if (redacted === undefined) return
    emitter.emit({
      event: redacted.event,
      ...(redacted.properties ? { properties: redacted.properties } : {}),
      ...(redacted.redacted ? { redacted: redacted.redacted } : {}),
    })
  }

  const client: FoggleClient = {
    use(adapter: FoggleDomainAdapter): FoggleClient {
      if (adapterRejects(adapter)) {
        throw new Error(`adapter ${adapter.name} cannot register reserved $ event names`)
      }
      runtime.current = { adapters: [...runtime.current.adapters, adapter] }
      adapter.collectors?.forEach((collector) => {
        startCollector(collector, (event, properties) => emitTracked(event, properties))
      })
      return client
    },
    track<Properties extends object = Record<string, FogglePrimitive>>(
      event: string,
      properties?: FoggleTrackPropertiesInput<Properties>,
    ): void {
      const suppress = (globalThis as Record<symbol, unknown>)[Symbol.for('foggle.suppressActiveInteraction')]
      if (typeof suppress === 'function') suppress()
      emitTracked(event, properties as Record<string, FogglePrimitive> | undefined)
    },
    flush(): Promise<void> {
      return emitter.flush()
    },
    dispose(): void {
      runtime.current.adapters.forEach((adapter) => {
        adapter.collectors?.forEach((collector) => stopCollector(collector))
      })
      try {
        void emitter.flush()
      } catch {
        void 0
      }
      try {
        cloud.dispose()
      } catch {
        return
      }
    },
  }

  return client
}
