/**
 * @vitest-environment happy-dom
 */
import { act, createElement } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { STORAGE_KEYS, memorySink, memoryStorage, utf8Bytes } from '@foggle/core'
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
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' || value === null
}

const FLUSH_INTERVAL_MS = 20

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function renderAndSettle(root: Root, element: ReactNode): Promise<void> {
  await act(async () => {
    root.render(element)
  })
}

async function clickAndFlushEvents(target: Element | null | undefined): Promise<void> {
  expect(target).toBeTruthy()
  await act(async () => {
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(FLUSH_INTERVAL_MS)
  })
}

async function unmountRoot(root: Root, host: HTMLElement): Promise<void> {
  await act(async () => {
    root.unmount()
  })
  host.remove()
}

async function mountTrackedSlot(options: {
  readonly autoTrack: { detail: true; env: true } | { keyboard: true }
  readonly sinks: readonly FoggleSink[]
  readonly storage?: ReturnType<typeof memoryStorage>
}): Promise<{
  readonly host: HTMLDivElement
  readonly unmount: () => Promise<void>
}> {
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await renderAndSettle(
    root,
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
          flushIntervalMs: FLUSH_INTERVAL_MS,
          initialLocation: '/wallet',
        },
        createElement(FoggleSlot, { id: 'wallet.balance', component: Wallet }),
      ),
  )
  return {
    host,
    unmount: () => unmountRoot(root, host),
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
    await clickAndFlushEvents(input)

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
    expect(properties.element).toBe('input')
    expect(properties.role).toBe('textbox')
    expect(properties.input_type).toBe('text')
    expect(properties.accessible_label).toBe('Account email')
    expect(properties.widgetName).toBe('Wallet balance')
    expect(properties).not.toHaveProperty('description')
    expect(properties).not.toHaveProperty('userAgent')
    expect(
      properties.platform === undefined ||
        ['macos', 'windows', 'linux', 'ios', 'android', 'chromeos', 'other'].includes(String(properties.platform)),
    ).toBe(true)
    expect(properties).not.toHaveProperty('viewport')
    expect(typeof properties.event_name).toBe('string')
    expect(typeof properties.object).toBe('string')
    expect(properties.action).toBe('clicked')
    expect(typeof properties.surface_hierarchy).toBe('string')
    expect(typeof properties.page_path).toBe('string')
    expect(typeof properties.mobile).toBe('boolean')
    expect(typeof properties.device_class).toBe('string')
    expect(typeof properties.viewport_bucket).toBe('string')
    expect(typeof properties.page_url).toBe('string')
    expect(String(properties.page_url).includes('?')).toBe(false)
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

    await mounted.unmount()
    localStorage.removeItem(EVENTS_KEY)
  })

  it('attaches ambient context and taxonomy to slot navigation events', async () => {
    document.title = 'Wallet studio'
    const sink = memorySink()
    const mounted = await mountTrackedSlot({
      autoTrack: { detail: true, env: true },
      sinks: [sink],
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(FLUSH_INTERVAL_MS)
    })
    const navigation = sink.events.find((event) => event.event === '$navigation')
    expect(navigation).toBeDefined()
    expect(typeof navigation?.properties?.device_class).toBe('string')
    expect(typeof navigation?.properties?.page_path).toBe('string')
    expect(navigation?.properties?.page_title).toBe('Wallet studio')
    expect(typeof navigation?.properties?.event_name).toBe('string')
    expect(navigation?.properties?.action).toBe('navigated')
    expect(typeof navigation?.properties?.surface_hierarchy).toBe('string')
    expect(typeof navigation?.properties?.mobile).toBe('boolean')
    expect(navigation?.properties).not.toHaveProperty('userAgent')
    expect(navigation?.properties).not.toHaveProperty('context')
    expect(typeof navigation?.session).toBe('string')
    await mounted.unmount()
  })

  it.each([
    ['studio/lab/demo', 'studio/lab/demo'],
    [['studio', 'lab', 'demo'], 'studio/lab/demo'],
    ['Invalid Surface', 'root'],
    [['studio', ''], 'root'],
  ] as const)('serializes React surface metadata %j as %s', async (surfaceHierarchy, expected) => {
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
            surface_hierarchy: surfaceHierarchy,
          })
        },
      })
    }

    await renderAndSettle(
      root,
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
            flushIntervalMs: FLUSH_INTERVAL_MS,
            initialLocation: '/wallet',
          },
          createElement(Probe),
        ),
    )
    await clickAndFlushEvents(host.querySelector('button'))

    const interaction = sink.events.find((event) => event.event === '$interaction')
    expect(interaction?.properties?.surface_hierarchy).toBe(expected)
    expect(Object.values(interaction?.properties ?? {}).every(isFlatPrimitive)).toBe(true)

    await unmountRoot(root, host)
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

    await renderAndSettle(
      root,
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
            flushIntervalMs: FLUSH_INTERVAL_MS,
            initialLocation: '/wallet',
          },
          createElement(Probe),
        ),
    )
    await clickAndFlushEvents(host.querySelector('button'))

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
    expect(properties.action).toBe('clicked')
    expect(properties.object_detail).toBe('wallet.open')
    expect(properties).not.toHaveProperty('viewport')
    expect(properties.url).toBe('https://example.com/wallet')
    expect(properties).not.toHaveProperty('value')
    expect(properties).not.toHaveProperty('text')
    expect(JSON.stringify(properties).includes('secret@example.com')).toBe(false)
    expect(JSON.stringify(properties).includes('typed secret')).toBe(false)
    expect(Object.values(properties).every(isFlatPrimitive)).toBe(true)

    await unmountRoot(root, host)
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

    await renderAndSettle(
      root,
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
            flushIntervalMs: FLUSH_INTERVAL_MS,
          },
          createElement(Probe),
        ),
    )
    await clickAndFlushEvents(host.querySelector('[data-rank="space"]'))
    const afterSpace = storage.get<StatsMap>(STORAGE_KEYS.stats)
    await clickAndFlushEvents(host.querySelector('[data-rank="enter"]'))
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

    await unmountRoot(root, host)
  })
})

