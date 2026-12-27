/**
 * @vitest-environment happy-dom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { STORAGE_KEYS, memorySink, memoryStorage } from '@foggle/core'
import type { FoggleEvent, FoggleSink } from '@foggle/core'
import type { FoggleConfig, StatsMap } from '@foggle/web'
import { FoggleProvider } from '../src/provider.js'
import { FoggleSlot } from '../src/slot.js'
import { useFoggleRuntime } from '../src/context.js'

const EVENTS_KEY = 'foggle:events:v1'

const config: FoggleConfig = {
  version: 1,
  widgets: [
    {
      id: 'wallet.balance',
      slot: 'home',
      order: 0,
      label: 'Wallet balance',
      description: 'Balance and actions',
    },
  ],
  ranking: { explorationRate: 0 },
}

const CORE_KEYS = [
  'widget',
  'slot',
  'position',
  'interaction_type',
  'route',
  'profile',
  'bucket',
] as const

function Wallet() {
  return createElement(
    'button',
    { type: 'button', role: 'switch', 'data-action': 'wallet.open' },
    createElement('input', {
      defaultValue: 'secret@example.com',
      'aria-label': 'Account email',
    }),
    'Open wallet',
  )
}

function localStorageSink(): FoggleSink {
  return {
    send(batch) {
      const stored = JSON.parse(localStorage.getItem(EVENTS_KEY) ?? '[]') as FoggleEvent[]
      localStorage.setItem(EVENTS_KEY, JSON.stringify([...stored, ...batch]))
    },
  }
}

function isFlatPrimitive(value: unknown): boolean {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
}

async function mountTrackedSlot(options: {
  readonly autoTrack: { detail: true; env: true } | { keyboard: true }
  readonly sinks: readonly FoggleSink[]
  readonly storage?: ReturnType<typeof memoryStorage>
}): Promise<{
  readonly host: HTMLDivElement
  readonly unmount: () => void
}> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  root.render(
    createElement(
      FoggleProvider,
      {
        config,
        userId: 'user-1',
        storage: options.storage ?? memoryStorage(),
        sinks: [...options.sinks],
        consent: true,
        autoTrack: options.autoTrack,
        vitals: false,
        flushIntervalMs: 20,
        initialLocation: '/wallet',
      },
      createElement(FoggleSlot, { id: 'wallet.balance', component: Wallet }),
    ),
  )
  await new Promise((resolve) => setTimeout(resolve, 40))
  return {
    host,
    unmount: () => {
      root.unmount()
      host.remove()
    },
  }
}

describe('autoTrack detail and env propagation', () => {
  it('writes rich flat auto-track properties into $interaction events and localStorage', async () => {
    localStorage.removeItem(EVENTS_KEY)
    const sink = memorySink()
    const mounted = await mountTrackedSlot({
      autoTrack: { detail: true, env: true },
      sinks: [sink, localStorageSink()],
    })
    const input = mounted.host.querySelector('input')
    input?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 60))

    const interaction = sink.events.find((event) => event.event === '$interaction')
    expect(interaction).toBeDefined()
    const properties = interaction?.properties ?? {}
    expect(properties.widget).toBe('wallet.balance')
    expect(properties.slot).toBe('home')
    expect(properties.position).toBe(0)
    expect(properties.interaction_type).toBe('click')
    expect(typeof properties.route).toBe('string')
    expect(typeof properties.profile).toBe('string')
    expect(properties.bucket === 'treatment' || properties.bucket === 'holdout').toBe(true)
    expect(properties.source).toBe('auto')
    expect(properties.element).toBe('button')
    expect(properties.role).toBe('switch')
    expect(properties.action).toBe('wallet.open')
    expect(properties.widgetName).toBe('Wallet balance')
    expect(properties.component).toBe('Wallet')
    expect(properties.description).toBe('Balance and actions')
    expect(typeof properties.userAgent).toBe('string')
    expect(typeof properties.platform).toBe('string')
    expect(typeof properties.language).toBe('string')
    expect(typeof properties.viewport).toBe('string')
    expect(String(properties.viewport)).toMatch(/^\d+x\d+$/)
    expect(typeof properties.url).toBe('string')
    expect(String(properties.url).includes('?')).toBe(false)
    expect(Object.values(properties).every(isFlatPrimitive)).toBe(true)
    expect(JSON.stringify(properties).includes('secret@example.com')).toBe(false)
    expect(properties).not.toHaveProperty('value')
    expect(properties).not.toHaveProperty('text')

    const stored = JSON.parse(localStorage.getItem(EVENTS_KEY) ?? '[]') as FoggleEvent[]
    const storedInteraction = stored.find((event) => event.event === '$interaction')
    expect(storedInteraction?.properties).toEqual(properties)
    CORE_KEYS.forEach((key) => {
      expect(storedInteraction?.properties?.[key]).toBe(properties[key])
    })

    mounted.unmount()
    localStorage.removeItem(EVENTS_KEY)
  })

  it('keeps core $interaction fields when meta tries to overwrite them', async () => {
    const sink = memorySink()
    const storage = memoryStorage()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    function Probe() {
      const runtime = useFoggleRuntime()
      return createElement('button', {
        type: 'button',
        onClick: () => {
          runtime?.recordInteraction('wallet.balance', 'click', 0, {
            widget: 'forged.widget',
            slot: 'forged.slot',
            position: 99,
            interaction_type: 'forged',
            route: '/forged',
            profile: 'forged-profile',
            bucket: 'holdout',
            source: 'auto',
            element: 'button',
            value: 'secret@example.com',
            detail: { action: 'wallet.open', text: 'typed secret' },
            env: { viewport: { width: 800, height: 600 }, url: 'https://example.com/wallet?token=secret' },
          })
        },
      })
    }

    root.render(
      createElement(
        FoggleProvider,
        {
          config,
          userId: 'user-1',
          storage,
          sinks: [sink],
          consent: true,
          autoTrack: false,
          vitals: false,
          flushIntervalMs: 20,
          initialLocation: '/wallet',
        },
        createElement(Probe),
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 40))
    host.querySelector('button')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 60))

    const interaction = sink.events.find((event) => event.event === '$interaction')
    const properties = interaction?.properties ?? {}
    expect(properties.widget).toBe('wallet.balance')
    expect(properties.slot).toBe('home')
    expect(properties.position).toBe(0)
    expect(properties.interaction_type).toBe('click')
    expect(properties.route).not.toBe('/forged')
    expect(properties.profile).not.toBe('forged-profile')
    expect(properties.bucket).not.toBe('holdout')
    expect(properties.source).toBe('auto')
    expect(properties.element).toBe('button')
    expect(properties.action).toBe('wallet.open')
    expect(properties.viewport).toBe('800x600')
    expect(properties.url).toBe('https://example.com/wallet')
    expect(properties).not.toHaveProperty('value')
    expect(properties).not.toHaveProperty('text')
    expect(JSON.stringify(properties).includes('secret@example.com')).toBe(false)
    expect(JSON.stringify(properties).includes('typed secret')).toBe(false)
    expect(Object.values(properties).every(isFlatPrimitive)).toBe(true)

    root.unmount()
    host.remove()
  })

  it('still uses meta.key so Space does not rank and Enter does', async () => {
    const sink = memorySink()
    const storage = memoryStorage()
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)

    function Probe() {
      const runtime = useFoggleRuntime()
      return createElement(
        'div',
        null,
        createElement('button', {
          type: 'button',
          'data-rank': 'space',
          onClick: () => {
            runtime?.recordInteraction('wallet.balance', 'keydown', 0, { key: ' ' })
          },
        }),
        createElement('button', {
          type: 'button',
          'data-rank': 'enter',
          onClick: () => {
            runtime?.recordInteraction('wallet.balance', 'keydown', 0, { key: 'Enter' })
          },
        }),
      )
    }

    root.render(
      createElement(
        FoggleProvider,
        {
          config: { ...config, ranking: { explorationRate: 0 }, cadence: { mode: 'live' } },
          userId: 'user-1',
          storage,
          sinks: [sink],
          consent: true,
          autoTrack: false,
          vitals: false,
          flushIntervalMs: 20,
        },
        createElement(Probe),
      ),
    )
    await new Promise((resolve) => setTimeout(resolve, 40))
    host.querySelector('[data-rank="space"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
    const afterSpace = storage.get<StatsMap>(STORAGE_KEYS.stats)
    host.querySelector('[data-rank="enter"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await new Promise((resolve) => setTimeout(resolve, 40))
    const afterEnter = storage.get<StatsMap>(STORAGE_KEYS.stats)

    const spaceEvent = sink.events.find(
      (event) => event.event === '$interaction' && event.properties?.key === ' ',
    )
    const enterEvent = sink.events.find(
      (event) => event.event === '$interaction' && event.properties?.key === 'Enter',
    )
    expect(spaceEvent).toBeDefined()
    expect(enterEvent).toBeDefined()
    expect(afterSpace?.['wallet.balance']?.interactions).toBe(1)
    expect(afterSpace?.['wallet.balance']?.signals?.enter?.count ?? 0).toBe(0)
    expect(afterSpace?.['wallet.balance']?.signals?.space?.count ?? 0).toBe(1)
    expect(afterEnter?.['wallet.balance']?.signals?.enter?.count ?? 0).toBe(1)

    root.unmount()
    host.remove()
  })
})
