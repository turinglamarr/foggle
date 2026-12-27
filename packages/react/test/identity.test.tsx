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
import type { FoggleRuntime } from '../src/context.js'

const USER_SIG = `1700000000.${'ab'.repeat(32)}`
const USER_SIG_2 = `1700000001.${'cd'.repeat(32)}`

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

  it('clears signed-in identity after reset until signedInUserId changes or identify runs', async () => {
    const rendered = await renderWithRuntime({
      signedInUserId: 'signed-A',
      signedInUserSig: USER_SIG,
    })
    try {
      const firstNav = navigationEvents(rendered.sink.events)[0]
      expect(firstNav?.user).toBe('signed-A')
      expect(firstNav?.userSig).toBe(USER_SIG)
      const firstAnon = firstNav?.anon
      rendered.runtime()?.reset()
      rendered.runtime()?.recordInteraction('hero')
      await rendered.flush()
      const afterReset = rendered.sink.events.filter(
        (event) => event.event === '$interaction' || event.event === '$navigation',
      )
      const postReset = afterReset.filter((event) => event.anon !== firstAnon)
      expect(postReset.length).toBeGreaterThan(0)
      expect(postReset.every((event) => event.user === undefined)).toBe(true)
      expect(postReset.every((event) => event.userSig === undefined)).toBe(true)
      expect(postReset.every((event) => typeof event.anon === 'string' && event.anon.startsWith('a_'))).toBe(
        true,
      )

      rendered.runtime()?.identify({ userId: 'runtime-B', userSig: USER_SIG })
      rendered.runtime()?.recordInteraction('hero', 'click')
      await rendered.flush()
      const afterIdentify = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
      expect(afterIdentify?.user).toBe('runtime-B')
      expect(afterIdentify?.userSig).toBe(USER_SIG)
    } finally {
      rendered.unmount()
    }
  })

  it('restores signed-in identity after reset when signedInUserId changes', async () => {
    const rendered = await renderWithRuntime({
      signedInUserId: 'signed-A',
      signedInUserSig: USER_SIG,
    })
    try {
      rendered.runtime()?.reset()
      await rendered.rerender({
        signedInUserId: 'signed-C',
        signedInUserSig: USER_SIG,
      })
      rendered.runtime()?.recordInteraction('hero')
      await rendered.flush()
      const interaction = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
      expect(interaction?.user).toBe('signed-C')
      expect(interaction?.userSig).toBe(USER_SIG)
    } finally {
      rendered.unmount()
    }
  })

  it('keeps signed-in identity suppressed after reset when only signedInUserSig refreshes', async () => {
    const rendered = await renderWithRuntime({
      signedInUserId: 'signed-A',
      signedInUserSig: USER_SIG,
    })
    try {
      const identifyCount = rendered.sink.events.filter((event) => event.event === '$identify').length
      rendered.runtime()?.reset()
      await rendered.rerender({
        signedInUserId: 'signed-A',
        signedInUserSig: USER_SIG_2,
      })
      rendered.runtime()?.recordInteraction('hero')
      await rendered.flush()
      const laterIdentify = rendered.sink.events.filter((event) => event.event === '$identify')
      const interaction = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
      expect(laterIdentify).toHaveLength(identifyCount)
      expect(interaction?.user).toBeUndefined()
      expect(interaction?.userSig).toBeUndefined()
    } finally {
      rendered.unmount()
    }
  })

  it('keeps signed-in identity suppressed after reset when identify input is invalid', async () => {
    const rendered = await renderWithRuntime({
      signedInUserId: 'signed-A',
      signedInUserSig: USER_SIG,
    })
    try {
      rendered.runtime()?.reset()
      expect(rendered.runtime()?.identify({ userId: 'invalid@email.com' })).toBe(false)
      rendered.runtime()?.recordInteraction('hero')
      await rendered.flush()
      const interaction = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
      expect(interaction?.user).toBeUndefined()
      expect(interaction?.userSig).toBeUndefined()
    } finally {
      rendered.unmount()
    }
  })

  it('clears sendUserIdAsIdentity user after reset until userId changes', async () => {
    const rendered = await renderWithRuntime({ sendUserIdAsIdentity: true, userId: 'local-user' })
    try {
      const firstNav = navigationEvents(rendered.sink.events)[0]
      expect(firstNav?.user).toBe('local-user')
      const firstAnon = firstNav?.anon
      rendered.runtime()?.reset()
      rendered.runtime()?.recordInteraction('hero')
      await rendered.flush()
      const postReset = rendered.sink.events.filter(
        (event) =>
          (event.event === '$interaction' || event.event === '$navigation') && event.anon !== firstAnon,
      )
      expect(postReset.length).toBeGreaterThan(0)
      expect(postReset.every((event) => event.user === undefined)).toBe(true)

      await rendered.rerender({ sendUserIdAsIdentity: true, userId: 'local-user-2' })
      rendered.runtime()?.recordInteraction('hero', 'click')
      await rendered.flush()
      const restored = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
      expect(restored?.user).toBe('local-user-2')
    } finally {
      rendered.unmount()
    }
  })

  it('resets identity when a stable consent function flips without a re-render', async () => {
    const gate: { v: boolean | undefined } = { v: true }
    const consent = (): boolean | undefined => gate.v
    await assertConsentFlipReset(consent, gate, undefined)
    gate.v = true
    await assertConsentFlipReset(consent, gate, false)
  })

  it('rotates sessionId on the next synchronous emit after reset', async () => {
    const rendered = await renderWithRuntime({})
    try {
      rendered.runtime()?.recordInteraction('hero')
      await rendered.flush()
      const before = rendered.sink.events.filter((event) => event.event === '$interaction')[0]?.session
      expect(before).toMatch(/^s_/)
      rendered.runtime()?.reset()
      rendered.runtime()?.recordInteraction('hero', 'click')
      await rendered.flush()
      const after = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
      expect(after?.session).toMatch(/^s_/)
      expect(after?.session).not.toBe(before)
    } finally {
      rendered.unmount()
    }
  })

  it('never attaches a runtime userSig to a signed-in prop user', async () => {
    const rendered = await renderWithRuntime({ signedInUserId: 'signed-A' })
    try {
      rendered.runtime()?.identify({ userId: 'runtime-B', userSig: USER_SIG })
      rendered.runtime()?.recordInteraction('hero')
      await rendered.flush()
      const interaction = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
      expect(interaction?.user).toBe('runtime-B')
      expect(interaction?.userSig).toBe(USER_SIG)
      expect(interaction?.user === 'signed-A' && interaction.userSig === USER_SIG).toBe(false)
    } finally {
      rendered.unmount()
    }
  })
})