async function recordManualInteraction(
  meta: Record<string, unknown>,
): Promise<FoggleEvent | undefined> {
  const sink = memorySink()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)

  function Probe() {
    const runtime = useFoggleRuntime()
    return createElement('button', {
      type: 'button',
      onClick: () => {
        runtime?.recordInteraction('wallet.balance', 'click', 0, meta)
      },
    })
  }

  await renderAndSettle(
    root,
      createElement(
        FoggleProvider,
        {
          config,
          userId: 'user-1',
          storage: memoryStorage(),
          sinks: [sink],
          consent: true,
          autoTrack: false,
          vitals: false,
          flushIntervalMs: FLUSH_INTERVAL_MS,
          initialLocation: '/wallet',
        },
        createElement(Probe),
      ),
  )
  await clickAndFlushEvents(host.querySelector('button'))
  const interaction = sink.events.find((event) => event.event === '$interaction')
  await unmountRoot(root, host)
  return interaction
}

async function recordManualInteractions(
  metadataList: readonly Record<string, unknown>[],
): Promise<readonly (FoggleEvent | undefined)[]> {
  const [first, ...remaining] = metadataList
  if (!first) return []
  const interaction = await recordManualInteraction(first)
  return [interaction, ...(await recordManualInteractions(remaining))]
}

