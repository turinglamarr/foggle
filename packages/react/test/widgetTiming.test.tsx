/**
 * @vitest-environment happy-dom
 */
import { act, createElement } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySink, memoryStorage } from '@foggle/core'
import type { FoggleEvent, FoggleSink } from '@foggle/core'
import type { FoggleConfig } from '@foggle/web'
import { metadataFields } from '../../../demo/src/eventPayload.js'
import { FoggleProvider } from '../src/provider.js'
import { FoggleSlot } from '../src/slot.js'
import { useFoggleRuntime } from '../src/context.js'

const config: FoggleConfig = {
  version: 1,
  widgets: [
    { id: 'wallet.balance', slot: 'home', order: 0, label: 'Wallet balance' },
    { id: 'remote.chart', slot: 'home', order: 1, remote: 'charts', loadMode: 'eager', label: 'Remote chart' },
  ],
  ranking: { explorationRate: 0 },
}

function Wallet() {
  return createElement('button', { type: 'button' }, 'Open wallet')
}

function RemoteChart() {
  return createElement('button', { type: 'button' }, 'Open chart')
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  class VisibleIntersectionObserver {
    private readonly callback: IntersectionObserverCallback
    constructor(callback: IntersectionObserverCallback) {
      this.callback = callback
    }
    observe(element: Element): void {
      this.callback(
        [{ isIntersecting: true, intersectionRatio: 1, target: element } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      )
    }
    unobserve(): void {}
    disconnect(): void {}
    takeRecords(): IntersectionObserverEntry[] {
      return []
    }
  }
  vi.stubGlobal('IntersectionObserver', VisibleIntersectionObserver)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function mount(element: ReactNode): Promise<{
  readonly host: HTMLDivElement
  readonly root: Root
  readonly unmount: () => Promise<void>
}> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => {
    root.render(element)
  })
  return {
    host,
    root,
    unmount: async () => {
      await act(async () => {
        root.unmount()
      })
      host.remove()
    },
  }
}

async function clickAndSettle(target: Element | null): Promise<void> {
  expect(target).toBeTruthy()
  await act(async () => {
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30))
  })
}

function interactionsFor(sink: ReturnType<typeof memorySink>, widgetId: string): readonly FoggleEvent[] {
  return sink.events.filter(
    (event) => event.event === '$interaction' && event.properties?.widget === widgetId,
  )
}

function ManualInteractionProbe(props: {
  readonly widgetId: string
  readonly meta?: Record<string, unknown>
}) {
  const runtime = useFoggleRuntime()
  return createElement('button', {
    type: 'button',
    'data-manual-probe': props.widgetId,
    onClick: () => runtime?.recordInteraction(props.widgetId, 'click', 0, props.meta),
  })
}

describe('widget timing auto-stamp on $interaction', () => {
  it('stamps known widget, load_ms, render_ms, and dwell_ms onto a slot click', async () => {
    const sink = memorySink()
    const mounted = await mount(
      createElement(
        FoggleProvider,
        {
          config,
          userId: 'user-1',
          storage: memoryStorage(),
          sinks: [sink as FoggleSink],
          consent: true,
          autoTrack: true,
          vitals: false,
          flushIntervalMs: 10,
          initialLocation: '/wallet',
          loadWidget: () =>
            new Promise((resolve) => {
              setTimeout(() => resolve(RemoteChart), 25)
            }),
        },
        createElement(
          FoggleSlot,
          { name: 'home', components: { 'wallet.balance': Wallet } },
        ),
      ),
    )

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 80))
    })

    const loadEvent = sink.events.find(
      (event) => event.event === '$load' && event.properties?.widget === 'remote.chart',
    )
    expect(loadEvent).toBeDefined()
    expect(typeof loadEvent?.properties?.load_ms).toBe('number')

    await clickAndSettle(mounted.host.querySelector('[data-foggle-widget="remote.chart"] button'))

    const interaction = interactionsFor(sink, 'remote.chart').find(
      (event) => event.properties?.interaction_type === 'click',
    )
    expect(interaction).toBeDefined()
    const properties = interaction?.properties ?? {}
    expect(properties.widget).toBe('remote.chart')
    expect(properties.load_ms).toBe(loadEvent?.properties?.load_ms)
    expect(typeof properties.render_ms).toBe('number')
    expect(typeof properties.dwell_ms).toBe('number')
    expect(Number(properties.dwell_ms)).toBeGreaterThanOrEqual(0)

    const inspectorNames = metadataFields(interaction!).map((entry) => entry.name)
    expect(inspectorNames).toEqual(expect.arrayContaining(['widget', 'load_ms', 'render_ms', 'dwell_ms']))

    await mounted.unmount()
  })

  it('stamps only available timing and still emits the interaction', async () => {
    const sink = memorySink()
    const mounted = await mount(
      createElement(
        FoggleProvider,
        {
          config,
          userId: 'user-1',
          storage: memoryStorage(),
          sinks: [sink],
          consent: true,
          autoTrack: { detail: true, dwell: false },
          vitals: false,
          flushIntervalMs: 10,
          initialLocation: '/wallet',
        },
        createElement(FoggleSlot, { id: 'wallet.balance', component: Wallet }),
      ),
    )

    await clickAndSettle(mounted.host.querySelector('[data-foggle-widget="wallet.balance"] button'))
    const interaction = interactionsFor(sink, 'wallet.balance').find(
      (event) => event.properties?.interaction_type === 'click',
    )
    expect(interaction).toBeDefined()
    expect(interaction?.properties?.widget).toBe('wallet.balance')
    expect(interaction?.properties).not.toHaveProperty('load_ms')
    expect(interaction?.properties).not.toHaveProperty('dwell_ms')
    expect(typeof interaction?.properties?.render_ms).toBe('number')

    await mounted.unmount()
  })

  it('keeps explicit caller timing from flatInteractionMeta', async () => {
    const sink = memorySink()
    const mounted = await mount(
      createElement(
        FoggleProvider,
        {
          config,
          userId: 'user-1',
          storage: memoryStorage(),
          sinks: [sink],
          consent: true,
          autoTrack: true,
          vitals: false,
          flushIntervalMs: 10,
          initialLocation: '/wallet',
        },
        createElement(FoggleSlot, { id: 'wallet.balance', component: Wallet }),
        createElement(ManualInteractionProbe, {
          widgetId: 'wallet.balance',
          meta: { load_ms: 11, render_ms: 12, dwell_ms: 13 },
        }),
      ),
    )

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    await clickAndSettle(mounted.host.querySelector('[data-manual-probe="wallet.balance"]'))

    const interaction = interactionsFor(sink, 'wallet.balance').find(
      (event) => event.properties?.interaction_type === 'click' && event.properties?.source !== 'auto',
    )
    expect(interaction).toBeDefined()
    expect(interaction?.properties?.load_ms).toBe(11)
    expect(interaction?.properties?.render_ms).toBe(12)
    expect(interaction?.properties?.dwell_ms).toBe(13)

    await mounted.unmount()
  })
})
