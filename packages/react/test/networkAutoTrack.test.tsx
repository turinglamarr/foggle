/**
 * @vitest-environment happy-dom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { memorySink, memoryStorage } from '@foggle/core'
import { createSource } from '@foggle/web'
import { resolveAutoTrack } from '../src/autoTrack.js'
import type { AutoTrackOptions } from '../src/autoTrack.js'
import { useFoggleRuntime } from '../src/context.js'
import { FoggleProvider } from '../src/provider.js'

const nativeFetch = window.fetch
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const cleanups = new Set<() => void>()

afterEach(() => {
  cleanups.forEach((cleanup) => cleanup())
  cleanups.clear()
  window.fetch = nativeFetch
  vi.restoreAllMocks()
})

function deferred() {
  const handles = new Map<'resolve', (response: Response) => void>()
  const promise = new Promise<Response>((resolve) => handles.set('resolve', resolve))
  return { promise, resolve: (response: Response) => handles.get('resolve')?.(response) }
}

async function mount(
  autoTrack: boolean | AutoTrackOptions | undefined,
  redact: string[] = [],
  options: { readonly stub?: typeof fetch; readonly consent?: () => boolean; readonly owner?: string } = {},
) {
  const stub = options.stub ?? (vi.fn(async () => new Response(null, { status: 502 })) as unknown as typeof fetch)
  window.fetch = stub
  const sink = memorySink()
  const sinks = [sink]
  const storage = memoryStorage()
  const source = createSource('/checkout')
  const config = { version: 1, widgets: [{ id: 'a', slot: 'home', order: 0 }], privacy: { redact } }
  const runtime = { current: undefined as ReturnType<typeof useFoggleRuntime> | undefined }
  const Probe = () => {
    runtime.current = useFoggleRuntime()
    return null
  }
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const render = (next: boolean | AutoTrackOptions | undefined) =>
    root.render(
      createElement(
        FoggleProvider,
        {
          config,
          userId: 'user-1',
          owner: options.owner,
          storage,
          sinks,
          source,
          consent: options.consent ?? true,
          autoTrack: next,
          vitals: false,
          flushIntervalMs: 10,
        },
        createElement(Probe),
      ),
    )
  render(autoTrack)
  await settle()
  const unmount = () => {
    if (!cleanups.delete(unmount)) return
    root.unmount()
    host.remove()
  }
  cleanups.add(unmount)
  return {
    stub,
    render,
    source,
    unmount,
    sink,
    reset: () => runtime.current!.reset(),
    dependencyCalls: async () => {
      await settle()
      return sink.events.filter((event) => event.event === '$dependency_call')
    },
  }
}

describe('autoTrack.dependencyCalls (header-free)', () => {
  it('is off when autoTrack is omitted or false, and on when autoTrack is true or dependencyCalls is enabled', async () => {
    expect(resolveAutoTrack().dependencyCalls).toBeUndefined()
    expect(resolveAutoTrack(false).dependencyCalls).toBeUndefined()
    expect(resolveAutoTrack(true).dependencyCalls).toEqual({})
    expect(resolveAutoTrack({ dependencyCalls: false }).dependencyCalls).toBeUndefined()
    expect(resolveAutoTrack({ dependencyCalls: true }).dependencyCalls).toEqual({})

    const app = await mount(false)
    expect(window.fetch).toBe(app.stub)
    await fetch('https://api.stripe.com/v1')
    expect(await app.dependencyCalls()).toEqual([])
  })

  it('emits canonical header-free $dependency_call properties with owner and flow_name, then uninstalls', async () => {
    const app = await mount(
      { dependencyCalls: { flowNameByRoute: { '/checkout': 'checkout' } } },
      [],
      { owner: 'commerce/checkout-pod' },
    )
    await fetch('https://api.stripe.com/v1/charges')
    const [event] = await app.dependencyCalls()
    const navigation = app.sink.events.find((candidate) => candidate.event === '$navigation')
    expect(event?.session).toBe(navigation?.session)
    expect(event?.properties).toMatchObject({
      dependency_name: 'Stripe',
      dependency_operation: 'GET /',
      dependency_boundary: 'browser',
      dependency_status_code: 502,
      dependency_error_code: 'server_error',
      flow_name: 'checkout',
      route: '/checkout',
      owner: 'commerce/checkout-pod',
    })
    app.unmount()
    expect(window.fetch).toBe(app.stub)
  })

  it('applies config.privacy.redact and forwards sampleRate', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.01)
    const stub = (async () => new Response(null, { status: 200 })) as unknown as typeof fetch
    const app = await mount({ dependencyCalls: { succeededCallSampleRate: 0.25 } }, ['session', 'route'], { stub })
    await fetch('https://api.stripe.com/v1')
    const [event] = await app.dependencyCalls()
    expect(event?.sampleRate).toBe(0.25)
    expect(event?.session).toBeUndefined()
    expect(event?.properties).not.toHaveProperty('route')
  })

  it('drops a call in flight across reset', async () => {
    const gate = deferred()
    const app = await mount({ dependencyCalls: true }, [], { stub: (() => gate.promise) as unknown as typeof fetch })
    const pending = fetch('https://api.stripe.com/v1')
    app.reset()
    gate.resolve(new Response(null, { status: 500 }))
    await pending
    expect(await app.dependencyCalls()).toEqual([])
  })

  it('drops a call in flight when consent is revoked', async () => {
    const gate = deferred()
    const consent = { granted: true }
    const app = await mount(
      { dependencyCalls: true },
      [],
      { stub: (() => gate.promise) as unknown as typeof fetch, consent: () => consent.granted },
    )
    const pending = fetch('https://api.stripe.com/v1')
    consent.granted = false
    gate.resolve(new Response(null, { status: 500 }))
    await pending
    consent.granted = true
    expect(await app.dependencyCalls()).toEqual([])
  })
})