async function renderWithRuntime(props: Record<string, unknown>): Promise<{
  readonly sink: ReturnType<typeof memorySink>
  readonly storage: ReturnType<typeof memoryStorage>
  readonly sessionStore: ReturnType<typeof memoryStorage>
  readonly runtime: () => FoggleRuntime | undefined
  readonly flush: () => Promise<void>
  readonly rerender: (next: Record<string, unknown>) => Promise<void>
  readonly unmount: () => void
}> {
  const sink = memorySink()
  const storage = memoryStorage()
  const sessionStore = memoryStorage()
  const seen: { runtime?: FoggleRuntime } = {}
  function Probe() {
    seen.runtime = useFoggleRuntime() ?? undefined
    return createElement('span', null, 'ready')
  }
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const render = (next: Record<string, unknown>): void => {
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
        children: createElement(Probe),
        ...next,
      }),
    )
  }
  render(props)
  await new Promise((resolve) => setTimeout(resolve, 60))
  return {
    sink,
    storage,
    sessionStore,
    runtime: () => seen.runtime,
    flush: async () => {
      window.dispatchEvent(new Event('pagehide'))
      await new Promise((resolve) => setTimeout(resolve, 20))
    },
    rerender: async (next) => {
      render({ ...props, ...next })
      await new Promise((resolve) => setTimeout(resolve, 60))
    },
    unmount: () => {
      root.unmount()
      host.remove()
    },
  }
}

async function assertConsentFlipReset(
  consent: () => boolean | undefined,
  gate: { v: boolean | undefined },
  withdrawn: boolean | undefined,
): Promise<void> {
  gate.v = true
  const rendered = await renderWithRuntime({
    consent,
    signedInUserId: 'signed-A',
    signedInUserSig: USER_SIG,
    flushIntervalMs: 60_000,
  })
  try {
    await rendered.flush()
    const firstNav = navigationEvents(rendered.sink.events)[0]
    const firstAnon = firstNav?.anon
    const firstSession = firstNav?.session
    expect(firstNav?.user).toBe('signed-A')
    rendered.runtime()?.recordInteraction('hero')
    gate.v = withdrawn
    rendered.runtime()?.recordInteraction('hero', 'click')
    await rendered.flush()
    const queuedAfterRevoke = rendered.sink.events.filter((event) => event.event === '$interaction')
    expect(queuedAfterRevoke.every((event) => event.user !== 'signed-A')).toBe(true)

    gate.v = true
    rendered.runtime()?.recordInteraction('hero', 'tap')
    await rendered.flush()
    const restored = rendered.sink.events.filter((event) => event.event === '$interaction').at(-1)
    expect(restored?.user).toBeUndefined()
    expect(restored?.userSig).toBeUndefined()
    expect(restored?.anon).toMatch(/^a_/)
    expect(restored?.anon).not.toBe(firstAnon)
    expect(restored?.session).toMatch(/^s_/)
    expect(restored?.session).not.toBe(firstSession)
  } finally {
    rendered.unmount()
  }
}
