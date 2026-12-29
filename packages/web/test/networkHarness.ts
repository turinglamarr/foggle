import { beaconSink, cloudSink, httpSink } from '@foggle/core'
import type { FoggleSink } from '@foggle/core'
import { installNetworkAutoTrack } from '../src/networkAutoTrack.js'
import type { NetworkAutoTrackOptions, NetworkEventEnvelope } from '../src/networkAutoTrack.js'

interface RecordedCall {
  readonly properties: Record<string, string | number>
  readonly envelope: NetworkEventEnvelope
}

interface TrackerControls {
  readonly consent: boolean
  readonly session: string
  readonly generation: number
  readonly redacted: readonly string[]
  readonly route: string
}

function createHolder<Value>(initial: Value) {
  const holder = { value: initial }
  return {
    read: () => holder.value,
    write: (next: Value) => { holder.value = next },
  }
}

function track(options: NetworkAutoTrackOptions = {}) {
  const calls = createHolder<readonly RecordedCall[]>([])
  const controls = createHolder<TrackerControls>({ consent: true, session: 's_original', generation: 0, redacted: [], route: '/checkout/12345' })
  const uninstall = installNetworkAutoTrack({
    emit: (_event, properties, envelope = {}) => calls.write([...calls.read(), { properties: properties as RecordedCall['properties'], envelope }]),
    readEventConsent: () => controls.read().consent,
    readSessionIdentifier: () => controls.read().session,
    readRedactedFields: () => controls.read().redacted,
    readIdentityGeneration: () => controls.read().generation,
    readRoute: () => controls.read().route,
  }, options)
  return {
    calls: calls.read,
    properties: () => calls.read().map((call) => call.properties),
    change: (change: Partial<TrackerControls>) => controls.write({ ...controls.read(), ...change }),
    uninstall,
  }
}

function stubFetch(outcome: { readonly deferred?: boolean; readonly failure?: unknown } = {}) {
  const response = new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })
  const forwarded = createHolder<ReadonlyArray<readonly unknown[]>>([])
  const settle = createHolder<() => void>(() => undefined)
  const gate = outcome.deferred ? new Promise<void>((resolve) => settle.write(resolve)) : Promise.resolve()
  const original = ((...fetchArguments: unknown[]) => {
    forwarded.write([...forwarded.read(), fetchArguments])
    return gate.then(() => {
      if ('failure' in outcome) throw outcome.failure
      return response
    })
  }) as unknown as typeof fetch
  window.fetch = original
  return { original, response, forwarded: forwarded.read, release: () => settle.read()() }
}

function sendXml(url: string, configure: (request: XMLHttpRequest) => void = () => undefined, method = 'GET'): Promise<number> {
  return new Promise((resolve) => {
    const request = new XMLHttpRequest()
    request.open(method, url)
    request.addEventListener('loadend', () => setTimeout(() => resolve(request.status), 0))
    configure(request)
    request.send()
  })
}

function advanceClock(milliseconds: number): void {
  const shifted = performance.now() + milliseconds
  Object.defineProperty(performance, 'now', { configurable: true, value: () => shifted })
}

async function flush(sink: FoggleSink): Promise<void> {
  await sink.send([{ id: 'e_test', ts: 1, v: 2, event: 'probe' }])
  await sink.flush?.()
}

const repeat = async (count: number, url: string) => {
  await Promise.all(Array.from({ length: count }, () => fetch(url)))
}

function overrideGlobal(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { configurable: true, writable: true, value })
}

async function repeatAcrossMinutes(count: number, url: string, start = Date.now()): Promise<void> {
  if (count <= 0) return
  overrideGlobal(Date, 'now', () => start)
  await repeat(Math.min(130, count), url)
  await repeatAcrossMinutes(count - 130, url, start + 61_000)
}

function spyOnRandomValues(zeroedCalls: number): () => number {
  const real = crypto.getRandomValues.bind(crypto)
  const calls = createHolder(0)
  overrideGlobal(crypto, 'getRandomValues', (array: Uint8Array<ArrayBuffer>) => {
    calls.write(calls.read() + 1)
    return calls.read() <= zeroedCalls ? array : real(array)
  })
  return calls.read
}

const networkTestKit = {
  repeat,
  repeatAcrossMinutes,
  spyOnRandomValues,
  fixMathRandom: (value: number) => overrideGlobal(Math, 'random', () => value),
  track,
  stubFetch,
  sendXml,
  advanceClock,
  flush,
  httpSink,
  beaconSink,
  cloudSink,
  click: () => document.body.click(),
  wait: (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
}

declare global {
  interface Window {
    networkTestKit: typeof networkTestKit
  }
}

window.networkTestKit = networkTestKit