describe('interaction meta allowlist and wire safety', () => {
  it('drops unrecognized meta keys and keeps the 13 auto-track keys', async () => {
    const interaction = await recordManualInteraction({
      source: 'manual',
      element: 'button',
      role: 'switch',
      action: 'wallet.open',
      widgetName: 'Wallet balance',
      component: 'Wallet',
      description: 'Balance and actions',
      userAgent: 'test-agent',
      platform: 'test-platform',
      language: 'en',
      viewport: '800x600',
      url: 'https://example.com/wallet',
      key: 'Enter',
      Password: 'secret-password',
      PASSWORD: 'secret-password',
      apiKey: 'secret-api-key',
      accessToken: 'secret-token',
      creditCard: '4111111111111111',
      ssn: '123-45-6789',
      customKey: 'should-drop',
      detail: { Text: 'typed secret', note: 'private note', action: 'wallet.open' },
    })
    const properties = interaction?.properties ?? {}
    expect(interaction).toBeDefined()
    expect(properties.source).toBe('manual')
    expect(properties.element).toBe('button')
    expect(properties.role).toBe('switch')
    expect(properties.action).toBe('clicked')
    expect(properties.object_detail).toBe('wallet.open')
    expect(properties.widgetName).toBe('Wallet balance')
    expect(properties.component).toBe('Wallet')
    expect(properties).not.toHaveProperty('description')
    expect(properties).not.toHaveProperty('userAgent')
    expect(
      properties.platform === undefined ||
        ['macos', 'windows', 'linux', 'ios', 'android', 'chromeos', 'other'].includes(String(properties.platform)),
    ).toBe(true)
    expect(properties).not.toHaveProperty('viewport')
    expect(typeof properties.page_path).toBe('string')
    expect(typeof properties.event_name).toBe('string')
    expect(properties.url).toBe('https://example.com/wallet')
    expect(properties.key).toBe('Enter')
    expect(properties).not.toHaveProperty('Password')
    expect(properties).not.toHaveProperty('PASSWORD')
    expect(properties).not.toHaveProperty('apiKey')
    expect(properties).not.toHaveProperty('accessToken')
    expect(properties).not.toHaveProperty('creditCard')
    expect(properties).not.toHaveProperty('ssn')
    expect(properties).not.toHaveProperty('customKey')
    expect(properties).not.toHaveProperty('Text')
    expect(properties).not.toHaveProperty('note')
    expect(JSON.stringify(properties).includes('secret-password')).toBe(false)
    expect(JSON.stringify(properties).includes('typed secret')).toBe(false)
  })

  it('keeps only non-character control keys on $interaction properties', async () => {
    const dropped = await recordManualInteraction({ key: 'S', source: 'manual' })
    expect(dropped).toBeDefined()
    expect(dropped?.properties?.source).toBe('manual')
    expect(dropped?.properties).not.toHaveProperty('key')

    const keptKeys = ['Enter', ' ', 'Escape', 'Tab', 'ArrowDown'] as const
    const kept = await recordManualInteractions(
      keptKeys.map((key) => ({ key, source: 'manual' })),
    )
    kept.forEach((event, index) => {
      expect(event?.properties?.key).toBe(keptKeys[index])
      expect(event?.properties?.source).toBe('manual')
    })
  })

  it('strips control and bidi characters and still delivers oversized $interaction events', async () => {
    const stripped = await recordManualInteraction({
      source: 'man\u0000ual',
      widgetName: 'Wallet\u202E balance',
      element: 'but\u0007ton',
    })
    expect(stripped).toBeDefined()
    expect(stripped?.properties?.source).toBe('manual')
    expect(stripped?.properties?.widgetName).toBe('Wallet balance')
    expect(stripped?.properties?.element).toBe('button')
    expect(stripped?.properties?.widget).toBe('wallet.balance')

    const longValue = '"'.repeat(400)
    const oversized = await recordManualInteraction({
      source: longValue,
      element: longValue,
      role: longValue,
      action: longValue,
      widgetName: longValue,
      component: longValue,
      description: longValue,
      userAgent: longValue,
      platform: longValue,
      language: longValue,
      viewport: longValue,
      url: `https://example.com/${'x'.repeat(400)}`,
      key: 'Enter',
    })
    const properties = oversized?.properties ?? {}
    expect(oversized).toBeDefined()
    expect(properties.widget).toBe('wallet.balance')
    expect(properties.slot).toBe('home')
    expect(properties.position).toBe(0)
    expect(properties.interaction_type).toBe('click')
    expect(properties.interacted).toBe(true)
    expect(typeof properties.route).toBe('string')
    expect(typeof properties.profile).toBe('string')
    expect(typeof properties.bucket).toBe('string')
    expect(Object.keys(properties).length).toBeLessThanOrEqual(32)
    expect(utf8Bytes(JSON.stringify(properties))).toBeLessThanOrEqual(4096)
  })

  it('keeps only sanitized http and https urls and strips matrix path params', async () => {
    const dropped = await recordManualInteractions(
      [
        'data:text/html,secret',
        'javascript:alert(1)',
        'blob:https://app.example.com/uuid',
      ].map((url) => ({ url, source: 'manual' })),
    )
    dropped.forEach((event) => {
      expect(event).toBeDefined()
      expect(event?.properties?.source).toBe('manual')
      expect(event?.properties).not.toHaveProperty('url')
    })

    const kept = await recordManualInteraction({
      source: 'manual',
      url: 'https://user:pass@app.example.com/path;jsessionid=123/next;v=1?token=secret#frag',
    })
    expect(kept?.properties?.url).toBe('https://app.example.com/path/next')
    expect(kept?.properties?.source).toBe('manual')
  })
})
