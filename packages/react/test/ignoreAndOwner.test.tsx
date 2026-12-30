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
