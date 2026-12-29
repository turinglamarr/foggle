import { registerIngestEndpoint } from './ingestEndpoints.js'
import type { FoggleEventV2, FoggleSink } from './types.js'

type FoggleEvent = FoggleEventV2

export interface MemorySink extends FoggleSink {
  events: FoggleEvent[]
  clear(): void
}

export function memorySink(): MemorySink {
  const events: FoggleEvent[] = []
  return {
    events,
    send(batch) {
      events.push(...batch)
    },
    clear() {
      events.length = 0
    },
  }
}

/** Sends batches to an HTTP endpoint with keepalive, so unload does not drop them. */
export function httpSink(url: string, fetchImpl: typeof fetch = fetch): FoggleSink {
  registerIngestEndpoint(url)
  return {
    async send(batch) {
      await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ events: batch }),
        keepalive: true,
      })
    },
  }
}

function trySendBeacon(url: string, batch: FoggleEvent[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.sendBeacon !== 'function') {
    return false
  }
  const blob = new Blob([JSON.stringify({ events: batch })], { type: 'application/json' })
  return navigator.sendBeacon(url, blob)
}

/** Uses sendBeacon when available, falling back to keepalive fetch. */
export function beaconSink(url: string): FoggleSink {
  registerIngestEndpoint(url)
  const http = httpSink(url)
  return {
    async send(batch) {
      if (trySendBeacon(url, batch)) return
      await http.send(batch)
    },
  }
}

export function consoleSink(prefix = '[foggle]'): FoggleSink {
  return {
    send(batch) {
      const withoutSig = batch.map((event) => {
        if (event.userSig === undefined) return event
        const { userSig: _dropped, ...rest } = event
        return rest
      })
      console.debug(prefix, withoutSig)
    },
  }
}
