/**
 * @vitest-environment happy-dom
 */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { memorySink, memoryStorage } from '@foggle/core'
import type { FoggleConfig } from '@foggle/web'
import { FoggleIgnore } from '../src/ignore.js'
import { FoggleProvider } from '../src/provider.js'
import { FoggleSlot } from '../src/slot.js'
import { useFoggleRuntime } from '../src/context.js'

const config: FoggleConfig = {
  version: 1,
  widgets: [
    { id: 'checkout', slot: 'main', order: 0, label: 'Checkout' },
    { id: 'help', slot: 'main', order: 1, label: 'Help' },
  ],
  ranking: { explorationRate: 0 },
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

describe('<FoggleIgnore> and owner inheritance', () => {
  it('suppresses automatic clicks inside <FoggleIgnore> and inherits/overrides owner across slots', async () => {
    const sink = memorySink()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    function ManualProbe() {
      const runtime = useFoggleRuntime()
      return createElement(
        'button',
        {
          id: 'manual-slot-btn',
          type: 'button',
          onClick: () => runtime?.recordInteraction('checkout', 'manual_submit', 0),
        },
        'Submit',
      )
    }

    await act(async () => {
      root.render(
        createElement(
          FoggleProvider,
          {
            config,
            userId: 'user-1',
            owner: 'commerce/platform',
            storage: memoryStorage(),
            sinks: [sink],
            consent: true,
            autoTrack: true,
            vitals: false,
            flushIntervalMs: 10,
            initialLocation: '/checkout',
          },
          createElement(
            FoggleSlot,
            { id: 'checkout', owner: 'commerce/checkout-pod' },
            createElement(ManualProbe),
            createElement(
              FoggleIgnore,
              null,
              createElement('button', { id: 'secret-btn', type: 'button', 'data-action': 'card.cvv' }, 'CVV'),
            ),
          ),
          createElement(
            FoggleSlot,
            { id: 'help' },
            createElement('button', { id: 'help-btn', type: 'button', 'data-action': 'help.open' }, 'Help'),
          ),
        ),
      )
    })

    await act(async () => {
      host.querySelector('#secret-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      host.querySelector('#help-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      host.querySelector('#manual-slot-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })

    const interactions = sink.events.filter((event) => event.event === '$interaction')
    expect(interactions.some((event) => event.properties?.action === 'card.cvv')).toBe(false)
    const helpClick = interactions.find((event) => event.properties?.widget === 'help')
    expect(helpClick?.properties?.owner).toBe('commerce/platform')
    const manualCheckout = interactions.find((event) => event.properties?.interaction_type === 'manual_submit')
    expect(manualCheckout?.properties?.owner).toBe('commerce/checkout-pod')

    await act(async () => {
      root.unmount()
    })
    host.remove()
  })
})

describe('<FoggleIgnore> slot suppression and dwell reset', () => {
  async function renderTree(children: ReturnType<typeof createElement>, sink = memorySink()) {
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    await act(async () => {
      root.render(
        createElement(
          FoggleProvider,
          {
            config,
            userId: 'user-1',
            owner: 'commerce/platform',
            storage: memoryStorage(),
            sinks: [sink],
            consent: true,
            autoTrack: true,
            vitals: false,
            flushIntervalMs: 10,
            initialLocation: '/checkout',
          },
          children,
        ),
      )
    })
    return { host, root, sink }
  }

  it('suppresses <FoggleSlot> impressions and dwell inside <FoggleIgnore>', async () => {
    const { host, root, sink } = await renderTree(
      createElement(
        FoggleIgnore,
        null,
        createElement(FoggleSlot, { id: 'checkout' }, createElement('button', { type: 'button' }, 'Pay')),
      ),
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200))
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    const automatic = sink.events.filter((event) => event.event === '$impression' || (event.properties?.interaction_type === 'dwell' && event.properties?.widget !== undefined))
    expect(automatic).toEqual([])
    expect(host.querySelector('[data-foggle-ignore]')).not.toBeNull()
    expect(host.querySelector('span[data-foggle-ignore]')?.getAttribute('style')).toContain('display: contents')
    await act(async () => {
      root.unmount()
    })
    host.remove()
  })

  it('marks FoggleSlot autoTrack={false} as an ignore zone and skips impressions', async () => {
    const { host, root, sink } = await renderTree(
      createElement(FoggleSlot, { id: 'checkout', autoTrack: false }, createElement('button', { type: 'button' }, 'Pay')),
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200))
    })
    expect(host.querySelector('[data-foggle-slot]')?.getAttribute('data-foggle-ignore')).toBe('')
    expect(sink.events.filter((event) => event.event === '$impression')).toEqual([])
    await act(async () => {
      root.unmount()
    })
    host.remove()
  })

  it('keeps capturing clicks after reset() while consent stays granted', async () => {
    function ResetProbe() {
      const runtime = useFoggleRuntime()
      return createElement(
        'div',
        null,
        createElement(
          'button',
          { id: 'reset-btn', type: 'button', onClick: () => runtime?.reset() },
          'Reset',
        ),
        createElement(
          'button',
          { id: 'after-reset-btn', type: 'button', 'data-action': 'checkout.after-reset' },
          'After reset',
        ),
      )
    }
    const { host, root, sink } = await renderTree(
      createElement(FoggleSlot, { id: 'checkout' }, createElement(ResetProbe)),
    )
    await act(async () => {
      host.querySelector('#reset-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await act(async () => {
      host.querySelector('#after-reset-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    const afterResetClicks = sink.events.filter(
      (event) => event.event === '$interaction' && event.properties?.object_detail === 'checkout.after-reset',
    )
    expect(afterResetClicks).toHaveLength(1)
    await act(async () => {
      root.unmount()
    })
    host.remove()
  })

  it('clears dwell accumulators synchronously when resetIdentity runs', async () => {
    function ResetProbe() {
      const runtime = useFoggleRuntime()
      return createElement(
        'button',
        { id: 'reset-btn', type: 'button', onClick: () => runtime?.reset() },
        'Reset',
      )
    }
    const { host, root, sink } = await renderTree(
      createElement(
        FoggleSlot,
        { id: 'checkout' },
        createElement(ResetProbe),
      ),
    )
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200))
      host.querySelector('#reset-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await act(async () => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const dwell = sink.events.filter((event) => event.properties?.interaction_type === 'dwell')
    expect(dwell.some((event) => event.properties?.dwell_duration_bucket === '1_to_3s')).toBe(false)
    expect(dwell.every((event) => Number(event.properties?.value ?? 0) < 1000)).toBe(true)
    await act(async () => {
      root.unmount()
    })
    host.remove()
  })
})
