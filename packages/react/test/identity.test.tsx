/**
 * @vitest-environment happy-dom
 */
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import { STORAGE_KEYS, memorySink, memoryStorage } from '@foggle/core'
import type { FoggleEvent } from '@foggle/core'
import type { FoggleConfig } from '@foggle/web'
import { FoggleProvider } from '../src/provider.js'
import { useFoggleRuntime } from '../src/context.js'

const USER_SIG = `1700000000.${'ab'.repeat(32)}`

const config: FoggleConfig = {
  version: 1,
  widgets: [{ id: 'hero', slot: 'home', order: 0 }],
  ranking: { explorationRate: 0 },
}

async function renderProvider(props: Record<string, unknown>): Promise<{
  readonly sink: ReturnType<typeof memorySink>
  readonly storage: ReturnType<typeof memoryStorage>
  readonly sessionStore: ReturnType<typeof memoryStorage>
  readonly unmount: () => void
}> {
  const sink = memorySink()
  const storage = memoryStorage()
  const sessionStore = memoryStorage()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  root.render(
    createElement(FoggleProvider, {
      config,
      userId: 'local-user',
      storage,
      sessionStorage: sessionStore,
      sinks: [sink],
      consent: true,
      initialLocation: '/home',
      autoTrack: false,
      vitals: false,
      flushIntervalMs: 20,
      children: createElement('span', null, 'ready'),
      ...props,
    }),
  )
  await new Promise((resolve) => setTimeout(resolve, 60))
  return {
    sink,
    storage,
    sessionStore,
    unmount: () => {
      root.unmount()
      host.remove()
    },
  }
}

function navigationEvents(events: readonly FoggleEvent[]): readonly FoggleEvent[] {
  return events.filter((event) => event.event === '$navigation')
}

describe('FoggleProvider identity stitching', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  it('does not copy userId into event user by default', async () => {
    const rendered = await renderProvider({})
    try {
      const events = navigationEvents(rendered.sink.events)
      expect(events.length).toBeGreaterThan(0)
      expect(events.every((event) => event.user === undefined)).toBe(true)
      expect(events.every((event) => event.userSig === undefined)).toBe(true)
      expect(events.every((event) => typeof event.anon === 'string' && event.anon.startsWith('a_'))).toBe(
        true,
      )
    } finally {
      rendered.unmount()
    }
  })

  it('emits userId as user only when sendUserIdAsIdentity is true', async () => {
    const rendered = await renderProvider({ sendUserIdAsIdentity: true })
    try {
      const events = navigationEvents(rendered.sink.events)
      expect(events.every((event) => event.user === 'local-user')).toBe(true)
    } finally {
      rendered.unmount()
    }
  })

  it('emits signedInUserId and signedInUserSig when consent is explicit', async () => {
    const rendered = await renderProvider({
      signedInUserId: 'signed-in-1',
      signedInUserSig: USER_SIG,
    })
    try {
      const identify = rendered.sink.events.find((event) => event.event === '$identify')
      const navigation = navigationEvents(rendered.sink.events)
      expect(identify?.user).toBe('signed-in-1')
      expect(identify?.userSig).toBe(USER_SIG)
      expect(navigation.every((event) => event.user === 'signed-in-1')).toBe(true)
      expect(navigation.every((event) => event.userSig === USER_SIG)).toBe(true)
      expect(JSON.stringify(rendered.storage.get(STORAGE_KEYS.anon))).not.toContain('signed-in-1')
      expect(JSON.stringify(rendered.storage.get(STORAGE_KEYS.anon))).not.toContain(USER_SIG)
    } finally {
      rendered.unmount()
    }
  })

  it('exposes identify and reset on the runtime and rotates session on reset', async () => {
    const sink = memorySink()
    const storage = memoryStorage()
    const sessionStore = memoryStorage()
    const seen: { session?: string; reset?: () => void } = {}
    function Probe() {
      const runtime = useFoggleRuntime()
      seen.session = runtime?.session
      seen.reset = runtime?.reset
      return createElement('span', {
        'data-identify': typeof runtime?.identify === 'function' ? 'yes' : 'no',
        'data-reset': typeof runtime?.reset === 'function' ? 'yes' : 'no',
      })
    }
    const host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    root.render(
      createElement(FoggleProvider, {
        config,
        userId: 'local-user',
        storage,
        sessionStorage: sessionStore,
        sinks: [sink],
        consent: true,
        autoTrack: false,
        vitals: false,
        flushIntervalMs: 20,
        children: createElement(Probe),
      }),
    )
    await new Promise((resolve) => setTimeout(resolve, 40))
    const firstSession = sessionStore.get<string>(STORAGE_KEYS.session)
    expect(host.innerHTML).toContain('data-identify="yes"')
    expect(host.innerHTML).toContain('data-reset="yes"')
    expect(firstSession).toMatch(/^s_/)
    seen.reset?.()
    await new Promise((resolve) => setTimeout(resolve, 40))
    const nextSession = sessionStore.get<string>(STORAGE_KEYS.session)
    expect(nextSession).toMatch(/^s_/)
    expect(nextSession).not.toBe(firstSession)
    expect(storage.get(STORAGE_KEYS.anon)).toMatch(/^a_/)
    root.unmount()
    host.remove()
  })
})
